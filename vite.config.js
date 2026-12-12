import { defineConfig } from "vite";
import tailwindcss from "tailwindcss";
import uni from "@dcloudio/vite-plugin-uni";
import uniTailwind from "@uni-helper/vite-plugin-uni-tailwind";

const isMpWeixin = process.env.UNI_PLATFORM === "mp-weixin";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [uni(), uniTailwind()],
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
    proxy: {
      "/leso": {
        target: "https://r1.lolso1.com",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/leso/, ""),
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
    },
  },
});
