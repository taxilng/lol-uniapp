// @ts-nocheck
// 完整战绩代理：MINI_APP_SECRET 只从 Netlify 环境变量读取，不能下发到浏览器。
const APP_ID = "wx9906e2cbc3825763";
const CLOUD_ENV = "cloudbase-8g2hb4u25a76c100";
const CLOUD_FUNCTION = "lol-zhangmeng-api";
// mylol 云函数：能查隐藏战绩，地址7专用
const CLOUD_FUNCTION_MYLOL = "mylol";
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 1000;

let tokenCache = { token: "", expiresAt: 0 };
const identityCache = new Map();

function profileIconId(profileIconUrl) {
  const matched = String(profileIconUrl || "").match(
    /\/(\d+)(?:\.(?:jpe?g|png|webp))?(?:\?.*)?$/i
  );
  return matched?.[1] || "";
}

function genderText(userGender) {
  const numeric = Number(userGender);
  if (numeric === 1) return "♂";
  if (numeric === 2) return "♀";
  const text = String(userGender || "").trim().toLowerCase();
  if (["1", "m", "male", "男"].includes(text)) return "♂";
  if (["2", "f", "female", "女"].includes(text)) return "♀";
  return "";
}

function getEnv(name) {
  if (globalThis.Netlify?.env?.get) return globalThis.Netlify.env.get(name);
  return globalThis.Deno?.env?.get(name);
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

async function getToken(force = false) {
  if (!force && tokenCache.token && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  const secret = String(getEnv("MINI_APP_SECRET") || "").trim();
  if (!secret) {
    const error = new Error(
      "服务端未配置 MINI_APP_SECRET，无法查询完整历史战绩"
    );
    error.status = 503;
    throw error;
  }
  const query = new URLSearchParams({
    grant_type: "client_credential",
    appid: APP_ID,
    secret,
  });
  const response = await fetch(
    `https://api.weixin.qq.com/cgi-bin/token?${query}`
  );
  const data = await response.json();
  if (!data?.access_token) {
    const error = new Error(
      data?.errmsg || "获取微信 access_token 失败，请检查 MINI_APP_SECRET"
    );
    error.status = 502;
    throw error;
  }
  const expiresIn = Math.max(60, Number(data.expires_in) || 7200);
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (expiresIn - 300) * 1000,
  };
  return tokenCache.token;
}

async function invokeCloud(payload) {
  let token = await getToken();
  const invoke = async () => {
    const query = new URLSearchParams({
      access_token: token,
      env: CLOUD_ENV,
      name: CLOUD_FUNCTION,
    });
    const response = await fetch(
      `https://api.weixin.qq.com/tcb/invokecloudfunction?${query}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return response.json();
  };
  let result = await invoke();
  if ([40001, 40014, 42001].includes(Number(result?.errcode))) {
    token = await getToken(true);
    result = await invoke();
  }
  if (Number(result?.errcode) !== 0) {
    const error = new Error(result?.errmsg || "调用微信云函数失败");
    error.status = 502;
    throw error;
  }
  let data = result.resp_data;
  if (typeof data === "string") data = JSON.parse(data);
  return data || {};
}

function normalizeCareer(identity, profile, lol, tft) {
  const profileIconUrl = lol?.headUrl || identity.profileIconUrl || "";
  return {
    gameName: lol?.gameName || identity.summonerName || "",
    profileIconId:
      profileIconId(profileIconUrl) || identity.profileIconId || "",
    profileIconUrl,
    areaName: lol?.areaName || identity.areaName || "",
    onlineText: lol?.onlineText || (identity.isOnline ? "游戏在线" : "游戏离线"),
    onlineColor: lol?.onlineColor || "",
    level: profile?.level ?? "",
    latestLocation: profile?.latestLocation || "",
    ipUpdateTime: profile?.ipUpdateTime || "",
    communityLevel: profile?.communityLevel ?? "",
    communityLevelDesc: profile?.communityLevelInfo?.desc || "",
    gender: genderText(identity.userGender),
    isPrivate: !!lol?.isPrivate,
    lol: {
      rankInfo: lol?.rankInfo || "",
      gameMode: lol?.gameMode || "",
      totalGames: String(lol?.totalGames ?? ""),
      winRate: String(lol?.winRate ?? ""),
      mvpSvpCount: String(lol?.mvpSvpCount ?? ""),
      frequentChampions: (Array.isArray(lol?.frequentChampions)
        ? lol.frequentChampions
        : []
      )
        .map(champion => ({
          iconUrl: champion?.iconUrl || "",
          tag: champion?.tag || "",
        }))
        .filter(champion => champion.iconUrl),
    },
    tft: {
      rankInfo: tft?.rankInfo || "",
      totalGames: String(tft?.totalGames ?? ""),
      topCount: String(tft?.topCount ?? ""),
      top4Count: String(tft?.top4Count ?? ""),
      recentRank: String(tft?.recentRank ?? ""),
      collection: String(tft?.collection ?? ""),
      isPrivate: !!tft?.isPrivate,
    },
  };
}

async function careerPart(payload) {
  const result = await invokeCloud(payload);
  if (Number(result?.code) !== 0) {
    const error = new Error(
      result?.message || result?.msg || "查询玩家资料失败"
    );
    error.status = 502;
    throw error;
  }
  return result.data || null;
}

async function resolveCareer(identity) {
  const results = await Promise.allSettled([
    careerPart({
      path: "/api/user_profile",
      httpMethod: "POST",
      userId: identity.userId,
    }),
    careerPart({
      path: "/api/home_card",
      httpMethod: "POST",
      scene: identity.scene,
    }),
    careerPart({
      path: "/api/tft_card",
      httpMethod: "POST",
      scene: identity.scene,
      tftScene: identity.tftScene || identity.scene,
    }),
  ]);
  const profile = results[0].status === "fulfilled" ? results[0].value : null;
  const lol = results[1].status === "fulfilled" ? results[1].value : null;
  const tft = results[2].status === "fulfilled" ? results[2].value : null;
  if (!profile && !lol && !tft) {
    const error = new Error("查询玩家资料失败");
    error.status = 502;
    throw error;
  }
  return normalizeCareer(identity, profile, lol, tft);
}

async function resolveIdentity(gameName, tagLine) {
  const name = String(gameName || "").trim();
  const tag = String(tagLine || "").trim();
  if (!name || !tag) {
    const error = new Error("gameName 和 tagLine 不能为空");
    error.status = 400;
    throw error;
  }
  const key = `${name}#${tag}`;
  const cached = identityCache.get(key);
  if (cached && Date.now() - cached.cachedAt < 6 * 60 * 60 * 1000) {
    return cached.identity;
  }
  const result = await invokeCloud({
    path: "/api/summoner",
    httpMethod: "POST",
    summonerName: key,
  });
  if (
    Number(result?.code) !== 0 ||
    !result?.data?.userId ||
    !result?.data?.scene
  ) {
    const error = new Error(
      result?.message || result?.msg || "未找到该召唤师"
    );
    error.status = 502;
    throw error;
  }
  const identity = {
    userId: String(result.data.userId),
    scene: String(result.data.scene),
    tftScene: String(result.data.tftScene || result.data.scene),
    summonerName: result.data.summonerName || key,
    profileIconUrl: result.data.profileIconUrl || "",
    profileIconId:
      result.data.profileIconId ||
      profileIconId(result.data.profileIconUrl),
    areaName: result.data.areaName || "",
    userGender: result.data.userGender,
    tier: result.data.tier || "",
    isOnline: !!result.data.isOnline,
  };
  identityCache.set(key, { identity, cachedAt: Date.now() });
  return identity;
}

async function profile(request) {
  const body = await request.json();
  const identity = await resolveIdentity(body.gameName, body.tagLine);
  const career = await resolveCareer(identity);
  return json(200, {
    code: 0,
    data: career,
  });
}

async function history(request) {
  const body = await request.json();
  const startIdx = Math.max(0, Number(body.startIdx) || 0);
  const requestedPageSize = Math.floor(Number(body.pageSize));
  const pageSize = Number.isFinite(requestedPageSize) && requestedPageSize > 0
    ? Math.min(requestedPageSize, MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  const identity = await resolveIdentity(body.gameName, body.tagLine);
  const result = await invokeCloud({
    path: "/api/history",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.scene,
    page: 0,
    size: pageSize,
    startIdx,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询历史战绩失败",
      data: null,
    });
  }
  const list = Array.isArray(result.data) ? result.data : [];
  return json(200, {
    code: 0,
    data: list,
    nextStartIdx: startIdx + list.length,
    hasMore: list.length >= pageSize,
  });
}

async function detail(request) {
  const body = await request.json();
  if (!body.gameId || !body.briefData || typeof body.briefData !== "object") {
    return json(400, {
      code: 400,
      message: "gameId 和 briefData 不能为空",
      data: null,
    });
  }
  const identity = await resolveIdentity(body.gameName, body.tagLine);
  const result = await invokeCloud({
    path: "/api/detail",
    httpMethod: "POST",
    userId: identity.userId,
    gameId: body.gameId,
    championBattleUrl: String(body.championBattleUrl || ""),
    briefData: body.briefData,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询对局详情失败",
      data: null,
    });
  }
  return json(200, { code: 0, data: result.data });
}

async function tftHistory(request) {
  const body = await request.json();
  const requestedSize = Math.floor(Number(body.size));
  const size = Number.isFinite(requestedSize) && requestedSize > 0
    ? Math.min(requestedSize, 50)
    : 10;
  const identity = await resolveIdentity(body.gameName, body.tagLine);
  const result = await invokeCloud({
    path: "/api/tft_history",
    httpMethod: "POST",
    userId: identity.userId,
    // 云顶历史必须用 tftScene，不是峡谷的 scene
    scene: identity.tftScene,
    page: 0,
    size,
    startIdx: 0,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询云顶战绩失败",
      data: null,
    });
  }
  const list = Array.isArray(result.data) ? result.data : [];
  return json(200, {
    code: 0,
    data: list,
    nextBaton: result.nextBaton || "",
  });
}

async function tftDetail(request) {
  const body = await request.json();
  const gameId = String(body.gameId || "").trim();
  if (!gameId) {
    return json(400, { code: 400, message: "gameId 不能为空", data: null });
  }
  const identity = await resolveIdentity(body.gameName, body.tagLine);
  const result = await invokeCloud({
    path: "/api/tft_detail",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.tftScene,
    // 云顶详情按 exploitId 查询，值就是概要里的 gameId
    exploitId: gameId,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询云顶对局详情失败",
      data: null,
    });
  }
  return json(200, { code: 0, data: result.data });
}

