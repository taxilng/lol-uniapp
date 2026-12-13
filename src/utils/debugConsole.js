/**
 * 统一调试开关（设置页「vConsole调试」radio）
 *
 * 各端行为：
 * - H5：动态加载 vConsole，右下角悬浮球里看 Log / Network
 * - MP-WEIXIN：小程序没有 DOM，改用 wx.setEnableDebug 打开微信官方调试模式，
 *   真机上会弹出微信自带的 vConsole（Log / Network 都能看）
 * - APP-PLUS：脚本运行在独立的 app-service 线程里，拿不到页面 document，
 *   页面 webview 里的 vConsole 也看不到这边的 console 和网络，
 *   所以 App 端不做 vConsole，改用内置的「接口日志」页（设置 → 接口日志）
 *
 * 「看接口」：vConsole 的 Network 面板只抓 XMLHttpRequest / fetch，
 * 而 App 和小程序的 uni.request 走原生实现，抓不到。
 * 因此这里包了一层 uni.request，把「url + 入参 + 返回值 + 耗时」同时写到：
 *   1. console（vConsole / 微信 vConsole 的 Log 面板可见）
 *   2. 内存里的环形日志（设置 → 接口日志 页面查看，三端通用）
 */

const STORAGE_KEY = "vconsole";

/** vConsole 的 CDN（unpkg 偶尔抽风，备用 jsdelivr） */
const VCONSOLE_CDN_LIST = [
  "https://unpkg.com/vconsole@3.15.1/dist/vconsole.min.js",
  "https://cdn.jsdelivr.net/npm/vconsole@3.15.1/dist/vconsole.min.js",
];

const LOG_PREFIX = "[API]";
const MAX_LOG_TEXT = 4000;
const MAX_LOGS = 100;

let vconsoleInstance = null;
let loadingPromise = null;

/* ------------------------------------------------------------------ */
/* 开关状态                                                            */
/* ------------------------------------------------------------------ */

export function isDebugEnabled() {
  try {
    return uni.getStorageSync(STORAGE_KEY) === "1";
  } catch (error) {
    return false;
  }
}

