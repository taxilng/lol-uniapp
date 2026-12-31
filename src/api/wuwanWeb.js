/**
 * 吾玩战绩网页端（cha.lolcha.cn）接口适配 —— H5 / APP / 小程序
 *
 * 底层走官方 Web 混合加密协议（hybrid-v2）。浏览器直连时无法伪造
 * Origin/Referer，开发环境改走 Vite 同源代理；服务端仍会按代理出口 IP 评分。
 *
 * 小程序没有 WebCrypto，自动降级到 pureJsCrypto 的纯 JS 实现；
 * 且微信禁止自定义 Referer/Origin，这两个头在小程序端会被剔除。
 *
 * 账号池参考 czj：账号密码在设置页手动添加，持久化到本地。
 */

import {
  base64ToBytes,
  buildEnvelope,
  collectFingerprint,
  computeFingerprint,
  createSession,
  decryptEnvelope,
  encryptWithSessionKey,
  responseHeaders,
  solvePow,
} from "@/utils/webHybridCrypto";
import { bytesToUtf8 } from "@/utils/pureJsCrypto";
import {
  getInteractionEvidence,
  getInteractionSignals,
  initInteractionTracker,
} from "@/utils/wuwanInteraction";
import { showGeetestSlider } from "@/utils/geetestCross";
import { areaMap } from "@/utils/area";
import {
  buildWuwanMatchStatistics,
  normalizeWuwanMatch,
} from "@/utils/wuwanMatch";
import { tftFillUnitIconName } from "@/utils/tftIconUrl";
import { tftTraitCnName } from "@/utils/tftCnNames";
import { fixTftModeName } from "@/utils/tftModeName";

/**
 * H5 走同源 /wuwan-api 反向代理（开发为 Vite 代理，生产为站点运行时代理），
 * 由代理补上官方 Origin/Referer，避免浏览器跨域拦截。
 *
 * 微信小程序同样必须走反向代理：wx.request 不允许自定义 Origin/Referer
 * （微信会直接丢弃），直连 cha.lolcha.cn 必定被服务端判成
 * 「请通过正常渠道访问 / 非法客户端」，所以小程序只能请求代理域名。
 * 默认值可用 .env.wx 的 VITE_WUWAN_BASE 覆盖，也可在设置页临时改（存本地）。
 *
 * APP 端没有浏览器跨域限制，直连官网原网址，请求头自带官方 Origin/Referer。
 */
// #ifdef H5
const WUWAN_BASE_DEFAULT = "/wuwan-api";
// #endif
// #ifdef MP-WEIXIN
const WUWAN_BASE_DEFAULT = String(
  (import.meta.env && import.meta.env.VITE_WUWAN_BASE) ||
    "https://37lgeq9cbqw7zfjc0n4.traesite.cn/wuwan-api"
).replace(/\/+$/, "");
// #endif
// #ifndef H5
// #ifndef MP-WEIXIN
const WUWAN_BASE_DEFAULT = "https://cha.lolcha.cn";
// #endif
// #endif

const WUWAN_BASE_KEY = "wuwanWebBaseUrl";

/**
 * 当前使用的吾玩接口基址。
 * H5 固定同源代理；APP / 小程序可被本地存储覆盖（设置页可改，用于换代理域名）。
 */
export function getWuwanWebBaseUrl() {
  try {
    const saved = String(uni.getStorageSync(WUWAN_BASE_KEY) || "").trim();
    if (saved) return saved.replace(/\/+$/, "");
  } catch (error) {
    /* ignore */
  }
  return WUWAN_BASE_DEFAULT;
}

export function setWuwanWebBaseUrl(url) {
  const value = String(url || "").trim().replace(/\/+$/, "");
  try {
    if (!value || value === WUWAN_BASE_DEFAULT) uni.removeStorageSync(WUWAN_BASE_KEY);
    else uni.setStorageSync(WUWAN_BASE_KEY, value);
  } catch (error) {
    /* ignore */
  }
  resetSession();
  return getWuwanWebBaseUrl();
}

function wuwanBase() {
  return getWuwanWebBaseUrl();
}
const POOL_KEY = "wuwanWebAccountPool";
const INDEX_KEY = "wuwanWebAccountIndex";
// 代码里不再内置任何账号：账号池完全由用户在设置页自行添加，仅存本地，不随代码分发
const LOGIN_PATH = "/api/login";
const CAPTCHA_CHALLENGE = "/api/captcha/challenge";
const CAPTCHA_VERIFY = "/api/captcha/verify";
/** 极验 v4 captcha_id（从官网前端抓取，所有客户端共用） */
const GEETEST_CAPTCHA_ID = "938480eede3d31765601fae97189c171";

/* ------------------------------------------------------------------ */
/* 账号池                                                              */
/* ------------------------------------------------------------------ */

function readPool() {
  try {
    const raw = uni.getStorageSync(POOL_KEY);
    // 本地还没有账号池：留空，等用户自己添加（不再回填内置账号）
    if (raw === "" || raw === null || raw === undefined) return [];
    const list = typeof raw === "string" && raw ? JSON.parse(raw) : raw;
    if (!Array.isArray(list) || !list.length) return [];
    const map = new Map();
    list.forEach((item) => {
      const account = String(typeof item === "string" ? item : item?.account ?? "").trim();
      if (!account) return;
      map.set(account, { account, password: String(item?.password ?? "") });
    });
    return [...map.values()];
  } catch (error) {
    console.log("读取吾玩战绩账号池失败", error);
    return [];
  }
}

export function getWuwanWebAccountPool() {
  return readPool().map((item) => item.account);
}

export function setWuwanWebAccountPool(list) {
  const previous = getWuwanWebCurrentAccount();
  const entries = [];
  const seen = new Set();
  (list || []).forEach((item) => {
    const account = String(typeof item === "string" ? item : item?.account ?? "").trim();
    if (!account || seen.has(account)) return;
    seen.add(account);
    entries.push({ account, password: String(item?.password ?? "") });
  });
  uni.setStorageSync(POOL_KEY, JSON.stringify(entries));
  const idx = entries.findIndex((item) => item.account === previous);
  uni.setStorageSync(INDEX_KEY, idx >= 0 ? idx : 0);
  resetSession();
  return entries.map((item) => item.account);
}

export function getWuwanWebCurrentAccount() {
  const pool = getWuwanWebAccountPool();
  const idx = Number(uni.getStorageSync(INDEX_KEY));
  return pool[idx] || pool[0];
}

export function setWuwanWebCurrentAccount(account) {
  const idx = getWuwanWebAccountPool().indexOf(account);
  if (idx < 0) return false;
  uni.setStorageSync(INDEX_KEY, idx);
  resetSession();
  return true;
}

export function addWuwanWebAccount(account, password) {
  const name = String(account || "").trim();
  const pwd = String(password || "");
  if (!name) throw new Error("请输入账号");
  if (!pwd) throw new Error("请输入密码");
  const entries = readPool();
  const idx = entries.findIndex((item) => item.account === name);
  if (idx >= 0) entries[idx] = { account: name, password: pwd };
  else entries.push({ account: name, password: pwd });
  setWuwanWebAccountPool(entries);
  return true;
}

export function removeWuwanWebAccount(account) {
  const entries = readPool().filter((item) => item.account !== account);
  setWuwanWebAccountPool(entries);
}

/* ------------------------------------------------------------------ */
/* 请求（hybrid 协议）                                                 */
/* ------------------------------------------------------------------ */

let sessionPromise = null;
let loggedAccount = "";
let authToken = "";
let deviceFingerprint = "";
/**
 * 账号级登录失败（被封禁/禁用/密码错误）缓存。
 * 批量查询时每个召唤师都会先走 ensureLogin，账号被封的话会重复登录 N 次，
 * 既拖时间（一次批量能拖到 20s+）又白白触发风控；这里记下来后同一账号直接快速失败，
 * 让页面能立刻提示「账号已被封禁」。
 */
