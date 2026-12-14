// LOL战绩查询 H5 部署服务：静态站点 + 接口反向代理
// 零依赖（纯 Node 内置模块），监听 $PORT / 0.0.0.0
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const WECHAT_APP_ID = "wx9906e2cbc3825763";
const WECHAT_CLOUD_ENV = "cloudbase-8g2hb4u25a76c100";
const WECHAT_CLOUD_FUNCTION = "lol-zhangmeng-api";
// mylol 云函数：能查隐藏战绩，地址7专用
const WECHAT_CLOUD_FUNCTION_MYLOL = "mylol";
const WECHAT_TOKEN_URL = "https://api.weixin.qq.com/cgi-bin/token";
const WECHAT_INVOKE_URL =
  "https://api.weixin.qq.com/tcb/invokecloudfunction";
const DEFAULT_HISTORY_PAGE_SIZE = 10;
const MAX_HISTORY_PAGE_SIZE = 1000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

// 反代规则：前缀 → 目标 + 请求头改写
const PROXIES = [
  {
    prefix: "/leso",
    target: "https://r1.lolso1.com",
    stripPrefix: true,
    headers: {},
  },
  {
    prefix: "/czj",
    // chazhanji.cn 会对机房来源 IP 重置 API 请求（主页正常），
    // 直连失败后自动切到 lolop 的 Netlify 边缘函数中转。
    target: "https://chazhanji.cn",
    stripPrefix: true,
    headers: {
      origin: "https://chazhanji.cn",
      referer: "https://chazhanji.cn/",
    },
    fallbacks: [{ target: "https://lolop.netlify.app/czj", headers: {} }],
    attempts: 2,
    switchOnStatus: true,
  },
  {
    prefix: "/wuwan-api",
    target: "https://cha.lolcha.cn",
    stripPrefix: true,
    headers: {
      origin: "https://cha.lolcha.cn",
      referer: "https://cha.lolcha.cn/",
    },
  },
  {
    prefix: "/bspapp",
    // 云函数 user-center 对机房来源 IP 会卡到平台 4000ms 上限被杀，
    // 返回 HTTP 500 + errCode 50008，需要切到边缘函数中转。
    target: "https://fund-api-url.rabt.top/http/user-center",
    stripPrefix: true,
    headers: {},
    cors: true,
    rewriteCookie: true,
    // 备用线路按实测响应速度排序：fundsforweb 次之，lolop 冷启动/超时风险高放最后
    // （H5 端已改为浏览器直连 workbuddy 中转，此规则仅作旧版本兼容兜底）
    fallbacks: [
      { target: "https://fundsforweb.netlify.app/bspapp", headers: {} },
      { target: "https://lolop.netlify.app/bspapp", headers: {} },
    ],
    attempts: 1,
    // 单条线路超时压到 6s：坏线路快速失败，避免一条线路 15s 拖死整条链路
    timeout: 6000,
    switchOnStatus: true,
    failureBodyPattern: /"errCode"\s*:\s*"50008"/,
  },
  {
    prefix: "/ape",
    target: "https://white3zz.m3zz.com",
    stripPrefix: true,
    headers: {},
  },
  // 海克斯大乱斗接口（lol.haitun.run）CORS 全开，前端直连，无需反代。
];

// 逐跳头不能转发；其余请求头（尤其 x-* 自定义头与 authorization）必须全量透传，
// 否则吾玩的加密握手/验证码票据/登录 token 会在代理层丢失。
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(JSON.stringify(payload));
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function readJsonBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(httpError(413, "请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(httpError(400, "请求 JSON 格式错误"));
      }
    });
    req.on("error", reject);
  });
}

function requestJson(url, { method = "GET", body, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const payload = body === undefined ? "" : JSON.stringify(body);
    const headers = {};
    if (payload) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }
    const upstreamReq = https.request(
      target,
      { method, headers, timeout },
      upstreamRes => {
        let raw = "";
        upstreamRes.setEncoding("utf8");
        upstreamRes.on("data", chunk => {
          raw += chunk;
        });
        upstreamRes.on("end", () => {
          let data;
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch (error) {
            return reject(
              httpError(
                502,
                `微信接口返回了非 JSON 内容 (${upstreamRes.statusCode || 0})`
              )
            );
          }
          if (
            (upstreamRes.statusCode || 500) < 200 ||
            (upstreamRes.statusCode || 500) >= 300
          ) {
            const error = httpError(
              upstreamRes.statusCode || 502,
              data?.errmsg || data?.message || "微信接口请求失败"
            );
            error.data = data;
            return reject(error);
          }
          resolve(data);
        });
      }
    );
    upstreamReq.on("timeout", () => upstreamReq.destroy(new Error("微信接口超时")));
    upstreamReq.on("error", error =>
      reject(httpError(504, `微信接口请求失败: ${error.message}`))
    );
    if (payload) upstreamReq.write(payload);
    upstreamReq.end();
  });
}

