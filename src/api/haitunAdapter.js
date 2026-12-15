import CryptoJS from "crypto-js";
import { areaMap, platformMap } from "@/utils/area";

/**
 * 「我的战绩小助手」微信小程序（wx9906e2cbc3825763）接口适配器
 *
 * 地址7：走 mylol 云函数（能查隐藏战绩！）
 *   mylol 用 action 字段路由（check / summoner / matches），不用 path/httpMethod。
 *   check    → 解析召唤师，返回 puuid / re（大区路由）
 *   summoner → 玩家详情（等级 / 段位 / 隐私状态）
 *   matches  → 战绩列表（一次返回 20 场，每场含完整 10 人 participants）
 *   mylol 能查出 privacy=PRIVATE 的隐藏战绩玩家，lol-zhangmeng-api 查不到。
 *
 * 地址8：走 lol-zhangmeng-api 云函数（不能查隐藏战绩）
 *   POST /api/summoner     解析召唤师 → userId / scene / summonerName / areaName
 *   POST /api/history      战绩列表（startIdx 游标分页，每次最多 10 条）
 *   POST /api/detail       单场对局详情（10 人 participants + 全部强化）
 *   POST /api/user_profile 玩家资料（等级 / IP位置 / 社区等级）
 *   POST /api/home_card    英雄联盟生涯卡（段位 / 胜率 / 常用英雄）
 *   POST /api/tft_card     云顶之弈生涯卡
 *
 * 地址7 和地址8 的区别：
 *   地址7 走 mylol 云函数（能查隐藏战绩），matches 一次返回完整 10 人，不需要再查 detail；
 *   地址8 走 lol-zhangmeng-api（不能查隐藏战绩），列表只返回概要，详情页再调 /api/detail。
 *   地址7 用 page/size 分页（内部转换为 start 游标），地址8 用 startIdx 游标直接分页。
 *
 * 微信小程序直连模式（WECHAT_DIRECT_ENABLED）：
 *   使用设置页填写的 AppSecret 换取 access_token，再调用 invokecloudfunction。
 *   关闭直连时，微信小程序、H5、APP 通过代理（deploy-h5/server.js 或 netlify edge function）：
 *   /mylol-check, /mylol-summoner, /mylol-matches（地址7）
 *   /haitun-summoner, /haitun-history, /haitun-detail, /haitun-profile 等（地址8）
 *
 * 返回结构与 lesoFetchPlayerFull / czjFetchPlayerFull / wuwanWebFetchPlayerFull 对齐：
 *   { puuid, serverId, base, matchHistory, statistics, ranks }
 * matchHistory 为 Riot Match-V5 风格（participants 数组），供 handlerso1Data 直接消费。
 */

const HAITUN_BASE = "https://lol.haitun.run";
const DEFAULT_HAITUN_BACKEND_BASE =
  "https://37lgeq9cbqw7zfjc0n4.traesite.cn";
const CONFIGURED_HAITUN_BACKEND_BASE =
  import.meta.env && import.meta.env.VITE_HAITUN_API_BASE;
const CONFIGURED_WECHAT_CLOUD =
  import.meta.env && import.meta.env.VITE_HAITUN_WECHAT_CLOUD;
let HAITUN_BACKEND_BASE = String(
  CONFIGURED_HAITUN_BACKEND_BASE !== undefined &&
    CONFIGURED_HAITUN_BACKEND_BASE !== null
    ? CONFIGURED_HAITUN_BACKEND_BASE
    : DEFAULT_HAITUN_BACKEND_BASE
).replace(/\/+$/, "");
// #ifdef H5
if (import.meta.env?.DEV) {
  // 本地开发走同源地址，由 vite.config.js 转发到 deploy-h5/server.js。
  HAITUN_BACKEND_BASE = "";
}
// #endif
const SECRET = "4e88520557f25a576452459f0738fe89";
const APPKEY = "888666";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Mobile/15E148 Html5Plus/1.0 (Immersed/20) uni-app";

// 小程序云函数 lol-zhangmeng-api 里内置的公共查询账号（ ZH_LOGIN_MOBILE / ZH_LOGIN_PASSWORD 默认值）
const DEFAULT_ACCOUNT = {
  phoneRegionIndex: "0",
  mobile: "19954233437",
  password: "G12345678",
};

const WECHAT_CLOUD_ENV = "cloudbase-8g2hb4u25a76c100";
const WECHAT_CLOUD_FUNCTION = "lol-zhangmeng-api";
// mylol 云函数：能查隐藏战绩，地址7专用
const WECHAT_CLOUD_FUNCTION_MYLOL = "mylol";
const WECHAT_APP_ID = "wx9906e2cbc3825763";
const WECHAT_TOKEN_URL = "https://api.weixin.qq.com/cgi-bin/token";
const WECHAT_INVOKE_URL =
  "https://api.weixin.qq.com/tcb/invokecloudfunction";
const DEFAULT_HAITUN_HISTORY_PAGE_SIZE = 10;
const MAX_HAITUN_HISTORY_PAGE_SIZE = 1000;

/**
 * 地址7（mylol）/ 地址8（lol-zhangmeng-api 掌盟）防限流间隔
 *
 * 上游对短时间高频请求敏感，批量查询/在线查询一次并发放出 10 个玩家的
 * 召唤师解析 + 战绩分页会被限流。这里在底层请求统一做「串行 + 最小间隔」
 * 节流（思路同地址5/地址6 的防封队列，但地址7/地址8 限制更宽松，间隔缩短为 0.5 秒）：
 * 所有地址7/地址8 请求排进同一队列，相邻两次请求的发送时间至少间隔 0.5 秒。
 */
const HAITUN_REQUEST_INTERVAL = 500;
let haitunNextRequestAt = 0;
let haitunRequestChain = Promise.resolve();

function haitunSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 排队取号：等到自己的发送时刻，并预占「下一次允许发送的时间」
function haitunAcquireRequestSlot() {
  const slot = haitunRequestChain.then(async () => {
    const wait = haitunNextRequestAt - Date.now();
    if (wait > 0) await haitunSleep(wait);
    haitunNextRequestAt = Date.now() + HAITUN_REQUEST_INTERVAL;
  });
  // 队列本身不能被单次失败打断
  haitunRequestChain = slot.catch(() => {});
  return slot;
}

function normalizeHaitunHistoryPageSize(value) {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric < 1) {
    return DEFAULT_HAITUN_HISTORY_PAGE_SIZE;
  }
  return Math.min(numeric, MAX_HAITUN_HISTORY_PAGE_SIZE);
}

let defaultWechatDirectMode = "0";
// #ifdef APP-PLUS
defaultWechatDirectMode = "1";
// #endif
const WECHAT_CLOUD_ENABLED = !["0", "false", "off", "no"].includes(
  String(CONFIGURED_WECHAT_CLOUD ?? defaultWechatDirectMode)
    .trim()
    .toLowerCase()
);
const WECHAT_DIRECT_ENABLED = WECHAT_CLOUD_ENABLED;

const TOKEN_STORAGE_KEY = "haitunToken";
const ACCOUNT_STORAGE_KEY = "haitunAccount";
const WECHAT_SECRET_STORAGE_KEY = "haitunMiniAppSecret";
let wechatAccessTokenCache = { token: "", expiresAt: 0 };
let wechatAccessTokenPromise = null;
const wxCloudIdentityCache = new Map();
const wxCloudIdentityPending = new Map();
const wxCloudCareerCache = new Map();
const wxCloudCareerPending = new Map();
const WX_CLOUD_CAREER_CACHE_TTL = 30 * 60 * 1000;

function readAccount() {
  try {
    const raw = uni.getStorageSync(ACCOUNT_STORAGE_KEY);
    if (raw && typeof raw === "object" && raw.mobile && raw.password) {
      return { ...DEFAULT_ACCOUNT, ...raw };
    }
  } catch (error) {
    console.log("读取海豚账号配置失败", error);
  }
  return { ...DEFAULT_ACCOUNT };
}

// 允许设置页/外部换成自己的手机号密码；传 null 恢复默认公共账号
export function setHaitunAccount(account) {
  if (!account) {
    uni.removeStorageSync(ACCOUNT_STORAGE_KEY);
  } else {
    uni.setStorageSync(ACCOUNT_STORAGE_KEY, {
      phoneRegionIndex: String(account.phoneRegionIndex ?? "0"),
      mobile: String(account.mobile ?? ""),
      password: String(account.password ?? ""),
    });
  }
  clearHaitunToken();
}

export function getHaitunAccount() {
  const { mobile, password } = readAccount();
  return { mobile, password };
}

export function getHaitunMiniAppSecret() {
  try {
    return String(uni.getStorageSync(WECHAT_SECRET_STORAGE_KEY) || "").trim();
  } catch (error) {
    console.log("读取微信小程序 AppSecret 失败", error);
    return "";
  }
}

function clearWechatAccessToken() {
  wechatAccessTokenCache = { token: "", expiresAt: 0 };
  wechatAccessTokenPromise = null;
}

export function setHaitunMiniAppSecret(secret) {
  const value = String(secret || "").trim();
  if (value) {
    uni.setStorageSync(WECHAT_SECRET_STORAGE_KEY, value);
  } else {
    uni.removeStorageSync(WECHAT_SECRET_STORAGE_KEY);
  }
  clearWechatAccessToken();
}

export function clearHaitunMiniAppSecret() {
  setHaitunMiniAppSecret("");
}

function getCachedToken() {
  try {
    const obj = JSON.parse(uni.getStorageSync(TOKEN_STORAGE_KEY));
    if (obj?.token && Number(obj.expired) > Date.now() + 60 * 1000) {
      return obj.token;
    }
  } catch (error) {
    // ignore
  }
  return "";
}

function saveToken(token, expired) {
  uni.setStorageSync(
    TOKEN_STORAGE_KEY,
    JSON.stringify({ token, expired: Number(expired) || 0 })
  );
}

export function clearHaitunToken() {
  loginPromise = null;
  uni.removeStorageSync(TOKEN_STORAGE_KEY);
}

function buildParams(extra = {}) {
  const params = {
    appkey: APPKEY,
    VersionCode: "269",
    timestamp: String(Math.floor(Date.now() / 1000)),
    ver: "7.2",
    plat: "ios",
    channel: "ios",
    wgt: "0",
  };
  Object.keys(extra).forEach(key => {
    const value = extra[key];
    if (value !== undefined && value !== null) params[key] = String(value);
  });
  const keys = Object.keys(params)
    .filter(key => key !== "sign")
    .sort();
  const raw = SECRET + keys.map(key => key + params[key]).join("") + SECRET;
  params.sign = CryptoJS.MD5(raw).toString().toUpperCase();
  return params;
}

// 底层 POST：签名 + 可选 token + uni.request（三端通用）
function rawPost(path, extra = {}, token = "") {
  const header = {
    "Content-Type": "application/json",
    "User-Agent": UA,
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
  };
  if (token) header.token = token;
  return new Promise((resolve, reject) => {
    uni.request({
      url: `${HAITUN_BASE}${path}?lang=zh-Hans`,
      method: "POST",
      data: buildParams(extra),
      header,
      timeout: 25000,
      success: res => resolve(res?.data ?? {}),
      fail: err => reject(err),
    });
  });
}

function haitunBackendPost(path, data = {}) {
  // 防限流：地址8 的所有请求统一串行，相邻两次至少间隔 0.5 秒
  return haitunAcquireRequestSlot().then(
    () =>
      new Promise((resolve, reject) => {
        uni.request({
          url: `${HAITUN_BACKEND_BASE}${path}`,
          method: "POST",
          data,
          header: {
            "Content-Type": "application/json",
          },
          timeout: 30000,
          success: res => {
            const payload = res?.data ?? {};
            if (
              Number(res?.statusCode) >= 400 ||
              Number(payload?.code) !== 0
            ) {
              const error = new Error(
                payload?.message ||
                  `完整战绩服务请求失败 (${res?.statusCode || 0})`
              );
              error.code = payload?.code || res?.statusCode;
              error.data = payload;
              reject(error);
              return;
            }
            resolve(payload);
          },
          fail: error => reject(error),
        });
      })
  );
}

function buildQuery(params = {}) {
  return Object.keys(params)
    .map(
      key =>
        `${encodeURIComponent(key)}=${encodeURIComponent(
          String(params[key] ?? "")
        )}`
    )
    .join("&");
}

function requestWechatApi(url, { method = "GET", data } = {}) {
  return new Promise((resolve, reject) => {
    uni.request({
      url,
      method,
      data,
      header: {
        "Content-Type": "application/json",
      },
      timeout: 30000,
      success: response => {
        let payload = response?.data;
        if (typeof payload === "string") {
          try {
            payload = JSON.parse(payload);
          } catch (error) {
            payload = {};
          }
        }
        payload = payload && typeof payload === "object" ? payload : {};
        if (Number(response?.statusCode) >= 400) {
          const error = new Error(
            payload?.errmsg ||
              payload?.message ||
              `微信接口请求失败 (${response?.statusCode || 0})`
          );
          error.code = payload?.errcode || response?.statusCode;
          error.data = payload;
          reject(error);
          return;
        }
        resolve(payload);
      },
      fail: error => {
        const requestError = new Error(
          error?.errMsg || error?.message || "微信接口网络请求失败"
        );
        requestError.detail = error?.errMsg || error?.message || "";
        requestError.cause = error;
        reject(requestError);
      },
    });
  });
}

