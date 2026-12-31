import {
  clearMiniProgramSessionCookie,
  getMiniProgramSessionCookie,
  saveMiniProgramSessionCookie,
} from "@/utils/miniProgramCookie";
import {
  tftUnitIconUrl,
  tftUnitCnName,
  tftTraitIconUrl,
  tftItemIconUrl,
} from "@/utils/tftIconUrl";
import { tftCharacterCnName, tftTraitCnName } from "@/utils/tftCnNames";

/**
 * chazhanji.cn（峡谷查个分）接口封装
 *
 * H5 开发环境走 vite 代理 /czj -> https://chazhanji.cn（同源会话 cookie 由浏览器自动携带）
 * 微信小程序和 App 直连时需手动保存并回传 Set-Cookie。
 * 登录：POST /User/login_password.php { account, password }，成功后服务端 Set-Cookie 会话
 * 注意：战绩/资产等查询接口要求当前会话先按 puuid 请求一次 /api/get_puuid.php 授权，
 * 否则返回 403「请刷新网页，即可恢复E3」
 */

const CZJ_ORIGIN = "https://chazhanji.cn";
let CZJ_BASE = "/czj";
// 小程序和 App 没有开发服务器代理，必须直接请求完整域名。
// #ifndef H5
CZJ_BASE = CZJ_ORIGIN;
// #endif

// 峡谷查个分账号池（账号密码全部由设置页手动添加并持久化到本地）
const LEGACY_CZJ_PASSWORD = "123456";
const CZJ_POOL_KEY = "czjAccountPool";
const CZJ_SESSION_COOKIE_KEY = "czjSessionCookie";
const CZJ_LOGIN_PATH = "/User/login_password.php";

// 会话是否已就绪：批量查询时先登录一次，避免 N 个并发请求各自先吃一次 401「请先完成登录」
let czjSessionReady = false;

// 今日查询次数用尽（账号池全部没额度）：缓存错误，后续请求直接快速失败，不再打接口
let quotaExhaustedError = null;
let quotaExhaustedDay = "";

function czjTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function clearQuotaExhausted() {
  quotaExhaustedError = null;
  quotaExhaustedDay = "";
}

function getQuotaExhaustedError() {
  if (!quotaExhaustedError) return null;
  return quotaExhaustedDay === czjTodayKey() ? quotaExhaustedError : null;
}

function createQuotaExhaustedError(resData) {
  const err = new Error(
    resData?.message || "今日免费查询次数已用完，请更换账号或明日再试",
  );
  err.code = resData?.code ?? 403;
  err.errCode = "ERR_QUOTA_EXHAUSTED";
  err.data = resData?.data;
  err.quotaExhausted = true;
  quotaExhaustedError = err;
  quotaExhaustedDay = czjTodayKey();
  return err;
}

function normalizeCzjAccountPool(list) {
  const accountMap = new Map();
  list.forEach(item => {
    const account = String(
      typeof item === "string" ? item : (item?.account ?? ""),
    ).trim();
    if (!account) return;
    const rawPassword =
      typeof item === "string" ? LEGACY_CZJ_PASSWORD : item?.password;
    const password = String(rawPassword ?? "");
    accountMap.set(account, {
      account,
      // 旧版只保存账号字符串，迁移时沿用原来的默认密码。
      password,
    });
  });
  return [...accountMap.values()];
}

function readCzjAccountEntries() {
  try {
    const raw = uni.getStorageSync(CZJ_POOL_KEY);
    if (raw !== "" && raw !== undefined && raw !== null) {
      const list = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (Array.isArray(list)) {
        return normalizeCzjAccountPool(list);
      }
    }
  } catch (error) {
    console.log("读取账号池配置失败", error);
  }
  return [];
}

export function getCzjAccountPool() {
  return readCzjAccountEntries().map(item => item.account);
}

// 保存账号池（兼容旧版字符串数组），自动去重去空，返回账号列表
export function setCzjAccountPool(list) {
  const previousAccount = getCzjCurrentAccount();
  const cleaned = normalizeCzjAccountPool(list);
  uni.setStorageSync(CZJ_POOL_KEY, JSON.stringify(cleaned));
  const currentIndex = cleaned.findIndex(
    item => item.account === previousAccount,
  );
  uni.setStorageSync(
    CZJ_ACCOUNT_INDEX_KEY,
    currentIndex >= 0 ? currentIndex : 0,
  );
  loginPromise = null;
  czjSessionReady = false;
  clearQuotaExhausted();
  clearMiniProgramSessionCookie(CZJ_SESSION_COOKIE_KEY);
  return cleaned.map(item => item.account);
}

const CZJ_ACCOUNT_INDEX_KEY = "czjAccountIndex";

export function getCzjCurrentAccount() {
  const pool = getCzjAccountPool();
  const idx = Number(uni.getStorageSync(CZJ_ACCOUNT_INDEX_KEY));
  return pool[idx] || pool[0];
}

// 切换当前使用账号：清空进行中的登录，下次请求会用新账号重新登录
export function setCzjCurrentAccount(name) {
  const idx = getCzjAccountPool().indexOf(name);
  if (idx < 0) return false;
  uni.setStorageSync(CZJ_ACCOUNT_INDEX_KEY, idx);
  loginPromise = null;
  czjSessionReady = false;
  clearQuotaExhausted();
  clearMiniProgramSessionCookie(CZJ_SESSION_COOKIE_KEY);
  return true;
}

function czjUrl(path, query = {}) {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return qs ? `${path}?${qs}` : path;
}

/**
 * 防封间隔（地址5 · 峡谷查个分）
 *
 * 服务端对同一会话的请求频率敏感，短时间连发容易被风控并封禁账号。
 * 这里在底层请求做统一的「串行 + 最小间隔」节流：
 * 所有请求排进同一个队列，相邻两次请求的发送时间至少间隔 2 秒。
 * 批量查询（多账号、每账号多分页）与单查峡谷/云顶的多页拼接都会自动满足间隔要求。
 */
const CZJ_REQUEST_INTERVAL = 2000;
let czjNextRequestAt = 0;
let czjRequestChain = Promise.resolve();

function czjSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 排队取号：等到自己的发送时刻，并预占「下一次允许发送的时间」
function czjAcquireRequestSlot() {
  const slot = czjRequestChain.then(async () => {
    const wait = czjNextRequestAt - Date.now();
    if (wait > 0) await czjSleep(wait);
    czjNextRequestAt = Date.now() + CZJ_REQUEST_INTERVAL;
  });
  // 队列本身不能被单次失败打断
  czjRequestChain = slot.catch(() => {});
  return slot;
}