let wechatTokenCache = {
  token: "",
  expiresAt: 0,
};

async function getWechatAccessToken(force = false) {
  if (!force && wechatTokenCache.token && Date.now() < wechatTokenCache.expiresAt) {
    return wechatTokenCache.token;
  }
  const secret = String(process.env.MINI_APP_SECRET || "").trim();
  if (!secret) {
    throw httpError(
      503,
      "服务端未配置 MINI_APP_SECRET，无法查询完整历史战绩"
    );
  }
  const query = new URLSearchParams({
    grant_type: "client_credential",
    appid: WECHAT_APP_ID,
    secret,
  });
  const data = await requestJson(`${WECHAT_TOKEN_URL}?${query}`);
  if (!data?.access_token) {
    throw httpError(
      502,
      data?.errmsg || "获取微信 access_token 失败，请检查 MINI_APP_SECRET"
    );
  }
  const expiresIn = Math.max(60, Number(data.expires_in) || 7200);
  wechatTokenCache = {
    token: data.access_token,
    // 提前 5 分钟过期，避免请求边界上拿到刚失效的 token。
    expiresAt: Date.now() + (expiresIn - 300) * 1000,
  };
  return wechatTokenCache.token;
}

async function invokeWechatCloudFunction(payload) {
  let token = await getWechatAccessToken();
  const invoke = () => {
    const query = new URLSearchParams({
      access_token: token,
      env: WECHAT_CLOUD_ENV,
      name: WECHAT_CLOUD_FUNCTION,
    });
    return requestJson(`${WECHAT_INVOKE_URL}?${query}`, {
      method: "POST",
      body: payload,
      timeout: 25000,
    });
  };
  let response = await invoke();
  if ([40001, 40014, 42001].includes(Number(response?.errcode))) {
    token = await getWechatAccessToken(true);
    response = await invoke();
  }
  if (Number(response?.errcode) !== 0) {
    throw httpError(
      502,
      response?.errmsg || "调用微信云函数失败"
    );
  }
  let data = response.resp_data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (error) {
      throw httpError(502, "微信云函数返回数据格式错误");
    }
  }
  return data || {};
}

// ===== mylol 云函数（地址7专用：能查隐藏战绩）=====
// mylol 的调用格式与 lol-zhangmeng-api 不同：
//   不用 path/httpMethod，而是用 action 字段路由（check / summoner / matches）
//   云函数名是 mylol，不是 lol-zhangmeng-api
async function invokeMylolCloudFunction(payload) {
  let token = await getWechatAccessToken();
  const invoke = () => {
    const query = new URLSearchParams({
      access_token: token,
      env: WECHAT_CLOUD_ENV,
      name: WECHAT_CLOUD_FUNCTION_MYLOL,
    });
    return requestJson(`${WECHAT_INVOKE_URL}?${query}`, {
      method: "POST",
      body: payload,
      timeout: 25000,
    });
  };
  let response = await invoke();
  if ([40001, 40014, 42001].includes(Number(response?.errcode))) {
    token = await getWechatAccessToken(true);
    response = await invoke();
  }
  if (Number(response?.errcode) !== 0) {
    throw httpError(
      502,
      response?.errmsg || "调用 mylol 云函数失败"
    );
  }
  let data = response.resp_data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (error) {
      throw httpError(502, "mylol 云函数返回数据格式错误");
    }
  }
  return data || {};
}

// mylol check：解析召唤师 → puuid / re（大区路由）
async function handleMylolCheck(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  if (!gameName) {
    return sendJson(res, 400, { code: 400, message: "gameName 不能为空", data: null });
  }
  const result = await invokeMylolCloudFunction({
    action: "check",
    gameName,
    tagLine,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol check 失败",
      data: null,
    });
  }
  return sendJson(res, 200, { code: 0, data: result.data });
}

