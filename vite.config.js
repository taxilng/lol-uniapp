import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import tailwindcss from "tailwindcss";
import uni from "@dcloudio/vite-plugin-uni";
import uniTailwind from "@uni-helper/vite-plugin-uni-tailwind";

// 版本号统一从 src/manifest.json 的 versionName 读取，构建时注入
function readManifestVersionName() {
  try {
    const manifestPath = path.resolve(process.cwd(), "src/manifest.json");
    const raw = fs.readFileSync(manifestPath, "utf8");
    const cleaned = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const version = JSON.parse(cleaned)?.versionName;
    return typeof version === "string" ? version.trim() : "";
  } catch (error) {
    console.warn("[manifest] 读取 versionName 失败", error);
    return "";
  }
}

const isMpWeixin = process.env.UNI_PLATFORM === "mp-weixin";
// 手机调试防打断模式（dev:h5:stable）：关闭 HMR 后，其他会话保存文件、
// 同步 deploy-h5/public 产物都不会再把已打开的页面整页刷掉；看最新效果手动刷新。
const isHmrOff = process.env.VITE_HMR_OFF === "1";

// 稳定模式专用：把 @vite/client 从页面里剥掉。
// 原因：client 的行为是「ws 连不上 → 轮询 ping → location.reload()」，
// 部分手机内核对局域网 ws 连接受限时，页面会陷入几秒一次的整页刷新死循环。
// 剥掉后页面绝不自动刷新，看最新效果手动刷新；模块里引用的
// __vite__createHotContext 用 stub 兜底，保证页面功能不受影响。
const stripClientPlugin = {
  name: "stable-mode-strip-vite-client",
  apply: "serve",
  transformIndexHtml(html) {
    if (!isHmrOff) return html;
    return html
      .replace(/<script type="module" src="\/@vite\/client"><\/script>/i, "")
      .replace(
        /<head([^>]*)>/i,
        (m, attrs) =>
          `${m}<script>window.__vite__createHotContext=window.__vite__createHotContext||function(){var h={accept:function(){},acceptDeps:function(){},dispose:function(){},prune:function(){},invalidate:function(){},on:function(){return h},off:function(){},send:function(){},data:{}};return h};</script>`
      );
  },
};

