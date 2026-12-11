/**
 * 极验 GeeTest v4 SDK 动态加载工具
 *
 * 官网 cha.lolcha.cn 的滑块验证使用极验 v4（captcha_id=938480eede3d31765601fae97189c171）。
 * 当服务端风控判定高风险（riskLevel=high）时，会把无感验证升级为滑块验证。
 * 此时需要动态加载极验 SDK，弹出滑块让用户手动完成，然后拿到验证参数提交给官网 verify 接口。
 *
 * 仅 H5 端可用（需要 DOM + window.initGeetest4）。
 * 小程序 / APP 端不支持极验 SDK，仍走无感验证或提示用户换网络。
 */

const GEETEST_SDK_URL = "https://static.geetest.com/v4/gt4.js";
let loadPromise = null;

/**
 * 动态加载极验 v4 SDK（只加载一次，后续复用）。
 * @returns {Promise<void>}
 */
export function loadGeetestSDK() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("极验 SDK 仅在浏览器环境可用"));
  }
  if (typeof window.initGeetest4 === "function") {
    return Promise.resolve();
  }
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(
      `script[src="${GEETEST_SDK_URL}"]`
    );
    if (existing) {
      // 已有 script 标签但 initGeetest4 可能还没就绪
      if (typeof window.initGeetest4 === "function") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error("极验 SDK 加载失败"))
      );
      return;
    }

    const script = document.createElement("script");
    script.src = GEETEST_SDK_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.initGeetest4 === "function") {
        resolve();
      } else {
        reject(new Error("极验 SDK 加载完成但 initGeetest4 未就绪"));
      }
    };
    script.onerror = () => {
      loadPromise = null; // 允许重试
      reject(new Error("极验 SDK 加载失败，请检查网络"));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

/**
 * 初始化极验验证码实例并弹出让用户完成滑块验证。
 *
 * @param {string} captchaId - 极验验证 ID
 * @returns {Promise<{lot_number:string, pass_token:string, gen_time:string, captcha_output:string}>}
 *   用户完成滑块后返回极验验证参数，用于提交给官网 /api/captcha/verify。
 */
export function showGeetestCaptcha(captchaId) {
  return new Promise((resolve, reject) => {
    loadGeetestSDK()
      .then(() => {
        // 创建临时容器
        let container = document.getElementById("_geetest-container");
        if (!container) {
          container = document.createElement("div");
          container.id = "_geetest-container";
          container.style.cssText =
            "position:fixed;z-index:99998;top:0;left:0;width:100%;height:100%;";
          document.body.appendChild(container);
        }

        window.initGeetest4(
          {
            captchaId,
            product: "bind",
            language: "zho",
            protocol: "https://",
            mask: {
              outside: false,
              bgColor: "#0000004d",
            },
          },
          (captchaObj) => {
            captchaObj.appendTo("#_geetest-container");

            captchaObj.onReady(() => {
              // ready 后弹出验证码
              captchaObj.showCaptcha();
            });

            captchaObj.onSuccess(() => {
              const result = captchaObj.getValidate();
              if (
                result &&
                result.lot_number &&
                result.pass_token &&
                result.captcha_output
              ) {
                // 清理容器
                cleanup();
                resolve(result);
              } else {
                cleanup();
                reject(new Error("极验验证完成但未返回有效参数"));
              }
            });

            captchaObj.onFail(() => {
              // 验证失败，极验自身会允许重试，不在这里 reject
            });

            captchaObj.onError((err) => {
              cleanup();
              reject(
                new Error(
                  "极验验证出错：" +
                    (err?.msg || err?.message || "未知错误")
                )
              );
            });

            captchaObj.onClose(() => {
              cleanup();
              reject(new Error("用户关闭了滑块验证"));
            });
          }
        );

        function cleanup() {
          // 延迟移除容器，等极验动画结束
          setTimeout(() => {
            const el = document.getElementById("_geetest-container");
            if (el) el.remove();
          }, 300);
        }
      })
      .catch(reject);
  });
}