// mylol summoner：获取玩家详情（昵称/等级/段位/图标等）
async function handleMylolSummoner(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const puuid = String(body.puuid || "").trim();
  const re = String(body.re || "").trim();
  if (!puuid) {
    return sendJson(res, 400, { code: 400, message: "puuid 不能为空", data: null });
  }
  const result = await invokeMylolCloudFunction({
    action: "summoner",
    puuid,
    re,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol summoner 失败",
      data: null,
    });
  }
  return sendJson(res, 200, { code: 0, data: result.data });
}

// mylol matches：获取战绩列表
async function handleMylolMatches(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const puuid = String(body.puuid || "").trim();
  const re = String(body.re || "").trim();
  const start = String(body.start ?? "0");
  const tag = String(body.tag ?? "");
  if (!puuid) {
    return sendJson(res, 400, { code: 400, message: "puuid 不能为空", data: null });
  }
  const result = await invokeMylolCloudFunction({
    action: "matches",
    puuid,
    re,
    start,
    tag,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "mylol matches 失败",
      data: null,
    });
  }
  const data = result.data;
  // mylol 可能返回数组或对象，统一透传
  return sendJson(res, 200, { code: 0, data });
}

const summonerIdentityCache = new Map();
const SUMMONER_CACHE_TTL = 6 * 60 * 60 * 1000;

function wechatProfileIconId(profileIconUrl) {
  const matched = String(profileIconUrl || "").match(
    /\/(\d+)(?:\.(?:jpe?g|png|webp))?(?:\?.*)?$/i
  );
  return matched?.[1] || "";
}

function wechatGender(userGender) {
  const numeric = Number(userGender);
  if (numeric === 1) return "♂";
  if (numeric === 2) return "♀";
  const text = String(userGender || "").trim().toLowerCase();
  if (["1", "m", "male", "男"].includes(text)) return "♂";
  if (["2", "f", "female", "女"].includes(text)) return "♀";
  return "";
}