// 诊断用：记录页面/模块级请求（带 UA 区分手机/PC），排查手机端异常刷新。
const requestLoggerPlugin = {
  name: "dev-request-logger",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const ua = req.headers["user-agent"] || "";
      const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
      if (
        req.url === "/" ||
        req.url.startsWith("/?") ||
        req.url.startsWith("/src/") ||
        req.url.startsWith("/@vite")
      ) {
        console.log(
          `[req] ${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${isMobile ? "MOBILE" : "PC  "} ${req.url}`
        );
      }
      next();
    });
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [uni(), uniTailwind(), stripClientPlugin, requestLoggerPlugin],
  define: {
    __APP_VERSION__: JSON.stringify(readManifestVersionName()),
  },
  publicDir: "public",
  build: isMpWeixin
    ? {
        // Keep the generated mini program compatible with the WeChat upload validator.
        target: "es2015",
      }
    : undefined,
  //全局css注册
  css: {
    postcss: {
      plugins: [tailwindcss()],
    },
    preprocessorOptions: {
      scss: {
        // uv-ui still uses @import and Vite 5 compiles Sass through the legacy JS API.
        silenceDeprecations: ["import", "legacy-js-api", "global-builtin"],
      },
    },
    // preprocessorOptions: {
    //     scss: {
    //       additionalData: `
    //        @use "@/styles/index.scss" as *;
    //       `
    //     }
    // }
  },
  server: {
    open: true,
    host: true,
    ...(isHmrOff ? { hmr: false } : {}),
    proxy: {
      // 搜联盟上游的会话 cookie 带 __Secure- 前缀 + Secure 属性，浏览器只在 HTTPS
      // 下才肯写入；手机经 http://192.168.x.x:5173 调试时 cookie 会被丢弃，导致
      // 登录成功但后续 /league/* 全部 ERR_UNAUTHORIZED。
      // 这里在代理层改名去掉 __Secure- 前缀、剥掉 Secure（仅限本机 HTTP 调试），
      // 转发上游时再把 cookie 名改回去，不影响上游校验。
      "/leso": {
        target: "https://r1.lolso1.com",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/leso/, ""),
        configure: proxy => {
          const ORIGINAL = "__Secure-so1.session_token";
          const LOCAL = "so1.session_token";
          proxy.on("proxyRes", proxyRes => {
            const setCookie = proxyRes.headers["set-cookie"];
            if (!setCookie) return;
            const list = Array.isArray(setCookie) ? setCookie : [setCookie];
            proxyRes.headers["set-cookie"] = list.map(c =>
              c
                .replaceAll(ORIGINAL, LOCAL)
                // 去掉 Domain=lolso1.com：浏览器收到响应的 host 是 localhost，
                // Domain 不匹配时浏览器会直接丢弃 cookie，导致登录成功但后续接口 unauthorized
                .replace(/;\s*domain=[^;]*/gi, "")
                .replace(/;\s*secure/gi, "")
                .replace(/;\s*samesite=none/gi, "; SameSite=Lax")
            );
          });
          proxy.on("proxyReq", proxyReq => {
            const cookie = proxyReq.getHeader("cookie");
            if (!cookie) return;
            const raw = Array.isArray(cookie) ? cookie.join("; ") : String(cookie);
            proxyReq.setHeader(
              "cookie",
              raw.replaceAll(`${LOCAL}=`, `${ORIGINAL}=`)
            );
          });
        },
      },
      "/czj": {
        target: "https://chazhanji.cn",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/czj/, ""),
      },
      // 本地开发时由 Vite 转发，绕开浏览器禁止伪造 Origin/Referer 的限制。
      // 服务端仍会按代理出口 IP 做风险评分，因此这里仅用于验证来源检查。
      "/wuwan-api": {
        target: "https://cha.lolcha.cn",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/wuwan-api/, ""),
        headers: {
          origin: "https://cha.lolcha.cn",
          referer: "https://cha.lolcha.cn/",
        },
      },
      "/bspapp": {
        target: "https://fund-api-url.rabt.top/http/user-center/",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/bspapp/, ""),
      },
      // 完整历史需要 MINI_APP_SECRET，只在本地服务端运行：
      // PORT=3100 MINI_APP_SECRET=... node deploy-h5/server.js
      "/haitun-summoner": {
        target: "http://127.0.0.1:3100",
      },
      "/haitun-history": {
        target: "http://127.0.0.1:3100",
      },
      "/haitun-detail": {
        target: "http://127.0.0.1:3100",
      },
      "/haitun-profile": {
        target: "http://127.0.0.1:3100",
      },
      "/haitun-tft-history": {
        target: "http://127.0.0.1:3100",
      },
      "/haitun-tft-detail": {
        target: "http://127.0.0.1:3100",
      },
      // mylol 云函数代理（地址7专用：能查隐藏战绩）
      "/mylol-check": {
        target: "http://127.0.0.1:3100",
      },
      "/mylol-summoner": {
        target: "http://127.0.0.1:3100",
      },
      "/mylol-matches": {
        target: "http://127.0.0.1:3100",
      },
      // WeGame LOL 助手 API 代理（地址10）
      // H5 浏览器不允许手动设置 Cookie 请求头，通过代理注入。
      // 请求头 x-wegame-cookie 携带 Cookie，代理层替换为真正的 Cookie 头转发。
      "/wegame-api": {
        target: "https://www.wegame.com.cn",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/wegame-api/, ""),
        configure: proxy => {
          proxy.on("proxyReq", (proxyReq, req) => {
            // 从自定义头读取 Cookie，注入到转发请求
            const cookie = req.headers["x-wegame-cookie"] || "";
            if (cookie) {
              proxyReq.setHeader("cookie", cookie);
            }
            proxyReq.setHeader("origin", "https://www.wegame.com.cn");
            proxyReq.setHeader("referer", "https://www.wegame.com.cn/helper/lol/");
            proxyReq.setHeader("trpc-caller", "wegame.pallas.web.LolBattle");
            // 删除自定义头，不转发给上游
            proxyReq.removeHeader("x-wegame-cookie");
          });
        },
      },
    },
  },
});