function toast(title) {
  try {
    uni.showToast({ title, icon: "none", duration: 2500 });
  } catch (error) {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* 日志内容格式化                                                       */
/* ------------------------------------------------------------------ */

const SENSITIVE_KEYS = /(password|passwd|pwd|secret|appsecret)/i;

/** 递归给敏感字段打码，避免账号密码留在日志里 */
function maskSensitive(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(v => maskSensitive(v, depth + 1));
  const out = {};
  Object.keys(value).forEach(key => {
    if (SENSITIVE_KEYS.test(key)) {
      out[key] = "***";
    } else {
      out[key] = maskSensitive(value[key], depth + 1);
    }
  });
  return out;
}

function stringify(value) {
  if (value === undefined) return "";
  if (typeof value === "string") return value.slice(0, MAX_LOG_TEXT);
  try {
    const text = JSON.stringify(maskSensitive(value));
    if (text === undefined) return String(value);
    return text.length > MAX_LOG_TEXT
      ? `${text.slice(0, MAX_LOG_TEXT)}…（已截断，共 ${text.length} 字符）`
      : text;
  } catch (error) {
    return String(value);
  }
}

/* ------------------------------------------------------------------ */
/* 请求日志（三端通用）                                                 */
/* ------------------------------------------------------------------ */

const requestLogs = [];
let logSeq = 0;

/** 内存里最多保留的请求条数（接口日志页展示上限） */
export const MAX_REQUEST_LOGS = MAX_LOGS;

export function getRequestLogs() {
  return requestLogs.slice();
}

export function clearRequestLogs() {
  requestLogs.length = 0;
  try {
    uni.$emit("debug:logs-cleared");
  } catch (error) {
    /* ignore */
  }
}

function emitLog(event, entry) {
  try {
    uni.$emit(event, entry);
  } catch (error) {
    /* ignore */
  }
}

function createLogEntry(method, url, options) {
  const entry = {
    id: ++logSeq,
    time: Date.now(),
    method,
    url,
    params: stringify(options?.data),
    header: stringify(options?.header),
    status: "",
    duration: 0,
    response: "",
    error: "",
  };
  requestLogs.unshift(entry);
  if (requestLogs.length > MAX_LOGS) requestLogs.pop();
  emitLog("debug:request", entry);

  if (isDebugEnabled()) {
    console.log(
      `${LOG_PREFIX} → ${method} ${url}`,
      `\n入参: ${entry.params}`,
      `\n请求头: ${entry.header}`
    );
  }
  return entry;
}

function finishLogEntry(entry, startedAt, result) {
  entry.duration = Date.now() - startedAt;
  if (result && Object.prototype.hasOwnProperty.call(result, "statusCode")) {
    entry.status = result.statusCode;
    entry.response = stringify(result.data);
  } else {
    entry.status = "FAIL";
    entry.error = stringify(result);
  }
  emitLog("debug:response", entry);

  if (!isDebugEnabled()) return;
  if (entry.status === "FAIL") {
    console.log(
      `${LOG_PREFIX} ✕ ${entry.method} ${entry.url} ${entry.duration}ms`,
      `\n错误: ${entry.error}`
    );
  } else {
    console.log(
      `${LOG_PREFIX} ← ${entry.method} ${entry.url} [${entry.status}] ${entry.duration}ms`,
      `\n返回: ${entry.response}`
    );
  }
}

/**
 * 给 uni.request 挂日志。幂等，可在 App onLaunch 无条件调用。
 * 注意不能无脑塞 success/fail：uni.request 只有在不传回调时才返回 Promise，
 * 随便注入回调会让项目里 `await uni.request(...)` 拿到 RequestTask 而不是结果。
 */
export function setupRequestLog() {
  if (typeof uni === "undefined" || typeof uni.request !== "function") return;
  // HMR / 重复调用保护：标记挂在 uni 上，模块重新求值也不会重复包裹
  if (uni.__wbRequestLogWrapped) return;
  uni.__wbRequestLogWrapped = true;

  const rawRequest = uni.request;
  uni.request = function requestWithLog(options = {}) {
    // 开关关闭时零开销：不格式化、不记录，直接透传
    if (!isDebugEnabled()) return rawRequest.call(uni, options);

    const method = String(options.method || "GET").toUpperCase();
    const url = String(options.url || "");
    const startedAt = Date.now();
    const entry = createLogEntry(method, url, options);

    const hasCallback =
      typeof options.success === "function" ||
      typeof options.fail === "function" ||
      typeof options.complete === "function";

    // 老式回调写法：包一层回调，仍然返回 RequestTask
    if (hasCallback) {
      return rawRequest.call(uni, {
        ...options,
        success: res => {
          finishLogEntry(entry, startedAt, res);
          if (typeof options.success === "function") options.success(res);
        },
        fail: err => {
          finishLogEntry(entry, startedAt, err);
          if (typeof options.fail === "function") options.fail(err);
        },
      });
    }

    // Promise 写法：保持返回原 Promise，只旁挂一个日志
    const task = rawRequest.call(uni, options);
    if (task && typeof task.then === "function") {
      task.then(
        res => finishLogEntry(entry, startedAt, res),
        err => finishLogEntry(entry, startedAt, err)
      );
    }
    return task;
  };
}

/* ------------------------------------------------------------------ */
/* vConsole：H5 用 DOM，App 用 evalJS 注入 webview                      */
/* ------------------------------------------------------------------ */

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("当前环境没有 document"));
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`脚本加载失败：${src}`));
    document.head.appendChild(script);
  });
}