function normalizeWechatCareer(identity, profile, lol, tft) {
  const profileIconUrl = lol?.headUrl || identity.profileIconUrl || "";
  return {
    gameName: lol?.gameName || identity.summonerName || "",
    profileIconId:
      wechatProfileIconId(profileIconUrl) || identity.profileIconId || "",
    profileIconUrl,
    areaName: lol?.areaName || identity.areaName || "",
    onlineText: lol?.onlineText || (identity.isOnline ? "游戏在线" : "游戏离线"),
    onlineColor: lol?.onlineColor || "",
    level: profile?.level ?? "",
    latestLocation: profile?.latestLocation || "",
    ipUpdateTime: profile?.ipUpdateTime || "",
    communityLevel: profile?.communityLevel ?? "",
    communityLevelDesc: profile?.communityLevelInfo?.desc || "",
    gender: wechatGender(identity.userGender),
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

async function invokeWechatCareerPart(payload) {
  const result = await invokeWechatCloudFunction(payload);
  if (Number(result?.code) !== 0) {
    const error = httpError(
      502,
      result?.message || result?.msg || "查询玩家资料失败"
    );
    error.data = result;
    throw error;
  }
  return result.data || null;
}

async function resolveWechatCareer(identity) {
  const results = await Promise.allSettled([
    invokeWechatCareerPart({
      path: "/api/user_profile",
      httpMethod: "POST",
      userId: identity.userId,
    }),
    invokeWechatCareerPart({
      path: "/api/home_card",
      httpMethod: "POST",
      scene: identity.scene,
    }),
    invokeWechatCareerPart({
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
    throw httpError(502, "查询玩家资料失败");
  }
  return normalizeWechatCareer(identity, profile, lol, tft);
}

async function resolveSummonerIdentity(gameName, tagLine, force = false) {
  const name = String(gameName || "").trim();
  const tag = String(tagLine || "").trim();
  if (!name) {
    throw httpError(400, "gameName 不能为空");
  }
  const summonerName = tag ? `${name}#${tag}` : name;
  const cacheKey = summonerName;
  const cached = summonerIdentityCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.cachedAt < SUMMONER_CACHE_TTL) {
    return cached.identity;
  }
  let result = await invokeWechatCloudFunction({
    path: "/api/summoner",
    httpMethod: "POST",
    summonerName: summonerName,
  });
  // 关键字搜索只认 Riot ID：传掌盟 ID（纯数字）查不到时，
  // 再用 /api/summoner_by_id 兜底一次。
  if (
    (Number(result?.code) !== 0 || !result?.data?.scene) &&
    /^\d{4,}$/.test(name)
  ) {
    const byId = await invokeWechatCloudFunction({
      path: "/api/summoner_by_id",
      httpMethod: "POST",
      lolId: name,
    });
    if (Number(byId?.code) === 0 && byId?.data?.scene) {
      result = byId;
    }
  }
  if (Number(result?.code) !== 0 || !result?.data?.userId || !result?.data?.scene) {
    throw httpError(
      502,
      result?.message || result?.msg || "未找到该召唤师"
    );
  }
  const identity = {
    userId: String(result.data.userId),
    scene: String(result.data.scene),
    tftScene: String(result.data.tftScene || result.data.scene),
    summonerName: result.data.summonerName || summonerName,
    profileIconUrl: result.data.profileIconUrl || "",
    profileIconId:
      result.data.profileIconId ||
      wechatProfileIconId(result.data.profileIconUrl),
    areaName: result.data.areaName || "",
    userGender: result.data.userGender,
    tier: result.data.tier || "",
    isOnline: !!result.data.isOnline,
  };
  summonerIdentityCache.set(cacheKey, {
    identity,
    cachedAt: Date.now(),
  });
  return identity;
}

async function handleHaitunProfile(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  const career = await resolveWechatCareer(identity);
  return sendJson(res, 200, {
    code: 0,
    data: career,
  });
}

// 身份解析：小程序公共查询账号已失效，客户端不再直连 haitun REST，
// 统一由服务端用 AppSecret 调云函数 /api/summoner 解析。
async function handleHaitunSummoner(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  return sendJson(res, 200, { code: 0, data: identity });
}

async function handleHaitunHistory(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const startIdx = Math.max(0, Number(body.startIdx) || 0);
  const requestedPageSize = Math.floor(Number(body.pageSize));
  const pageSize = Number.isFinite(requestedPageSize) && requestedPageSize > 0
    ? Math.min(requestedPageSize, MAX_HISTORY_PAGE_SIZE)
    : DEFAULT_HISTORY_PAGE_SIZE;
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  const result = await invokeWechatCloudFunction({
    path: "/api/history",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.scene,
    page: 0,
    size: pageSize,
    startIdx,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询历史战绩失败",
      data: null,
    });
  }
  const list = Array.isArray(result.data) ? result.data : [];
  return sendJson(res, 200, {
    code: 0,
    data: list,
    nextStartIdx: startIdx + list.length,
    hasMore: list.length >= pageSize,
  });
}

async function handleHaitunDetail(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const gameId = body.gameId;
  if (!gameId || !body.briefData || typeof body.briefData !== "object") {
    return sendJson(res, 400, {
      code: 400,
      message: "gameId 和 briefData 不能为空",
      data: null,
    });
  }
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  const result = await invokeWechatCloudFunction({
    path: "/api/detail",
    httpMethod: "POST",
    userId: identity.userId,
    gameId,
    championBattleUrl: String(body.championBattleUrl || ""),
    briefData: body.briefData,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询对局详情失败",
      data: null,
    });
  }
  return sendJson(res, 200, {
    code: 0,
    data: result.data,
  });
}

async function handleHaitunTftHistory(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const requestedSize = Math.floor(Number(body.size));
  const size = Number.isFinite(requestedSize) && requestedSize > 0
    ? Math.min(requestedSize, 50)
    : 10;
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  // 实测云顶历史上游只回最近 10 场，nextBaton/startIdx/page/size 全部被忽略，
  // 这里不做翻页参数透传
  const result = await invokeWechatCloudFunction({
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
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询云顶战绩失败",
      data: null,
    });
  }
  const list = Array.isArray(result.data) ? result.data : [];
  return sendJson(res, 200, {
    code: 0,
    data: list,
  });
}

async function handleHaitunTftDetail(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { code: 405, message: "只支持 POST", data: null });
  }
  const body = await readJsonBody(req);
  const gameName = String(body.gameName || "").trim();
  const tagLine = String(body.tagLine || "").trim();
  const gameId = String(body.gameId || "").trim();
  if (!gameId) {
    return sendJson(res, 400, {
      code: 400,
      message: "gameId 不能为空",
      data: null,
    });
  }
  const identity = await resolveSummonerIdentity(gameName, tagLine);
  const result = await invokeWechatCloudFunction({
    path: "/api/tft_detail",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.tftScene,
    // 云顶详情按 exploitId 查询，值就是概要里的 gameId
    exploitId: gameId,
  });
  if (Number(result?.code) !== 0) {
    return sendJson(res, 502, {
      code: result?.code || 502,
      message: result?.message || result?.msg || "查询云顶对局详情失败",
      data: null,
    });
  }
  return sendJson(res, 200, { code: 0, data: result.data });
}