let accountBlockedName = "";
let accountBlockedError = null;
/** 握手失败后的冷却窗口：官网风控会按 IP 计数，狂点重试只会让封禁更久 */
let handshakeBlockedUntil = 0;
let handshakeError = null;
const HANDSHAKE_COOLDOWN = 20000;
const CAPTCHA_CLIENT_KEY = "wuwanWebCaptchaClient";
const AUTH_TOKEN_KEY = "wuwanWebAuthToken";

function resetSession() {
  sessionPromise = null;
  loggedAccount = "";
  authToken = "";
  handshakeBlockedUntil = 0;
  handshakeError = null;
  // 换账号 / 换地址 / 401 重登都会走这里：账号级失败缓存一并作废
  accountBlockedName = "";
  accountBlockedError = null;
  try {
    uni.removeStorageSync(AUTH_TOKEN_KEY);
  } catch (error) {
    /* ignore */
  }
}

function readToken() {
  if (authToken) return authToken;
  try {
    const saved = uni.getStorageSync(AUTH_TOKEN_KEY);
    if (saved) authToken = String(saved);
  } catch (error) {
    /* ignore */
  }
  return authToken;
}

function saveToken(token) {
  authToken = String(token || "");
  try {
    if (authToken) uni.setStorageSync(AUTH_TOKEN_KEY, authToken);
    else uni.removeStorageSync(AUTH_TOKEN_KEY);
  } catch (error) {
    /* ignore */
  }
}

export function hasWuwanWebAuthToken() {
  return Boolean(readToken());
}

/** 验证码客户端标识：官网用 32 位十六进制，challenge / verify 都需携带 */
function getCaptchaClientId() {
  try {
    const cached = uni.getStorageSync(CAPTCHA_CLIENT_KEY);
    if (cached && String(cached).length >= 16) return String(cached);
  } catch (error) {
    /* ignore */
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  const id = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  try {
    uni.setStorageSync(CAPTCHA_CLIENT_KEY, id);
  } catch (error) {
    /* ignore */
  }
  return id;
}

function getFingerprint() {
  if (!deviceFingerprint) deviceFingerprint = computeFingerprint();
  return deviceFingerprint;
}

/**
 * 小程序端不允许自定义 Referer / Origin（微信会丢弃或直接报请求头非法），
 * 这两项在小程序构建时剔除；H5（走代理）和 APP 保持原样。
 */
function officialHeaders(headers) {
  // #ifdef MP-WEIXIN
  const { origin, referer, ...rest } = headers;
  return rest;
  // #endif
  // #ifndef MP-WEIXIN
  return headers;
  // #endif
}

const HANDSHAKE_TIMEOUT = 15000;

function parseJsonBody(raw) {
  if (raw == null) return null;
  if (typeof raw === "object") return raw;
  const text = String(raw).trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    return null; // 网关错误页 / 纯文本，交给调用方兜底
  }
}

/** 服务端来源校验失败时的两种文案（明文 403 / 解密后的业务体） */
function isOriginDeniedPayload(payload) {
  if (!payload) return false;
  const text = `${payload.error || ""}${payload.message || ""}${payload.code || ""}`;
  return /正常渠道|非法客户端/.test(text);
}

/**
 * 网络层失败（uni.request 直接 reject）的统一提示。
 *
 * 真机上最常见的原因是「域名不在 request 合法域名」：
 * 开发者工具里勾了「不校验合法域名」所以模拟器能通，体验版/正式版真机一律拦截，
 * errMsg 形如 `request:fail url not in domain list`。
 * 以前这里写死 cha.lolcha.cn，导致真机报错指向错误的地址，所以改成按实际地址提示。
 */
function createNetworkError(error, url) {
  const raw = error?.errMsg || error?.message || String(error);
  const base = wuwanBase();
  let hint;
  if (/domain list|not in domain|合法域名/i.test(raw)) {
    hint =
      `该域名不在小程序「request 合法域名」里，真机（体验版/正式版）会被微信直接拦截。` +
      "请到 微信公众平台 → 开发管理 → 服务器域名 → request 合法域名 添加该域名" +
      "（开发者工具里的「不校验合法域名」只对模拟器生效，真机不看这个开关）。";
  } else if (/timeout/i.test(raw)) {
    hint = "请求超时，网络较慢或代理无响应，可切换网络后重试。";
  } else if (/ssl|certificate|handshake|ERR_/i.test(raw)) {
    hint = "TLS/证书握手失败，该域名在手机网络下不可用或证书异常，请检查代理域名。";
  } else {
    hint = "网络被拦截或网关无响应。若手机流量能打开官网，说明当前网络的 IP 被官网风控临时屏蔽，可切换热点或稍后重试。";
  }
  const networkError = new Error(`无法连接吾玩战绩接口（${base}）：${hint}`);
  networkError.code = "WUWAN_NETWORK";
  networkError.requestUrl = url;
  networkError.detail = raw;
  return networkError;
}

function createOriginDeniedError(detail = "") {
  let hint =
    "吾玩战绩拒绝了当前请求来源（请通过正常渠道访问）。H5 请通过 /wuwan-api 同源代理访问；APP 需保证请求头带有官方 Origin/Referer。";
  // #ifdef MP-WEIXIN
  hint =
    "吾玩战绩拒绝了当前请求来源：微信小程序无法自定义 Origin/Referer，必须走 /wuwan-api 反向代理。" +
    `当前代理地址：${wuwanBase()}。请确认该域名已部署 /wuwan-api 转发（由代理补上官方 Origin/Referer），` +
    "并在微信公众平台「开发管理 → 服务器域名 → request 合法域名」里加入该域名。";
  // #endif
  const error = new Error(detail ? `${hint}（服务端返回：${detail}）` : hint);
  error.code = "WUWAN_ORIGIN_DENIED";
  error.httpStatus = 403;
  return error;
}

/**
 * 防封间隔（地址6 · 吾玩战绩）
 *
 * 吾玩和地址5 一样对请求频率极敏感：短时间连发会先升级成滑块，再严重点直接封号。
 * 这里在底层请求做统一的「串行 + 最小间隔」节流：
 * 所有请求（握手/登录/资料/段位/资产/每页战绩）排进同一个队列，
 * 相邻两次请求的发送时间至少间隔 2 秒。
 * 因此单查翻页（40 条 = 多页）和批量查询（多个账号/召唤师）都天然满足间隔要求，
 * 不需要在业务层各自 sleep。
 */
export const WUWAN_REQUEST_INTERVAL_MS = 2000;
let wuwanNextRequestAt = 0;
let wuwanRequestChain = Promise.resolve();

function wuwanSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 排队取号：等到自己的发送时刻，并预占「下一次允许发送的时间」
function acquireRequestSlot() {
  const slot = wuwanRequestChain.then(async () => {
    const wait = wuwanNextRequestAt - Date.now();
    if (wait > 0) await wuwanSleep(wait);
    wuwanNextRequestAt = Date.now() + WUWAN_REQUEST_INTERVAL_MS;
  });
  // 队列本身不能被单次失败打断
  wuwanRequestChain = slot.catch(() => {});
  return slot;
}

/** 批量查询时给界面用的预估：已完成请求数 × 间隔 */
export function getWuwanRequestIntervalMs() {
  return WUWAN_REQUEST_INTERVAL_MS;
}

/**
 * 批量查询（地址6）按「玩家」节流。
 *
 * 每个玩家只需要 preview（解析）+ matches（战绩）两个接口：
 * 这两个请求连续发出、不各自等 2 秒；该玩家全部完成后至少间隔 2 秒，
 * 才放行下一个玩家的两个请求。10 个玩家整体约 20 秒完成，同时仍满足官网防封间隔。
 */
let wuwanNextTaskAt = 0;
let wuwanTaskChain = Promise.resolve();
let wuwanTaskActive = false;