function getWechatAccessToken(force = false) {
  if (
    !force &&
    wechatAccessTokenCache.token &&
    Date.now() < wechatAccessTokenCache.expiresAt
  ) {
    return Promise.resolve(wechatAccessTokenCache.token);
  }
  if (wechatAccessTokenPromise) return wechatAccessTokenPromise;

  const secret = getHaitunMiniAppSecret();
  if (!secret) {
    const error = new Error("请先在设置页填写微信小程序 AppSecret");
    error.code = "HAITUN_APP_SECRET_REQUIRED";
    return Promise.reject(error);
  }

  const query = buildQuery({
    grant_type: "client_credential",
    appid: WECHAT_APP_ID,
    secret,
  });
  wechatAccessTokenPromise = requestWechatApi(
    `${WECHAT_TOKEN_URL}?${query}`
  )
    .then(data => {
      if (!data?.access_token) {
        const error = new Error(
          data?.errmsg || "获取微信 access_token 失败，请检查 AppSecret"
        );
        error.code = data?.errcode || "WECHAT_TOKEN_FAILED";
        error.data = data;
        throw error;
      }
      const expiresIn = Math.max(60, Number(data.expires_in) || 7200);
      wechatAccessTokenCache = {
        token: data.access_token,
        expiresAt: Date.now() + (expiresIn - 300) * 1000,
      };
      return data.access_token;
    })
    .finally(() => {
      wechatAccessTokenPromise = null;
    });
  return wechatAccessTokenPromise;
}

async function invokeWechatCloudFunction(payload) {
  if (!WECHAT_DIRECT_ENABLED) return null;

  // 防限流：地址8 直连云函数同样排队，相邻两次至少间隔 0.5 秒
  await haitunAcquireRequestSlot();
  let token = await getWechatAccessToken();
  const invoke = async accessToken => {
    const query = buildQuery({
      access_token: accessToken,
      env: WECHAT_CLOUD_ENV,
      name: WECHAT_CLOUD_FUNCTION,
    });
    return requestWechatApi(`${WECHAT_INVOKE_URL}?${query}`, {
      method: "POST",
      data: payload,
    });
  };

  let result = await invoke(token);
  if ([40001, 40014, 42001].includes(Number(result?.errcode))) {
    token = await getWechatAccessToken(true);
    result = await invoke(token);
  }
  if (Number(result?.errcode) !== 0) {
    const error = new Error(
      result?.errmsg || "调用微信云函数失败，请检查 AppSecret 和接口域名"
    );
    error.code = result?.errcode || "WECHAT_INVOKE_FAILED";
    error.data = result;
    throw error;
  }

  let data = result.resp_data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (error) {
      throw new Error("微信云函数返回数据格式错误");
    }
  }
  return data || {};
}

// ===== mylol 云函数（地址7专用：能查隐藏战绩）=====
// mylol 与 lol-zhangmeng-api 的区别：
//   1. 云函数名是 mylol，不是 lol-zhangmeng-api
//   2. 用 action 字段路由（check/summoner/matches），不用 path/httpMethod
//   3. 能查隐藏战绩玩家（privacy=PRIVATE 也能返回完整 10 人数据）
//   4. matches 一次返回完整 10 人 participants，不需要再逐场查 detail

// mylol 直连模式：调用微信云函数 mylol
async function invokeMylolCloudFunction(payload) {
  if (!WECHAT_DIRECT_ENABLED) return null;

  // 防限流：地址7 直连云函数同样排队，相邻两次至少间隔 0.5 秒
  await haitunAcquireRequestSlot();
  let token = await getWechatAccessToken();
  const invoke = async accessToken => {
    const query = buildQuery({
      access_token: accessToken,
      env: WECHAT_CLOUD_ENV,
      name: WECHAT_CLOUD_FUNCTION_MYLOL,
    });
    return requestWechatApi(`${WECHAT_INVOKE_URL}?${query}`, {
      method: "POST",
      data: payload,
    });
  };

  let result = await invoke(token);
  if ([40001, 40014, 42001].includes(Number(result?.errcode))) {
    token = await getWechatAccessToken(true);
    result = await invoke(token);
  }
  if (Number(result?.errcode) !== 0) {
    const error = new Error(
      result?.errmsg || "调用 mylol 云函数失败，请检查 AppSecret"
    );
    error.code = result?.errcode || "MYLOL_INVOKE_FAILED";
    error.data = result;
    throw error;
  }

  let data = result.resp_data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (error) {
      throw new Error("mylol 云函数返回数据格式错误");
    }
  }
  return data || {};
}

// mylol 代理模式：通过部署代理调 mylol 云函数
function mylolBackendPost(path, data = {}) {
  // 防限流：地址7 的所有请求统一串行，相邻两次至少间隔 0.5 秒
  return haitunAcquireRequestSlot().then(
    () =>
      new Promise((resolve, reject) => {
        uni.request({
          url: `${HAITUN_BACKEND_BASE}${path}`,
          method: "POST",
          data,
          header: { "Content-Type": "application/json" },
          timeout: 30000,
          success: res => {
            const payload = res?.data ?? {};
            if (Number(res?.statusCode) >= 400 || Number(payload?.code) !== 0) {
              const error = new Error(
                payload?.message ||
                  `mylol 请求失败 (${res?.statusCode || 0})`
              );
              error.code = payload?.code || res?.statusCode;
              error.data = payload;
              reject(error);
              return;
            }
            resolve(payload);
          },
          fail: error => reject(error),
        });
      })
  );
}

// mylol check：解析召唤师 → puuid / re（大区路由）
async function mylolCheck({ gameName, tagLine }) {
  if (WECHAT_DIRECT_ENABLED) {
    const result = await invokeMylolCloudFunction({
      action: "check",
      gameName,
      tagLine,
    });
    if (!result || Number(result.code) !== 0) {
      throw new Error(result?.message || result?.msg || "mylol check 失败");
    }
    return result.data;
  }
  const response = await mylolBackendPost("/mylol-check", { gameName, tagLine });
  return response?.data;
}

// mylol summoner：获取玩家详情
async function mylolSummoner({ puuid, re }) {
  if (WECHAT_DIRECT_ENABLED) {
    const result = await invokeMylolCloudFunction({
      action: "summoner",
      puuid,
      re,
    });
    if (!result || Number(result.code) !== 0) {
      throw new Error(result?.message || result?.msg || "mylol summoner 失败");
    }
    return result.data;
  }
  const response = await mylolBackendPost("/mylol-summoner", { puuid, re });
  return response?.data;
}

// mylol matches：获取战绩列表（含完整 10 人 participants）
async function mylolMatches({ puuid, re, start = "0", tag = "" }) {
  if (WECHAT_DIRECT_ENABLED) {
    const result = await invokeMylolCloudFunction({
      action: "matches",
      puuid,
      re,
      start: String(start),
      tag,
    });
    if (!result || Number(result.code) !== 0) {
      throw new Error(result?.message || result?.msg || "mylol matches 失败");
    }
    return result.data;
  }
  const response = await mylolBackendPost("/mylol-matches", {
    puuid,
    re,
    start: String(start),
    tag,
  });
  return response?.data;
}

// mylol 身份缓存（puuid/re 是稳定标识，缓存 6 小时）
const mylolIdentityCache = new Map();
const MYLOL_IDENTITY_TTL = 6 * 60 * 60 * 1000;

async function mylolResolveIdentity({ gameName, tagLine }) {
  const key = `${String(gameName || "").trim()}#${String(tagLine || "").trim()}`.toLowerCase();
  const cached = mylolIdentityCache.get(key);
  if (cached && Date.now() - cached.at < MYLOL_IDENTITY_TTL) {
    return cached.data;
  }
  const checkData = await mylolCheck({ gameName, tagLine });
  if (!checkData?.puuid) {
    throw new Error("未找到该召唤师");
  }
  const identity = {
    puuid: String(checkData.puuid),
    re: String(checkData.re || ""),
    gameName: checkData.game_name || gameName,
    tagLine: checkData.tag_line || tagLine,
    regionName: checkData.region_name || "",
    arname: checkData.arname || "",
    profileIconId: String(checkData.profile_icon_id || ""),
    level: Number(checkData.level) || 0,
  };
  mylolIdentityCache.set(key, { at: Date.now(), data: identity });
  return identity;
}

// 把 mylol 的玩家数据归一成 Match-V5 的 participant
function normalizeMylolParticipant(player, options = {}) {
  const items = Array.isArray(player?.items) ? player.items : [];
  const spells = Array.isArray(player?.spells) ? player.spells : [];
  const augments = Array.isArray(player?.augment_ids) ? player.augment_ids : [];
  const damage = Number(player?.damage_dealt) || 0;
  const damageTaken = Number(player?.damage_taken) || 0;
  const teamDamageShare = Number(player?.team_damage_share) || 0;
  const teamDamageTakenShare = Number(player?.team_damage_taken_share) || 0;
  return {
    puuid: String(player?.puuid || ""),
    championId: Number(player?.champion_id) || 0,
    spell1Id: Number(spells[0]?.id) || 0,
    spell2Id: Number(spells[1]?.id) || 0,
    item0: Number(items[0]?.id) || 0,
    item1: Number(items[1]?.id) || 0,
    item2: Number(items[2]?.id) || 0,
    item3: Number(items[3]?.id) || 0,
    item4: Number(items[4]?.id) || 0,
    item5: Number(items[5]?.id) || 0,
    item6: Number(items[6]?.id) || 0,
    riotIdGameName: player?.game_name || "",
    riotIdTagline: player?.tag_line || "",
    summonerName: player?.display_name || `${player?.game_name || ""}#${player?.tag_line || ""}`,
    teamId: Number(player?.team_id) || 0,
    win: !!player?.win,
    kills: Number(player?.kills) || 0,
    deaths: Number(player?.deaths) || 0,
    assists: Number(player?.assists) || 0,
    champLevel: Number(player?.champion_level) || 0,
    totalDamageDealtToChampions: damage,
    physicalDamageDealtToChampions: damage,
    magicDamageDealtToChampions: 0,
    trueDamageDealtToChampions: 0,
    totalDamageTaken: damageTaken,
    physicalDamageTaken: damageTaken,
    magicDamageTaken: 0,
    trueDamageTaken: 0,
    goldEarned: Number(player?.gold) || 0,
    totalMinionsKilled: Number(player?.cs) || 0,
    visionScore: Number(player?.vision_score) || 0,
    pentaKills: 0,
    largestMultiKill: 0,
    largestKillingSpree: 0,
    // mylol 不返回控制时长：无该字段时不写入，详情页自动隐藏「控」（不再兜底成 0）
    ...(player?.time_ccing_others === undefined &&
    player?.timeCCingOthers === undefined
      ? {}
      : {
          timeCCingOthers:
            Number(player.time_ccing_others ?? player.timeCCingOthers) || 0,
        }),
    profileIcon: Number(player?.profile_icon_id) || 0,
    areaId: options.requestAreaId,
    haitunAreaId: options.requestAreaId,
    augments: augments.map(id => ({ id: Number(id) })),
    playerAugment1: Number(augments[0]) || undefined,
    playerAugment2: Number(augments[1]) || undefined,
    playerAugment3: Number(augments[2]) || undefined,
    playerAugment4: Number(augments[3]) || undefined,
    playerAugment5: Number(augments[4]) || undefined,
    playerAugment6: Number(augments[5]) || undefined,
    challenges: {
      teamDamagePercentage: teamDamageShare / 100,
      damageTakenOnTeamPercentage: teamDamageTakenShare / 100,
    },
  };
}

// 把 mylol 的单场数据归一成 Match-V5 的 match 结构
function buildMylolMatch(game, ctx) {
  const player = game?.player || {};
  const teams = Array.isArray(game?.teams) ? game.teams : [];
  // 收集所有参与者（player 本身 + teams[].participants[]）
  const allParticipants = [];
  // 先加 player（is_current=true 的被查询者）
  if (player?.puuid) {
    allParticipants.push(normalizeMylolParticipant(player, { requestAreaId: ctx.requestAreaId }));
  }
  // 再加 teams 里的所有人
  teams.forEach(team => {
    const teamParticipants = Array.isArray(team?.participants) ? team.participants : [];
    teamParticipants.forEach(p => {
      if (p?.puuid && p?.puuid !== player?.puuid) {
        allParticipants.push(
          normalizeMylolParticipant(p, { requestAreaId: ctx.requestAreaId })
        );
      }
    });
  });
  // 按 teamId 排序
  allParticipants.sort((a, b) => a.teamId - b.teamId);
  // 构建队伍统计
  const teamIds = [...new Set(allParticipants.map(p => p.teamId))];
  const teamsNormalized = teamIds.map(teamId => ({
    teamId,
    ...buildTeamInfo(allParticipants, teamId),
  }));

  return {
    gameId: String(game?.game_id || game?.match_id || ""),
    gameCreation: Number(game?.created_at) || 0,
    gameStartTimestamp: Number(game?.created_at) || 0,
    gameDuration: Number(game?.duration) || 0,
    queueId: Number(game?.queue_id) || 0,
    gameMode: game?.mode || "",
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: !!game?.win,
    // mylol 已经返回完整 10 人，不需要再补详情
    summaryOnly: false,
    participants: allParticipants,
    teams: teamsNormalized,
  };
}

// mylol 战绩分页
async function mylolHistoryPage({
  puuid,
  re,
  start = 0,
  ctx,
}) {
  const matchData = await mylolMatches({
    puuid,
    re,
    start: String(start),
    tag: "",
  });
  const games = Array.isArray(matchData?.games) ? matchData.games : [];
  const matches = games.map(game => buildMylolMatch(game, ctx)).filter(Boolean);
  // mylol 默认返回 20 场，没有明确的 hasMore 信号
  // 返回数量 >= 20 时认为可能还有更多
  return {
    matches,
    hasMore: games.length >= 20,
    rawCount: games.length,
    nextStartIdx: start + games.length,
  };
}

function unwrapWechatCloudResult(result, fallbackMessage) {
  if (!result || typeof result !== "object") {
    throw new Error(fallbackMessage);
  }
  if (Number(result.code) !== 0) {
    const error = new Error(
      result.message || result.msg || fallbackMessage
    );
    error.code = result.code;
    error.data = result;
    throw error;
  }
  return result.data;
}

function wxCloudIdentityKey(gameName, tagLine) {
  return `${String(gameName || "").trim()}#${String(tagLine || "").trim()}`.toLowerCase();
}

function wxCloudProfileIconId(profileIconUrl) {
  const matched = String(profileIconUrl || "").match(
    /\/(\d+)(?:\.(?:jpe?g|png|webp))?(?:\?.*)?$/i
  );
  return matched?.[1] || "";
}