async function handleHaitunRoute(req, res) {
  try {
    if (req.url === "/haitun-summoner") {
      await handleHaitunSummoner(req, res);
      return true;
    }
    if (req.url === "/haitun-history") {
      await handleHaitunHistory(req, res);
      return true;
    }
    if (req.url === "/haitun-detail") {
      await handleHaitunDetail(req, res);
      return true;
    }
    if (req.url === "/haitun-profile") {
      await handleHaitunProfile(req, res);
      return true;
    }
    if (req.url === "/haitun-tft-history") {
      await handleHaitunTftHistory(req, res);
      return true;
    }
    if (req.url === "/haitun-tft-detail") {
      await handleHaitunTftDetail(req, res);
      return true;
    }
    // mylol 云函数路由（地址7专用：能查隐藏战绩）
    if (req.url === "/mylol-check") {
      await handleMylolCheck(req, res);
      return true;
    }
    if (req.url === "/mylol-summoner") {
      await handleMylolSummoner(req, res);
      return true;
    }
    if (req.url === "/mylol-matches") {
      await handleMylolMatches(req, res);
      return true;
    }
  } catch (error) {
    const statusCode = Number(error?.statusCode) || 500;
    sendJson(res, statusCode, {
      code: statusCode,
      message: error?.message || "服务端处理失败",
      data: null,
    });
    return true;
  }
  return false;
}

function buildProxyHeaders(req, targetUrl, extra) {
  const headers = {
    // 固定 identity，避免处理上游 gzip 解压问题
    "accept-encoding": "identity",
  };
  Object.entries(req.headers).forEach(([key, value]) => {
    const lower = key.toLowerCase();
    // accept-encoding 必须固定为 identity：若透传浏览器的 br/gzip，
    // 上游会压缩响应，而这里又会删掉 content-encoding，客户端就会看到乱码。
    if (
      HOP_BY_HOP_HEADERS.has(lower) ||
      lower === "host" ||
      lower === "accept-encoding"
    ) return;
    if (value !== undefined) headers[key] = value;
  });
  // 浏览器不能伪造 Origin/Referer，统一由规则补上官方来源。
  delete headers.origin;
  delete headers.referer;
  headers["accept-encoding"] = "identity";
  headers.host = targetUrl.host;
  Object.assign(headers, extra || {});
  return headers;
}

