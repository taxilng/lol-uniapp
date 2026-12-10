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
    // chazhanji.cn 曾短暂对沙箱出口 IP 的 POST 断连，现已恢复；
    // 自有代理直连，不再依赖第三方站点中转。
    target: "https://chazhanji.cn",
    stripPrefix: true,
    headers: {
      origin: "https://chazhanji.cn",
      referer: "https://chazhanji.cn/",
    },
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
    target: "https://fund-api-url.rabt.top/http/user-center",
    stripPrefix: true,
    headers: {},
    cors: true,
    rewriteCookie: true,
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
  if (!name || !tag) {
    throw httpError(400, "gameName 和 tagLine 不能为空");
  }
  const cacheKey = `${name}#${tag}`;
  const cached = summonerIdentityCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.cachedAt < SUMMONER_CACHE_TTL) {
    return cached.identity;
  }
  const result = await invokeWechatCloudFunction({
    path: "/api/summoner",
    httpMethod: "POST",
    summonerName: cacheKey,
  });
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
    summonerName: result.data.summonerName || cacheKey,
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

async function handleHaitunRoute(req, res) {
  try {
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

function proxyRequest(req, res, rule) {
  const sub = req.url.slice(rule.prefix.length) || "/";
  const targetUrl = new URL(rule.target + sub);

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
  Object.assign(headers, rule.headers);

  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const upstreamReq = https.request(
    targetUrl,
    { method: req.method, headers, timeout: 15000 },
    upstreamRes => {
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
        outHeaders["access-control-allow-origin"] =
          req.headers.origin || "*";
        outHeaders["access-control-allow-credentials"] = "true";
        outHeaders["access-control-allow-methods"] = "GET, POST, OPTIONS";
        outHeaders["access-control-allow-headers"] =
          "content-type, authorization";
      }
      res.writeHead(upstreamRes.statusCode || 502, outHeaders);
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on("timeout", () => upstreamReq.destroy(new Error("upstream timeout")));
  upstreamReq.on("error", err => {
    if (!res.headersSent) {
      res.writeHead(504, { "content-type": "application/json; charset=utf-8" });
    }
    res.end(JSON.stringify({ code: 504, message: "代理请求失败: " + err.message, data: null }));
  });

  if (hasBody) {
    req.pipe(upstreamReq);
  } else {
    upstreamReq.end();
  }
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
  if (rule) return proxyRequest(req, res, rule);
  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("LOL战绩查询 H5 服务已启动, port=" + PORT);
});