// 供界面提示用（批量查询/单查翻页时提示用户当前有 2 秒防封间隔）
export const CZJ_REQUEST_INTERVAL_MS = CZJ_REQUEST_INTERVAL;

async function czjRawRequest(
  pathWithQuery,
  { method = "GET", body, skipQuotaCheck = false } = {},
) {
  const path = pathWithQuery.split("?")[0];
  const isLogin = path === CZJ_LOGIN_PATH;
  const checkQuota = !isLogin && !skipQuotaCheck;
  // 今日次数用尽：登录之外的请求直接快速失败，不再占用 2 秒队列、也不再打接口
  if (checkQuota) {
    const cached = getQuotaExhaustedError();
    if (cached) throw cached;
  }
  // 防封：任何请求（登录/授权/分页/资产）都按 2 秒最小间隔串行发出
  await czjAcquireRequestSlot();
  // 排队期间前面的请求可能已经把「次数用尽」写进缓存，这里再拦一次
  if (checkQuota) {
    const cached = getQuotaExhaustedError();
    if (cached) throw cached;
  }
  const header = { "Content-Type": "application/json" };
  // #ifndef H5
  // 服务端会用 Origin 校验请求是否来自本站，小程序和 App 也需要显式携带。
  header.Origin = CZJ_ORIGIN;
  // #endif
  if (path === CZJ_LOGIN_PATH) {
    clearMiniProgramSessionCookie(CZJ_SESSION_COOKIE_KEY);
  } else {
    const cookie = getMiniProgramSessionCookie(CZJ_SESSION_COOKIE_KEY);
    if (cookie) {
      header.Cookie = cookie;
    }
  }
  const res = await uni.request({
    url: `${CZJ_BASE}${pathWithQuery}`,
    method,
    data: body,
    header,
  });
  saveMiniProgramSessionCookie(
    CZJ_SESSION_COOKIE_KEY,
    res?.header,
    res?.cookies,
  );
  return res?.data ?? {};
}

// 需要重新登录的响应：401 未登录、403 会话非法
const CZJ_AUTH_EXPIRED_CODES = [401, 403];
const CZJ_AUTH_EXPIRED_KEYWORDS = ["请先完成登录", "非法调用", "未登录"];

function isCzjAuthExpired(resData) {
  if (!CZJ_AUTH_EXPIRED_CODES.includes(resData?.code)) return false;
  const message = String(resData?.message || "");
  return CZJ_AUTH_EXPIRED_KEYWORDS.some(keyword => message.includes(keyword));
}

// 今日免费查询次数用完
function isCzjQuotaExhausted(resData) {
  if (resData?.code !== 403) return false;
  const permission = resData?.data?.permission;
  return (
    permission?.type === "free_limited" ||
    Number(permission?.remaining) === 0 ||
    String(resData?.message || "").includes("次数已用完")
  );
}

// 被封禁的账号（登录返回 401，服务端可能提示“封禁”或“禁用”）
function isCzjBannedRes(resData) {
  if (resData?.code !== 401) return false;
  const message = String(resData?.message || "");
  return message.includes("封禁") || message.includes("禁用");
}
const bannedAccounts = new Set();

export function isCzjAccountBanned(name) {
  return bannedAccounts.has(name);
}

export function addCzjAccount(account, password) {
  const normalized = normalizeCzjAccountPool([{ account, password }])[0];
  if (!normalized) {
    throw new Error("请输入账号");
  }
  if (!normalized.password.trim()) {
    throw new Error("请输入密码");
  }
  const entries = readCzjAccountEntries();
  const existingIndex = entries.findIndex(
    item => item.account === normalized.account,
  );
  if (existingIndex >= 0) {
    entries[existingIndex] = normalized;
  } else {
    entries.push(normalized);
  }
  bannedAccounts.delete(normalized.account);
  exhaustedAccounts.delete(normalized.account);
  return setCzjAccountPool(entries);
}

export function removeCzjAccount(account) {
  const entries = readCzjAccountEntries().filter(
    item => item.account !== account,
  );
  bannedAccounts.delete(account);
  exhaustedAccounts.delete(account);
  return setCzjAccountPool(entries);
}

// 本次运行期间已用尽的账号，避免在账号之间来回切换
const exhaustedAccounts = new Set();
let switchingPromise = null;

// 切换到下一个未用尽的账号并登录；没有可用账号时返回 false
function switchCzjAccount() {
  if (!switchingPromise) {
    exhaustedAccounts.add(getCzjCurrentAccount());
    const next = getCzjAccountPool().find(
      name => !exhaustedAccounts.has(name) && !bannedAccounts.has(name),
    );
    if (!next) {
      return Promise.resolve(false);
    }
    console.log("峡谷查个分查询次数用尽，切换账号：", next);
    setCzjCurrentAccount(next);
    switchingPromise = ensureCzjLogin()
      .then(() => true)
      .finally(() => {
        switchingPromise = null;
      });
  }
  return switchingPromise;
}

let loginPromise = null;