function readAll(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", chunk => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

function requestOnce(req, rule, candidate, body) {
  return new Promise((resolve, reject) => {
    const sub = req.url.slice(rule.prefix.length) || "/";
    const targetUrl = new URL(candidate.target + sub);
    const headers = buildProxyHeaders(req, targetUrl, candidate.headers || rule.headers);
    const upstreamReq = https.request(
      targetUrl,
      // family: 4 强制 IPv4：部署机房到 Netlify 等上游的 IPv6 出口不稳定，
      // 走 AAAA 记录会 connect 超时/ECONNRESET
      { method: req.method, headers, timeout: rule.timeout || 15000, family: 4 },
      upstreamRes => resolve({ upstreamRes, targetUrl })
    );
    upstreamReq.on("timeout", () =>
      upstreamReq.destroy(new Error("upstream timeout"))
    );
    upstreamReq.on("error", reject);
    if (body && body.length) upstreamReq.write(body);
    upstreamReq.end();
  });
}

function relayResponse(upstreamRes, res, rule, req, buffered) {
  const outHeaders = { ...upstreamRes.headers };
  // 上游未压缩（identity），删掉压缩相关头避免客户端误解
  delete outHeaders["content-encoding"];
  delete outHeaders["content-length"];
  delete outHeaders["transfer-encoding"];
  if (rule.rewriteCookie && outHeaders["set-cookie"]) {
    const cookies = [].concat(outHeaders["set-cookie"]).map(c =>
      c.replace(/;\s*domain=[^;]+/gi, "").replace(/;\s*path=[^;]+/gi, "; Path=/")
    );
    outHeaders["set-cookie"] = cookies;
  }
  if (rule.cors) {
    outHeaders["access-control-allow-origin"] = req.headers.origin || "*";
    outHeaders["access-control-allow-credentials"] = "true";
    outHeaders["access-control-allow-methods"] = "GET, POST, OPTIONS";
    outHeaders["access-control-allow-headers"] = "content-type, authorization";
  }
  res.writeHead(upstreamRes.statusCode || 502, outHeaders);
  if (buffered) res.end(buffered);
  else upstreamRes.pipe(res);
}

// 上游熔断：某条线路失败后 30s 内优先跳过；成功过的线路下次优先复用，
// 避免每次请求都先撞坏线路、把整体响应拖到超时。
const UPSTREAM_COOLDOWN_MS = 30000;
const upstreamFailUntil = new Map();
const lastGoodUpstream = new Map();

function orderCandidates(rule, candidates) {
  const now = Date.now();
  const healthy = candidates.filter(
    candidate => (upstreamFailUntil.get(candidate.target) || 0) <= now
  );
  const pool = healthy.length ? healthy : candidates;
  const lastGood = lastGoodUpstream.get(rule.prefix);
  if (!lastGood) return pool;
  return pool
    .slice()
    .sort((a, b) => (b.target === lastGood) - (a.target === lastGood));
}

function markUpstreamFailed(candidate) {
  upstreamFailUntil.set(candidate.target, Date.now() + UPSTREAM_COOLDOWN_MS);
}

// 依次尝试 target 与 fallbacks；连接失败或网关错误（可选 50008 平台超时）时切下一个上游
async function proxyRequest(req, res, rule) {
  const candidates = orderCandidates(rule, [
    { target: rule.target, headers: rule.headers || {} },
    ...(rule.fallbacks || []),
  ]);
  const attempts = Number(rule.attempts) || 1;
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  // 需要重试时请求体必须可重放，先整体收下来
  const body = hasBody ? await readAll(req) : null;

  let lastError = null;
  let lastStatus = 0;
  for (const candidate of candidates) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const { upstreamRes, targetUrl } = await requestOnce(req, rule, candidate, body);
        const status = upstreamRes.statusCode || 502;
        if (rule.switchOnStatus && [502, 503, 504].includes(status)) {
          lastStatus = status;
          upstreamRes.resume();
          markUpstreamFailed(candidate);
          console.log(`proxy ${req.method} ${targetUrl.pathname} gateway ${status}`);
          continue;
        }
        if (rule.failureBodyPattern && status >= 400) {
          const buffered = await readAll(upstreamRes);
          if (rule.failureBodyPattern.test(buffered.toString("utf8"))) {
            lastStatus = status;
            markUpstreamFailed(candidate);
            console.log(`proxy ${req.method} ${targetUrl.pathname} platform-fail ${status}`);
            continue;
          }
          lastGoodUpstream.set(rule.prefix, candidate.target);
          upstreamFailUntil.delete(candidate.target);
          return relayResponse(upstreamRes, res, rule, req, buffered);
        }
        lastGoodUpstream.set(rule.prefix, candidate.target);
        upstreamFailUntil.delete(candidate.target);
        return relayResponse(upstreamRes, res, rule, req);
      } catch (error) {
        lastError = error;
        markUpstreamFailed(candidate);
        console.log(`proxy ${req.method} ${rule.prefix} error ${error && error.message}`);
      }
    }
  }

  if (!res.headersSent) {
    res.writeHead(504, { "content-type": "application/json; charset=utf-8" });
  }
  res.end(
    JSON.stringify({
      code: 504,
      message:
        "代理请求失败: " +
        (lastError ? lastError.message : "上游返回 " + lastStatus),
      data: null,
    })
  );
}

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath).replace(/^(\.\.[/\\])+/, ""));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA 回退到 index.html（hash 路由其实用不到，但保险起见）
      return streamFile(res, path.join(PUBLIC_DIR, "index.html"));
    }
    streamFile(res, filePath);
  });
}

function streamFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || "application/octet-stream";
  const stream = fs.createReadStream(filePath);
  stream.on("open", () => {
    res.writeHead(200, { "content-type": mime, "cache-control": ext === ".html" ? "no-cache" : "public, max-age=86400" });
    stream.pipe(res);
  });
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(404);
    res.end("Not Found");
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": req.headers.origin || "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type, authorization, token",
    });
    return res.end();
  }
  if (await handleHaitunRoute(req, res)) return;
  const rule = PROXIES.find(r => req.url === r.prefix || req.url.startsWith(r.prefix + "/"));
  if (rule) {
    proxyRequest(req, res, rule).catch(error => {
      if (!res.headersSent) {
        res.writeHead(504, { "content-type": "application/json; charset=utf-8" });
      }
      res.end(
        JSON.stringify({
          code: 504,
          message: "代理请求失败: " + (error && error.message),
          data: null,
        })
      );
    });
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("LOL战绩查询 H5 服务已启动, port=" + PORT);
});
