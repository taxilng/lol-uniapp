<script>
// #ifdef APP-PLUS || MP-WEIXIN
import { markInteractionStart } from "@/utils/wuwanInteraction";
// #endif
import { migrateBaseUrlIndex } from "@/utils/auth";
import {
  applyDebugSetting,
  isDebugEnabled,
  setupRequestLog,
} from "@/utils/debugConsole";

export default {
  onLaunch: function () {
    migrateBaseUrlIndex();
    // 调试开关（设置页「vConsole调试」）：
    // 先把 uni.request 的日志挂上，开关打开时三端都能看到 url/入参/返回值；
    // 已开启的再按平台加载 vConsole（H5/App）或打开微信调试模式（小程序）
    setupRequestLog();
    if (isDebugEnabled()) applyDebugSetting();
    // #ifdef APP-PLUS || MP-WEIXIN
    // 吾玩验证码风控需要「页面停留时长」，APP / 小程序没有 document 事件，
    // 由页面转报真实触摸，这里先开始计时
    markInteractionStart();
    // #endif
  },
  onShow: function () {
    // console.log('App Show')
  },
  onHide: function () {
    // console.log('App Hide')
  },
}
</script>

<style>
/*每个页面公共css */
  /* @import 'tailwindcss/base'; */
  @import 'tailwindcss/components';
  @import 'tailwindcss/utilities';
  /* 引入全局 CSS 文件 */
  @import './styles/icon.css';
</style>