export function runWuwanPlayerTask(task) {
  const slot = wuwanTaskChain.then(async () => {
    const wait = wuwanNextTaskAt - Date.now();
    if (wait > 0) await wuwanSleep(wait);
    // 与上一条非批量请求也保持 2 秒间隔，避免批量紧跟在单查后面
    await acquireRequestSlot();
    wuwanTaskActive = true;
    try {
      return await task();
    } finally {
      wuwanTaskActive = false;
      wuwanNextTaskAt = Date.now() + WUWAN_REQUEST_INTERVAL_MS;
    }
  });
  // 队列本身不能被单个玩家失败打断
  wuwanTaskChain = slot.then(
    () => {},
    () => {}
  );
  return slot;
}

/**
 * 明文握手。
 *
 * 注意两个坑（都已实测）：
 *  1. body 必须交给 uni 传「对象」。若自己 JSON.stringify 成字符串再传，
 *     uni 会再序列化一次，服务端收到的是字符串字面量 → 400「请求数据格式错误」。
 *  2. Content-Type 必须是 application/json。服务端只要没按 JSON 解析就统一回
 *     `WEB_HYBRID_INVALID / Missing client_public_key`（form、text/plain、
 *     octet-stream、空对象都会报这条），所以不要再做换 Content-Type 的重试。
 */
async function sendHandshake(payload) {
  const url = `${wuwanBase()}/api/crypto/handshake`;
  let res;
  try {
    // 防封：握手也算一次请求，和后续接口共用同一个 2 秒间隔队列；
    // 批量查询已按「玩家」排队时，玩家内部的请求不再单独等待
    if (!wuwanTaskActive) await acquireRequestSlot();
    res = await uni.request({
      url,
      method: "POST",
      data: payload,
      header: officialHeaders({ "content-type": "application/json" }),
      timeout: HANDSHAKE_TIMEOUT,
    });
  } catch (error) {
    throw createNetworkError(error, url);
  }

  const status = Number(res?.statusCode) || 0;
  const data = parseJsonBody(res?.data);
  if (data && (data.session_id || data.success)) return data;

  if (status >= 500) {
    const error = new Error(
      `吾玩战绩服务器拒绝响应（HTTP ${status}）：官网可能对当前网络做了临时风控，建议换网络（如手机热点）或稍后重试`
    );
    error.httpStatus = status;
    throw error;
  }

  const plain = typeof res?.data === "string" ? res.data.trim() : "";
  const detail = data?.message || plain.slice(0, 120) || "响应体为空";
  const error = new Error(`吾玩战绩握手失败（HTTP ${status || "无响应"}）：${detail}`);
  error.code = data?.code;
  error.httpStatus = status;
  throw error;
}

/**
 * 复用会话。失败时必须把缓存的 promise 清掉：
 * 否则一次失败后所有后续请求都会复用同一个已 reject 的 promise，
 * 表现为「点登录毫无反应、Network 里也没有新请求」。
 * 同时在失败后加冷却窗口，避免连续重试被官网风控记成高频访问、越封越久。
 */
function getSession() {
  if (!sessionPromise) {
    if (handshakeBlockedUntil > Date.now() && handshakeError) throw handshakeError;
    const fingerprint = getFingerprint();
    sessionPromise = createSession(sendHandshake, fingerprint).catch((error) => {
      sessionPromise = null;
      handshakeError = error;
      handshakeBlockedUntil = Date.now() + HANDSHAKE_COOLDOWN;
      throw error;
    });
  }
  return sessionPromise;
}

async function rawRequest(method, path, body = null, { auth = false, headers: extra = null } = {}) {
  if (typeof document !== "undefined") initInteractionTracker();
  const session = await getSession();
  const envelope = await buildEnvelope(session, { method, path, data: body });
  const ts = Math.floor(Date.now() / 1000);
  const headers = officialHeaders({
    ...responseHeaders(ts, getFingerprint()),
    ...(extra || {}),
    ...(auth && readToken() ? { authorization: `Bearer ${readToken()}` } : {}),
    "x-web-hybrid-envelope": envelope.envelope,
    "content-type": "application/json",
  });
  // POST 请求需把信封 JSON 同时作为 HTTP body（GET 只放 header）
  let requestBody = null;
  if (method === "POST") {
    try {
      requestBody = JSON.parse(bytesToUtf8(base64ToBytes(envelope.envelope)));
    } catch (error) {
      requestBody = null;
    }
  }
  const requestUrl = `${wuwanBase()}${path}`;
  let res;
  try {
    // 防封：所有业务请求（登录/验证码/资料/段位/资产/每页战绩）都在这里统一排队，
    // 相邻两次请求至少间隔 2 秒；批量查询已按「玩家」排队时（runWuwanPlayerTask），
    // 单个玩家内部的 preview + matches 连续发出，不再各自等 2 秒。
    if (!wuwanTaskActive) await acquireRequestSlot();
    res = await uni.request({
      url: requestUrl,
      method,
      data: requestBody,
      header: headers,
      timeout: 20000,
    });
  } catch (error) {
    throw createNetworkError(error, requestUrl);
  }
  const httpStatus = Number(res?.statusCode) || 0;
  const plainPayload = parseJsonBody(res?.data);
  if (httpStatus === 403 && isOriginDeniedPayload(plainPayload)) {
    throw createOriginDeniedError();
  }
  if (!res?.data) {
    if (httpStatus >= 500) {
      throw new Error(`吾玩战绩接口异常（HTTP ${httpStatus}），服务端响应体为空`);
    }
    throw new Error(`吾玩战绩接口无响应（HTTP ${httpStatus || "无"}），请稍后再试`);
  }

  let result;
  try {
    result = await decryptEnvelope(session, res?.data, { method, path });
  } catch (error) {
    console.log("吾玩战绩响应解密失败", error);
    if (httpStatus >= 500) {
      const serverError = new Error(
        `吾玩战绩接口异常（HTTP ${httpStatus}），且服务端错误响应无法解密`
      );
      serverError.httpStatus = httpStatus;
      throw serverError;
    }
    throw new Error("吾玩战绩响应解密失败");
  }
  const payload = result?.data ?? result;
  // 来源被拒会以 403 + 加密业务体返回（error: 请通过正常渠道访问 / 非法客户端）
  if (httpStatus === 403 && isOriginDeniedPayload(payload)) {
    throw createOriginDeniedError(payload?.error || payload?.message || "");
  }
  // 其他 403 业务拒绝（如「请前往个人中心签到领取赞助时长」的额度墙），
  // 直接抛出服务端原文，避免被静默吞掉显示成空数据/查询失败。
  // 注意：登录第一步固定返回 403 + CAPTCHA_REQUIRED，必须放行给
  // wuwanWebLogin 走验证码流程，不能在这里抛。
  if (
    httpStatus === 403 &&
    (payload?.error || payload?.message) &&
    payload?.code !== "CAPTCHA_REQUIRED"
  ) {
    const forbidden = new Error(payload.error || payload.message);
    forbidden.code = "WUWAN_FORBIDDEN";
    forbidden.httpStatus = 403;
    throw forbidden;
  }
  if (httpStatus >= 500) {
    const detail =
      payload?.message ||
      payload?.error ||
      payload?.code ||
      `服务端返回 HTTP ${httpStatus}`;
    const serverError = new Error(`吾玩战绩接口异常（HTTP ${httpStatus}）：${detail}`);
    serverError.httpStatus = httpStatus;
    serverError.code = payload?.code;
    serverError.responseData = payload;
    throw serverError;
  }
  if (result?.status === 401 || payload?.code === "UNAUTHORIZED") {
    resetSession();
  }
  return { status: result?.status, data: payload };
}

/**
 * 通过被动验证（nocaptcha）。
 *
 * 官网登录必定先被要求完成一次安全验证：
 *   1. challenge 上报浏览器指纹 + 交互证据，低风险直接返回 kind=nocaptcha
 *   2. 用 challenge.sessionKey 加密行为轨迹与 PoW，提交 verify（stage=passive）
 *   3. verify 返回 ticket，登录时通过 x-captcha-ticket 头带上
 * challenge / verify 都需要 x-captcha-client 头，否则服务端报「缺少有效的验证凭据」。
 */