// 自动登录（并发请求共享同一次登录，避免重复登录顶掉会话）
function ensureCzjLogin() {
  if (!loginPromise) {
    const account = getCzjCurrentAccount();
    const current = readCzjAccountEntries().find(
      item => item.account === account,
    );
    if (!current) {
      return Promise.reject(new Error("请先添加峡谷查个分账号"));
    }
    loginPromise = czjRawRequest(CZJ_LOGIN_PATH, {
      method: "POST",
      body: {
        account: current.account,
        password: current.password,
      },
    })
      .then(resData => {
        if (resData.code !== 0 && resData.code !== 200) {
          if (isCzjBannedRes(resData)) {
            bannedAccounts.add(account);
          }
          const err = new Error(resData.message || "峡谷查个分登录失败");
          err.code = resData.code;
          err.banned = isCzjBannedRes(resData);
          throw err;
        }
        czjSessionReady = true;
        return resData.data;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

async function czjRequestResponse(
  pathWithQuery,
  { method = "GET", body, skipQuotaCheck = false } = {},
) {
  const path = pathWithQuery.split("?")[0];
  const isLogin = path === CZJ_LOGIN_PATH;
  const checkQuota = !isLogin && !skipQuotaCheck;
  if (!isLogin) {
    // 今日次数已用尽（账号池全部试过）：后续玩家/分页直接快速失败，不再打接口
    if (checkQuota) {
      const cached = getQuotaExhaustedError();
      if (cached) throw cached;
    }
    // 会话未就绪：先登录一次再发业务请求，避免 N 个并发请求各自吃一次 401「请先完成登录」
    if (!czjSessionReady) {
      await ensureCzjLogin();
    }
  }
  let resData = await czjRawRequest(pathWithQuery, {
    method,
    body,
    skipQuotaCheck,
  });
  if (!isLogin) {
    if (isCzjAuthExpired(resData)) {
      // 未登录 / 会话失效：自动登录一次并重试（只重试一次，避免死循环）
      czjSessionReady = false;
      await ensureCzjLogin();
      resData = await czjRawRequest(pathWithQuery, {
        method,
        body,
        skipQuotaCheck,
      });
    } else if (isCzjQuotaExhausted(resData)) {
      // 今日免费查询次数用完：切换到下一个账号并重试
      const switched = await switchCzjAccount();
      if (switched) {
        resData = await czjRawRequest(pathWithQuery, {
          method,
          body,
          skipQuotaCheck,
        });
      }
    }
  }
  if (resData.code === 0 || resData.code === 200) {
    return resData;
  }
  if (isCzjBannedRes(resData)) {
    bannedAccounts.add(getCzjCurrentAccount());
  }
  // 换账号后依然没额度：抛「次数用尽」并缓存，剩余请求不再打接口
  if (isCzjQuotaExhausted(resData)) {
    throw createQuotaExhaustedError(resData);
  }
  const err = new Error(resData.message || "峡谷查个分接口请求失败");
  err.code = resData.code;
  err.data = resData.data;
  err.banned = isCzjBannedRes(resData);
  throw err;
}

async function czjRequest(pathWithQuery, options) {
  const resData = await czjRequestResponse(pathWithQuery, options);
  return resData.data ?? {};
}

function normalizeAssetCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? count : 0;
}

// 玩家资产：英雄、皮肤、炫彩数量
export async function czjPlayerAssets({ region, puuid }) {
  // 该接口把资产字段直接放在响应根节点，没有 data 包装
  const data = await czjRequestResponse("/api/get_assets.php", {
    method: "POST",
    body: { region, puuid },
  });
  return {
    heroes: normalizeAssetCount(data?.heros ?? data?.heroes ?? data?.hero),
    skins: normalizeAssetCount(data?.skins ?? data?.skin),
    chromas: normalizeAssetCount(
      data?.colorfuls ?? data?.chromas ?? data?.chroma ?? data?.colorful,
    ),
  };
}

// 解析召唤师：游戏名 + 尾标 → { puuid, region(中文大区名) 等基础信息 }
// 结果按 `gameName#tagLine` 缓存到本地，命中后不再请求接口
const SUMMONER_CACHE_KEY = "czjSummonerCache";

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

export async function czjResolveSummoner({ gameName, tagLine }) {
  const key = `${gameName}#${tagLine}`;
  const cached = getSummonerCache()[key];
  if (cached?.puuid && cached?.serverId) {
    return cached;
  }
  const data = await czjRequest("/api/get_puuid.php", {
    method: "POST",
    body: { region: "auto", name: gameName, wb: tagLine },
  });
  // 只缓存稳定的 puuid/大区，昵称、等级、最后游戏时间每次由授权接口刷新
  const value = {
    puuid: data?.puuid,
    serverId: data?.region,
  };
  if (value.puuid && value.serverId) {
    setSummonerCache(key, value);
  }
  return value;
}

// 查询授权：按 puuid 请求一次 get_puuid，未授权时战绩接口会报 E3
function czjArmQuery({ region, puuid }) {
  return czjRequest("/api/get_puuid.php", {
    method: "POST",
    body: { region, puuid },
  });
}

// 战绩分页（Riot Match-V5 格式，每页最多 20 场）
// 返回 [{ ...info, matchId }]
export async function czjMatchPage({
  region,
  puuid,
  page = 1,
  size = 20,
  queueId = 0,
  authorized = false,
}) {
  // 查询授权：未授权时战绩接口会返回 403「请刷新网页，即可恢复E3」
  if (!authorized) {
    await czjArmQuery({ region, puuid });
  }
  const data = await czjRequest("/api/get_match_page.php", {
    method: "POST",
    body: { region, puuid, queueId, page, limit: size },
  });
  return (Array.isArray(data) ? data : [])
    .map(m => ({
      ...(m?.json ?? {}),
      matchId: m?.metadata?.match_id,
    }))
    .filter(m => m.gameId);
}

// 当前登录账号信息（含每日查询额度）
export function czjMe() {
  return czjRequest(`/User/me.php?_t=${Date.now()}`);
}

// 先强制登录一次，再查询当前账号信息（设置页点击刷新用）
export async function czjLoginAndMe() {
  await ensureCzjLogin();
  return czjRequest(`/User/me.php?_t=${Date.now()}`);
}

// 每日签到，code 为公众号获取的签到口令
// 返回完整响应（含 message），用于区分「签到成功」和「今天已签到」
export async function czjCheckin(code) {
  const path = "/User/checkin.php";
  // 每次签到前都按当前账号重新登录。否则 H5 浏览器可能继续携带上一个账号
  // 仍有效的会话 Cookie，导致本次签到记到上一个账号上。
  await ensureCzjLogin();
  let resData = await czjRawRequest(path, { method: "POST", body: { code } });
  if (isCzjAuthExpired(resData)) {
    await ensureCzjLogin();
    resData = await czjRawRequest(path, { method: "POST", body: { code } });
  }
  if (resData.code === 0 || resData.code === 200) {
    return resData;
  }
  const err = new Error(resData.message || "签到失败");
  err.code = resData.code;
  err.data = resData.data;
  throw err;
}

/**
 * 获取玩家完整数据（对齐搜联盟链路的 baseInfo + list 结构）
 * 返回 { puuid, serverId, base, matchHistory, statistics, assets }
 */
export async function czjFetchPlayerFull({
  gameName,
  tagLine,
  count = 20,
  queueId = 0,
}) {
  const summoner = await czjResolveSummoner({ gameName, tagLine });
  const { puuid, serverId } = summoner;
  const totalPages = Math.max(1, Math.ceil(count / 20));
  // 授权接口同时返回玩家基础信息；查询授权只需一次，后续分页按顺序拉取
  const overview = await czjArmQuery({ region: serverId, puuid });
  const pages = [];
  for (let i = 1; i <= totalPages; i += 1) {
    try {
      pages.push(
        await czjMatchPage({
          region: serverId,
          puuid,
          page: i,
          size: 20,
          queueId,
          authorized: true,
        }),
      );
    } catch (error) {
      // 首页错误（未登录/额度用完）需要抛给调用方，后续页失败则按空页处理
      if (i === 1) throw error;
      pages.push([]);
    }
  }
  // 按开始时间去重、倒序（最新在前）
  const seen = new Set();
  const matchHistory = [];
  pages.flat().forEach(m => {
    if (m?.gameId && !seen.has(m.gameId)) {
      seen.add(m.gameId);
      matchHistory.push(m);
    }
  });
  matchHistory.sort((a, b) => b.gameStartTimestamp - a.gameStartTimestamp);

  // 该玩家场均输出/承伤占比（取每局 challenges 中的队伍占比再平均）
  const damageShares = [];
  const takenShares = [];
  matchHistory.forEach(m => {
    const yours = (m.participants ?? []).find(p => p.puuid === puuid);
    const damageShare = Number(yours?.challenges?.teamDamagePercentage);
    const takenShare = Number(yours?.challenges?.damageTakenOnTeamPercentage);
    if (Number.isFinite(damageShare)) damageShares.push(damageShare);
    if (Number.isFinite(takenShare)) takenShares.push(takenShare);
  });
  const averageOf = list =>
    list.length ? list.reduce((acc, v) => acc + v, 0) / list.length : undefined;

  const statistics = matchHistory.length
    ? {
        summary: {
          count: matchHistory.length,
          averageDamageDealtToChampionShareOfTeam: averageOf(damageShares),
          averageDamageTakenShareOfTeam: averageOf(takenShares),
        },
      }
    : undefined;

  // 资产是附加展示项，改为非阻塞：先返回战绩数据，assets 异步获取
  // 调用方可通过返回值的 assetsPromise 异步拿到 assets，不阻塞主流程渲染
  const assetsPromise = czjPlayerAssets({ region: serverId, puuid })
    .then(result => result)
    .catch(error => {
      console.log("峡谷查个分玩家资产查询失败", error);
      return undefined;
    });

  return {
    puuid,
    serverId,
    base: {
      // puuid 必须带上：下游 handlerso1Data 靠它从 participants 里定位"自己"（与搜联盟 base 同构）
      puuid,
      profileIconId: overview?.profileIconId,
      level: overview?.level,
      privacy: overview?.privacy,
      lastGameDate: overview?.lastGameDate,
      // 大区名（get_puuid.php 返回的 region，如「联盟三区」）
      regionName: serverId || overview?.region || "",
    },
    matchHistory,
    statistics,
    // 异步资产：调用方可选 await assetsPromise 来获取，不 await 则为 undefined
    assetsPromise,
  };
}

// 次数用尽错误（抛出的 Error 或 rawResponse 都算）
export function isCzjQuotaError(error) {
  return (
    error?.errCode === "ERR_QUOTA_EXHAUSTED" ||
    error?.quotaExhausted === true ||
    /次数已用完|没有查询次数|查询次数不足/.test(String(error?.message || ""))
  );
}

/**
 * 解析接口（region=auto）返回的基础信息统一成页面字段。
 * 该接口不消耗查询次数，次数用尽时仍可拿到玩家昵称/等级/头像/最后游戏时间。
 */
function normalizeCzjSummonerBase(raw) {
  const sources = [raw, raw?.summoner, raw?.base, raw?.info, raw?.profile].filter(
    item => item && typeof item === "object",
  );
  const pick = keys => {
    for (const source of sources) {
      for (const key of keys) {
        const value = source[key];
        if (value !== undefined && value !== null && value !== "") return value;
      }
    }
    return undefined;
  };
  return {
    puuid: pick(["puuid"]),
    serverId: pick(["region", "serverId", "regionName"]),
    profileIconId: pick(["profileIconId", "icon", "iconId", "profile_icon_id"]),
    level: pick(["level", "summonerLevel", "summoner_level"]),
    privacy: pick(["privacy"]),
    lastGameDate: pick([
      "lastGameDate",
      "lastGameTime",
      "last_game_date",
      "last_game_time",
      "lastOnline",
      "last_online",
    ]),
  };
}

/**
 * 只解析玩家基础信息（不拉战绩、不消耗查询次数）。
 * 次数用尽时单查峡谷用它兜底展示头像/昵称/等级/最后在线时间。
 */
export async function czjFetchSummonerPreview({ gameName, tagLine }) {
  const data = await czjRequest("/api/get_puuid.php", {
    method: "POST",
    body: { region: "auto", name: gameName, wb: tagLine },
    skipQuotaCheck: true,
  });
  const base = normalizeCzjSummonerBase(data);
  if (base.puuid && base.serverId) {
    setSummonerCache(`${gameName}#${tagLine}`, {
      puuid: base.puuid,
      serverId: base.serverId,
    });
  }
  return base;
}

/**
 * 地址5 在线查询（批量 tab 专用）：两段式调用，次数用尽也能把玩家展示出来
 * 1) 先按昵称解析全部玩家（region=auto，不消耗查询次数）：puuid/大区/等级/头像/最后游戏时间
 * 2) 再逐个按 puuid 授权（消耗查询次数）：第一个返回「次数已用完」立即中断，不再继续调
 * 返回 { results, quotaError }，results 与入参 players 顺序一致
 * onProgress(done, total)：每解析完一个玩家回调一次，供页面显示「查询中 x/N」
 * onAuthorizeProgress(done, total)：第二段授权阶段每成功一个回调一次
 */
export async function czjFetchOnlinePlayers({
  players = [],
  onProgress,
  onAuthorizeProgress,
} = {}) {
  const results = [];
  for (const player of players) {
    try {
      const data = await czjRequest("/api/get_puuid.php", {
        method: "POST",
        body: { region: "auto", name: player.gameName, wb: player.tagLine },
        // 解析接口不耗次数：忽略「次数用尽」缓存，保证仍能拿到基础信息
        skipQuotaCheck: true,
      });
      const base = normalizeCzjSummonerBase(data);
      if (base.puuid && base.serverId) {
        setSummonerCache(`${player.gameName}#${player.tagLine}`, {
          puuid: base.puuid,
          serverId: base.serverId,
        });
      }
      results.push({ ...player, base, overview: null, error: null });
    } catch (error) {
      results.push({ ...player, base: null, overview: null, error });
    }
    onProgress?.(results.length, players.length);
  }
  // 第二段：逐个授权（耗次数），第一个提示次数用尽就中断
  let quotaError = null;
  let authorized = 0;
  for (const item of results) {
    if (quotaError) break;
    if (!item.base?.puuid || !item.base?.serverId) continue;
    try {
      item.overview = await czjArmQuery({
        region: item.base.serverId,
        puuid: item.base.puuid,
      });
    } catch (error) {
      item.error = error;
      if (isCzjQuotaError(error)) {
        quotaError = error;
        break;
      }
    }
    authorized += 1;
    onAuthorizeProgress?.(authorized, results.length);
  }
  return { results, quotaError };
}

/* ------------------------------------------------------------------ */
/* 云顶之弈（TFT）                                                     */
/* ------------------------------------------------------------------ */

/**
 * 官网 TFT 历史战绩接口：
 *   POST /api/get_tft_match_page.php { region, puuid, page, limit, queueId? }
 *   POST /api/get_rank.php          { region, puuid }
 * 两者与峡谷战绩共用登录会话，查询前同样需要先按 puuid 调一次
 * /api/get_puuid.php 授权，否则会返回 403「请刷新网页，即可恢复E3」。
 */

const TFT_MATCH_CACHE = new Map();
const TFT_PAGE_SIZE = 20;

/** 云顶队列 → 页面 game_match_type（对齐 levelConfig.yunding_mod） */
const TFT_QUEUE_MODE_TYPE = {
  RANKED_TFT: 2,
  RANKED_TFT_TURBO: 3,
  RANKED_TFT_DOUBLE_UP: 5,
};

const TFT_MODE_LABEL = {
  1: "匹配赛",
  2: "排位赛",
  3: "狂暴赛",
  4: "双人模式",
  5: "双人排位",
  6: "恭喜发财",
};

/** get_rank.php 的排位队列中文名（含峡谷队列，与地址6/7 保持一致） */
const CZJ_RANK_QUEUE_LABEL = {
  JADE_RANKED_SOLO_5x5: "单双排",
  RANKED_SOLO_5x5: "单双排",
  RANKED_FLEX_SR: "灵活组排",
  RANKED_FLEX_TT: "灵活组排",
  RANKED_TFT: "云顶排位",
  RANKED_TFT_TURBO: "云顶狂暴",
  RANKED_TFT_DOUBLE_UP: "双人云顶",
};

/** 展示顺序：单双排 → 灵活组排 → 云顶 */
const CZJ_RANK_QUEUE_ORDER = [
  "JADE_RANKED_SOLO_5x5",
  "RANKED_SOLO_5x5",
  "RANKED_FLEX_SR",
  "RANKED_FLEX_TT",
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
];

/** 云顶相关队列：用于判断 0 场时是否仍要出卡片 */
const CZJ_TFT_RANK_QUEUES = [
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
];

/** 早已废弃的队列：接口仍返回占位（全 0），不展示 */
const CZJ_LEGACY_RANK_QUEUES = ["RANKED_PREMADE_5x5", "RANKED_TEAM_5x5"];

const TFT_TIER_CN = {
  IRON: "黑铁",
  BRONZE: "青铜",
  SILVER: "白银",
  GOLD: "黄金",
  PLATINUM: "铂金",
  EMERALD: "翡翠",
  DIAMOND: "钻石",
  MASTER: "大师",
  GRANDMASTER: "宗师",
  CHALLENGER: "王者",
  NONE: "未定级",
};

const TFT_APEX_TIERS = ["MASTER", "GRANDMASTER", "CHALLENGER"];

export function getCzjTftMatch(gameId) {
  if (gameId === undefined || gameId === null) return null;
  return TFT_MATCH_CACHE.get(String(gameId)) || null;
}

/** 刷新恢复：把 localStorage 中的 match 数组写回内存 Cache */
export function restoreCzjTftMatchCache(matches) {
  if (!Array.isArray(matches)) return;
  matches.forEach(m => {
    if (m && m.id) TFT_MATCH_CACHE.set(String(m.id), m);
  });
}

function tftParseJson(value) {
  if (!value || typeof value !== "string") return value;
  const text = value.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) return value;
  try {
    return JSON.parse(text);
  } catch (error) {
    return value;
  }
}

// 接口可能返回 { json: "...", metadata } / { info: {...} } / 直接是 Match-V5
function tftUnwrapInfo(raw) {
  const source = tftParseJson(raw) || {};
  const candidates = [
    tftParseJson(source.json),
    tftParseJson(source.info),
    tftParseJson(source.gameData),
    tftParseJson(source.game_data),
    tftParseJson(source.data),
    source,
  ];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    if (Array.isArray(candidate.participants)) return candidate;
    if (candidate.info && Array.isArray(candidate.info.participants)) {
      return candidate.info;
    }
  }
  return {};
}

function tftParticipants(raw, info) {
  const source = tftParseJson(raw) || {};
  const candidates = [
    info?.participants,
    tftParseJson(source.participants)?.participants,
    tftParseJson(source.participants),
    tftParseJson(source.info)?.participants,
  ];
  for (const list of candidates) {
    if (Array.isArray(list)) return list;
  }
  return [];
}

function tftTagList(raw, info) {
  const source = tftParseJson(raw) || {};
  const tags =
    source?.metadata?.tags ?? source?.tags ?? info?.metadata?.tags ?? [];
  return Array.isArray(tags) ? tags.map(tag => String(tag || "").trim()) : [];
}

function tftNumber(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === "") continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return 0;
}

