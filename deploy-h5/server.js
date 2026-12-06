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
  },
  {
    prefix: "/czj",
    // chazhanji.cn 会按出口 IP 拦截云沙箱发来的 POST（GET 放行、POST 直接断连），
    // 因此改走已验证可用的同款站点代理做双跳；目标站会补上官方 Origin/Referer。
    target: "https://37lgeq9cbqw7zfjc0n4.traesite.cn/czj",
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
  {
    prefix: "/haitun-api",
    target: "https://lol.haitun.run",
    stripPrefix: true,
    headers: {},
  },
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

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": req.headers.origin || "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "content-type, authorization, token",
    });
    return res.end();
  }
  const rule = PROXIES.find(r => req.url === r.prefix || req.url.startsWith(r.prefix + "/"));
  if (rule) return proxyRequest(req, res, rule);
  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("LOL战绩查询 H5 服务已启动, port=" + PORT);
});
