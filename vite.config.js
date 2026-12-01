import { defineConfig } from "vite";
import tailwindcss from "tailwindcss";
import uni from "@dcloudio/vite-plugin-uni";
import uniTailwind from "@uni-helper/vite-plugin-uni-tailwind";
// https://vitejs.dev/config/
export default defineConfig({
  plugins: [uni(), uniTailwind()],
  publicDir: "public",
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
      "/akari": {
        target: "https://akari.opgg8.com",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/akari/, ""),
      },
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
      "/bspapp": {
        target: "https://fund-api-url.rabt.top/http/user-center/",
        changeOrigin: true,
        rewrite: p => p.replace(/^\/bspapp/, ""),
      },
    },
  },
});