function tftText(...values) {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

function tftSetNumber(raw, info) {
  const explicit = tftNumber(
    info?.tft_set_number,
    info?.tftSetNumber,
    info?.set_number,
    info?.setNumber,
    tftParseJson(raw)?.tft_set_number,
    tftParseJson(raw)?.tftSetNumber,
  );
  if (explicit > 0) return explicit;
  const tag = tftTagList(raw, info).find(item => /^TFTSet\d+$/i.test(item));
  const matched = String(tag || "").match(/^TFTSet(\d+)$/i);
  return matched ? Number(matched[1]) : 0;
}

function tftQueueId(raw, info) {
  return tftNumber(
    info?.queue_id,
    info?.queueId,
    tftParseJson(raw)?.queue_id,
    tftParseJson(raw)?.queueId,
  );
}

function tftModeType(queueId, modeName) {
  if (queueId === 1100) return 2;
  if (queueId === 1090) return 1;
  if (queueId === 1130 || queueId === 6111) return 3;
  if (queueId === 1160 || queueId === 1180) return 4;
  if (queueId === 1210) return 6;
  const name = String(modeName || "");
  if (name.includes("排位")) return 2;
  if (name.includes("狂暴")) return 3;
  if (name.includes("双人")) return 5;
  if (name.includes("恭喜发财")) return 6;
  return 1;
}

function tftModeName(queueId, modeName) {
  if (modeName) return modeName;
  if (queueId === 1090) return "匹配模式";
  if (queueId === 1100) return "排位赛";
  if (queueId === 1130) return "狂暴模式";
  if (queueId === 1160) return "双人作战";
  if (queueId === 1210) return "恭喜发财";
  return "云顶之弈";
}

function tftPrettyName(value) {
  return String(value || "")
    .replace(/^TFT\d*_/i, "")
    .replace(/^TFT_Item_/i, "")
    .replace(/^TFT_/i, "")
    .replace(/_/g, " ")
    .trim();
}

function tftNormalizeUnit(raw) {
  const unit = raw && typeof raw === "object" ? raw : { character_id: raw };
  const id = tftText(
    unit.character_id,
    unit.characterId,
    unit.hero_EN_name,
    unit.name,
  );
  const items = Array.isArray(unit.itemNames)
    ? unit.itemNames
    : Array.isArray(unit.items)
      ? unit.items
      : Array.isArray(unit.item_names)
        ? unit.item_names
        : [];
  return {
    id,
    name:
      tftUnitCnName(id) ||
      tftCharacterCnName(id) ||
      tftPrettyName(unit.name || id),
    icon: tftUnitIconUrl(id),
    starLevel: Math.max(1, tftNumber(unit.tier, unit.star, unit.stars) || 1),
    items: items.map(item => {
      const itemId = typeof item === "object" ? item.name || item.id : item;
      return {
        id: itemId,
        name: tftPrettyName(itemId),
        icon: tftItemIconUrl(itemId),
      };
    }),
  };
}

function tftNormalizeTrait(raw) {
  const trait = raw && typeof raw === "object" ? raw : { name: raw };
  const id = tftText(trait.id, trait.name);
  return {
    id,
    name:
      tftTraitCnName(id) ||
      tftText(trait.displayName, trait.name, tftPrettyName(id)),
    icon: tftTraitIconUrl(id),
    units: tftNumber(trait.num_units, trait.numUnits, trait.unitCount),
    style: tftNumber(trait.style, trait.tier_current, trait.tierCurrent),
    active: tftNumber(trait.style, trait.tier_current, trait.tierCurrent) > 0,
  };
}

function tftNormalizeParticipant(raw, puuid) {
  const source = raw && typeof raw === "object" ? raw : {};
  const playerPuuid = tftText(source.puuid, source.PUUID, source.player_puuid);
  const traits = Array.isArray(source.traits)
    ? source.traits.map(tftNormalizeTrait)
    : [];
  const units = Array.isArray(source.units)
    ? source.units.map(tftNormalizeUnit)
    : [];
  return {
    puuid: playerPuuid,
    name: tftText(
      source.riotIdGameName,
      source.riot_id_game_name,
      source.gameName,
      source.summonerName,
      source.name,
      playerPuuid ? `玩家 ${playerPuuid.slice(0, 6)}` : "玩家",
    ),
    tagLine: tftText(
      source.riotIdTagline,
      source.riot_id_tagline,
      source.tagLine,
    ),
    placement: tftNumber(source.placement, source.rank, source.finishPosition),
    level: tftNumber(source.level, source.player_level, source.playerLevel),
    goldLeft: tftNumber(source.gold_left, source.goldLeft),
    damage: tftNumber(
      source.total_damage_to_players,
      source.totalDamageToPlayers,
      source.damageToPlayers,
    ),
    playersEliminated: tftNumber(
      source.players_eliminated,
      source.playersEliminated,
    ),
    lastRound: tftText(
      source.last_round,
      source.lastRound,
      source.stage,
      source.eliminatedRound,
    ),
    traits: traits
      .filter(trait => trait.active)
      .sort(
        (left, right) => right.style - left.style || right.units - left.units,
      ),
    units,
    raw: source,
    isMe: Boolean(playerPuuid && playerPuuid === puuid),
  };
}

function tftNormalizeMatch(raw, puuid) {
  const source = tftParseJson(raw) || {};
  const info = tftUnwrapInfo(source);
  if (!info || (!info.participants && !source.participants)) return null;
  const allParticipants = tftParticipants(source, info);
  if (!allParticipants.length) return null;

  const participants = allParticipants.map(item =>
    tftNormalizeParticipant(item, puuid),
  );
  const me =
    participants.find(player => player.isMe) ||
    participants.find(player => player.puuid && player.puuid === puuid) ||
    participants[0];

  const queueId = tftQueueId(source, info);
  const rawGameType = tftText(
    info.tft_game_type,
    info.tftGameType,
    info.game_type,
    info.gameType,
  );
  const modeName = tftModeName(
    queueId,
    /^standard$/i.test(rawGameType) ? "" : rawGameType,
  );
  const rawCreation = tftNumber(
    info.game_datetime,
    info.gameDatetime,
    info.gameCreation,
    info.game_creation,
    source.gameCreation,
    source.game_datetime,
  );
  // Match-V5 用毫秒；部分代理会降级成秒，这里统一成毫秒
  const gameCreation =
    rawCreation > 0 && rawCreation < 1e11 ? rawCreation * 1000 : rawCreation;
  const gameDuration = tftNumber(
    info.game_length,
    info.gameLength,
    info.duration,
    source.game_length,
    source.gameLength,
  );
  const matchId = tftText(
    source?.metadata?.match_id,
    source?.metadata?.matchId,
    source.matchId,
    info.game_id,
    info.gameId,
    `${gameCreation}-${me.puuid || "tft"}`,
  );
  const modeType = tftModeType(queueId, modeName);
  const placement = Math.max(0, me.placement);
  const lastRound = me.lastRound;

  return {
    id: matchId,
    puuid,
    placement,
    level: me.level,
    goldLeft: me.goldLeft,
    totalDamageToPlayers: me.damage,
    playersEliminated: me.playersEliminated,
    gameCreation,
    gameDuration,
    gameEndTimestamp: gameCreation + gameDuration * 1000,
    queueId,
    modeType,
    modeName,
    setNumber: tftSetNumber(source, info),
    elimination: {
      text: lastRound ? `淘汰 ${lastRound}` : "",
    },
    participants,
    me,
    raw: source,
  };
}

function tftRankEntries(payload) {
  const queues =
    payload?.queues ?? payload?.data?.queues ?? payload?.data ?? payload;
  if (Array.isArray(queues)) return queues;
  if (!queues || typeof queues !== "object") return [];
  return Object.entries(queues).map(([queueType, rank]) =>
    rank && typeof rank === "object" ? { queueType, ...rank } : { queueType },
  );
}

function tftRankQueueType(rank) {
  return tftText(rank?.queueType, rank?.queue_type, rank?.type);
}

function tftRankTierText(rank) {
  const tier = String(tftText(rank?.tier, rank?.highestTier)).toUpperCase();
  if (!tier || tier === "NONE") return "未定级";
  const tierCn = TFT_TIER_CN[tier] || tier;
  if (TFT_APEX_TIERS.includes(tier)) return tierCn;
  const division = tftText(rank?.rank, rank?.division, rank?.highestRank);
  return division ? `${tierCn} ${division}` : tierCn;
}

function tftRankLabel(queueType) {
  if (queueType === "RANKED_TFT_TURBO") return "狂暴模式";
  if (queueType === "RANKED_TFT_DOUBLE_UP") return "双人作战";
  return "云顶排位";
}

/**
 * 把 get_rank.php 的 queues 全部转成卡片「各队列段位」区块的数据（含峡谷队列）。
 * 这些字段是官方段位接口的权威值：0 场也照常返回 0（胜点/胜负/连胜/定位赛场次），
 * 由页面决定是否展示，不能因为值为 0 就丢掉整条队列。
 */
function czjRankedQueueList(ranks) {
  if (!Array.isArray(ranks)) return [];
  const list = ranks
    .filter(rank => !CZJ_LEGACY_RANK_QUEUES.includes(tftRankQueueType(rank)))
    .sort(
      (a, b) =>
        (CZJ_RANK_QUEUE_ORDER.indexOf(tftRankQueueType(a)) + 1 || 99) -
        (CZJ_RANK_QUEUE_ORDER.indexOf(tftRankQueueType(b)) + 1 || 99),
    )
    .map(rank => {
      const queueType = tftRankQueueType(rank);
      const wins = tftNumber(rank?.wins);
      const losses = tftNumber(rank?.losses);
      const played = wins + losses;
      const highestTierCode = String(tftText(rank?.highestTier)).toUpperCase();
      return {
        queueType,
        label: CZJ_RANK_QUEUE_LABEL[queueType] || queueType,
        tier: tftRankTierText(rank),
        leaguePoints: tftNumber(rank?.leaguePoints),
        total: played,
        wins,
        losses,
        // 0 场按 0.00% 展示，避免整项被隐藏
        rate: played ? ((wins / played) * 100).toFixed(2) : "0.00",
        winStreak: tftNumber(rank?.winStreak),
        nextPoints: tftNumber(rank?.leaguePointsToNextRank),
        cumulativeLp: tftNumber(rank?.cumulativeLp),
        provisionalRemaining: tftNumber(rank?.provisionalGamesRemaining),
        provisionalThreshold: tftNumber(rank?.provisionalGameThreshold),
        highestTier:
          highestTierCode && highestTierCode !== "NONE"
            ? TFT_TIER_CN[highestTierCode] || highestTierCode
            : "",
        highestRank: tftText(rank?.highestRank),
      };
    });
  // JADE_RANKED_SOLO_5x5 与 RANKED_SOLO_5x5 都叫「单双排」，是同模式的两套队列 key，
  // 只保留场次更多（真实数据）的那条
  const byLabel = new Map();
  list.forEach(item => {
    const prev = byLabel.get(item.label);
    if (!prev || item.total > prev.total) byLabel.set(item.label, item);
  });
  return [...byLabel.values()];
}

function tftFormatTime(seconds) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/**
 * 云顶战绩列表分页。返回 { list, hasMore }，list 内为原始 Match-V5 数据。
 */
async function czjTftMatchPage({
  region,
  puuid,
  page = 1,
  size = TFT_PAGE_SIZE,
  queueId = 0,
  authorized = false,
}) {
  if (!authorized) {
    await czjArmQuery({ region, puuid });
  }
  const body = { region, puuid, page, limit: size };
  const numericQueueId = Number(queueId) || 0;
  if (numericQueueId > 0) body.queueId = numericQueueId;

  const resData = await czjRequestResponse("/api/get_tft_match_page.php", {
    method: "POST",
    body,
  });
  const payload = resData?.data ?? resData;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.games)
      ? payload.games
      : Array.isArray(resData?.games)
        ? resData.games
        : [];
  const pageInfo = resData?.page || payload?.page || {};
  return {
    list,
    hasMore: Boolean(pageInfo.hasMore ?? list.length >= size),
  };
}