function wxCloudGender(userGender) {
  const numeric = Number(userGender);
  if (numeric === 1) return "♂";
  if (numeric === 2) return "♀";
  const text = String(userGender || "").trim().toLowerCase();
  if (["1", "m", "male", "男"].includes(text)) return "♂";
  if (["2", "f", "female", "女"].includes(text)) return "♀";
  return "";
}

function normalizeWxCloudCareer(identity, profile, lol, tft) {
  const profileIconUrl = lol?.headUrl || identity.profileIconUrl || "";
  const gameName = lol?.gameName || identity.summonerName || "";
  return {
    gameName,
    profileIconId:
      wxCloudProfileIconId(profileIconUrl) || String(identity.profileIconId || ""),
    profileIconUrl,
    areaName: lol?.areaName || identity.areaName || "",
    onlineText:
      lol?.onlineText || (identity.isOnline ? "游戏在线" : "游戏离线"),
    onlineColor: lol?.onlineColor || "",
    level: profile?.level ?? "",
    latestLocation: profile?.latestLocation || "",
    ipUpdateTime: profile?.ipUpdateTime || "",
    communityLevel: profile?.communityLevel ?? "",
    communityLevelDesc: profile?.communityLevelInfo?.desc || "",
    gender: wxCloudGender(identity.userGender),
    isPrivate: !!lol?.isPrivate,
    lol: {
      rankInfo: lol?.rankInfo || "",
      gameMode: lol?.gameMode || "",
      totalGames: String(lol?.totalGames ?? ""),
      winRate: String(lol?.winRate ?? ""),
      mvpSvpCount: String(lol?.mvpSvpCount ?? ""),
      frequentChampions: (Array.isArray(lol?.frequentChampions)
        ? lol.frequentChampions
        : []
      )
        .map(champion => ({
          iconUrl: champion?.iconUrl || "",
          tag: champion?.tag || "",
        }))
        .filter(champion => champion.iconUrl),
    },
    tft: {
      rankInfo: tft?.rankInfo || "",
      totalGames: String(tft?.totalGames ?? ""),
      topCount: String(tft?.topCount ?? ""),
      top4Count: String(tft?.top4Count ?? ""),
      recentRank: String(tft?.recentRank ?? ""),
      collection: String(tft?.collection ?? ""),
      isPrivate: !!tft?.isPrivate,
    },
  };
}

async function safeWxCloudData(payload, fallbackMessage) {
  const result = await invokeWechatCloudFunction(payload);
  if (!result) return null;
  return unwrapWechatCloudResult(result, fallbackMessage);
}

async function wxCloudFetchCareer({ gameName, tagLine }) {
  const identity = await wxCloudResolveIdentity({ gameName, tagLine });
  if (!identity) return null;

  const cacheKey = wxCloudIdentityKey(gameName, tagLine);
  const cached = wxCloudCareerCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < WX_CLOUD_CAREER_CACHE_TTL) {
    return cached.career;
  }
  if (wxCloudCareerPending.has(cacheKey)) {
    return wxCloudCareerPending.get(cacheKey);
  }

  const pending = Promise.allSettled([
    safeWxCloudData(
      {
        path: "/api/user_profile",
        httpMethod: "POST",
        userId: identity.userId,
      },
      "查询战绩小助手玩家资料失败"
    ),
    safeWxCloudData(
      {
        path: "/api/home_card",
        httpMethod: "POST",
        scene: identity.scene,
      },
      "查询英雄联盟生涯失败"
    ),
    safeWxCloudData(
      {
        path: "/api/tft_card",
        httpMethod: "POST",
        scene: identity.scene,
        tftScene: identity.tftScene || identity.scene,
      },
      "查询云顶之弈生涯失败"
    ),
  ])
    .then(([profileResult, lolResult, tftResult]) => {
      const profile =
        profileResult.status === "fulfilled" ? profileResult.value : null;
      const lol = lolResult.status === "fulfilled" ? lolResult.value : null;
      const tft = tftResult.status === "fulfilled" ? tftResult.value : null;
      if (!profile && !lol && !tft) return null;
      const career = normalizeWxCloudCareer(identity, profile, lol, tft);
      wxCloudCareerCache.set(cacheKey, {
        career,
        cachedAt: Date.now(),
      });
      return career;
    })
    .finally(() => {
      wxCloudCareerPending.delete(cacheKey);
    });

  wxCloudCareerPending.set(cacheKey, pending);
  return pending;
}

// 生涯信息只用于等级/隐私/大区兜底，5 分钟内复用，避免每页都打 /haitun-profile
const CAREER_CACHE_TTL = 5 * 60 * 1000;
const careerCache = new Map();
const careerPending = new Map();

async function haitunFetchCareer({ gameName, tagLine }) {
  const cacheKey = `${String(gameName || "").trim()}#${String(
    tagLine || ""
  ).trim()}`;
  const hit = careerCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CAREER_CACHE_TTL) return hit.data;
  if (careerPending.has(cacheKey)) return careerPending.get(cacheKey);
  const pending = (async () => {
    try {
      if (WECHAT_DIRECT_ENABLED) {
        return await wxCloudFetchCareer({ gameName, tagLine });
      }
      const response = await haitunBackendPost("/haitun-profile", {
        gameName,
        tagLine,
      });
      return response?.data || null;
    } finally {
      careerPending.delete(cacheKey);
    }
  })().then(data => {
    careerCache.set(cacheKey, { at: Date.now(), data });
    return data;
  });
  careerPending.set(cacheKey, pending);
  return pending;
}

async function wxCloudResolveIdentity({ gameName, tagLine }) {
  const summonerName = tagLine
    ? `${String(gameName || "").trim()}#${String(tagLine || "").trim()}`
    : String(gameName || "").trim();
  if (!summonerName) {
    throw new Error("缺少召唤师名称");
  }

  const cacheKey = wxCloudIdentityKey(gameName, tagLine);
  if (wxCloudIdentityCache.has(cacheKey)) {
    return wxCloudIdentityCache.get(cacheKey);
  }
  if (wxCloudIdentityPending.has(cacheKey)) {
    return wxCloudIdentityPending.get(cacheKey);
  }

  const pending = (async () => {
    const result = await invokeWechatCloudFunction({
      path: "/api/summoner",
      httpMethod: "POST",
      summonerName,
    });
    if (!result) return null;
    let data;
    try {
      data = unwrapWechatCloudResult(result, "查询战绩小助手玩家信息失败");
    } catch (error) {
      // 关键字搜索只认 Riot ID：纯数字（掌盟 ID）查不到时用 by_id 兜底
      const rawName = String(gameName || "").trim();
      if (!/^\d{4,}$/.test(rawName)) throw error;
      const byId = await invokeWechatCloudFunction({
        path: "/api/summoner_by_id",
        httpMethod: "POST",
        lolId: rawName,
      });
      if (!byId) throw error;
      data = unwrapWechatCloudResult(byId, "查询战绩小助手玩家信息失败");
    }
    if (!data?.userId || !data?.scene) {
      throw new Error("战绩小助手未返回玩家身份，请确认召唤师名称");
    }
    const identity = {
      userId: String(data.userId),
      scene: String(data.scene),
      tftScene: String(data.tftScene || data.scene),
      summonerName: data.summonerName || summonerName,
      profileIconUrl: data.profileIconUrl || "",
      profileIconId:
        data.profileIconId || wxCloudProfileIconId(data.profileIconUrl),
      areaName: data.areaName || "",
      userGender: data.userGender,
      tier: data.tier || "",
      isOnline: !!data.isOnline,
    };
    wxCloudIdentityCache.set(cacheKey, identity);
    return identity;
  })().finally(() => {
    wxCloudIdentityPending.delete(cacheKey);
  });

  wxCloudIdentityPending.set(cacheKey, pending);
  return pending;
}

async function wxCloudHistoryPage({
  gameName,
  tagLine,
  startIdx = 0,
  pageSize = DEFAULT_HAITUN_HISTORY_PAGE_SIZE,
}) {
  const identity = await wxCloudResolveIdentity({ gameName, tagLine });
  if (!identity) return null;

  const safeStartIdx = Math.max(0, Number(startIdx) || 0);
  const safePageSize = normalizeHaitunHistoryPageSize(pageSize);
  const result = await invokeWechatCloudFunction({
    path: "/api/history",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.scene,
    page: 0,
    size: safePageSize,
    startIdx: safeStartIdx,
  });
  if (!result) return null;
  const list = unwrapWechatCloudResult(
    result,
    "获取战绩小助手完整历史失败"
  );
  if (!Array.isArray(list)) {
    throw new Error("战绩小助手历史数据格式错误");
  }
  return {
    code: 0,
    data: list,
    nextStartIdx: safeStartIdx + list.length,
    hasMore: list.length >= safePageSize,
  };
}

async function wxCloudDetail({ gameName, tagLine, summary }) {
  const identity = await wxCloudResolveIdentity({ gameName, tagLine });
  if (!identity) return null;

  const result = await invokeWechatCloudFunction({
    path: "/api/detail",
    httpMethod: "POST",
    userId: identity.userId,
    scene: identity.scene,
    gameId: summary.gameId,
    championBattleUrl: summary.championBattleUrl,
    briefData: summary,
  });
  if (!result) return null;
  const detail = unwrapWechatCloudResult(
    result,
    "获取战绩小助手对局详情失败"
  );
  if (!detail) {
    throw new Error("战绩小助手未返回对局详情");
  }
  return detail;
}

let loginPromise = null;

