// @ts-nocheck
// 完整战绩代理：MINI_APP_SECRET 只从 Netlify 环境变量读取，不能下发到浏览器。
const APP_ID = "wx9906e2cbc3825763";
const CLOUD_ENV = "cloudbase-8g2hb4u25a76c100";
const CLOUD_FUNCTION = "lol-zhangmeng-api";
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 1000;

let tokenCache = { token: "", expiresAt: 0 };
const identityCache = new Map();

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
    userId: result.data.userId,
    scene: result.data.scene,
  };
  identityCache.set(key, { identity, cachedAt: Date.now() });
  return identity;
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
  path: ["/haitun-history", "/haitun-detail"],
};