async function passPassiveCaptcha(scene = "login", { auth = false } = {}) {
  if (typeof document !== "undefined") initInteractionTracker();
  const clientId = getCaptchaClientId();
  const clientHeader = { "x-captcha-client": clientId };
  const reqOpts = { headers: clientHeader, auth };

  const challenge = await rawRequest(
    "POST",
    CAPTCHA_CHALLENGE,
    {
      scene,
      fingerprint: collectFingerprint(),
      evidence: getInteractionEvidence(),
    },
    reqOpts
  );
  const info = challenge?.data?.data || challenge?.data;
  if (!info?.challengeId) {
    throw new Error(challenge?.data?.message || "验证码初始化失败");
  }

  // 服务端风控判定高风险时返回 kind=slider，需要弹出极验滑块让用户手动完成。
  console.log("[wuwan] challenge info:", JSON.stringify(info)?.slice(0, 800));
  if (info.kind && info.kind !== "nocaptcha") {
    return passSliderCaptcha(scene, info, clientHeader, { auth });
  }

  const pow = info.payload?.pow || {};
  const difficulty = Number(pow.difficulty) || 2;
  const counter = await solvePow(info.challengeId, pow.nonce || "", difficulty);
  const encrypted = await encryptWithSessionKey(info.sessionKey, {
    signals: getInteractionSignals(),
    pow: { counter, difficulty },
    scene,
    challengeId: info.challengeId,
    stage: "passive",
  });

  const verified = await rawRequest(
    "POST",
    CAPTCHA_VERIFY,
    {
      scene,
      challengeId: info.challengeId,
      stage: "passive",
      encrypted,
    },
    reqOpts
  );
  const verdict = verified?.data?.data || verified?.data;
  if (!verdict?.passed || !verdict?.ticket) {
    throw new Error(verified?.data?.message || "安全验证未通过");
  }
  return verdict;
}

/**
 * 极验滑块验证（高风险时服务端把无感验证升级为极验滑块）。
 *
 * 官网抓包确认的流程：
 *   1. challenge 返回 kind="geetest" + captchaId + challengeId（无 sessionKey）
 *   2. 用 captchaId 初始化极验 v4 SDK，弹出滑块让用户手动完成
 *   3. 极验返回 { lot_number, pass_token, gen_time, captcha_output }
 *   4. 极验参数直接和 scene、challengeId 平级放在 verify 请求体里（不嵌套、不二次加密、无 stage 字段）
 *   5. verify 返回 { passed, ticket, score }
 *   6. 登录时通过 x-captcha-ticket 头带上 ticket
 *
 * 三端支持：H5 直调 DOM SDK；APP 通过 renderjs 加载 SDK；
 * 微信小程序（个人类型）不支持 web-view 和极验插件，遇到滑块时直接报错提示用户换网络。
 */
async function passSliderCaptcha(scene, challengeInfo, clientHeader, { auth = false } = {}) {
  // 弹出极验滑块，等用户手动完成（三端统一调用）
  let geetestResult;
  try {
    geetestResult = await showGeetestSlider(challengeInfo.captchaId || GEETEST_CAPTCHA_ID);
  } catch (error) {
    const wrapped = new Error(error?.message || "滑块验证失败");
    wrapped.code = "CAPTCHA_SLIDER";
    wrapped.riskLevel = challengeInfo.riskLevel || "high";
    wrapped.userCancelled = /关闭|cancel|超时|timeout|小程序暂不支持/i.test(error?.message || "");
    throw wrapped;
  }

  // 官网抓包确认的 verify 请求体格式：
  // 极验参数直接和 scene、challengeId 平级放在 data 顶层，不嵌套、不二次加密、无 stage 字段。
  // buildEnvelope 会把整个 body 通过 hybrid-v2 envelope 加密发给服务端。
  const verifyBody = {
    scene,
    challengeId: challengeInfo.challengeId,
    lot_number: geetestResult.lot_number,
    captcha_output: geetestResult.captcha_output,
    pass_token: geetestResult.pass_token,
    gen_time: geetestResult.gen_time,
  };

  console.log("[wuwan] slider verify request body:", JSON.stringify(verifyBody));
  let verified;
  try {
    verified = await rawRequest(
      "POST",
      CAPTCHA_VERIFY,
      verifyBody,
      { headers: clientHeader, auth }
    );
  } catch (reqError) {
    console.log("[wuwan] slider verify rawRequest threw:", reqError?.message, reqError?.code, reqError?.httpStatus, JSON.stringify(reqError?.responseData || {}));
    throw reqError;
  }
  const verdict = verified?.data?.data || verified?.data;
  console.log("[wuwan] slider verify response:", JSON.stringify(verified)?.slice(0, 800));
  console.log("[wuwan] slider verify verdict:", JSON.stringify(verdict)?.slice(0, 500));
  if (!verdict?.passed || !verdict?.ticket) {
    throw new Error(verdict?.message || verified?.data?.message || "滑块验证未通过");
  }
  return verdict;
}

function buildLoginBody(username, password) {
  return { username, email: "", code: "", password, confirmPassword: "" };
}

function getLoginResponseCode(data) {
  return String(data?.code || data?.error || "");
}

/** 账号状态类失败：再重试只会更慢、还会加重风控，直接快速失败 */
const ACCOUNT_STATE_FAIL_RE = /封禁|被封|封号|封停|禁用|冻结|停用|账号异常|账号不存在/i;

/** 账号密码登录。返回 { success, needCaptcha } */
export async function wuwanWebLogin({ account, password } = {}) {
  const name = String(account || getWuwanWebCurrentAccount() || "").trim();
  const pwd = String(password ?? readPool().find((i) => i.account === name)?.password ?? "");
  if (!name || !pwd) throw new Error("请先添加账号和密码");
  // 同一账号刚被判封禁/禁用：不再重复登录，直接把原因抛给页面
  if (accountBlockedName && accountBlockedName === name && accountBlockedError) {
    throw accountBlockedError;
  }

  const body = buildLoginBody(name, pwd);
  let { status, data } = await rawRequest("POST", LOGIN_PATH, body);

  if (getLoginResponseCode(data) === "CAPTCHA_REQUIRED") {
    // 官网的做法：被要求验证后重新握手开一个干净会话，
    // 否则失败登录的风控标记会带到验证码环节，导致直接升级为滑块。
    resetSession();
    let ticket = "";
    try {
      const verdict = await passPassiveCaptcha("login");
      ticket = verdict.ticket;
    } catch (error) {
      if (error?.code === "CAPTCHA_SLIDER") {
        // H5 端：用户主动取消滑块 → 提示已取消，可重试
        if (error.userCancelled) {
          return {
            success: false,
            needCaptcha: true,
            userCancelled: true,
            message: "滑块验证已取消，请重新点击测试登录",
          };
        }
        // APP / 小程序端不支持极验 SDK，或滑块加载失败
        // 风险等级由官网按「出口网络」判定：本地宽带直连一般 low，
        // 走代理/VPN、机房或共享 NAT 出口基本都会被判 high 并升级滑块。
        return {
          success: false,
          needCaptcha: true,
          riskLevel: error.riskLevel || "high",
          message: error.message,
        };
      }
      throw error;
    }
    ({ status, data } = await rawRequest("POST", LOGIN_PATH, body, {
      headers: { "x-captcha-ticket": ticket },
    }));
  }

  if (getLoginResponseCode(data) === "CAPTCHA_REQUIRED") {
    return { success: false, needCaptcha: true, message: "安全验证未通过" };
  }
  if (!data?.success) {
    const reason = data?.message || data?.code || "服务端未返回原因";
    const error = new Error(`登录失败：${reason}`);
    error.code = data?.code;
    error.serverCode = data?.code;
    // 账号被封禁 / 禁用 / 不存在：标成账号级失败，批量查询时不再逐个重试
    if (ACCOUNT_STATE_FAIL_RE.test(String(reason))) {
      error.code = "ACCOUNT_BLOCKED";
      accountBlockedName = name;
      accountBlockedError = error;
    }
    throw error;
  }
  loggedAccount = name;
  saveToken(data.token);
  return { success: true, token: data.token, username: data.username };
}

