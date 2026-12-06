// Netlify Edge Function：/wuwan-api、/czj 反向代理
//
// 为什么不用 netlify.toml redirects：redirect 代理会把浏览器自己的
// Origin/Referer 原样转给上游，而 cha.lolcha.cn / chazhanji.cn 校验
// 官方来源（非官方 Origin/Referer 会被判「请通过正常渠道访问」），
// 所以必须由 Edge Function 改写请求头后再转发。
//
// 行为与 deploy-h5/server.js 的 proxyRequest 保持一致：
// accept-encoding 固定 identity、透传 content-type/token/cookie、
// 响应端剥掉 content-encoding/content-length/transfer-encoding。
//
// 兜底：上游直连抛错时 return undefined，Netlify 会继续评估
// netlify.toml 里的 redirect 规则，回落到 traesite 运行时代理。

type ProxyRule = {
  prefix: string;
  target: string;
  origin: string;
  referer: string;
};

const RULES: ProxyRule[] = [
  {
    // 吾玩战绩（地址6）
    prefix: "/wuwan-api",
    target: "https://cha.lolcha.cn",
    origin: "https://cha.lolcha.cn",
    referer: "https://cha.lolcha.cn/",
  },
  {
    // 峡谷查个分（地址5）
    prefix: "/czj",
    target: "https://chazhanji.cn",
    origin: "https://chazhanji.cn",
    referer: "https://chazhanji.cn/",
  },
];

export default async function handler(
  request: Request,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  const rule = RULES.find(
    r => url.pathname === r.prefix || url.pathname.startsWith(r.prefix + "/"),
  );
  if (!rule) return undefined;

  const sub = url.pathname.slice(rule.prefix.length) || "/";
  const targetUrl = rule.target + sub + url.search;

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length"); // 有 body 时 fetch 会按实际内容重算
  headers.set("origin", rule.origin);
  headers.set("referer", rule.referer);
  // 固定 identity，避免上游 gzip/br 压缩导致响应头与实际内容不一致
  headers.set("accept-encoding", "identity");

  const method = request.method.toUpperCase();
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(method);
  let body: ArrayBuffer | undefined;
  if (hasBody) {
    body = await request.arrayBuffer();
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: "manual",
    });
    const out = new Headers(upstream.headers);
    out.delete("content-encoding");
    out.delete("content-length");
    out.delete("transfer-encoding");
    return new Response(upstream.body, {
      status: upstream.status,
      headers: out,
    });
  } catch (error) {
    console.error("[api-proxy] upstream failed:", rule.target, error);
    // 交还控制链 → netlify.toml redirect → traesite 兜底代理
    return undefined;
  }
}

export const config = {
  path: ["/wuwan-api/*", "/czj/*"],
};
