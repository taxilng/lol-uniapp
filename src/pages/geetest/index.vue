<template>
  <view class="geetest-page">
    <!-- #ifdef H5 -->
    <view class="geetest-h5-fallback">
      <text>H5 端请使用内嵌极验 SDK</text>
    </view>
    <!-- #endif -->

    <!-- #ifdef APP-PLUS -->
    <!-- renderjs：在 APP 渲染层（WebView）直接加载极验 SDK -->
    <view
      id="geetest-mount"
      class="geetest-mount"
      :change:captchaId="geetest.onCaptchaIdChange"
      :captchaId="captchaId"
    ></view>
    <!-- #endif -->

    <!-- #ifdef MP-WEIXIN -->
    <!--
      微信小程序：web-view 加载远程 HTML（极验 SDK）
      注意：web-view 的 src 域名必须在微信公众平台「业务域名」中配置
      （和 request 合法域名是不同的配置项）
    -->
    <web-view
      :src="webviewSrc"
      @message="onMessage"
    ></web-view>
    <!-- #endif -->
  </view>
</template>

<script>
// 选项式 API：renderjs 的 $ownerInstance.callMethod 只能调用 methods 中定义的方法
export default {
  data() {
    return {
      captchaId: "",
      webviewSrc: "",
      resultCallback: null,
    };
  },
  onLoad(options) {
    this.captchaId = options?.captchaId || "938480eede3d31765601fae97189c171";

    const callbackId = options?.callbackId;
    if (callbackId) {
      const callbacks = (typeof globalThis !== "undefined" && globalThis.__geetestCallbacks) || {};
      this.resultCallback = callbacks[callbackId] || null;
    }

    // #ifdef MP-WEIXIN
    const remoteBase = this.getGeetestRemoteBase();
    this.webviewSrc = `${remoteBase}/geetest/index.html?captchaId=${encodeURIComponent(this.captchaId)}`;
    // #endif
  },
  methods: {
    // APP 端：renderjs 通过 $ownerInstance.callMethod('onGeetestResult', msg) 调用此方法
    onGeetestResult(msg) {
      this.deliverResult(msg);
    },

    // #ifdef MP-WEIXIN
    // 微信小程序 web-view 的 @message 事件
    // 注意：只在后退/组件销毁/分享时触发，不是实时的
    // HTML 页面会在验证完成后先 postMessage 再 navigateBack 触发此事件
    onMessage(e) {
      const dataList = e?.detail?.data;
      if (Array.isArray(dataList) && dataList.length > 0) {
        const msg = dataList[dataList.length - 1];
        if (msg?.type === "geetest") {
          this.deliverResult(msg);
        }
      }
    },
    // #endif

    deliverResult(msg) {
      if (this.resultCallback) {
        try {
          this.resultCallback(msg);
        } catch (e) {
          console.error("[geetest] callback error:", e);
        }
      }
      // 同时通过 EventBus 通知（兜底）
      try {
        uni.$emit("geetest-result", msg);
      } catch (e) {
        /* ignore */
      }
      // 验证完成后自动后退回调用页面
      setTimeout(() => {
        try {
          uni.navigateBack();
        } catch (e) {
          /* ignore */
        }
      }, 500);
    },

    getGeetestRemoteBase() {
      try {
        const saved = uni.getStorageSync("geetestRemoteBase");
        if (saved) return String(saved).replace(/\/+$/, "");
      } catch (e) {
        /* ignore */
      }
      return "https://37lgeq9cbqw7zfjc0n4.traesite.cn";
    },
  },
};
</script>

