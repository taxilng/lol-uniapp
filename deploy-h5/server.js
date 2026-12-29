// LOL战绩查询 H5 部署服务：静态站点 + 接口反向代理
// 零依赖（纯 Node 内置模块），监听 $PORT / 0.0.0.0
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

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
    // 与 vite.config.js 开发代理一致：上游会话 cookie 带 __Secure- 前缀 + Domain/Secure
    // 属性，浏览器收到的域不是 lolso1.com 会直接丢 cookie，导致登录成功但后续接口
    // unauthorized。响应侧改名剥属性让浏览器能存，请求侧再把名字改回，不影响上游校验。
    cookieRename: {
      original: "__Secure-so1.session_token",
      local: "so1.session_token",
    },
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
    prefix: "/wegame-api",
    // WeGame LOL 助手 API（地址10）。H5 浏览器不允许手动设置 Cookie 请求头，
    // 前端把 Cookie 放进 x-wegame-cookie 自定义头，代理层替换为真正的 Cookie
    // 头转发，并注入官方 Origin/Referer/trpc-caller。
    target: "https://www.wegame.com.cn",
    stripPrefix: true,
    headers: {
      origin: "https://www.wegame.com.cn",
      referer: "https://www.wegame.com.cn/helper/lol/",
      "trpc-caller": "wegame.pallas.web.LolBattle",
    },
    cookieFromHeader: "x-wegame-cookie",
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
    // x-wegame-cookie → Cookie：浏览器侧的 Cookie 载体，转发前替换成标准头并移除自定义头
    if (rule.cookieFromHeader) {
      const raw = req.headers[rule.cookieFromHeader];
      if (raw !== undefined) {
        headers.cookie = Array.isArray(raw) ? raw.join("; ") : raw;
        delete headers[rule.cookieFromHeader];
      }
    }
    // leso 会话 cookie：浏览器存的是本地名（不带 __Secure-），转发上游前改回原名
    if (rule.cookieRename && headers.cookie !== undefined) {
      headers.cookie = String(headers.cookie).replaceAll(
        `${rule.cookieRename.local}=`,
        `${rule.cookieRename.original}=`
      );
    }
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
  // leso 会话 cookie：改名去掉 __Secure- 前缀，剥 Domain/Secure，
  // SameSite=None 改为 Lax，浏览器（含 HTTPS 线上域）才能写入
  if (rule.cookieRename && outHeaders["set-cookie"]) {
    outHeaders["set-cookie"] = [].concat(outHeaders["set-cookie"]).map(c =>
      c
        .replaceAll(rule.cookieRename.original, rule.cookieRename.local)
        .replace(/;\s*domain=[^;]*/gi, "")
        .replace(/;\s*secure/gi, "")
        .replace(/;\s*samesite=none/gi, "; SameSite=Lax")
    );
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