/**
 * 确保已登录。最多重试 2 次：
 * 微信小程序走代理时第一次握手/登录经常失败（网络波动或代理冷启动），
 * 第二次通常就能成功。
 * 注意：验证码导致的失败不重试（重试也没用），只重试网络/握手类失败。
 * 并发调用会合并成同一次登录（见 loginInFlight）。
 */
let loginInFlight = null;

async function ensureLogin() {
  const pool = getWuwanWebAccountPool();
  if (!pool.length) throw new Error("请先在设置页添加吾玩战绩账号");
  if (readToken()) return;
  // 批量查询时多个召唤师会同时进来：只允许一个登录在跑，其余等它的结果。
  // 否则同一账号会并发登录 N 次（慢，而且正是风控最敏感的高频行为）。
  if (!loginInFlight) {
    loginInFlight = loginWithRetry().finally(() => {
      loginInFlight = null;
    });
  }
  await loginInFlight;
  if (!readToken()) throw new Error("登录失败，请重试");
}

async function loginWithRetry() {
  const MAX_LOGIN_RETRIES = 2;
  let lastError = null;
  let lastResult = null;

  for (let attempt = 0; attempt <= MAX_LOGIN_RETRIES; attempt += 1) {
    // 上一次失败后清掉握手缓存和冷却窗口，让下一次能重新握手
    if (attempt > 0) {
      resetSession();
      handshakeBlockedUntil = 0;
      handshakeError = null;
    }

    let result;
    try {
      result = await wuwanWebLogin({ account: getWuwanWebCurrentAccount() });
    } catch (error) {
      lastError = error;
      // 验证码 / 账号被封禁这类错误重试没用，直接抛给页面
      if (
        error?.code === "CAPTCHA_SLIDER" ||
        error?.code === "CAPTCHA_CANCELLED" ||
        error?.code === "ACCOUNT_BLOCKED"
      ) {
        throw error;
      }
      // 其他错误（网络、握手失败等）继续重试
      continue;
    }

    if (readToken()) return; // 登录成功，拿到 token 了

    lastResult = result;
    // 验证码导致的 needCaptcha 不重试
    if (result?.needCaptcha) {
      const err = new Error(result.message || "安全验证未通过，无法登录");
      err.code = result.userCancelled ? "CAPTCHA_CANCELLED" : "CAPTCHA_SLIDER";
      err.riskLevel = result.riskLevel;
      throw err;
    }
    // 其他失败继续重试
  }

  // 重试全部失败
  if (lastError) throw lastError;
  throw new Error(lastResult?.message || "登录失败，请重试");
}

/* ------------------------------------------------------------------ */
/* 每日签到                                                            */
/* ------------------------------------------------------------------ */

const CHECKIN_PATH = "/api/user/check-in";

/**
 * 每日签到（吾玩战绩网页端）。
 *
 * 官网 API 路径：/api/user/check-in，走 hybrid 加密协议 POST，
 * 需要携带登录 token（由 wuwanWebRequest 自动处理）。
 *
 * 签到和登录一样可能被要求完成安全验证（CAPTCHA_REQUIRED）：
 *   1. 先尝试签到 → 如果返回 CAPTCHA_REQUIRED，带着 auth token 走 passPassiveCaptcha
 *   2. 拿到 ticket 后带上 x-captcha-ticket 头重新签到（不需要重新登录）
 *
 * 注意：签到验证码的 challenge 请求也需要携带 authorization 头（官网抓包确认），
 * 所以不能 resetSession（那会清掉 token），passPassiveCaptcha 也要带 auth 调用。
 *
 * 返回 { success, needCaptcha, message, data }。
 */
export async function wuwanWebCheckin() {
  await ensureLogin();
  let { status, data } = await rawRequest("POST", CHECKIN_PATH, null, { auth: true });

  // token 过期：清除旧 token 后重新登录，再重试签到
  if (status === 401 || data?.code === "UNAUTHORIZED" || /Token已失效|未授权/i.test(data?.error || data?.message || "")) {
    resetSession();
    const loginResult = await wuwanWebLogin({ account: getWuwanWebCurrentAccount() });
    // 登录失败（验证码未通过等）直接返回，不要带着空 token 继续签到
    if (!readToken()) {
      return {
        success: false,
        needCaptcha: loginResult?.needCaptcha,
        userCancelled: loginResult?.userCancelled,
        riskLevel: loginResult?.riskLevel,
        message: loginResult?.message || "重新登录失败，无法签到",
      };
    }
    ({ status, data } = await rawRequest("POST", CHECKIN_PATH, null, { auth: true }));
  }

  // 签到被要求安全验证：带着 auth token 走 challenge → verify → 带 ticket 重试
  if (getLoginResponseCode(data) === "CAPTCHA_REQUIRED") {
    let ticket = "";
    try {
      const verdict = await passPassiveCaptcha("checkIn", { auth: true });
      ticket = verdict.ticket;
    } catch (error) {
      if (error?.code === "CAPTCHA_SLIDER") {
        if (error.userCancelled) {
          return {
            success: false,
            needCaptcha: true,
            userCancelled: true,
            message: "滑块验证已取消，请重新点击签到",
          };
        }
        return {
          success: false,
          needCaptcha: true,
          riskLevel: error.riskLevel || "high",
          message: error.message,
        };
      }
      throw error;
    }
    // 拿到 ticket 后直接带 ticket 重新签到（不需要重新登录，token 仍在）
    ({ status, data } = await rawRequest("POST", CHECKIN_PATH, null, {
      auth: true,
      headers: { "x-captcha-ticket": ticket },
    }));
  }

  if (getLoginResponseCode(data) === "CAPTCHA_REQUIRED") {
    return { success: false, needCaptcha: true, message: "安全验证未通过" };
  }

  return data;
}

/* ------------------------------------------------------------------ */
/* 查询接口                                                            */
/* ------------------------------------------------------------------ */

function regionKeyOf(areaId) {
  return areaMap?.[areaId]?.strid || "HN1";
}

/** preview 只回头像 URL（.../profileicon/7338.jpg），从 URL 里取出数字图标 ID */
function wuwanAvatarIconId(avatar) {
  const hit = String(avatar || "").match(/profileicon\/(\d+)/);
  return hit ? Number(hit[1]) : "";
}