<!-- renderjs 脚本（仅在 APP-PLUS 编译，运行在渲染层 WebView） -->
<!-- #ifdef APP-PLUS -->
<script module="geetest" lang="renderjs">
export default {
  data() {
    return {
      captchaObj: null,
      settled: false,
      sdkLoaded: false,
    };
  },
  methods: {
    // 逻辑层 captchaId 变化时触发（change:captchaId 绑定）
    onCaptchaIdChange(captchaId) {
      if (!captchaId) return;
      this.settled = false;
      this.loadSDK()
        .then(() => {
          this.initCaptcha(captchaId);
        })
        .catch((err) => {
          this.emitResult({
            type: "geetest",
            success: false,
            error: "极验 SDK 加载失败：" + (err?.message || "网络错误"),
          });
        });
    },

    loadSDK() {
      if (this.sdkLoaded && typeof window.initGeetest4 === "function") {
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        if (typeof window.initGeetest4 === "function") {
          this.sdkLoaded = true;
          resolve();
          return;
        }
        var existing = document.querySelector(
          'script[src="https://static.geetest.com/v4/gt4.js"]'
        );
        if (existing) {
          if (typeof window.initGeetest4 === "function") {
            this.sdkLoaded = true;
            resolve();
          } else {
            existing.addEventListener("load", () => {
              this.sdkLoaded = true;
              resolve();
            });
            existing.addEventListener("error", () =>
              reject(new Error("SDK 加载失败"))
            );
          }
          return;
        }
        var script = document.createElement("script");
        script.src = "https://static.geetest.com/v4/gt4.js";
        script.async = true;
        script.onload = () => {
          if (typeof window.initGeetest4 === "function") {
            this.sdkLoaded = true;
            resolve();
          } else {
            reject(new Error("SDK 加载完成但 initGeetest4 未就绪"));
          }
        };
        script.onerror = () => reject(new Error("SDK 网络加载失败"));
        document.head.appendChild(script);
      });
    },

    initCaptcha(captchaId) {
      // 清理旧容器
      var mount = document.getElementById("geetest-mount");
      if (mount) mount.innerHTML = "";

      window.initGeetest4(
        {
          captchaId: captchaId,
          product: "bind",
          language: "zho",
          protocol: "https://",
          mask: { outside: false, bgColor: "#0000004d" },
        },
        (obj) => {
          this.captchaObj = obj;
          obj.appendTo("#geetest-mount");

          obj.onReady(() => {
            obj.showCaptcha();
          });

          obj.onSuccess(() => {
            var result = obj.getValidate();
            if (
              result &&
              result.lot_number &&
              result.pass_token &&
              result.captcha_output
            ) {
              this.emitResult({
                type: "geetest",
                success: true,
                data: {
                  lot_number: result.lot_number,
                  pass_token: result.pass_token,
                  gen_time: result.gen_time,
                  captcha_output: result.captcha_output,
                },
              });
            } else {
              this.emitResult({
                type: "geetest",
                success: false,
                error: "验证完成但未返回有效参数",
              });
            }
          });

          obj.onFail(() => {
            // 极验自身会允许重试，不在这里发结果
          });

          obj.onError((err) => {
            this.emitResult({
              type: "geetest",
              success: false,
              error: "验证出错：" + (err?.msg || err?.message || "未知错误"),
            });
          });

          obj.onClose(() => {
            this.emitResult({
              type: "geetest",
              success: false,
              error: "用户关闭了滑块验证",
            });
          });
        }
      );
    },

    // renderjs → 逻辑层：通过 $ownerInstance.callMethod 调用逻辑层的 onGeetestResult
    emitResult(msg) {
      if (this.settled) return;
      this.settled = true;
      if (this.$ownerInstance && this.$ownerInstance.callMethod) {
        this.$ownerInstance.callMethod("onGeetestResult", msg);
      }
    },
  },
};
</script>
<!-- #endif -->

<style scoped>
.geetest-page {
  width: 100%;
  height: 100vh;
  background: #0000004d;
}
.geetest-h5-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  color: #999;
  font-size: 14px;
}
/* APP 端 renderjs 挂载点 */
.geetest-mount {
  width: 100%;
  height: 100%;
}
</style>