async function czjTftRanks({ region, puuid, authorized = false }) {
  if (!authorized) {
    await czjArmQuery({ region, puuid });
  }
  const data = await czjRequest("/api/get_rank.php", {
    method: "POST",
    body: { region, puuid },
  });
  return {
    queues: tftRankEntries(data),
    seasons: data?.seasons || {},
  };
}

/**
 * 查询云顶战绩并转换成 yundingQuery / YundingRecordCard 使用的数据结构。
 * 列表里每场对局已包含完整参与者信息，详情页按 game_id 从内存缓存读取。
 */
export async function czjFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  count = 10,
  // >0 时走真实分页：只请求该页（size=count），不再循环多页拼凑
  page = 0,
  queueId = 0,
  puuid: providedPuuid,
} = {}) {
  const realPage = Math.max(0, Math.floor(Number(page) || 0));
  // 真实分页翻页时不清缓存，避免清掉前面页的详情数据
  if (realPage <= 0) {
    TFT_MATCH_CACHE.clear();
  }

  let puuid = String(providedPuuid || "");
  let serverId = "";
  let overview = null;
  // 真实分页（page>0）时带 puuid 跳过解析召唤师，用上一页已缓存的值
  if (!puuid) {
    const summoner = await czjResolveSummoner({ gameName, tagLine });
    puuid = summoner.puuid;
    serverId = summoner.serverId;
  } else {
    // 从缓存中取 serverId（真实分页翻页时已解析过）
    const cached = getSummonerCache()[`${gameName}#${tagLine}`];
    serverId = cached?.serverId || "";
  }
  if (!puuid || !serverId) {
    throw new Error("未找到该召唤师");
  }

  // 授权接口同时返回玩家基础信息；查询授权只需一次，后续分页按顺序拉取
  if (realPage <= 0 || !providedPuuid) {
    overview = await czjArmQuery({ region: serverId, puuid });
  }
  const total = Math.max(1, Number(count) || 10);
  const rawMatches = [];
  const seen = new Set();
  let hasMore = false;
  if (realPage > 0) {
    // 真实分页：只拉目标页，size 就是每页条数；接口返回满页视为还有下一页
    const { list } = await czjTftMatchPage({
      region: serverId,
      puuid,
      page: realPage,
      size: Math.min(total, TFT_PAGE_SIZE),
      queueId,
      authorized: true,
    });
    hasMore = list.length >= Math.min(total, TFT_PAGE_SIZE);
    list.forEach(item => {
      const normalized = tftNormalizeMatch(item, puuid);
      if (!normalized || seen.has(String(normalized.id))) return;
      seen.add(String(normalized.id));
      rawMatches.push(normalized);
    });
  } else {
    for (let pageNum = 1; rawMatches.length < total; pageNum += 1) {
      const { list, hasMore: more } = await czjTftMatchPage({
        region: serverId,
        puuid,
        page: pageNum,
        size: TFT_PAGE_SIZE,
        queueId,
        authorized: true,
      });
      if (!list.length) break;
      list.forEach(item => {
        const normalized = tftNormalizeMatch(item, puuid);
        if (!normalized || seen.has(String(normalized.id))) return;
        seen.add(String(normalized.id));
        rawMatches.push(normalized);
      });
      if (!more) break;
    }
  }

  // 真实分页翻页时跳过段位查询（get_rank.php），段位在首次查询时已拿到，
  // 翻页只需战绩列表，省一次请求
  let ranks = [];
  if (realPage <= 0) {
    try {
      const rankData = await czjTftRanks({
        region: serverId,
        puuid,
        authorized: true,
      });
      ranks = rankData.queues;
    } catch (error) {
      // 段位是附加展示项，接口异常不能影响正常战绩查询
      console.log("峡谷查个分云顶段位查询失败", error);
    }
  }

  const matches = rawMatches.slice(0, total);
  // 0 场也能出卡片：只要段位接口还有该玩家的云顶队列数据，就按 0 场展示
  const hasTftRank = ranks.some(rank =>
    CZJ_TFT_RANK_QUEUES.includes(tftRankQueueType(rank)),
  );
  if (!matches.length && !hasTftRank) {
    throw new Error("未查询到云顶战绩");
  }

  const rankByType = new Map();
  ranks.forEach(rank => {
    const queueType = tftRankQueueType(rank);
    if (queueType) rankByType.set(queueType, rank);
  });

  const groups = new Map();
  const data = matches.map(match => {
    TFT_MATCH_CACHE.set(String(match.id), match);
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
    return {
      game_id: match.id,
      ranking: placement,
      // 评级只到 7（D），第 8 名按最低评级展示
      game_score: Math.min(placement || 7, 7),
      game_match_type: type,
      end_time: Math.floor((Number(match.gameEndTimestamp) || 0) / 1000),
      set_number: match.setNumber,
    };
  });

  const mapOneInfoList = [...groups.values()].map(group => {
    const queueType = Object.keys(TFT_QUEUE_MODE_TYPE).find(
      key => TFT_QUEUE_MODE_TYPE[key] === group.type,
    );
    const rank = queueType ? rankByType.get(queueType) : null;
    const tier = rank ? tftRankTierText(rank) : "未定级";
    return {
      type: TFT_MODE_LABEL[group.type] || "云顶对弈",
      tier,
      winPoint:
        tier && tier !== "未定级"
          ? tftNumber(rank?.leaguePoints, rank?.lp)
          : undefined,
      total: group.total,
      wins: group.wins,
      top1Rate: ((group.top1 / group.total) * 100).toFixed(1),
      topThreeRate: ((group.top3 / group.total) * 100).toFixed(1),
    };
  });

  const totalGames = data.length;
  const wins = mapOneInfoList.reduce((sum, item) => sum + item.wins, 0);
  const losses = totalGames - wins;
  const rate = totalGames ? ((wins / totalGames) * 100).toFixed(2) : "0.00";

  const highestRankQueue = [
    "RANKED_TFT",
    "RANKED_TFT_TURBO",
    "RANKED_TFT_DOUBLE_UP",
  ]
    .map(queueType => rankByType.get(queueType))
    .find(rank => rank && String(rank.tier || "").toUpperCase() !== "NONE");
  const highestRank = highestRankQueue
    ? {
        tier: tftRankTierText(highestRankQueue),
        label: tftRankLabel(tftRankQueueType(highestRankQueue)),
      }
    : null;

  const nameInfoNew = tagLine ? `${gameName}#${tagLine}` : gameName;

  return {
    __czjTft: true,
    puuid,
    areaId,
    name: gameName,
    tagLine,
    realPaging: realPage > 0,
    page: realPage > 0 ? realPage : 1,
    pageSize: total,
    hasMore: realPage > 0 ? hasMore : undefined,
    nameInfoNew,
    iconId: overview?.profileIconId ?? overview?.iconId ?? "",
    level: overview?.level ?? overview?.summonerLevel ?? "",
    // 大区：get_puuid.php 返回的 region 字段（如「联盟三区」）
    regionName: serverId || overview?.region || "",
    areaName: serverId || overview?.region || "",
    // 云顶段位明细（来自 get_rank.php，含 0 场队列）
    rankedQueues: czjRankedQueueList(ranks),
    message: "",
    totalGames,
    wins,
    losses,
    rate,
    mvp: 0,
    svp: 0,
    blackoutTimes: 0,
    startTime: data.length ? tftFormatTime(data[data.length - 1].end_time) : "",
    endTime: data.length ? tftFormatTime(data[0].end_time) : "",
    data,
    battleInfo: {
      nameInfoNew,
      mapOneInfoList,
      seasonInfoMap: {
        totalGames,
        totalRate: `${rate}%`,
        maxTier: highestRank?.tier || "",
        maxQueue: highestRank?.label || "",
      },
    },
  };
}
