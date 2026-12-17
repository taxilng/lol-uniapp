/**
 * WeGame LOL 助手 API 代理（地址10）
 *
 * H5 浏览器不允许手动设置 Cookie 请求头，通过此代理注入。
 * 客户端通过自定义头 x-wegame-cookie 携带 Cookie，
 * 代理层读取后替换为真正的 Cookie 头转发给 WeGame。
 *
 * 路径匹配：/wegame-api/* → https://www.wegame.com.cn/*
 */
export const config = { path: "/wegame-api/*" };

const TARGET = "https://www.wegame.com.cn";
const PASS_HEADERS = [
  "content-type",
  "accept",
  "accept-language",
  "user-agent",
];
const TIMEOUT_MS = 30000;

const jsonResponse = (status, payload) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export default async request => {
  const url = new URL(request.url);
  const target = `${TARGET}${url.pathname.replace(/^\/wegame-api/, "")}${url.search}`;

  // Cookie 从自定义头读取（浏览器禁止手动设置 Cookie 头）
  const cookie = request.headers.get("x-wegame-cookie") || "";

  const headers = new Headers();
  PASS_HEADERS.forEach(key => {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  });
  headers.set("origin", TARGET);
  headers.set("referer", "https://www.wegame.com.cn/helper/lol/");
  headers.set("trpc-caller", "wegame.pallas.web.LolBattle");
  if (cookie) headers.set("cookie", cookie);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: controller.signal,
    });

    console.log(
      `wegame-proxy ${request.method} ${target} -> ${upstream.status} ${
        Date.now() - startedAt
      }ms cookieLen=${cookie.length}`
    );

    // 透传响应，去掉 hop-by-hop 头
    const respHeaders = new Headers(upstream.headers);
    respHeaders.delete("content-encoding");
    respHeaders.delete("content-length");
    respHeaders.delete("transfer-encoding");

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  } catch (error) {
    console.log(
      `wegame-proxy ${request.method} ${target} -> error ${
        Date.now() - startedAt
      }ms ${error?.name}: ${error?.message}`
    );
    return jsonResponse(504, {
      code: 504,
      message: `WeGame 代理请求失败：${error?.name || "Error"}`,
    });
  } finally {
    clearTimeout(timer);
  }
};