function unwrap(payload, ...keys) {
  let data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  for (const key of keys) {
    if (data?.[key] !== undefined) return data[key];
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* 调试日志：地址6（吾玩）请求入参 / 解密后的返回数据                  */
/* ------------------------------------------------------------------ */

// 默认开启；如需在运行中关掉，调用 setWuwanApiLogEnabled(false)
let wuwanApiLogEnabled = true;
const WUWAN_API_LOG_TAG = "[地址6·吾玩]";

export function setWuwanApiLogEnabled(enabled) {
  wuwanApiLogEnabled = !!enabled;
}

export function isWuwanApiLogEnabled() {
  return wuwanApiLogEnabled;
}

/** 接口路径 → 中文名，日志里一眼看出是哪个接口 */
const WUWAN_PATH_LABELS = [
  ["/api/crypto/handshake", "加密握手"],
  ["/api/login", "登录"],
  ["/api/captcha/challenge", "验证码-challenge"],
  ["/api/captcha/verify", "验证码-verify"],
  ["/user/check-in", "签到"],
  ["/summoner/preview", "召唤师解析"],
  ["/profile", "玩家资料 profile"],
  ["/ranks", "段位 ranks"],
  ["/assets", "资产 assets"],
  ["/matches", "战绩 matches"],
];

function wuwanPathLabel(path = "", fallback = "") {
  if (fallback) return fallback;
  const hit = WUWAN_PATH_LABELS.find(([key]) => String(path).endsWith(key));
  if (hit) return hit[1];
  return String(path).replace(/^\/api\//, "");
}

/** 单行摘要：让折叠状态下也能看出返回了什么 */
function wuwanPayloadBrief(payload) {
  if (payload === undefined || payload === null) return "(空)";
  if (typeof payload !== "object") return String(payload).slice(0, 120);
  const data = payload.data && typeof payload.data === "object" ? payload.data : null;
  const src = data || payload;
  const parts = [];
  if (src.code !== undefined) parts.push(`code=${src.code}`);
  if (src.success !== undefined) parts.push(`success=${src.success}`);
  if (Array.isArray(src.matches)) parts.push(`matches=${src.matches.length}`);
  if (src.hasMore !== undefined) parts.push(`hasMore=${src.hasMore}`);
  if (Array.isArray(src.ranks)) parts.push(`ranks=${src.ranks.length}`);
  if (src.summoner) parts.push("summoner✓");
  if (src.assets) parts.push("assets✓");
  if (src.profile) parts.push("profile✓");
  if (!parts.length) parts.push(`keys=${Object.keys(src).slice(0, 8).join(",")}`);
  return parts.join(" · ");
}

/**
 * 汇总日志：一次玩家查询结束后，用一条日志确认「资料/段位/资产/战绩」是否都拿到，
 * 避免只靠逐条请求日志判断漏没漏接口。
 */
function logWuwanSummary(title, detail) {
  if (!wuwanApiLogEnabled) return;
  try {
    // #ifdef H5
    if (typeof console.groupCollapsed === "function") {
      console.groupCollapsed(`${WUWAN_API_LOG_TAG} ✓ ${title}`);
      console.log(detail);
      console.groupEnd();
      return;
    }
    // #endif
    console.log(`${WUWAN_API_LOG_TAG} ✓ ${title}`, detail);
  } catch (error) {
    // 打印失败不影响业务
  }
}

/** H5 默认折叠成一组，展开才看内容；其他端（小程序/App 的 vConsole）用普通 log */
function logWuwanApi(direction, method, path, label, payload) {
  if (!wuwanApiLogEnabled) return;
  const head = `${WUWAN_API_LOG_TAG} ${direction} [${label}] ${method} ${path}`;
  const brief = direction === "←" ? ` · ${wuwanPayloadBrief(payload)}` : "";
  try {
    // #ifdef H5
    if (typeof console.groupCollapsed === "function") {
      console.groupCollapsed(`${head}${brief}`);
      console.log(payload === undefined ? "(空)" : payload);
      console.groupEnd();
      return;
    }
    // #endif
    console.log(`${head}${brief}`, payload === undefined ? "(空)" : payload);
  } catch (error) {
    // 打印失败不影响业务
  }
}

// 模块加载时打一条：控制台没有这条，说明页面跑的还是旧包，需要硬刷新（Ctrl+Shift+R）
try {
  console.log(`${WUWAN_API_LOG_TAG} 接口日志已启用（setWuwanApiLogEnabled(false) 可关闭）`);
} catch (error) {
  // 忽略
}

export async function wuwanWebRequest(
  method,
  path,
  data = null,
  _retryCount = 0,
  label = ""
) {
  const apiLabel = wuwanPathLabel(path, label);
  logWuwanApi("→", method, path, apiLabel, data ?? {});
  await ensureLogin();
  let status = 0;
  let payload = null;
  try {
    ({ status, data: payload } = await rawRequest(method, path, data, { auth: true }));
  } catch (error) {
    logWuwanApi("✗", method, path, apiLabel, error?.message || String(error));
    throw error;
  }
  // 解密的业务数据（401 那次也会打印，方便看到 token 过期时的原始返回体）
  logWuwanApi("←", method, path, `${apiLabel} 返回${status ? ` HTTP ${status}` : ""}`, payload);
  if (status === 401 || payload?.code === "UNAUTHORIZED") {
    // token 过期：清除旧 token 后重新登录，再重试一次
    // 限制最多重试 1 次，防止 401 → 登录失败 → 401 → 再登录 无限循环
    if (_retryCount >= 1) {
      const err = new Error("登录已过期，重新登录后仍失败，请检查账号或网络后重试");
      err.code = "WUWAN_RELOGIN_FAILED";
      throw err;
    }
    resetSession();
    handshakeBlockedUntil = 0;
    handshakeError = null;
    // 重新登录直接复用 ensureLogin：并发进来的多个请求会合并成同一次登录，
    // 不会出现「N 个召唤师同时重登」的高频行为。
    await ensureLogin();
    return wuwanWebRequest(method, path, data, _retryCount + 1);
  }
  if (payload?.success === false) throw new Error(payload.message || "查询失败");
  return payload;
}

function collectWuwanMatches(pages, serverId, count) {
  const seen = new Set();
  const matchHistory = [];
  pages
    .map(page => unwrap(page, "data")?.matches ?? page?.matches ?? [])
    .flat()
    .forEach(match => {
      const normalized = normalizeWuwanMatch(match, serverId);
      if (!normalized || seen.has(normalized.gameId)) return;
      seen.add(normalized.gameId);
      matchHistory.push(normalized);
    });
  matchHistory.sort(
    (a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0)
  );
  return matchHistory.slice(0, Math.max(1, Number(count) || 20));
}

/**
 * 峡谷战绩单页（真实分页）。
 * 实测：page 从 0 开始真正驱动翻页，pageSize/count 按传入值返回（10/15/20/30 均可用，
 * 单页无上限），startIndex 被服务端忽略，hasMore 可靠。
 * page 传 0 基页码；size 传每页条数。
 * @returns {Promise<{matches: Array, hasMore: boolean, page: number, size: number}>}
 */
export async function wuwanWebMatchPageWithMeta({
  puuid,
  serverId,
  page = 0,
  size = 20,
  queueId = 0,
}) {
  const region = serverId || "HN1";
  const pageIndex = Math.max(0, Number(page) || 0);
  const pageSize = Math.max(1, Number(size) || 20);
  const res = await wuwanWebRequest(
    "POST",
    `/api/summoner/${encodeURIComponent(puuid)}/matches`,
    {
      region,
      region_key: region,
      regionKey: region,
      puuid,
      usePuuid: true,
      page: pageIndex,
      startIndex: pageIndex * pageSize,
      count: pageSize,
      pageSize,
      queue: queueId > 0 ? String(queueId) : "",
    }
  );
  const data = res?.data && typeof res.data === "object" ? res.data : res;
  const matches = collectWuwanMatches([res], region, pageSize);
  const hasMore =
    typeof data?.hasMore === "boolean" ? data.hasMore : matches.length >= pageSize;
  return { matches, hasMore, page: pageIndex, size: pageSize };
}

/** 只取列表的旧接口，内部走单页真实分页 */
export async function wuwanWebMatchPage(options = {}) {
  const { matches } = await wuwanWebMatchPageWithMeta(options);
  return matches;
}

/**
 * 轻量查询最后在线时间：只调 preview 一个接口，返回毫秒时间戳。
 * preview 返回 summoner.lastOnline 为字符串时间（如 "2026/12/12 16:11:42"），
 * 转成毫秒时间戳后返回，供刷新时更新在线时间 tab。
 * @returns {Promise<number|null>} 毫秒时间戳，查不到返回 null
 */
export async function wuwanWebPreviewLastOnline({
  gameName,
  tagLine,
  areaId,
}) {
  const regionKey = regionKeyOf(areaId);
  const name = tagLine ? `${gameName}#${tagLine}` : gameName;
  const preview = await wuwanWebRequest("POST", "/api/summoner/preview", {
    name,
    region: regionKey,
  });
  const summoner = unwrap(preview, "summoner") ?? {};
  const lastOnline = summoner?.lastOnline || summoner?.lastGameDate;
  if (!lastOnline) return null;
  // 字符串时间（"2026/12/12 16:11:42"）→ 毫秒时间戳
  if (typeof lastOnline === "number") return lastOnline;
  const ms = Date.parse(String(lastOnline).replace(/\//g, "-"));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 分页拉取战绩（地址6 防封版）。
 *
 * 服务端单页可能被截断（实测存在 10 条/页的情况），所以不再「一次请求 count 条」，
 * 而是按页请求：每页之间由底层节流队列保证 2 秒间隔，凑够 count 条或没有更多就停。
 * 返回的是每页的原始响应，交给 collectWuwanMatches 统一去重排序。
 */
async function fetchWuwanMatchPages({
  urlPath,
  basePayload,
  count,
  queueId = 0,
  label = "战绩 matches",
  pageSize = 20,
}) {
  const total = Math.max(1, Number(count) || 20);
  const size = Math.min(total, Math.max(1, Number(pageSize) || 20));
  const pages = [];
  let collected = 0;
  const MAX_PAGES = 40;
  for (let page = 0; page < MAX_PAGES && collected < total; page += 1) {
    // 批量查询按「玩家」排队时，玩家内部不逐个等 2 秒；
    // 但同一玩家的多页战绩之间仍然保持 2 秒防封间隔
    if (page > 0 && wuwanTaskActive) {
      await wuwanSleep(WUWAN_REQUEST_INTERVAL_MS);
    }
    const res = await wuwanWebRequest(
      "POST",
      urlPath,
      {
        ...basePayload,
        page,
        startIndex: page * size,
        count: size,
        pageSize: size,
        queue: queueId > 0 ? String(queueId) : "",
      },
      0,
      page === 0 ? label : `${label} 第${page + 1}页`
    );
    pages.push(res);
    const data = res?.data && typeof res.data === "object" ? res.data : res;
    const list = Array.isArray(data?.matches) ? data.matches : [];
    if (!list.length) break;
    collected += list.length;
    const hasMore =
      typeof data?.hasMore === "boolean" ? data.hasMore : list.length >= size;
    if (!hasMore) break;
  }
  return pages;
}

/**
 * 拉取玩家完整数据，结构与 lesoFetchPlayerFull / czjFetchPlayerFull 对齐
 */
export async function wuwanWebFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  queueId = 0,
  // 批量查询（lite）：只查 preview + matches，跳过高频的 profile/ranks/assets
  lite = false,
}) {
  const regionKey = regionKeyOf(areaId);
  const name = tagLine ? `${gameName}#${tagLine}` : gameName;
  const preview = await wuwanWebRequest(
    "POST",
    "/api/summoner/preview",
    {
      name,
      region: regionKey,
    },
    0,
    "召唤师解析 preview"
  );
  const summoner = unwrap(preview, "summoner") ?? {};
  const puuid = summoner?.puuid || summoner?.id;
  const serverId =
    summoner?.regionKey || summoner?.region_key || summoner?.region || regionKey;
  if (!puuid) throw new Error(summoner?.error || summoner?.message || "未找到该召唤师");

  const basePayload = {
    region: serverId,
    region_key: serverId,
    regionKey: serverId,
    puuid,
    usePuuid: true,
  };
  const url = `/api/summoner/${encodeURIComponent(puuid)}`;
  // 一次性要 count 条会被服务端按单页截断，这里改成逐页拉取（每页 20，页间 2 秒防封）
  const matchCount = Math.max(1, Number(count) || 20);

  // 批量查询提速：只调 preview（解析）+ matches（战绩）两个接口，
  // 不再查 profile / ranks / assets（每个玩家少 3 次请求，避免被限流）
  if (lite) {
    const matchPages = await fetchWuwanMatchPages({
      urlPath: `${url}/matches`,
      basePayload,
      count: matchCount,
      queueId,
      label: "战绩 matches",
    });
    const s = summoner;
    const matchHistory = collectWuwanMatches(matchPages, serverId, count);
    logWuwanSummary(
      `玩家查询完成 ${tagLine ? `${gameName}#${tagLine}` : gameName}`,
      {
        puuid,
        serverId,
        "召唤师解析 preview": {
          头像: s.profileIconId ?? wuwanAvatarIconId(s.avatar) ?? null,
          等级: s.level ?? s.summonerLevel ?? null,
          regionName: s.regionName ?? null,
        },
        "战绩 matches": matchHistory.length,
      }
    );
    return {
      puuid,
      serverId,
      base: {
        puuid,
        profileIconId: s.profileIconId ?? wuwanAvatarIconId(s.avatar),
        level: s.level ?? s.summonerLevel,
        gameName: s.name || s.gameName || gameName,
        tagLine: s.tagLine || tagLine,
        // 大区中文名（如「联盟三区」）：preview 直接返回
        regionName: s.regionName || serverId,
        // preview 不返回战绩公开状态，页面按缺失自动隐藏
        privacy: s.privacy ?? null,
        // 在线时间：preview 返回 lastGameDate（毫秒）/ lastOnline（文本）
        lastGameDate: s.lastGameDate ?? s.lastOnline ?? null,
      },
      matchHistory,
      statistics: buildWuwanMatchStatistics(matchHistory, puuid),
      // 段位/资产接口不再查询，留空由页面自动隐藏对应区块
      ranks: [],
      masteries: [],
      assets: undefined,
    };
  }

  // assets 是附加展示项，从 Promise.all 拆出改为非阻塞：
  // profile/ranks/matches 并行拿主数据，assets 异步获取不阻塞渲染
  const [profile, ranks, matchPages] = await Promise.all([
    wuwanWebRequest("POST", `${url}/profile`, basePayload, 0, "玩家资料 profile"),
    wuwanWebRequest("POST", `${url}/ranks`, basePayload, 0, "段位 ranks"),
    fetchWuwanMatchPages({
      urlPath: `${url}/matches`,
      basePayload,
      count: matchCount,
      queueId,
      label: "战绩 matches",
    }),
  ]);
  const pData = profile?.data || profile;
  const s = pData?.summoner || pData || summoner;
  const matchHistory = collectWuwanMatches(matchPages, serverId, count);
  const rankList = ranks?.data?.ranks || ranks?.ranks || [];

  // 异步获取资产，不阻塞主流程；调用方可通过 assetsPromise 可选 await
  const assetsPromise = wuwanWebRequest("POST", `${url}/assets`, basePayload, 0, "资产 assets")
    .then(assets => {
      const assetData = assets?.data || assets;
      const assetCounts = assetData?.assets || assetData || {};
      logWuwanSummary(
        `玩家资产完成 ${tagLine ? `${gameName}#${tagLine}` : gameName}`,
        {
          puuid,
          serverId,
          "资产 assets": {
            heroes: assetCounts.heroes ?? assetCounts.champions ?? 0,
            skins: assetCounts.skins ?? 0,
            chromas: assetCounts.chromas ?? 0,
          },
        }
      );
      return assetData
        ? {
            heroes: Number(assetCounts.heroes ?? assetCounts.champions ?? assetCounts.heroCount ?? 0) || 0,
            skins: Number(assetCounts.skins ?? assetCounts.skinCount ?? 0) || 0,
            chromas: Number(assetCounts.chromas ?? assetCounts.chromaCount ?? 0) || 0,
            championList: assetCounts.champions || [],
            skinList: assetCounts.skins || [],
            // masteries 也随 assets 一起返回
            masteries: assetData?.masteries || [],
          }
        : undefined;
    })
    .catch(error => {
      console.log("吾玩玩家资产查询失败", error);
      return undefined;
    });

  logWuwanSummary(
    `玩家查询完成 ${tagLine ? `${gameName}#${tagLine}` : gameName}`,
    {
      puuid,
      serverId,
      "资料 profile": {
        头像: s.profileIconId ?? null,
        等级: s.level ?? s.summonerLevel ?? null,
        regionName: s.regionName ?? null,
      },
      "段位 ranks": rankList.length,
      "战绩 matches": matchHistory.length,
    }
  );

  return {
    puuid,
    serverId,
    base: {
      puuid,
      profileIconId: s.profileIconId,
      level: s.level ?? s.summonerLevel,
      gameName: s.gameName || gameName,
      tagLine: s.tagLine || tagLine,
      // 大区中文名（如「联盟三区」）：profile 里没有时回退 preview 的 summoner.regionName
      regionName: s.regionName || summoner?.regionName || serverId,
      // 战绩公开状态：页面读取 baseInfo.privacy === "PUBLIC"
      privacy: s.privacy ?? pData?.privacy ?? summoner?.privacy ?? null,
      // 在线时间：页面读取 baseInfo.lastGameDate，详情接口在 summoner.lastGameDate
      lastGameDate: s.lastGameDate ?? summoner?.lastOnline ?? null,
    },
    matchHistory,
    statistics: buildWuwanMatchStatistics(matchHistory, puuid),
    ranks: rankList,
    // 异步资产：调用方可选 await assetsPromise 来获取，不 await 则为 undefined
    assetsPromise,
  };
}

/* ------------------------------------------------------------------ */
/* 云顶之弈（TFT）                                                     */
/* ------------------------------------------------------------------ */

/**
 * 补全单场云顶对局：棋子 icon/中文名、羁绊中文名、modeName 赛季名修正。
 * 首次查询和翻页都复用此函数。
 */
function normalizeTftMatch(match) {
  if (!match || typeof match !== "object") return match;
  const fixUnits = units =>
    Array.isArray(units)
      ? units.map(unit => {
          if (!unit || typeof unit !== "object") return unit;
          const filled = tftFillUnitIconName(unit);
          return { ...unit, icon: unit.icon || filled.icon, name: filled.name || unit.name };
        })
      : units;
  // 补全羁绊中文名（吾玩接口直接返回 DA_xxx 这类英文 ID）
  const fixTraits = traits =>
    Array.isArray(traits)
      ? traits.map(trait => {
          if (!trait || typeof trait !== "object") return trait;
          const cn = tftTraitCnName(trait.name || trait.id);
          return cn ? { ...trait, name: cn } : trait;
        })
      : traits;
  const participants = Array.isArray(match.participants)
    ? match.participants.map(player => ({
        ...player,
        traits: fixTraits(player?.traits),
        units: fixUnits(player?.units),
      }))
    : match.participants;
  return {
    ...match,
    // 历史对局的 modeName 会错用当前赛季名，用对局自己的赛季名修正
    modeName: fixTftModeName(match),
    participants,
    traits: fixTraits(match.traits),
    units: fixUnits(match.units),
  };
}

/**
 * 拉取云顶之弈玩家资料/段位/战绩。
 * 接口与 LoL 同一套 hybrid 协议，只是路径换成 /api/tft/summoner/*。
 */
export async function wuwanWebFetchTftPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 10,
  page = 0,
  // 已解析过 puuid + serverId 时（翻页场景），跳过 preview/profile/ranks，只调 matches
  puuid: knownPuuid,
  serverId: knownServerId,
}) {
  const total = Math.max(1, Number(count) || 10);
  const pageIndex = Math.max(0, Number(page) || 0);

  // ── 精简模式：已有 puuid + serverId，只请求 matches 一条接口 ──
  if (knownPuuid && knownServerId) {
    const region = knownServerId;
    const basePayload = {
      region,
      region_key: region,
      regionKey: region,
      puuid: knownPuuid,
      usePuuid: true,
    };
    const tftUrl = `/api/tft/summoner/${encodeURIComponent(knownPuuid)}`;
    const matchPage = await wuwanWebRequest(
      "POST",
      `${tftUrl}/matches`,
      {
        ...basePayload,
        page: pageIndex,
        startIndex: pageIndex * total,
        count: total,
        pageSize: total,
      },
      0,
      "云顶战绩 matches"
    );
    const tftPageData =
      matchPage?.data && typeof matchPage.data === "object" ? matchPage.data : matchPage;
    const matches = Array.isArray(tftPageData?.matches) ? tftPageData.matches : [];
    const hasMore =
      typeof tftPageData?.hasMore === "boolean"
        ? tftPageData.hasMore
        : matches.length >= total;
    const normalizedMatches = matches.slice(0, total).map(match =>
      normalizeTftMatch(match)
    );
    logWuwanSummary(`云顶翻页 ${tagLine ? `${gameName}#${tagLine}` : gameName}`, {
      puuid: knownPuuid,
      serverId: region,
      page: pageIndex,
      "云顶战绩 matches": normalizedMatches.length,
      hasMore,
    });
    return {
      puuid: knownPuuid,
      serverId: region,
      regionName: "",
      profile: {},
      ranks: [],
      lolRanks: [],
      matches: normalizedMatches,
      hasMore,
      page: pageIndex,
    };
  }

  // ── 完整模式：首次查询，需要解析召唤师 + 拉取全部资料 ──
  const regionKey = regionKeyOf(areaId);
  const name = tagLine ? `${gameName}#${tagLine}` : gameName;
  const preview = await wuwanWebRequest("POST", "/api/summoner/preview", {
    name,
    region: regionKey,
  });
  const summoner = unwrap(preview, "summoner") ?? {};
  const puuid = summoner?.puuid || summoner?.id;
  if (!puuid) throw new Error(summoner?.error || summoner?.message || "未找到该召唤师");
  const region =
    summoner?.regionKey || summoner?.region_key || summoner?.region || regionKey;

  const basePayload = {
    region,
    region_key: region,
    regionKey: region,
    puuid,
    usePuuid: true,
  };
  const url = `/api/tft/summoner/${encodeURIComponent(puuid)}`;

  const [profile, ranks, lolRanks, matchPage] = await Promise.all([
    wuwanWebRequest("POST", `${url}/profile`, basePayload, 0, "云顶资料 profile"),
    wuwanWebRequest("POST", `${url}/ranks`, basePayload, 0, "云顶段位 ranks"),
    // 峡谷全队列段位（单双排/灵活组排/云顶等）：云顶 ranks 接口只返回 3 条云顶队列
    wuwanWebRequest(
      "POST",
      `/api/summoner/${encodeURIComponent(puuid)}/ranks`,
      basePayload,
      0,
      "全队列段位 ranks"
    ).catch(() => null),
    // 云顶与峡谷同一套分页语义：page 0 基、pageSize 按传入值返回，一次请求取一页
    wuwanWebRequest(
      "POST",
      `${url}/matches`,
      {
        ...basePayload,
        page: pageIndex,
        startIndex: pageIndex * total,
        count: total,
        pageSize: total,
      },
      0,
      "云顶战绩 matches"
    ),
  ]);

  const tftPageData =
    matchPage?.data && typeof matchPage.data === "object" ? matchPage.data : matchPage;
  const matches = Array.isArray(tftPageData?.matches) ? tftPageData.matches : [];
  const hasMore =
    typeof tftPageData?.hasMore === "boolean"
      ? tftPageData.hasMore
      : matches.length >= total;

  // 补全 DA_18 回归赛季棋子的 icon 和中文名（吾玩接口对这类棋子返回空 icon 和英文 name）
  const normalizedMatches = matches.slice(0, total).map(match => normalizeTftMatch(match));

  const tftRanks = ranks?.data?.ranks || ranks?.ranks || [];
  const tftLolRanks = lolRanks?.data?.ranks || lolRanks?.ranks || [];
  const tftProfileData = profile?.data || profile;
  // 大区中文名（如「联盟三区」）：preview 的 summoner 一定有，profile 作为兜底
  const tftRegionName =
    summoner?.regionName || tftProfileData?.summoner?.regionName || region;
  logWuwanSummary(`云顶查询完成 ${tagLine ? `${gameName}#${tagLine}` : gameName}`, {
    puuid,
    serverId: region,
    regionName: tftRegionName,
    page: pageIndex,
    "云顶战绩 matches": normalizedMatches.length,
    hasMore,
    "云顶段位 ranks": tftRanks.length,
    "全队列段位 ranks": tftLolRanks.length,
  });

  return {
    puuid,
    serverId: region,
    regionName: tftRegionName,
    profile: tftProfileData,
    ranks: tftRanks,
    lolRanks: tftLolRanks,
    matches: normalizedMatches,
    hasMore,
    page: pageIndex,
  };
}

