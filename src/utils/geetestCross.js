/**
 * 极验滑块验证跨平台调度器
 *
 * 统一封装三端（H5 / APP / 微信小程序）的极验 v4 滑块验证调用：
 *
 *   H5         → 直接在 DOM 中加载极验 SDK 并弹出滑块（原有逻辑，geetestLoader.js）
 *   APP        → 打开 pages/geetest/index 页面，用 renderjs 在渲染层 WebView
 *                中直接加载极验 SDK、弹出滑块，完成后通过 $ownerInstance.callMethod
 *                把验证参数传回逻辑层，再通过 EventBus 回传给调用方
 *   微信小程序  → 个人类型小程序不支持 web-view（无法配置业务域名），
 *                也不支持极验插件（需极验审核，非正式客户无法通过）。
 *                如果被风控判高风险要求滑块验证，直接 reject 并提示用户。
 *                正常情况下走代理应尽量保证低风险（nocaptcha 无感验证）。
 *
 * 所有平台统一返回 Promise<{lot_number, pass_token, gen_time, captcha_output}>。
 */

// #ifdef H5
import { showGeetestCaptcha } from "@/utils/geetestLoader";
// #endif

let callbackSeq = 0;

/**
 * 弹出极验滑块验证，返回验证参数。
 *
 * @param {string} captchaId - 极验验证 ID
 * @returns {Promise<{lot_number:string, pass_token:string, gen_time:string, captcha_output:string}>}
 */
export function showGeetestSlider(captchaId) {
  // #ifdef H5
  return showGeetestCaptcha(captchaId);
  // #endif

  // #ifdef MP-WEIXIN
  // 个人类型微信小程序不支持 web-view（无业务域名配置项），
  // 也不无法使用极验官方插件（需极验审核通过）。
  // 直接 reject，由调用方提示用户。
  return Promise.reject(
    new Error(
      "微信小程序暂不支持滑块验证，请尝试切换网络（如手机热点）后重试，或在 H5 / APP 端使用"
    )
  );
  // #endif

  // #ifdef APP-PLUS
  return showGeetestViaWebview(captchaId);
  // #endif
}

/**
 * APP 端：打开 geetest 验证页面。
 *
 * 流程：
 *   1. 生成唯一 callbackId，将 resolve/reject 注册到全局回调表 + EventBus
 *   2. uni.navigateTo 打开 pages/geetest/index，URL 带上 captchaId 和 callbackId
 *   3. geetest 页面用 renderjs 在渲染层直接加载极验 SDK，用户完成验证后
 *      通过 $ownerInstance.callMethod('onGeetestResult', msg) 传回逻辑层
 *   4. geetest 页面收到结果后调用 uni.$emit('geetest-result', msg) + 全局回调
 *   5. 本函数的 onResult 监听到结果，resolve/reject Promise
 *   6. 设置 60 秒超时兜底
 */
function showGeetestViaWebview(captchaId) {
  return new Promise((resolve, reject) => {
    const id = `geetest_${Date.now()}_${++callbackSeq}`;
    let settled = false;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("验证超时，请重试"));
    }, 60000);

    function onSuccess(data) {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    }

    function onFailure(error) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(error || "滑块验证失败"));
    }

    function onResult(msg) {
      if (!msg || msg.type !== "geetest") return;
      if (msg.success && msg.data) {
        onSuccess(msg.data);
      } else {
        onFailure(msg.error || "滑块验证未完成");
      }
    }

    function cleanup() {
      clearTimeout(timeout);
      try {
        uni.$off("geetest-result", onResult);
      } catch (e) {
        /* ignore */
      }
      // 清理全局回调
      if (typeof globalThis !== "undefined" && globalThis.__geetestCallbacks) {
        delete globalThis.__geetestCallbacks[id];
      }
    }

    // 监听 EventBus 事件（geetest 页面会 emit）
    uni.$on("geetest-result", onResult);

    // 注册全局回调
    if (typeof globalThis !== "undefined") {
      if (!globalThis.__geetestCallbacks) globalThis.__geetestCallbacks = {};
      globalThis.__geetestCallbacks[id] = onResult;
    }

    // 打开 geetest 页面
    const url = `/pages/geetest/index?captchaId=${encodeURIComponent(captchaId)}&callbackId=${id}`;
    uni.navigateTo({
      url,
      fail(err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("无法打开验证页面：" + (err?.errMsg || "未知错误")));
      },
    });
  });
}