// ===== mylol 云函数（地址7专用：能查隐藏战绩）=====
async function invokeMylol(payload) {
  let token = await getToken();
  const invoke = async () => {
    const query = new URLSearchParams({
      access_token: token,
      env: CLOUD_ENV,
      name: CLOUD_FUNCTION_MYLOL,
    });
    const response = await fetch(
      `https://api.weixin.qq.com/tcb/invokecloudfunction?${query}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return response.json();
  };
  let result = await invoke();
  if ([40001, 40014, 42001].includes(Number(result?.errcode))) {
    token = await getToken(true);
    result = await invoke();
  }
  if (Number(result?.errcode) !== 0) {
    const error = new Error(result?.errmsg || "调用 mylol 云函数失败");
    error.status = 502;
    throw error;
  }
  let data = result.resp_data;
  if (typeof data === "string") data = JSON.parse(data);
  return data || {};
}

async function mylolCheck(request) {
  const body = await request.json();
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  if (!gameName) {
    return json(400, { code: 400, message: "gameName 不能为空", data: null });
  }
  const result = await invokeMylol({
    action: "check",
    gameName,
    tagLine,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol check 失败",
      data: null,
    });
  }
  return json(200, { code: 0, data: result.data });
}

async function mylolSummoner(request) {
  const body = await request.json();
  const puuid = String(body.puuid || "").trim();
  const re = String(body.re || "").trim();
  if (!puuid) {
    return json(400, { code: 400, message: "puuid 不能为空", data: null });
  }
  const result = await invokeMylol({
    action: "summoner",
    puuid,
    re,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol summoner 失败",
      data: null,
    });
  }
  return json(200, { code: 0, data: result.data });
}

async function mylolMatches(request) {
  const body = await request.json();
  const puuid = String(body.puuid || "").trim();
  const re = String(body.re || "").trim();
  const start = String(body.start ?? "0");
  const tag = String(body.tag ?? "");
  if (!puuid) {
    return json(400, { code: 400, message: "puuid 不能为空", data: null });
  }
  const result = await invokeMylol({
    action: "matches",
    puuid,
    re,
    start,
    tag,
  });
  if (Number(result?.code) !== 0) {
    return json(502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol matches 失败",
      data: null,
    });
  }
  return json(200, { code: 0, data: result.data });
}

export default async function handler(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      },
    });
  }
  if (request.method !== "POST") {
    return json(405, { code: 405, message: "只支持 POST", data: null });
  }
  try {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/haitun-history") return await history(request);
    if (pathname === "/haitun-detail") return await detail(request);
    if (pathname === "/haitun-profile") return await profile(request);
    if (pathname === "/haitun-tft-history") return await tftHistory(request);
    if (pathname === "/haitun-tft-detail") return await tftDetail(request);
    // mylol 云函数路由（地址7专用：能查隐藏战绩）
    if (pathname === "/mylol-check") return await mylolCheck(request);
    if (pathname === "/mylol-summoner") return await mylolSummoner(request);
    if (pathname === "/mylol-matches") return await mylolMatches(request);
    return json(404, { code: 404, message: "Not Found", data: null });
  } catch (error) {
    return json(Number(error?.status) || 500, {
      code: Number(error?.status) || 500,
      message: error?.message || "服务端处理失败",
      data: null,
    });
  }
}

export const config = {
  path: [
    "/haitun-history",
    "/haitun-detail",
    "/haitun-profile",
    "/haitun-tft-history",
    "/haitun-tft-detail",
    "/mylol-check",
    "/mylol-summoner",
    "/mylol-matches",
  ],
};
