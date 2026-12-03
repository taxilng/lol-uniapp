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
      // 吾玩战绩网页端（cha.lolcha.cn）由浏览器直连，官方 CORS 已放行，
      // 且经代理转发会被风控判定为高风险并强制滑块，故不配置代理。
      "/bspapp": {
        target: "https://fund-api-url.rabt.top/http/user-center/",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/bspapp/, ""),
      },
    },
  },
});