async function loadVconsoleLib() {
  if (typeof window !== "undefined" && window.VConsole) return window.VConsole;
  let lastError = null;
  for (const src of VCONSOLE_CDN_LIST) {
    try {
      await loadScript(src);
      if (window.VConsole) return window.VConsole;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("vConsole 加载失败");
}

/** vConsole 实例会自己挂到 window.__VCONSOLE_INSTANCE，用它做跨 HMR 的单例 */
const VC_INSTANCE_KEY = "__VCONSOLE_INSTANCE";

/** Network 面板只记录 vConsole 初始化之后的 XHR/fetch，多实例会互相拆钩子，必须单例。
 *
 * 存活判断只看实例的 isInited，不看 DOM：
 * - 关闭调试时我们会 hideSwitch()，悬浮球节点会从 DOM 里被移除，
 *   但实例本身、XHR/fetch 钩子都还有效，用它把球重新显示出来即可；
 * - 反过来，DOM 里已经没有球还去 new 一个 vConsole 会初始化失败
 *   （容器 #__vconsole 还在，组件不会重新挂载），所以绝不能靠 DOM 判断。
 */
function existingVconsole() {
  // #ifdef H5
  if (typeof window === "undefined") return null;
  const instance = window[VC_INSTANCE_KEY] || vconsoleInstance;
  if (!instance) return null;
  return instance.isInited === false ? null : instance;
  // #endif
  // #ifndef H5
  return null;
  // #endif
}

/**
 * 确保 H5 的 vConsole 可用：只负责让右下角悬浮球出现，绝不主动展开面板。
 * 注意 show() 是「打开控制台面板」（会从底部弹上来），showSwitch() 才是「显示悬浮球」。
 * 之前进设置页会用 show()，导致每次进设置页面板都自动弹出来。
 */
async function showVconsoleInH5() {
  // #ifdef H5
  const existing = existingVconsole();
  if (existing) {
    vconsoleInstance = existing;
    try {
      if (typeof existing.showSwitch === "function") existing.showSwitch();
    } catch (error) {
      /* ignore */
    }
    return existing;
  }
  if (!loadingPromise) {
    loadingPromise = loadVconsoleLib()
      .then(VConsole => {
        // 显式声明插件，避免某些版本默认插件表里没有 network
        const instance = new VConsole({
          defaultPlugins: ["system", "network", "element", "storage"],
        });
        vconsoleInstance = instance;
        try {
          window[VC_INSTANCE_KEY] = instance;
        } catch (error) {
          /* ignore */
        }
        return instance;
      })
      .finally(() => {
        loadingPromise = null;
      });
  }
  return loadingPromise;
  // #endif
  // #ifndef H5
  throw new Error("当前平台不支持 H5 版 vConsole");
  // #endif
}

function hideVconsoleInH5() {
  // #ifdef H5
  const instance = existingVconsole();
  if (!instance) return;
  // 只 hide / hideSwitch，绝不 destroy：
  // destroy() 会 1) 删掉页面上所有 vConsole 节点；2) 把 window.XMLHttpRequest / fetch
  // 还原成原生实现。一旦执行过，Network 面板就再也抓不到请求（表现为“能开但一直空”）。
  try {
    // hide() 收起面板（面板开着时关掉调试，它不该还留在屏幕上）
    if (typeof instance.hide === "function") instance.hide();
    // hideSwitch() 收起右下角悬浮球，否则关掉开关后球还在
    if (typeof instance.hideSwitch === "function") instance.hideSwitch();
  } catch (error) {
    /* ignore */
  }
  // 保留实例，下次开启直接 showSwitch，XHR 钩子始终有效
  vconsoleInstance = instance;
  // #endif
}

/** App：app-service 里没有 document，注入到页面 webview 的 vConsole 也收不到这边的
 *  console 与网络请求，所以 App 端不做 vConsole，只用「接口日志」页。 */
function notifyAppDebugHint() {
  // #ifdef APP-PLUS
  toast("已开启调试，请求记录请到「接口日志」查看");
  // #endif
}

/* ------------------------------------------------------------------ */
/* 微信小程序调试模式                                                   */
/* ------------------------------------------------------------------ */

function setMiniProgramDebug(enabled) {
  // #ifdef MP-WEIXIN
  try {
    if (typeof wx !== "undefined" && typeof wx.setEnableDebug === "function") {
      wx.setEnableDebug({
        enableDebug: !!enabled,
        success: () => {
          if (enabled) {
            toast("调试已开启，未看到 vConsole 请重启小程序");
          }
        },
        fail: error => {
          // 正式版没有调试权限时会失败，给出明确提示，不弹错误
          console.log("设置小程序调试模式失败", error);
          if (enabled) {
            toast("当前版本无法开启调试，请用开发版/体验版");
          }
        },
      });
    } else if (enabled) {
      toast("基础库过低，无法开启调试模式");
    }
  } catch (error) {
    console.log("设置小程序调试模式异常", error);
  }
  // #endif
}

/* ------------------------------------------------------------------ */
/* 对外：应用开关                                                       */
/* ------------------------------------------------------------------ */

/**
 * 应用当前保存的调试开关（App onLaunch / 设置页初始化时调用）
 * @param {{ notify?: boolean }} options notify=true 时给出 toast 反馈
 */
export async function applyDebugSetting({ notify = false } = {}) {
  setupRequestLog();
  const enabled = isDebugEnabled();

  // #ifdef MP-WEIXIN
  setMiniProgramDebug(enabled);
  // #endif

  // #ifdef H5
  if (enabled) {
    try {
      await showVconsoleInH5();
      if (notify) toast("vConsole 已开启");
    } catch (error) {
      console.log("加载 vConsole 失败", error);
      if (notify) toast("vConsole 加载失败，请检查网络");
    }
  } else {
    hideVconsoleInH5();
  }
  // #endif

  // #ifdef APP-PLUS
  if (enabled && notify) notifyAppDebugHint();
  // #endif

  return enabled;
}

/** 切换调试开关：写缓存 + 立即生效 */
export async function setDebugEnabled(enabled) {
  try {
    uni.setStorageSync(STORAGE_KEY, enabled ? "1" : "0");
  } catch (error) {
    /* ignore */
  }
  return applyDebugSetting({ notify: true });
}
