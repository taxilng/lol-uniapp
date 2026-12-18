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

// #ifdef MP-WEIXIN
// 小程序更新时清理旧版本留下的战绩缓存（保留用户列表、接口地址等配置）
function clearUpdateCache() {
  const cacheKeys = [
    "lol",
    "lolOnline",
    "singlePlayerRecord",
    "YundingRecord",
    "yundingListCache",
    "yundingDetailCache",
    "tftMatchCache",
    "userHistory",
    "userHistoryDetails",
  ];
  cacheKeys.forEach(key => {
    try {
      uni.removeStorageSync(key);
    } catch (error) {
      /* ignore */
    }
  });
}

// 微信小程序更新提醒（仅 MP-WEIXIN 生效，H5 / App 不会执行）
function setupMiniProgramUpdate() {
  if (typeof wx === "undefined" || typeof wx.getUpdateManager !== "function") {
    return;
  }
  const updateManager = wx.getUpdateManager();
  updateManager.onCheckForUpdate(res => {
    if (!res.hasUpdate) return;
    updateManager.onUpdateReady(() => {
      wx.showModal({
        title: "更新提示",
        content: "新版本已经准备好，是否重启并清除缓存？",
        success: modalRes => {
          if (modalRes.confirm) {
            clearUpdateCache();
            updateManager.applyUpdate();
          }
        },
      });
    });
    updateManager.onUpdateFailed(() => {
      wx.showModal({
        title: "更新提示",
        content: "新版本下载失败，请删除当前小程序，重新搜索打开",
        showCancel: false,
      });
    });
  });
}
// #endif

export default {
  onLaunch: function () {
    migrateBaseUrlIndex();
    // #ifdef MP-WEIXIN
    setupMiniProgramUpdate();
    // #endif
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