// 自动登录：并发请求共享同一次登录，避免重复登录把 token 顶掉
function ensureHaitunToken(force = false) {
  if (!force) {
    const cached = getCachedToken();
    if (cached) return Promise.resolve(cached);
  }
  if (!loginPromise) {
    const account = readAccount();
    loginPromise = rawPost("/rest/loginByName", {
      phoneRegionIndex: account.phoneRegionIndex,
      mobile: account.mobile,
      password: account.password,
    })
      .then(res => {
        const token = res?.data?.token || res?.token || "";
        if (!token) {
          throw new Error(res?.msg || "战绩小助手登录失败，请检查账号");
        }
        saveToken(token, res?.data?.tokenExpired);
        return token;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

// 业务请求：带 token；遇到 301（登录失效）自动重登并重试一次
async function haitunPost(path, extra = {}) {
  let token = await ensureHaitunToken();
  let res = await rawPost(path, extra, token);
  if (res?.code === 301) {
    token = await ensureHaitunToken(true);
    res = await rawPost(path, extra, token);
  }
  return res;
}

function expectData(res, fallbackMsg) {
  if (res?.code !== 0) {
    const err = new Error(res?.msg?.msg || res?.msg || fallbackMsg);
    err.code = res?.code;
    err.maintenance = res?.code === 888 || /维护/.test(String(err.message));
    throw err;
  }
  return res.data;
}

// areaId（数字/字符串）→ 项目内的 serverId 字符串（strid，如 HN1）
function serverIdOf(areaId) {
  const key = String(areaId ?? "");
  return areaMap?.[key]?.strid || areaMap?.[Number(key)]?.strid || key || "HN1";
}

// 大区名（如「艾欧尼亚」或数字 id）→ 小程序接口需要的数字 areaId
function resolveAreaId(areaId, fallback = "1") {
  if (areaId !== undefined && areaId !== null && areaId !== "") {
    // 已经是数字 id
    if (/^\d+$/.test(String(areaId))) return String(areaId);
    // 是 strid（如 HN1）或中文大区名，查 areaMap
    const found = Object.values(areaMap || {}).find(
      item => item?.strid === areaId || item?.name === areaId
    );
    if (found?.id) return String(found.id);
  }
  return fallback;
}

// 海豚接口会返回它自己私有的大区数字 id（合并大区，如联盟一区=80），areaMap 里没有，
// 直接透传会导致 serverIdOf 返回 "80"、handlerso1Data 的 platform2areaId["80"]=undefined，
// 记录的 areaId 丢失 → 列表「所属大区」空白。这里只用于页面展示，接口请求必须保留原始 id。
function normalizeAreaId(rawAreaId, fallbackAreaId) {
  const raw = String(rawAreaId ?? "");
  if (raw && areaMap?.[raw]) return raw;
  const fb = String(fallbackAreaId ?? "");
  return fb || raw;
}

// v2：旧 key（v1）里缓存的对象只有 5 个身份字段，缺 profileIconId/等级/段位，直接弃用
const SUMMONER_CACHE_KEY = "haitunSummonerCacheV2";
function getSummonerCache() {
  try {
    const obj = JSON.parse(uni.getStorageSync(SUMMONER_CACHE_KEY));
    return obj && typeof obj === "object" ? obj : {};
  } catch (error) {
    return {};
  }
}
function setSummonerCache(key, value) {
  const cache = getSummonerCache();
  cache[key] = value;
  uni.setStorageSync(SUMMONER_CACHE_KEY, JSON.stringify(cache));
}

// 地址7 & 地址8 统一走云函数解析身份（不再依赖已废弃的 /rest/loginByName + /rest/search）
async function haitunResolveIdentity({ gameName, tagLine }) {
  if (WECHAT_DIRECT_ENABLED) {
    return wxCloudResolveIdentity({ gameName, tagLine });
  }
  const response = await haitunBackendPost("/haitun-summoner", {
    gameName,
    tagLine,
  });
  return response?.data || null;
}

// 用云函数身份拼出与 /rest/search 最小字段集一致的结构：
// 云函数不返回 puuid/lolId/RANKED_*，puuid 用 scene 顶替（仅作对局内本人标识）。
async function buildSummonerFromCloud({ gameName, tagLine, areaId }) {
  const identity = await haitunResolveIdentity({ gameName, tagLine });
  if (!identity?.summonerName) throw new Error("未找到该召唤师");
  let career = null;
  try {
    career = await haitunFetchCareer({ gameName, tagLine });
  } catch (error) {
    console.log("云函数解析玩家生涯失败", error);
  }
  // 云函数返回的 summonerName 是掌盟昵称（可能不带 #编号），不能当 Riot ID 用；
  // 历史/详情接口仍要用用户原始输入的 gameName#tagLine 才能命中
  const [cloudName, cloudTag] = String(identity.summonerName || "").split("#");
  const areaName = identity.areaName || career?.areaName || "";
  // 优先使用云函数/profile 返回的真实大区（areaName），用户传入的 areaId 仅作兜底。
  // 用户可能选错大区（如选了诺克萨斯但实际在祖安），不能相信用户输入。
  let paramAreaId = resolveAreaId(areaName, "");
  if (!paramAreaId) paramAreaId = resolveAreaId(areaId, "1");
  const finalAreaId = normalizeAreaId(paramAreaId, paramAreaId);
  return {
    puuid: String(identity.scene || ""),
    lolId: "",
    areaId: finalAreaId,
    haitunAreaId: paramAreaId,
    serverId: serverIdOf(finalAreaId),
    gameName: gameName || cloudName,
    tagLine: tagLine || cloudTag || "",
    profileIconId: identity.profileIconId || career?.profileIconId || "",
    summonerLevel: career?.level ?? "",
    isHide: !!career?.isPrivate,
    career,
  };
}

/**
 * H5/小程序：先用 /haitun-summoner 解析身份（云函数 /api/summoner），
 * 再并行查 /haitun-profile 获取展示字段。profile 查不到（隐藏战绩等）
 * 不阻塞身份解析，后续仍可正常拉取战绩列表。
 */
async function buildSummonerFromProfile({ gameName, tagLine, areaId }) {
  // 先解析身份（/haitun-summoner → 云函数 /api/summoner），这一步不依赖 profile
  const identity = await haitunResolveIdentity({ gameName, tagLine });
  // 再查生涯（profile），失败不阻塞
  let career = null;
  try {
    career = await haitunFetchCareer({ gameName, tagLine });
  } catch (error) {
    console.log("查询战绩小助手玩家生涯失败，继续解析", error);
  }
  const areaName = identity?.areaName || career?.areaName || "";
  // 优先使用云函数/profile 返回的真实大区（areaName），用户传入的 areaId 仅作兜底。
  // 用户可能选错大区（如选了诺克萨斯但实际在祖安），不能相信用户输入。
  let paramAreaId = resolveAreaId(areaName, "");
  if (!paramAreaId) paramAreaId = resolveAreaId(areaId, "1");
  const finalAreaId = normalizeAreaId(paramAreaId, paramAreaId);
  return {
    puuid: String(identity?.scene || ""),
    lolId: "",
    areaId: finalAreaId,
    haitunAreaId: paramAreaId,
    serverId: serverIdOf(finalAreaId),
    gameName,
    tagLine: tagLine || "",
    summonerName: identity?.summonerName || career?.gameName || gameName,
    profileIconId:
      identity?.profileIconId || career?.profileIconId || "",
    profileIconUrl: career?.profileIconUrl || "",
    summonerLevel: career?.level ?? "",
    isHide: !!career?.isPrivate,
    career,
  };
}

/**
 * 解析召唤师 → { puuid, lolId, areaId, haitunAreaId, serverId, gameName, tagLine }
 * 结果按 `gameName#tagLine` 缓存（只缓存稳定的 puuid/lolId/areaId）
 *
 * 地址7 走 mylol 云函数（能查隐藏战绩），不再依赖 lol-zhangmeng-api。
 */
export async function haitunResolveSummoner({ gameName, tagLine, areaId }) {
  // 走 mylol 云函数解析身份
  const identity = await mylolResolveIdentity({ gameName, tagLine });
  const finalAreaId = identity.re || "";
  return {
    puuid: identity.puuid,
    lolId: "",
    areaId: finalAreaId,
    haitunAreaId: finalAreaId,
    serverId: identity.re || "",
    gameName: identity.gameName || gameName,
    tagLine: identity.tagLine || tagLine,
    profileIconId: identity.profileIconId || "",
    summonerLevel: identity.level || 0,
    isHide: false, // mylol 能查隐藏战绩，不需要标记为隐藏
    career: null,
  };
}

// 地址8 专用：不碰账号密码接口。App 直连模式用云函数 /api/summoner 拿 scene，
// H5/小程序直接用 /haitun-profile 的展示字段做身份（服务端取数时会自行解析 scene）
const CLOUD_SUMMONER_TTL = 10 * 60 * 1000;
const cloudSummonerCache = new Map();
const cloudSummonerPending = new Map();

export async function haitunResolveCloudSummoner({ gameName, tagLine, areaId }) {
  const key = `${gameName}#${tagLine || ""}@${areaId ?? ""}`;
  const hit = cloudSummonerCache.get(key);
  if (hit && Date.now() - hit.at < CLOUD_SUMMONER_TTL) return hit.data;
  if (cloudSummonerPending.has(key)) return cloudSummonerPending.get(key);
  const pending = (async () => {
    const data = WECHAT_DIRECT_ENABLED
      ? await buildSummonerFromCloud({ gameName, tagLine, areaId })
      : await buildSummonerFromProfile({ gameName, tagLine, areaId });
  // 优先使用云函数/profile 返回的真实大区（data 内已优先用 areaName 解析），
  // 用户传入的 areaId 仅作兜底。用户可能选错大区，不能相信用户输入。
  const fallbackAreaId = resolveAreaId(areaId);
  const haitunAreaId = resolveAreaId(data.areaId, fallbackAreaId);
  const finalAreaId = normalizeAreaId(haitunAreaId, fallbackAreaId);
    return {
      ...data,
      areaId: finalAreaId,
      haitunAreaId,
      serverId: serverIdOf(finalAreaId),
      gameName: data.gameName || gameName,
      tagLine: data.tagLine || tagLine,
    };
  })().then(data => {
    cloudSummonerCache.set(key, { at: Date.now(), data });
    return data;
  });
  cloudSummonerPending.set(key, pending);
  pending.finally(() => cloudSummonerPending.delete(key));
  return pending;
}

// 队伍统计：由 10 人 participants 汇总出 info（含伤害/承伤占比所需总量）
function buildTeamInfo(participants, teamId) {
  const mates = participants.filter(p => p.teamId === teamId);
  const sum = key =>
    mates.reduce((acc, p) => acc + (Number(p?.[key]) || 0), 0);
  return {
    kills: sum("kills"),
    deaths: sum("deaths"),
    assists: sum("assists"),
    damageDealtToChampions: sum("totalDamageDealtToChampions"),
    damageTaken: sum("totalDamageTaken"),
  };
}

// 把 /rest/gameInfo 的 wins/loses 两套 list 归一成 Riot Match-V5 的 participants
function normalizeParticipants(data) {
  const wins = data?.wins?.list ?? [];
  const loses = data?.loses?.list ?? [];
  const participants = [];
  wins.forEach(p =>
    participants.push(normalizeParticipant(p, true))
  );
  loses.forEach(p =>
    participants.push(normalizeParticipant(p, false))
  );
  return participants;
}

function normalizeParticipant(p, win) {
  const teamId = p?.teamId ?? (win ? 100 : 200);
  return {
    ...p,
    // 小程序字段 → Match-V5 字段
    puuid: p?.puuid2 || p?.puuid || "",
    championId: p?.cId ?? p?.championId ?? 0,
    spell1Id: p?.spell1Id ?? p?.summoner1Id,
    spell2Id: p?.spell2Id ?? p?.summoner2Id,
    riotIdGameName: p?.riotIdName || p?.riotIdTagline || p?.summonerName || "",
    riotIdTagline: p?.riotIdTagline || "",
    win: typeof p?.win === "boolean" ? p.win : win,
    teamId,
    profileIcon: p?.profileIcon ?? p?.profileIconId,
    // 详情页沿用 handlerso1Data 的展示字段口径（攻/承 = 三类伤害之和）
    damageAll:
      (Number(p?.physicalDamageDealtToChampions) || 0) +
      (Number(p?.magicDamageDealtToChampions) || 0) +
      (Number(p?.trueDamageDealtToChampions) || 0),
    bearingInjuries:
      (Number(p?.physicalDamageTaken) || 0) +
      (Number(p?.magicDamageTaken) || 0) +
      (Number(p?.trueDamageTaken) || 0),
    // 部分对局无 challenges，这里按队伍占比补齐，供统计/高亮使用
    challenges: {
      ...(p?.challenges || {}),
      teamDamagePercentage: Number(p?.challenges?.teamDamagePercentage) || 0,
      damageTakenOnTeamPercentage:
        Number(p?.challenges?.damageTakenOnTeamPercentage) || 0,
    },
  };
}

// 把队伍总量回填成每个 participant 的伤害占比（详情接口本身不给这两个占比字段）
function backfillDamageShares(participants, teams) {
  const teamTotals = {};
  (teams || []).forEach(t => {
    teamTotals[t.teamId] = t;
  });
  if (!Object.keys(teamTotals).length) return;
  participants.forEach(p => {
    const total = teamTotals[p.teamId];
    if (!total) return;
    if (total.damageDealtToChampions > 0) {
      p.challenges.teamDamagePercentage =
        (Number(p.totalDamageDealtToChampions) || 0) /
        total.damageDealtToChampions;
    }
    if (total.damageTaken > 0) {
      p.challenges.damageTakenOnTeamPercentage =
        (Number(p.totalDamageTaken) || 0) / total.damageTaken;
    }
  });
}

// 结合 gameLists 的概要 + gameInfo 的详情，组装成一条 Match-V5 对局
// 概要里的海克斯强化（playerAugment1-4，gameInfo 不返回）合并进自己的 participant，
// 保证列表页的海克斯展示不丢
async function buildPublicMatch(summary, ctx) {
  const detailRes = await haitunPost("/rest/gameInfo", {
    gameId: String(summary.gameId),
    region: "cn",
    areaId: String(ctx.requestAreaId || ctx.areaId),
    name: ctx.lolId || ctx.gameName,
    gameCreation: String(summary.gameCreation || ""),
  });
  let participants = [];
  let teams = [];
  if (detailRes?.code === 0 && detailRes.data) {
    participants = normalizeParticipants(detailRes.data);
    const teamIds = [...new Set(participants.map(p => p.teamId))];
    teams = teamIds.map(teamId => ({ teamId, ...buildTeamInfo(participants, teamId) }));
  } else {
    // 详情不可用：用概要构造一条只有"自己"的 participants，保证列表不为空
    participants = [
      normalizeParticipant(
        {
          puuid2: ctx.puuid,
          cId: summary.championId,
          spell1Id: summary.summoner1Id,
          spell2Id: summary.summoner2Id,
          riotIdName: ctx.gameName,
          riotIdTagline: ctx.tagLine,
          kills: summary.kills,
          deaths: summary.deaths,
          assists: summary.assists,
          playerAugment1: summary.playerAugment1,
          playerAugment2: summary.playerAugment2,
          playerAugment3: summary.playerAugment3,
          playerAugment4: summary.playerAugment4,
          areaId: ctx.requestAreaId,
          teamId: 100,
        },
        !!summary.win
      ),
    ];
  }

  // 用队伍总量回填伤害占比（详情接口本身不给这两个占比字段）
  backfillDamageShares(participants, teams);

  // 详情页高亮标记：攻/承/人头/助攻全场最高（与列表 handlerso1Data 的口径一致）
  if (participants.length > 1) {
    const maxIndexBy = key => {
      let index = 0;
      participants.forEach((p, i) => {
        if ((Number(p?.[key]) || 0) > (Number(participants[index]?.[key]) || 0)) {
          index = i;
        }
      });
      return index;
    };
    const damageMaxIndex = maxIndexBy("damageAll");
    const defenseMaxIndex = maxIndexBy("bearingInjuries");
    const killsMaxIndex = maxIndexBy("kills");
    const assistsMaxIndex = maxIndexBy("assists");
    participants[damageMaxIndex].damageMax = true;
    participants[defenseMaxIndex].defenseMax = true;
    participants[killsMaxIndex].killsMax = true;
    participants[assistsMaxIndex].assistsMax = true;
  }

  // 概要里的海克斯强化合并进自己的 participant（gameInfo 不返回这些字段）
  const mine = participants.find(p => p.puuid === ctx.puuid);
  if (mine) {
    [
      "playerAugment1",
      "playerAugment2",
      "playerAugment3",
      "playerAugment4",
    ].forEach(key => {
      if (mine[key] === undefined && summary[key] !== undefined) {
        mine[key] = summary[key];
      }
    });
  }

  return {
    gameId: summary.gameId,
    gameCreation: summary.gameCreation,
    gameStartTimestamp: summary.gameCreation,
    gameDuration: summary.gameDuration,
    queueId: Number(summary.queueId) || officialQueueId(summary.gameModeId),
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: !!summary.win,
    championId: summary.championId,
    teams,
    participants,
  };
}

// 控制并发，避免一次 20 场详情把接口打爆
async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await mapper(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

function splitRiotId(value) {
  const text = String(value || "");
  const index = text.lastIndexOf("#");
  if (index <= 0) return { gameName: text, tagLine: "" };
  return {
    gameName: text.slice(0, index),
    tagLine: text.slice(index + 1),
  };
}

function officialQueueId(gameModeId) {
  const mode = Number(gameModeId);
  // 云函数使用 LOL 客户端 gameModeId；页面沿用 Match-V5 queueId。
  if (mode === 40) return 2400;
  if (mode === 36) return 1700;
  if (mode === 2) return 31;
  return mode || 0;
}

function normalizeOfficialParticipant(source, options = {}) {
  const riotId = splitRiotId(source?.summonerName);
  const items = Array.isArray(source?.items) ? source.items : [];
  const augments = Array.isArray(source?.augments) ? source.augments : [];
  const damage = Number(source?.damage) || 0;
  const damageTaken = Number(source?.damageTaken) || 0;
  const damagePercent = Number.parseFloat(source?.damagePercent) || 0;
  const damageTakenPercent =
    Number.parseFloat(source?.damageTakenPercent) || 0;
  return {
    puuid: options.puuid || source?.puuid || "",
    championId: Number(source?.champion?.id ?? source?.championId) || 0,
    spell1Id: Number(source?.spells?.[0] ?? source?.spell1Id) || 0,
    spell2Id: Number(source?.spells?.[1] ?? source?.spell2Id) || 0,
    item0: Number(items[0]) || 0,
    item1: Number(items[1]) || 0,
    item2: Number(items[2]) || 0,
    item3: Number(items[3]) || 0,
    item4: Number(items[4]) || 0,
    item5: Number(items[5]) || 0,
    item6: Number(items[6]) || 0,
    riotIdGameName: riotId.gameName,
    riotIdTagline: riotId.tagLine,
    summonerName: source?.summonerName || "",
    teamId: Number(source?.teamId) || 0,
    win: !!options.win,
    // /api/detail 只对被查询者返回 isMvp/isSvp，其他人无此字段则不展示
    wasMvp: source?.isMvp ? "mvp" : undefined,
    wasSvp: source?.isSvp ? "svp" : undefined,
    kills: Number(source?.kills) || 0,
    deaths: Number(source?.deaths) || 0,
    assists: Number(source?.assists) || 0,
    champLevel: Number(source?.champLevel) || 0,
    totalDamageDealtToChampions: damage,
    physicalDamageDealtToChampions: damage,
    magicDamageDealtToChampions: 0,
    trueDamageDealtToChampions: 0,
    // 详情页「攻」读 damageAll（与 handlerso1Data 的口径保持一致）
    damageAll: damage,
    totalDamageTaken: damageTaken,
    physicalDamageTaken: damageTaken,
    magicDamageTaken: 0,
    trueDamageTaken: 0,
    // 详情页「承」读 bearingInjuries
    bearingInjuries: damageTaken,
    goldEarned: Number(source?.gold) || 0,
    totalGoldEarned: Number(source?.gold) || 0,
    totalMinionsKilled: Number(source?.cs) || 0,
    neutralMinionsKilled: Number(source?.neutralMinionsKilled) || 0,
    visionScore: Number(source?.visionScore) || 0,
    wardPlaced: Number(source?.wardPlaced) || 0,
    wardKilled: Number(source?.wardKilled) || 0,
    turretsKilled: Number(source?.turretsKilled) || 0,
    largestMultiKill: Number(source?.largestMultiKill) || 0,
    largestKillingSpree: Number(source?.largestKillingSpree) || 0,
    pentaKills: Number(source?.largestMultiKill) >= 5 ? 1 : 0,
    // 掌盟详情不返回控制时长：无该字段时不写入，详情页自动隐藏「控」
    ...(source?.timeCCingOthers === undefined ||
    source?.timeCCingOthers === null
      ? {}
      : { timeCCingOthers: Number(source.timeCCingOthers) || 0 }),
    // 对局评分、治疗量、参团率（详情页补充展示）
    score: source?.score ?? "",
    heal: Number(source?.heal) || 0,
    joinGroupPercent: source?.joinGroupPercent || "",
    profileIcon: Number(source?.profileIconId) || 0,
    areaId: options.requestAreaId,
    haitunAreaId: options.requestAreaId,
    augments,
    playerAugment1: Number(augments[0]?.id) || undefined,
    playerAugment2: Number(augments[1]?.id) || undefined,
    playerAugment3: Number(augments[2]?.id) || undefined,
    playerAugment4: Number(augments[3]?.id) || undefined,
    playerAugment5: Number(augments[4]?.id) || undefined,
    playerAugment6: Number(augments[5]?.id) || undefined,
    challenges: {
      teamDamagePercentage: damagePercent / 100,
      damageTakenOnTeamPercentage: damageTakenPercent / 100,
    },
  };
}

// 掌盟详情自带的队伍维度统计字段 → 统一成英文键名，合并进 match.teams
function buildOfficialTeamExtras(detail) {
  const fieldMap = {
    teamGold: "gold",
    teamDamage: "damage",
    teamTurrets: "turrets",
    teamDragons: "dragons",
    teamBarons: "barons",
    teamHeralds: "heralds",
    teamHorde: "horde",
    teamInhibitors: "inhibitors",
  };
  const extras = {};
  Object.keys(fieldMap).forEach(sourceKey => {
    const map = detail?.[sourceKey];
    if (!map || typeof map !== "object") return;
    Object.keys(map).forEach(teamId => {
      extras[teamId] = extras[teamId] || {};
      extras[teamId][fieldMap[sourceKey]] = Number(map[teamId]) || 0;
    });
  });
  return extras;
}

// 标记全场最高的攻/承/人头/助攻（全员无数据时不标记，避免误标）
function markTeamMaxFlags(participants) {
  if (participants.length <= 1) return;
  const markMax = (key, flag) => {
    let maxIndex = -1;
    let maxValue = 0;
    participants.forEach((player, index) => {
      const value = Number(player?.[key]) || 0;
      if (value > maxValue) {
        maxValue = value;
        maxIndex = index;
      }
    });
    if (maxIndex >= 0) {
      participants[maxIndex][flag] = true;
    }
  };
  markMax("damageAll", "damageMax");
  markMax("bearingInjuries", "defenseMax");
  markMax("kills", "killsMax");
  markMax("assists", "assistsMax");
}

function buildOfficialMatch(summary, detail, ctx) {
  const selfTeamId = Number(detail?.teamId) || 0;
  const selfWin = !!summary?.win;
  const self = normalizeOfficialParticipant(
    {
      ...detail,
      puuid: ctx.puuid,
      teamId: selfTeamId,
      summonerName:
        detail?.summonerName || `${ctx.gameName || ""}#${ctx.tagLine || ""}`,
    },
    {
      puuid: ctx.puuid,
      win: selfWin,
      requestAreaId: ctx.requestAreaId,
    }
  );
  const others = (detail?.otherParticipants || []).map((participant, index) => {
    const teamId = Number(participant?.teamId) || 0;
    return normalizeOfficialParticipant(
      {
        ...participant,
        puuid: `official:${summary.gameId}:${teamId}:${index}`,
      },
      {
        puuid: `official:${summary.gameId}:${teamId}:${index}`,
        win: teamId === selfTeamId ? selfWin : !selfWin,
        requestAreaId: ctx.requestAreaId,
      }
    );
  });
  const participants = [self, ...others].sort(
    (left, right) => left.teamId - right.teamId
  );
  const teamIds = [...new Set(participants.map(p => p.teamId))];
  // 队伍统计：击杀/伤害来自 10 人汇总，金币/推塔/大小龙/先锋/巢虫/水晶来自掌盟详情
  const teamExtras = buildOfficialTeamExtras(detail);
  const teams = teamIds.map(teamId => ({
    teamId,
    ...buildTeamInfo(participants, teamId),
    ...(teamExtras[String(teamId)] || {}),
  }));
  backfillDamageShares(participants, teams);
  // 全场最高的攻/承/人头/助攻，详情页头像下展示对应荣誉图标
  markTeamMaxFlags(participants);

  return {
    gameId: summary.gameId,
    gameCreation: summary.gameCreation,
    gameStartTimestamp: summary.gameCreation,
    gameDuration:
      Number(detail?.gameDuration) || Number(summary?.gameDuration) || 0,
    queueId: officialQueueId(summary?.gameModeId ?? detail?.gameModeId),
    gameMode: summary?.gameMode,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: selfWin,
    score: detail?.score ?? summary?.score,
    championId: Number(summary?.champion?.id ?? detail?.champion?.id) || 0,
    teams,
    participants,
  };
}

// 地址8列表提速：/api/history 概要没有装备/伤害数值/其他9人，直接用概要组一条
// 只有自己的对局，不再逐场调 /api/detail（每页省 10 次请求）。
// 缺失的数据由列表/详情页隐藏；点开单局详情时再用 haitunHistoryEnrichMatchDetail 补全。
function buildSummaryMatch(summary, ctx) {
  const championId = Number(summary.champion?.id) || 0;
  const augmentIds = (Array.isArray(summary.augmentIds) ? summary.augmentIds : [])
    .map(id => Number(id))
    .filter(id => id > 0);
  return {
    gameId: summary.gameId,
    gameCreation: summary.gameCreation,
    gameStartTimestamp: summary.gameCreation,
    gameDuration: Number(summary.gameDuration) || 0,
    queueId: officialQueueId(summary.gameModeId),
    gameMode: summary.gameMode,
    gameModeId: summary.gameModeId,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: !!summary.win,
    // 战绩小助手的对局评分（如 "9.5"），历史列表 KDA 后展示
    score: summary.score,
    championId,
    championBattleUrl: summary.championBattleUrl,
    // 标记：该局只有概要数据，详情页需再查一次 /api/detail 补全 10 人
    summaryOnly: true,
    participants: [
      {
        puuid: ctx.puuid,
        championId,
        riotIdGameName: ctx.gameName || "",
        riotIdTagline: ctx.tagLine || "",
        win: !!summary.win,
        teamId: 100,
        kills: Number(summary.kills) || 0,
        deaths: Number(summary.deaths) || 0,
        assists: Number(summary.assists) || 0,
        pentaKills: summary.pentaKill ? 1 : 0,
        // MVP/SVP 标记，沿用地址1的 "mvp"/"svp" 字符串约定（HeroAvatar/统计都按此判断）
        wasMvp: summary.isMvp ? "mvp" : "",
        wasSvp: summary.isSvp ? "svp" : "",
        // 概要自带的表现标记：最大伤害/承伤/人头/助攻/治疗、超神、三/四杀
        damageMax: !!summary.mostDamage,
        defenseMax: !!summary.mostDamageTaken,
        killsMax: !!summary.mostKills,
        assistsMax: !!summary.mostAssists,
        healMax: !!summary.mostHeal,
        godLike: !!summary.godLike,
        tripleKills: summary.tripleKill ? 1 : 0,
        quadraKills: summary.quadraKill ? 1 : 0,
        playerAugment1: augmentIds[0],
        playerAugment2: augmentIds[1],
        playerAugment3: augmentIds[2],
        playerAugment4: augmentIds[3],
        playerAugment5: augmentIds[4],
        playerAugment6: augmentIds[5],
        areaId: ctx.requestAreaId,
        haitunAreaId: ctx.requestAreaId,
        challenges: {},
      },
    ],
  };
}

// 地址7列表提速：只用 /rest/gameLists 概要组一条只有自己的对局（summaryOnly），
// 不再逐场调 /rest/gameInfo；点开单局详情时再由 haitunHistoryEnrichMatchDetail 补全 10 人。
function buildPublicSummaryMatch(summary, ctx) {
  const championId = Number(summary.championId) || 0;
  const augmentIds = [
    summary.playerAugment1,
    summary.playerAugment2,
    summary.playerAugment3,
    summary.playerAugment4,
    summary.playerAugment5,
    summary.playerAugment6,
  ]
    .map(id => Number(id) || 0)
    .filter(id => id > 0);
  return {
    gameId: summary.gameId,
    gameCreation: summary.gameCreation,
    gameStartTimestamp: summary.gameCreation,
    gameDuration: Number(summary.gameDuration) || 0,
    queueId: Number(summary.queueId) || officialQueueId(summary.gameModeId),
    gameModeId: summary.gameModeId,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: !!summary.win,
    score: summary.score,
    championId,
    // 标记：该局只有 gameLists 概要，详情页需再调一次 /rest/gameInfo 补全 10 人
    summaryOnly: true,
    summarySource: "public",
    participants: [
      {
        puuid: ctx.puuid,
        championId,
        spell1Id: summary.summoner1Id,
        spell2Id: summary.summoner2Id,
        item0: summary.item0,
        item1: summary.item1,
        item2: summary.item2,
        item3: summary.item3,
        item4: summary.item4,
        item5: summary.item5,
        item6: summary.item6,
        perks: summary.perks,
        riotIdGameName: ctx.gameName || "",
        riotIdTagline: ctx.tagLine || "",
        win: !!summary.win,
        teamId: 100,
        kills: Number(summary.kills) || 0,
        deaths: Number(summary.deaths) || 0,
        assists: Number(summary.assists) || 0,
        pentaKills: Number(summary.pentaKills) || 0,
        tripleKills: Number(summary.tripleKills) || 0,
        quadraKills: Number(summary.quadraKills) || 0,
        playerAugment1: augmentIds[0],
        playerAugment2: augmentIds[1],
        playerAugment3: augmentIds[2],
        playerAugment4: augmentIds[3],
        playerAugment5: augmentIds[4],
        playerAugment6: augmentIds[5],
        // 概要没有伤害/控制数据，详情页按 summaryOnly 隐藏（补 0 避免算出 NaN）
        physicalDamageDealtToChampions: 0,
        magicDamageDealtToChampions: 0,
        trueDamageDealtToChampions: 0,
        physicalDamageTaken: 0,
        magicDamageTaken: 0,
        trueDamageTaken: 0,
        totalDamageDealtToChampions: 0,
        totalDamageTaken: 0,
        areaId: ctx.requestAreaId,
        haitunAreaId: ctx.requestAreaId,
        challenges: {},
      },
    ],
  };
}

async function haitunOfficialHistoryPage({
  gameName,
  tagLine,
  startIdx = 0,
  pageSize = DEFAULT_HAITUN_HISTORY_PAGE_SIZE,
}) {
  // 上游云函数单次最多返回 10 条：pageSize 传大值时仍只回 10 条，且后端
  // hasMore 按「返回条数 >= 请求 pageSize」计算会误判为 false。
  // 这里统一固定 10 条/次，需要更多数据由 haitunHistoryFetchPlayerFull
  // 循环递增 startIdx 分页拉取。
  const safePageSize = DEFAULT_HAITUN_HISTORY_PAGE_SIZE;
  if (WECHAT_DIRECT_ENABLED) {
    const cloudPage = await wxCloudHistoryPage({
      gameName,
      tagLine,
      startIdx,
      pageSize: safePageSize,
    });
    return {
      list: cloudPage.data,
      nextStartIdx: cloudPage.nextStartIdx,
      hasMore: cloudPage.hasMore,
    };
  }
  const response = await haitunBackendPost("/haitun-history", {
    gameName,
    tagLine,
    startIdx: Math.max(0, Number(startIdx) || 0),
    pageSize: safePageSize,
  });
  return {
    list: Array.isArray(response?.data) ? response.data : [],
    nextStartIdx:
      Number(response?.nextStartIdx) ||
      Math.max(0, Number(startIdx) || 0) +
        (Array.isArray(response?.data) ? response.data.length : 0),
    hasMore: response?.hasMore === true,
  };
}

async function haitunOfficialDetail({
  gameName,
  tagLine,
  summary,
}) {
  if (WECHAT_DIRECT_ENABLED) {
    return wxCloudDetail({
      gameName,
      tagLine,
      summary,
    });
  }
  const response = await haitunBackendPost("/haitun-detail", {
    gameName,
    tagLine,
    gameId: summary.gameId,
    championBattleUrl: summary.championBattleUrl,
    briefData: summary,
  });
  return response?.data;
}

/**
 * 概要对局的详情补全（地址7 & 地址8 统一调云函数 /api/detail）：
 * 列表里只有概要数据（summaryOnly），点开单局详情时再补全成 10 人完整 Match-V5。
 * match：列表里的 summaryOnly 对局（可被 handlerso1Data 加工过，但需保留 gameId）；
 * player：玩家上下文 { puuid, serverId, areaId, haitunAreaId, lolId, gameName, tagLine, nameInfoNew }。
 * 非概要对局原样返回；补全失败抛错由调用方决定回退展示。
 */
export async function haitunHistoryEnrichMatchDetail(match, player = {}) {
  if (!match?.gameId || !match?.summaryOnly) return match;
  let { gameName, tagLine } = player;
  if (!gameName) {
    const split = splitRiotId(player.nameInfoNew);
    gameName = split.gameName;
    tagLine = tagLine || split.tagLine;
  }
  const paramAreaId = resolveAreaId(player.haitunAreaId ?? player.areaId);
  const viewAreaId = normalizeAreaId(player.areaId, paramAreaId);
  const ctx = {
    puuid: player.puuid,
    serverId: player.serverId || serverIdOf(viewAreaId),
    areaId: viewAreaId,
    requestAreaId: paramAreaId,
    lolId: player.lolId,
    gameName,
    tagLine,
  };

  // 地址7 & 地址8 统一调云函数 /api/detail 补全 10 人数据
  const summary = {
    gameId: match.gameId,
    gameCreation: match.gameCreation ?? match.gameStartTimestamp,
    gameModeId: match.gameModeId,
    gameMode: match.gameMode,
    win: match.win,
    championId: match.championId,
    championBattleUrl: match.championBattleUrl,
  };
  // 还原概要里的海克斯强化
  (Array.isArray(match.augmentIds) ? match.augmentIds : [])
    .slice(0, 6)
    .forEach((id, index) => {
      summary[`playerAugment${index + 1}`] = id;
    });
  const detail = await haitunOfficialDetail({ gameName, tagLine, summary });
  if (!detail) return match;
  return buildOfficialMatch(summary, detail, ctx);
}

/**
 * 地址8完整历史分页：默认每页 10 条，可通过 pageSize 指定，使用 startIdx 游标。
 */
export async function haitunHistoryMatchPageWithMeta({
  puuid,
  serverId,
  startIdx = 0,
  lolId,
  areaId,
  haitunAreaId,
  displayAreaId,
  gameName,
  tagLine,
  queueId = 0,
  pageSize = DEFAULT_HAITUN_HISTORY_PAGE_SIZE,
}) {
  const paramAreaId = resolveAreaId(haitunAreaId ?? areaId);
  const viewAreaId = normalizeAreaId(displayAreaId ?? areaId, paramAreaId);
  const page = await haitunOfficialHistoryPage({
    gameName,
    tagLine,
    startIdx,
    pageSize,
  });
  const ctx = {
    puuid,
    serverId: serverId || serverIdOf(viewAreaId),
    areaId: viewAreaId,
    requestAreaId: paramAreaId,
    lolId,
    gameName,
    tagLine,
  };
  // 只用概要组局，不再逐场查详情；缺的数据由页面隐藏或详情页按需补全
  const matches = page.list.map(summary => buildSummaryMatch(summary, ctx));
  const usableMatches = matches.filter(Boolean);
  return {
    matches:
      Number(queueId) > 0
        ? usableMatches.filter(match => Number(match.queueId) === Number(queueId))
        : usableMatches,
    hasMore: page.hasMore,
    rawCount: page.list.length,
    nextStartIdx: page.nextStartIdx,
    source: "official",
  };
}

/**
 * 地址7 战绩分页：走 mylol 云函数 matches 接口，使用 start 游标。
 * page 参数被转换为 start = (page - 1) * size，保持与页面滚动加载兼容。
 * mylol 一次返回完整 10 人 participants，不需要再逐场查 detail。
 *
 * 注意：地址7的 puuid 和 serverId 来自 mylol check（不是 lol-zhangmeng-api 的 scene），
 * serverId 存的是 mylol 的 re 值（如 CQ100），直接传给 mylol matches 使用。
 */
export async function haitunMatchPage({
  puuid,
  serverId,
  page = 1,
  size = 20,
  lolId,
  areaId,
  haitunAreaId,
  displayAreaId,
  gameName,
  tagLine,
  queueId = 0,
}) {
  const paramAreaId = resolveAreaId(haitunAreaId ?? areaId);
  const viewAreaId = normalizeAreaId(displayAreaId ?? areaId, paramAreaId);
  // mylol 的 matches 接口固定返回 20 场，用 start 游标分页（不传 size）
  // page 从1开始，转换为 start 游标
  const mylolPageSize = 20;
  const startIdx = (Math.max(1, Number(page) || 1) - 1) * mylolPageSize;

  // mylol 需要 puuid 和 re（大区路由）。
  // puuid 直接用传入的（来自 mylol check），re 用 serverId（haitunFetchPlayerFull 存的是 re）
  const re = String(serverId || haitunAreaId || areaId || "");
  const ctx = {
    puuid,
    serverId: re,
    areaId: viewAreaId,
    requestAreaId: paramAreaId,
    gameName,
    tagLine,
  };
  const pageResult = await mylolHistoryPage({
    puuid,
    re,
    start: startIdx,
    ctx,
  });
  let matches = pageResult.matches;
  // 按 queueId 过滤
  if (Number(queueId) > 0) {
    matches = matches.filter(m => Number(m.queueId) === Number(queueId));
  }
  return matches;
}

/**
 * 地址7 分页（带元信息）：走 mylol 云函数 matches。
 */
export async function haitunMatchPageWithMeta(options) {
  const matches = await haitunMatchPage(options);
  // mylol 固定每次返回 20 场，分页大小不受 DEFAULT_HAITUN_HISTORY_PAGE_SIZE（10）截断
  const mylolPageSize = 20;
  return {
    matches,
    hasMore: matches.length >= mylolPageSize,
    rawCount: matches.length,
    nextStartIdx: (Math.max(1, Number(options?.page) || 1) - 1) * mylolPageSize + matches.length,
    source: "mylol",
  };
}

// 计算多场汇总（伤害/承伤占比），对齐 handlerso1Data 的 statistics.summary
function buildStatistics(matchHistory, puuid) {
  const damageShares = [];
  const takenShares = [];
  matchHistory.forEach(match => {
    const mine = (match.participants || []).find(p => p?.puuid === puuid);
    const d = Number(mine?.challenges?.teamDamagePercentage);
    const t = Number(mine?.challenges?.damageTakenOnTeamPercentage);
    if (Number.isFinite(d) && d > 0) damageShares.push(d);
    if (Number.isFinite(t) && t > 0) takenShares.push(t);
  });
  const averageOf = list =>
    list.length ? list.reduce((a, b) => a + b, 0) / list.length : undefined;
  if (!matchHistory.length) return undefined;
  return {
    summary: {
      count: matchHistory.length,
      averageDamageDealtToChampionShareOfTeam: averageOf(damageShares),
      averageDamageTakenShareOfTeam: averageOf(takenShares),
    },
  };
}

// 取最近一局的时间戳（毫秒）。matchHistory 调用方一般已按时间倒序，
// 这里仍遍历取最大值兜底，并兼容秒级时间戳/字符串格式。
function getLatestMatchTime(matchHistory) {
  let latest = 0;
  (matchHistory || []).forEach(match => {
    const raw = match?.gameStartTimestamp ?? match?.gameCreation;
    if (raw === undefined || raw === null || raw === "") return;
    const numeric = Number(raw);
    let time;
    if (Number.isFinite(numeric) && numeric > 0) {
      time = numeric > 1e12 ? numeric : numeric * 1000;
    } else {
      time = new Date(String(raw).replace(/-/g, "/")).getTime();
    }
    if (Number.isFinite(time) && time > latest) latest = time;
  });
  return latest || null;
}

/** mylol 排位队列中文名（与地址6/9 保持一致） */
const MYLOL_RANK_QUEUE_LABEL = {
  JADE_RANKED_SOLO_5X5: "单双排",
  RANKED_SOLO_5X5: "单双排",
  RANKED_FLEX_SR: "灵活组排",
  RANKED_FLEX_TT: "灵活组排",
  RANKED_TFT: "云顶排位",
  RANKED_TFT_TURBO: "云顶狂暴",
  RANKED_TFT_DOUBLE_UP: "双人云顶",
  RANKED_PREMADE_5X5: "五人排位",
};

/** mylol 排位队列展示顺序 */
const MYLOL_RANK_QUEUE_ORDER = [
  "JADE_RANKED_SOLO_5X5",
  "RANKED_SOLO_5X5",
  "RANKED_FLEX_SR",
  "RANKED_FLEX_TT",
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
  "RANKED_PREMADE_5X5",
];

/** 已废弃的队列：接口仍返回占位（全 0），不展示 */
const MYLOL_LEGACY_RANK_QUEUES = ["RANKED_PREMADE_5X5", "RANKED_TEAM_5X5"];

/**
 * 把 mylol summoner 接口的 ranked_stats.queues 转成卡片「各队列段位」区块的数据。
 * 与地址6 wuwanRankedQueueList / 地址9 jccRankedQueueList 格式对齐，
 * 含未定级/0 场队列（页面会展示成「未定级 0场」）。
 */
function mylolRankedQueueList(queues) {
  if (!Array.isArray(queues)) return [];
  const list = queues
    .filter(q => q && q.queueType && !MYLOL_LEGACY_RANK_QUEUES.includes(q.queueType))
    .slice()
    .sort((a, b) => {
      const orderA = MYLOL_RANK_QUEUE_ORDER.indexOf(a.queueType);
      const orderB = MYLOL_RANK_QUEUE_ORDER.indexOf(b.queueType);
      return (orderA < 0 ? 99 : orderA) - (orderB < 0 ? 99 : orderB);
    })
    .map(q => {
      const wins = Number(q.wins) || 0;
      const losses = Number(q.losses) || 0;
      const played = wins + losses;
      // mylol 接口已返回中文段位标签（tier_label），优先使用
      const tierLabel = String(q.tier_label || "").trim();
      const tier = tierLabel && tierLabel !== "未定级" ? tierLabel : "未定级";
      const rankLabel = String(q.rank_label || "").trim();
      const tierText = tier === "未定级" ? "未定级" : (rankLabel ? `${tier} ${rankLabel}` : tier);
      // 历史最高段位
      const highestTierLabel = String(q.highest_tier_label || "").trim();
      const highestRankLabel = String(q.highest_rank_label || "").trim();
      const highestTier =
        highestTierLabel && highestTierLabel !== "未定级"
          ? (highestRankLabel ? `${highestTierLabel} ${highestRankLabel}` : highestTierLabel)
          : "";
      return {
        queueType: q.queueType,
        label: q.queue_label || MYLOL_RANK_QUEUE_LABEL[q.queueType] || "排位",
        tier: tierText,
        isUnranked: tier === "未定级",
        leaguePoints: Number(q.leaguePoints) || 0,
        wins,
        losses,
        played,
        total: played,
        rate: played ? ((wins / played) * 100).toFixed(0) : "",
        winStreak: Number(q.winStreak) || 0,
        nextPoints: Number(q.leaguePointsToNextRank) || 0,
        cumulativeLp: Number(q.cumulativeLp) || 0,
        provisionalRemaining: Number(q.provisionalGamesRemaining) || 0,
        provisionalThreshold: Number(q.provisionalGameThreshold) || 0,
        highestTier,
        highestRank: highestRankLabel,
        // 接口给的段位图标（未定位时是官方灰标），页面优先用它
        tierIcon: q.tier_image || "",
      };
    });
  // JADE_RANKED_SOLO_5X5 与 RANKED_SOLO_5X5 都叫「单双排」，同名只保留一条
  const queueScore = item =>
    (item.isUnranked ? 0 : 100000) +
    item.played * 100 +
    (item.provisionalThreshold ? 1 : 0);
  const byLabel = new Map();
  list.forEach(item => {
    const prev = byLabel.get(item.label);
    if (!prev || queueScore(item) > queueScore(prev)) {
      byLabel.set(item.label, item);
    }
  });
  return [...byLabel.values()];
}

function resolveRegionName(finalAreaId, serverId) {
  // 1. 先查 areaMap（数字 id → 艾欧尼亚/祖安…）
  const areaName = areaMap?.[String(finalAreaId)]?.name;
  if (areaName) return areaName;
  // 2. 再查 platformMap（合并大区 key → 联盟一~五区）
  //    finalAreaId 可能是 "GZ100" 这类合并大区代码，areaMap 里没有，
  //    但 platformMap 有 "GZ100" → "联盟二区" 的映射
  const platformName = platformMap?.[String(finalAreaId)];
  if (platformName) return platformName;
  // 3. serverId 可能也是合并大区代码
  const serverPlatformName = platformMap?.[String(serverId)];
  if (serverPlatformName) return serverPlatformName;
  // 4. 都查不到时回退到 serverId 原值
  return serverId || "";
}

function buildPlayerBase(summoner, matchHistory, finalAreaId, serverId) {
  const { puuid, gameName: finalName, tagLine: finalTag } = summoner;
  return {
    puuid,
    profileIconId: summoner.profileIconId,
    level: summoner.summonerLevel ?? summoner.level,
    gameName: finalName,
    tagLine: finalTag,
    regionName: resolveRegionName(finalAreaId, serverId),
    // 战绩公开状态：页面读取 baseInfo.privacy === "PUBLIC"
    privacy: summoner.isHide ? "PRIVATE" : "PUBLIC",
    // 在线时间：页面读取 baseInfo.lastGameDate
    // 注意：search 接口的 updateTime 是「查询时刻」（每次请求都变，实测等于当前时间），
    // 不是玩家在线时间。这里统一取最后一场对局的开始时间
    // （matchHistory 已按 gameStartTimestamp 倒序，[0] 即最近一局）。
    lastGameDate: getLatestMatchTime(matchHistory) || null,
  };
}

function applyCareerToPlayerBase(base, career) {
  if (!career) return base;
  return {
    ...base,
    level: career.level || base.level,
    profileIconId: career.profileIconId || base.profileIconId,
    gameName: career.gameName || base.gameName,
    mlolgender: career.gender || "",
    mlollatestLocation: career.latestLocation || "",
    career,
  };
}

/**
 * 地址7：走 mylol 云函数完整历史查询，能查隐藏战绩。
 * mylol 的 matches 接口一次返回 20 场且包含完整 10 人 participants，
 * 不需要再逐场查 detail。初始查 20 场，滚动分页由 haitunMatchPageWithMeta 继续。
 */
export async function haitunFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  queueId = 0,
}) {
  // 走 mylol 云函数解析身份
  const identity = await mylolResolveIdentity({ gameName, tagLine });
  if (!identity?.puuid) throw new Error("未找到该召唤师");

  // 并行查 summoner（段位/等级/隐私）和 matches（战绩列表）
  const [summonerData, matchData] = await Promise.all([
    mylolSummoner({ puuid: identity.puuid, re: identity.re }).catch(error => {
      console.log("mylol summoner 查询失败", error);
      return null;
    }),
    mylolMatches({ puuid: identity.puuid, re: identity.re, start: "0", tag: "" }),
  ]);

  const summoner = summonerData?.summoner || {};
  const privacy = String(summoner.privacy || "").toUpperCase();
  const isPrivate = privacy === "PRIVATE";

  const ctx = {
    puuid: identity.puuid,
    serverId: identity.re || identity.arname || "",
    areaId: identity.re || "",
    requestAreaId: identity.re || "",
    gameName: identity.gameName,
    tagLine: identity.tagLine,
  };

  const games = Array.isArray(matchData?.games) ? matchData.games : [];
  let matches = games.map(game => buildMylolMatch(game, ctx)).filter(Boolean);

  // 按 queueId 过滤
  if (Number(queueId) > 0) {
    matches = matches.filter(m => Number(m.queueId) === Number(queueId));
  }

  // 按 gameId 去重、按开始时间倒序
  const seen = new Set();
  const matchHistory = [];
  matches.forEach(match => {
    if (match?.gameId && !seen.has(match.gameId)) {
      seen.add(match.gameId);
      matchHistory.push(match);
    }
  });
  matchHistory.sort(
    (a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0)
  );

  // 从 ranked_stats 提取段位（完整队列，含未定级/0 场，与地址6/9 对齐）
  const rawQueues = Array.isArray(summonerData?.ranked_stats?.queues)
    ? summonerData.ranked_stats.queues
    : [];
  const rankedQueueList = mylolRankedQueueList(rawQueues);
  // ranks 只保留有场次的队列（兼容旧逻辑）
  const ranks = rankedQueueList.filter(
    q => q && (Number(q.wins) > 0 || Number(q.losses) > 0)
  );

  // 提取玩家资产（英雄/皮肤/炫彩/守卫/图标/表情数量）
  const playerAssets = summonerData?.player_assets || null;
  const assets = playerAssets
    ? {
        heroes: Number(playerAssets.heroes) || 0,
        skins: Number(playerAssets.skins) || 0,
        chromas: Number(playerAssets.chromas) || 0,
        wards: Number(playerAssets.wards) || 0,
        icons: Number(playerAssets.icons) || 0,
        emotes: Number(playerAssets.emotes) || 0,
        levelPercentile: Number(playerAssets.level_percentile) || 0,
      }
    : undefined;

  // 构建玩家信息
  const regionInfo = summonerData?.region || {};
  // 优先用接口返回的大区中文名（如「联盟二区」），
  // 其次用 resolveRegionName 查 platformMap（GZ100→联盟二区）
  const regionName =
    regionInfo.name ||
    identity.regionName ||
    resolveRegionName(identity.re, identity.re) ||
    "";
  const finalAreaId = identity.re || "";

  const base = {
    puuid: identity.puuid,
    profileIconId: String(summoner.profileIconId || identity.profileIconId || ""),
    level: Number(summoner.level) || identity.level || 0,
    gameName: identity.gameName,
    tagLine: identity.tagLine,
    regionName,
    privacy: isPrivate ? "PRIVATE" : "PUBLIC",
    lastGameDate: summoner.lastGameDate
      ? Number(summoner.lastGameDate)
      : getLatestMatchTime(matchHistory),
    // 全部段位队列（含未定级/0 场），卡片「排位」区块展示
    rankedQueues: rankedQueueList,
  };

  return {
    puuid: identity.puuid,
    lolId: "",
    areaId: finalAreaId,
    haitunAreaId: finalAreaId,
    serverId: identity.re || "",
    base,
    matchHistory,
    hasMore: games.length >= 20,
    nextStartIdx: games.length,
    historySource: "mylol",
    recentOnly: false,
    statistics: buildStatistics(matchHistory, identity.puuid),
    ranks,
    assets,
  };
}

/**
 * 地址8：微信云函数完整历史，使用 startIdx 游标而不是页码。
 */
export async function haitunHistoryFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  pageSize,
  queueId = 0,
}) {
  const [summoner, career] = await Promise.all([
    haitunResolveCloudSummoner({ gameName, tagLine, areaId }),
    haitunFetchCareer({ gameName, tagLine }).catch(error => {
      console.log("查询战绩小助手玩家生涯失败", error);
      return null;
    }),
  ]);
  const {
    puuid,
    lolId,
    areaId: finalAreaId,
    haitunAreaId,
    serverId,
    gameName: finalName,
    tagLine: finalTag,
  } = summoner;
  if (!puuid) throw new Error("未找到该召唤师");

  const targetCount = normalizeHaitunHistoryPageSize(pageSize ?? count ?? 20);
  const pageResults = [];
  let hasMore = true;
  let startIdx = 0;
  let loadedRawCount = 0;
  let loopCount = 0;

  // 上游单次最多返回 10 条，这里按 10 条/次循环递增 startIdx，直到凑满目标条数
  while (hasMore && loadedRawCount < targetCount && loopCount < 100) {
    loopCount += 1;
    const pageResult = await haitunHistoryMatchPageWithMeta({
      puuid,
      serverId,
      startIdx,
      lolId,
      areaId: finalAreaId,
      haitunAreaId,
      displayAreaId: finalAreaId,
      gameName: finalName,
      tagLine: finalTag,
      queueId,
      pageSize: DEFAULT_HAITUN_HISTORY_PAGE_SIZE,
    });
    pageResults.push(pageResult.matches);
    hasMore = pageResult.hasMore;
    loadedRawCount += Number(pageResult.rawCount) || 0;
    startIdx = Number(pageResult.nextStartIdx) || startIdx;
    if (!hasMore) break;
  }

  const seen = new Set();
  const matchHistory = [];
  pageResults
    .flat()
    .forEach(match => {
      if (match?.gameId && !seen.has(match.gameId)) {
        seen.add(match.gameId);
        matchHistory.push(match);
      }
    });
  matchHistory.sort(
    (a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0)
  );

  const ranks = [summoner.RANKED_SOLO_5x5, summoner.RANKED_FLEX_SR].filter(Boolean);

  return {
    puuid,
    lolId,
    areaId: finalAreaId,
    haitunAreaId,
    serverId,
    base: applyCareerToPlayerBase(
      buildPlayerBase(summoner, matchHistory, finalAreaId, serverId),
      career
    ),
    matchHistory,
    hasMore,
    nextStartIdx: startIdx,
    historySource: "official",
    recentOnly: false,
    statistics: buildStatistics(matchHistory, puuid),
    ranks,
  };
}

// 测试连接（设置页用）：地址7改造后走云函数，不再需要登录测试
export async function haitunLoginAndMe() {
  // 云函数模式不需要登录，返回 ok 表示适配器就绪
  return { token: "cloud" };
}

// ===== 10 人海克斯补全 =====
// gameInfo 不返回海克斯强化，只有 gameLists 概要带"被查询者自己"的 playerAugment1-4。
// 所以对局详情页对每个玩家各查一次他的战绩概要（mode=all，按 gameCreation 匹配该局），
// 取出他在这局的海克斯。结果按 玩家+对局 缓存，重复进详情不再请求。

const AUGMENT_CACHE_KEY = "haitunAugmentCache";

function getAugmentCache() {
  try {
    const obj = JSON.parse(uni.getStorageSync(AUGMENT_CACHE_KEY));
    return obj && typeof obj === "object" ? obj : {};
  } catch (error) {
    return {};
  }
}

function setAugmentCache(key, value) {
  const cache = getAugmentCache();
  // 简单防膨胀：超过 300 条丢弃最早的
  const keys = Object.keys(cache);
  if (keys.length >= 300) {
    keys.slice(0, keys.length - 299).forEach(k => delete cache[k]);
  }
  cache[key] = value;
  uni.setStorageSync(AUGMENT_CACHE_KEY, JSON.stringify(cache));
}

// 海克斯模式：海克斯大乱斗 2400 / 斗魂竞技场 1700
export function isHaitunAugmentMode(queueId) {
  return [2400, 1700].includes(Number(queueId));
}

/**
 * 补全一场对局里所有玩家的海克斯强化（就地修改 participants）
 * match 需要 participants（puuid/riotIdGameName/championId）、queueId、
 * gameStartTimestamp（即概要的 gameCreation）、gameId 可选
 */
export async function haitunEnrichMatchAugments(match) {
  if (!match || !Array.isArray(match.participants)) return match;
  const targets = match.participants.filter(
    p => p?.puuid && p?.playerAugment1 === undefined
  );
  if (!targets.length) return match;
  const creation = String(match.gameCreation ?? match.gameStartTimestamp ?? "");
  const cache = getAugmentCache();
  await mapWithConcurrency(targets, 4, async p => {
    const cacheKey = `${p.puuid}_${creation}`;
    let aug = cache[cacheKey];
    if (!aug) {
      try {
        const res = await haitunPost("/rest/gameLists", {
          name: p.riotIdGameName || "",
          puuid: p.puuid,
          region: "cn",
          mode: "all",
          page: "1",
          // gameInfo 的 participant.areaId 是真实大区；旧缓存里可能只有页面
          // 展示大区，所以优先使用 match 上保存的 haitunAreaId。
          areaId: resolveAreaId(
            p.haitunAreaId ?? match.haitunAreaId ?? p.areaId ?? match.areaId
          ),
          lolId: "",
        });
        const list =
          res?.code === 0 && Array.isArray(res.data) ? res.data : [];
        // 按 gameCreation + 英雄匹配该局（列表条目里没有 gameId 可透传）
        const hit =
          list.find(g => String(g.gameCreation) === creation) ||
          (match.gameId
            ? list.find(g => String(g.gameId) === String(match.gameId))
            : null);
        if (hit) {
          aug = {
            playerAugment1: hit.playerAugment1,
            playerAugment2: hit.playerAugment2,
            playerAugment3: hit.playerAugment3,
            playerAugment4: hit.playerAugment4,
            playerAugment5: hit.playerAugment5,
            playerAugment6: hit.playerAugment6,
          };
          setAugmentCache(cacheKey, aug);
        }
      } catch (error) {
        // 单个玩家查询失败不影响其他人
        return;
      }
    }
    if (aug) {
      Object.keys(aug).forEach(key => {
        if (aug[key] !== undefined && p[key] === undefined) {
          p[key] = aug[key];
        }
      });
    }
  });
  return match;
}

/* ------------------------------------------------------------------ */
/* 云顶之弈（TFT）                                                     */
/*                                                                    */
/* 云函数 lol-zhangmeng-api 的云顶接口（与 /api/history 同一套鉴权）：*/
/*   POST /api/tft_history { userId, scene: tftScene, page, size,     */
/*                          startIdx }                                */
/*     → { code, data: [对局概要], nextBaton }                        */
/*     概要含名次 / 模式 / 自己的棋子与装备，不含等级金币和另外7人。  */
/*   POST /api/tft_detail { userId, scene, exploitId: gameId }        */
/*     → { code, data: { players[8], duration, gameMatchTypeName } }  */
/*                                                                    */
/* 地址7/地址8 共用：微信直连模式直接调云函数，否则走站点代理        */
/* /haitun-tft-history、/haitun-tft-detail。                          */
/* ------------------------------------------------------------------ */

const HAITUN_TFT_MATCH_CACHE = new Map();
const HAITUN_TFT_DEFAULT_SIZE = 10;
const HAITUN_TFT_MODE_LABEL = {
  1: "匹配赛",
  2: "排位赛",
  3: "狂暴赛",
  4: "双人模式",
  5: "双人排位",
  6: "恭喜发财",
};

/** 云顶列表与详情都已在内存里缓存，详情页按 game_id 取用 */
const haitunTftDetailPending = new Map();

export function getHaitunTftMatch(gameId) {
  if (gameId === undefined || gameId === null) return null;
  return HAITUN_TFT_MATCH_CACHE.get(String(gameId)) || null;
}

/**
 * 进入云顶详情页时才请求 /haitun-tft-detail，补全 8 人阵容/等级/金币。
 * 列表阶段只缓存概要，避免一次查询并发打 10 个详情请求。
 */
export async function haitunEnsureTftMatchDetail(gameId) {
  const key = String(gameId ?? "");
  const cached = HAITUN_TFT_MATCH_CACHE.get(key);
  if (!cached || cached.detailLoaded) return cached || null;
  if (haitunTftDetailPending.has(key)) return haitunTftDetailPending.get(key);
  const nameInfoNew = cached.nameInfoNew || "";
  const [gameName, tagLine] = nameInfoNew.includes("#")
    ? nameInfoNew.split("#")
    : [nameInfoNew, ""];
  if (!gameName) return cached;
  const pending = haitunTftDetail({ gameName, tagLine, gameId: key })
    .then(detail => {
      const players = Array.isArray(detail?.players) ? detail.players : [];
      const participants = players.map(player =>
        haitunTftParticipant(player, { nameInfoNew })
      );
      const me =
        participants.find(player => player.isMe) ||
        participants.find(player => player.placement === cached.placement) ||
        participants[0] ||
        cached.me;
      if (me) me.isMe = true;
      const placement = Number(cached.placement) || me?.placement || 0;
      const match = {
        ...cached,
        participants: participants.length ? participants : cached.participants,
        me,
        puuid: me?.puuid || cached.puuid,
        level: me?.level || cached.level,
        goldLeft: me?.goldLeft || cached.goldLeft,
        totalDamageToPlayers:
          me?.damage || cached.totalDamageToPlayers,
        playersEliminated:
          me?.playersEliminated || cached.playersEliminated,
        gameDuration: Number(detail?.duration) || cached.gameDuration,
        modeName:
          String(detail?.gameMatchTypeName || "") || cached.modeName,
        elimination: {
          text:
            placement === 1
              ? "最终获胜"
              : me?.elimination?.text || cached.elimination?.text || "",
        },
        detailLoaded: true,
      };
      HAITUN_TFT_MATCH_CACHE.set(key, match);
      return match;
    })
    .finally(() => haitunTftDetailPending.delete(key));
  haitunTftDetailPending.set(key, pending);
  return pending;
}

/** 刷新恢复：把 localStorage 中的 match 数组写回内存 Cache */
export function restoreHaitunTftMatchCache(matches) {
  if (!Array.isArray(matches)) return;
  matches.forEach(m => {
    if (m && m.id) HAITUN_TFT_MATCH_CACHE.set(String(m.id), m);
  });
}

/** 云顶模式文案 → 页面 game_match_type（对齐 levelConfig.yunding_mod） */
function haitunTftModeType(modeText) {
  const text = String(modeText || "");
  if (text.includes("恭喜发财")) return 6;
  if (text.includes("狂暴") || text.includes("极速")) return 3;
  if (text.includes("双人")) return 5;
  if (text.includes("匹配")) return 1;
  return 2;
}

function haitunTftUnits(pieceList) {
  return (Array.isArray(pieceList) ? pieceList : []).map(piece => ({
    id: String(piece?.heroName || ""),
    name: String(piece?.heroName || ""),
    icon: String(piece?.picture || ""),
    starLevel: Math.max(1, Number(piece?.starNum) || 1),
    items: (Array.isArray(piece?.equips) ? piece.equips : []).map(equip => ({
      id: String(equip?.equipName || ""),
      name: String(equip?.equipName || ""),
      icon: String(equip?.equipImg || ""),
    })),
  }));
}

// 云函数一个玩家：{ ranking, nickname, pieceList, gameRankList, statisticalData, headIcon }
function haitunTftParticipant(player, ctx = {}) {
  const { gameName, tagLine } = splitRiotId(player?.nickname);
  const stat = player?.statisticalData || {};
  const placement = Number(player?.ranking) || 0;
  // 概要里的 survival_round 可能是 "0"（未加载详情），不能当回合数展示
  const rawRound = String(stat?.survival_round ?? "").trim();
  const lastRound = rawRound && rawRound !== "0" ? rawRound : "";
  return {
    puuid: String(player?.scene || ""),
    name: gameName,
    tagLine,
    placement,
    level: Number(stat?.level) || 0,
    goldLeft: Number(stat?.remaining_gold_coins) || 0,
    damage: Number(stat?.damage_to_players) || 0,
    playersEliminated: Number(stat?.knockout_player_num) || 0,
    lastRound,
    // 云函数不返回羁绊，详情页隐藏羁绊区块即可
    traits: [],
    units: haitunTftUnits(player?.pieceList),
    rank: player?.gameRankList?.[0] || null,
    isMe: Boolean(player?.isSelf) ||
      Boolean(ctx.nameInfoNew && player?.nickname === ctx.nameInfoNew),
    elimination: {
      text:
        placement === 1
          ? "最终获胜"
          : lastRound
          ? `${lastRound} 回合出局`
          : "",
    },
  };
}

// 概要 + 详情 → WuwanTftDetail 需要的单场结构
function buildHaitunTftMatch(item, detail, ctx = {}) {
  const players = Array.isArray(detail?.players) ? detail.players : [];
  const participants = players.length
    ? players.map(player => haitunTftParticipant(player, ctx))
    : [
        haitunTftParticipant(
          {
            ranking: item?.tftRanking,
            nickname: ctx.nameInfoNew,
            pieceList: item?.tftPieceList,
            statisticalData: item?.tftStatisticalData,
            gameRankList: item?.tftGameRankList,
          },
          ctx
        ),
      ];
  // 云函数的 isSelf 经常为 false（玩家改过名时身份对不上），这里再用概要里的
  // 本人名次反查，避免把第一名当成"我"
  const myRanking = Number(item?.tftRanking) || 0;
  const me =
    participants.find(player => player.isMe) ||
    (myRanking
      ? participants.find(player => player.placement === myRanking)
      : null) ||
    participants[0];
  if (me) me.isMe = true;
  const placement = myRanking || me?.placement || 0;
  const modeText = String(
    detail?.gameMatchTypeName || item?.gameModeText || item?.gameMode || ""
  );
  const modeType = haitunTftModeType(modeText);
  const gameCreation = Number(item?.gameCreation) || 0;
  const gameDuration = Number(detail?.duration ?? item?.gameDuration) || 0;
  const lastRound = String(me?.lastRound || "");
  return {
    id: String(item?.gameId ?? ""),
    puuid: me?.puuid || "",
    placement,
    level: me?.level || 0,
    goldLeft: me?.goldLeft || 0,
    totalDamageToPlayers: me?.damage || 0,
    playersEliminated: me?.playersEliminated || 0,
    gameCreation,
    gameDuration,
    gameEndTimestamp: gameCreation + gameDuration * 1000,
    queueId: Number(item?.gameModeId) || 0,
    modeType,
    // 概要用 gameModeText（如「排位 排位赛」），详情更干净；缺失时按模式给标准名
    modeName:
      String(detail?.gameMatchTypeName || "") || HAITUN_TFT_MODE_LABEL[modeType],
    setNumber: Number(item?.gameSet) || 0,
    elimination: {
      text:
        placement === 1
          ? "最终获胜"
          : lastRound
          ? `${lastRound} 回合出局`
          : "",
    },
    participants,
    me,
    raw: item,
  };
}

// 云顶上游只认 nextBaton（base64 的 {"filter":"","offset":N}），
async function haitunTftHistoryPage({
  gameName,
  tagLine,
  size = HAITUN_TFT_DEFAULT_SIZE,
}) {
  const safeSize = Math.min(
    Math.max(1, Number(size) || HAITUN_TFT_DEFAULT_SIZE),
    50
  );
  if (WECHAT_DIRECT_ENABLED) {
    const identity = await wxCloudResolveIdentity({ gameName, tagLine });
    if (!identity) throw new Error("未找到该召唤师");
    const result = await invokeWechatCloudFunction({
      path: "/api/tft_history",
      httpMethod: "POST",
      userId: identity.userId,
      scene: identity.tftScene || identity.scene,
      page: 0,
      size: safeSize,
      startIdx: 0,
    });
    if (!result) throw new Error("获取云顶战绩失败");
    const data = unwrapWechatCloudResult(result, "获取云顶战绩失败");
    return {
      list: Array.isArray(data) ? data : [],
      nextBaton: result.nextBaton || "",
      identity,
    };
  }
  const response = await haitunBackendPost("/haitun-tft-history", {
    gameName,
    tagLine,
    size: safeSize,
  });
  return {
    list: Array.isArray(response?.data) ? response.data : [],
    nextBaton: response?.nextBaton || "",
    identity: null,
  };
}

async function haitunTftDetail({ gameName, tagLine, gameId }) {
  if (WECHAT_DIRECT_ENABLED) {
    const identity = await wxCloudResolveIdentity({ gameName, tagLine });
    if (!identity) return null;
    const result = await invokeWechatCloudFunction({
      path: "/api/tft_detail",
      httpMethod: "POST",
      userId: identity.userId,
      scene: identity.tftScene || identity.scene,
      exploitId: String(gameId),
    });
    if (!result) return null;
    return unwrapWechatCloudResult(result, "获取云顶对局详情失败");
  }
  const response = await haitunBackendPost("/haitun-tft-detail", {
    gameName,
    tagLine,
    gameId,
  });
  return response?.data ?? null;
}

/**
 * 地址7/地址8 云顶战绩：查询概要列表 → 并发补 8 人对局详情 → 整理成
 * yundingQuery / YundingRecordCard 使用的结构（与地址4/5/6 同构）。
 */
export async function haitunFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  count = 10,
} = {}) {
  const requested = Math.max(1, Number(count) || HAITUN_TFT_DEFAULT_SIZE);
  // 实测云顶历史接口只回最近 10 场：nextBaton（base64 的 offset）传回去上游也不认，
  // startIdx / page / size 同样被忽略，因此这里不做翻页，只取这一页
  const { list } = await haitunTftHistoryPage({
    gameName,
    tagLine,
    size: Math.min(requested, 50),
  });

  const seen = new Set();
  const rows = [];
  list.forEach(item => {
    const id = String(item?.gameId ?? "");
    if (!id || seen.has(id)) return;
    seen.add(id);
    rows.push(item);
  });
  if (!rows.length) throw new Error("未查询到云顶战绩");
  rows.sort((a, b) => (Number(b?.gameCreation) || 0) - (Number(a?.gameCreation) || 0));
  const sliced = rows.slice(0, requested);

  // 列表只查 /haitun-tft-history，8 人详情等进入详情页再按需请求
  const nameInfoNew = tagLine ? `${gameName}#${tagLine}` : gameName;
  const ctx = { nameInfoNew };
  HAITUN_TFT_MATCH_CACHE.clear();
  const matches = sliced.map(item => {
    const match = buildHaitunTftMatch(item, null, ctx);
    match.nameInfoNew = nameInfoNew;
    match.detailLoaded = false;
    HAITUN_TFT_MATCH_CACHE.set(String(match.id), match);
    return match;
  });

  // 按模式分组统计 + 段位（取各模式最近一局的 gameRankList）
  const groups = new Map();
  const rankByType = new Map();
  const data = matches.map(match => {
    const type = match.modeType;
    let group = groups.get(type);
    if (!group) {
      group = { type, total: 0, wins: 0, top1: 0, top3: 0 };
      groups.set(type, group);
    }
    const placement = Number(match.placement) || 0;
    group.total += 1;
    if (placement > 0 && placement <= 4) group.wins += 1;
    if (placement === 1) group.top1 += 1;
    if (placement > 0 && placement <= 3) group.top3 += 1;
    const rank = match.me?.rank;
    if (!rankByType.has(type) && rank?.full_rank_title) {
      rankByType.set(type, rank);
    }
    return {
      game_id: match.id,
      ranking: placement,
      // 评级只到 7（D），第 8 名按最低评级展示
      game_score: Math.min(placement || 7, 7),
      game_match_type: type,
      end_time: Math.floor(
        (Number(match.gameCreation) + Number(match.gameDuration) * 1000) /
          1000
      ),
      set_number: match.setNumber,
    };
  });

  const mapOneInfoList = [...groups.values()].map(group => {
    const rank = rankByType.get(group.type);
    const tier = rank?.full_rank_title || "";
    return {
      type: HAITUN_TFT_MODE_LABEL[group.type] || "云顶对弈",
      tier,
      winPoint:
        tier && !tier.includes("暂无")
          ? Number(rank?.league_points) || 0
          : undefined,
      total: group.total,
      wins: group.wins,
      top1Rate: ((group.top1 / group.total) * 100).toFixed(1),
      topThreeRate: ((group.top3 / group.total) * 100).toFixed(1),
    };
  });

  // 头像/等级/在线/大区/性别/IP/隐私/云顶生涯统一来自 /haitun-profile，
  // 失败不影响云顶列表主链路
  let career = null;
  try {
    career = await haitunFetchCareer({ gameName, tagLine });
  } catch (error) {
    console.log("战绩小助手云顶玩家生涯查询失败", error);
  }
  const profileAreaName = career?.areaName || "";

  const totalGames = data.length;
  const wins = mapOneInfoList.reduce((sum, item) => sum + item.wins, 0);
  const losses = totalGames - wins;
  const rate = totalGames ? ((wins / totalGames) * 100).toFixed(2) : "0.00";
  const ranked = mapOneInfoList.filter(
    item => item.tier && !item.tier.includes("暂无")
  );

  return {
    __haitunTft: true,
    puuid: nameInfoNew,
    areaId,
    haitunAreaId: career ? resolveAreaId(profileAreaName, "") : undefined,
    name: gameName,
    tagLine,
    nameInfoNew,
    iconId: career?.profileIconId ?? "",
    level: career?.level ?? "",
    privacy: career ? (career.isPrivate ? "HIDDEN" : "PUBLIC") : "",
    areaName: profileAreaName,
    onlineText: career?.onlineText || "",
    onlineColor: career?.onlineColor || "",
    gender: career?.gender || "",
    latestLocation: career?.latestLocation || "",
    ipUpdateTime: career?.ipUpdateTime || "",
    // 云顶之弈生涯（段位/场次/前四/平均排名/小小英雄收集）
    tftCareer: career?.tft || null,
    message: "",
    totalGames,
    wins,
    losses,
    rate,
    mvp: 0,
    svp: 0,
    blackoutTimes: 0,
    startTime: tftFormatSeconds(data[data.length - 1]?.end_time),
    endTime: tftFormatSeconds(data[0]?.end_time),
    // 云顶接口不支持翻页，固定只有最近 10 场
    hasMore: false,
    data,
    battleInfo: {
      nameInfoNew,
      mapOneInfoList,
      seasonInfoMap: {
        totalGames,
        totalRate: `${rate}%`,
        maxTier: ranked[0]?.tier || "",
        maxQueue: ranked[0]?.type || "",
      },
    },
  };
}

function tftFormatSeconds(seconds) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}
