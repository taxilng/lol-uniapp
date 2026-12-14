import { lesoNeedSign, lesoSignHeaders } from "@/utils/lesoSign";
import {
  LESO_TFT_MODE_LABEL,
  LESO_TFT_QUEUE_TYPE,
  lesoTftRankText,
  normalizeLesoTftMatch,
} from "@/utils/lesoTftMatch";
import {
  clearMiniProgramSessionCookie,
  getMiniProgramSessionCookie,
  saveMiniProgramSessionCookie,
} from "@/utils/miniProgramCookie";

/**
 * lolso1.com（搜联盟）接口封装
 *
 * H5 开发环境走 vite 代理 /leso -> https://r1.lolso1.com（同源下会话 cookie 由浏览器自动携带）
 * 微信小程序和 App 直连时需手动保存并回传 Set-Cookie。
 * 登录：POST /user/login { account, password, rememberMe }，成功后服务端 Set-Cookie 会话
 * 注意：同一账号重复登录会顶掉旧会话（浏览器登录会顶掉 App/其他端登录态）
 */

let LESO_BASE = "/leso";
// 小程序和 App 没有开发服务器代理，必须直接请求完整域名。
// #ifndef H5
LESO_BASE = "https://r1.lolso1.com";
// #endif

// 搜联盟账号池：默认预置 fx1 ~ fx20，密码统一 123456
// 首次运行时写入本地存储，设置页可继续增删
const LESO_POOL_KEY = "lesoAccountPool";
const LESO_ACCOUNT_INDEX_KEY = "lesoAccountIndex";
const LESO_SESSION_COOKIE_KEY = "lesoSessionCookie";
const LESO_LOGIN_PATH = "/user/login";

// 预置默认账号池（fx1 ~ fx20，密码 123456）
const DEFAULT_LESO_POOL = Array.from({ length: 20 }, (_, i) => ({
  account: `fx${i + 1}`,
  password: "123456",
}));

// 兼容旧代码的常量：首次调用时返回默认账号名数组
export const LESO_ACCOUNT_POOL = DEFAULT_LESO_POOL.map((item) => item.account);

function readLesoPool() {
  try {
    const raw = uni.getStorageSync(LESO_POOL_KEY);
    if (raw === "" || raw === null || raw === undefined) {
      uni.setStorageSync(LESO_POOL_KEY, JSON.stringify(DEFAULT_LESO_POOL));
      return DEFAULT_LESO_POOL.map((item) => ({ ...item }));
    }
    const list = typeof raw === "string" && raw ? JSON.parse(raw) : raw;
    if (!Array.isArray(list) || !list.length) {
      uni.setStorageSync(LESO_POOL_KEY, JSON.stringify(DEFAULT_LESO_POOL));
      return DEFAULT_LESO_POOL.map((item) => ({ ...item }));
    }
    // 兼容旧格式（纯字符串数组）和新格式（{ account, password }）
    const map = new Map();
    list.forEach((item) => {
      const account = String(typeof item === "string" ? item : item?.account ?? "").trim();
      if (!account) return;
      const password = String(typeof item === "string" ? "123456" : item?.password ?? "123456");
      if (!map.has(account)) map.set(account, { account, password });
    });
    return [...map.values()];
  } catch (error) {
    console.log("读取搜联盟账号池失败", error);
    return DEFAULT_LESO_POOL.map((item) => ({ ...item }));
  }
}

// 获取账号池（返回账号名数组，兼容旧代码直接用 LESO_ACCOUNT_POOL 的场景）
export function getLesoAccountPool() {
  return readLesoPool().map((item) => item.account);
}

// 获取账号密码
export function getLesoAccountPassword(account) {
  const entry = readLesoPool().find((item) => item.account === account);
  return entry?.password || "123456";
}

// 设置账号池（整体替换）
export function setLesoAccountPool(list) {
  const previous = getLesoCurrentAccount();
  const entries = [];
  const seen = new Set();
  (list || []).forEach((item) => {
    const account = String(typeof item === "string" ? item : item?.account ?? "").trim();
    if (!account || seen.has(account)) return;
    seen.add(account);
    const password = String(typeof item === "string" ? "123456" : item?.password ?? "123456");
    entries.push({ account, password });
  });
  uni.setStorageSync(LESO_POOL_KEY, JSON.stringify(entries));
  const idx = entries.findIndex((item) => item.account === previous);
  uni.setStorageSync(LESO_ACCOUNT_INDEX_KEY, idx >= 0 ? idx : 0);
  // 更新兼容常量
  LESO_ACCOUNT_POOL.length = 0;
  LESO_ACCOUNT_POOL.push(...entries.map((item) => item.account));
  return entries.map((item) => item.account);
}

// 添加账号（已存在则更新密码）
export function addLesoAccount(account, password) {
  const name = String(account || "").trim();
  const pwd = String(password || "");
  if (!name) throw new Error("请输入账号");
  if (!pwd) throw new Error("请输入密码");
  const entries = readLesoPool();
  const idx = entries.findIndex((item) => item.account === name);
  if (idx >= 0) entries[idx] = { account: name, password: pwd };
  else entries.push({ account: name, password: pwd });
  setLesoAccountPool(entries);
  return true;
}

// 删除账号
export function removeLesoAccount(account) {
  const entries = readLesoPool().filter((item) => item.account !== account);
  setLesoAccountPool(entries);
}

// 当前使用的账号下标
export function getLesoAccountIndex() {
  const pool = getLesoAccountPool();
  const idx = Number(uni.getStorageSync(LESO_ACCOUNT_INDEX_KEY));
  return idx >= 0 && idx < pool.length ? idx : 0;
}

// 当前使用的账号（默认 fx1）
export function getLesoCurrentAccount() {
  const pool = getLesoAccountPool();
  return pool[getLesoAccountIndex()] || pool[0];
}

// 设置当前账号
export function setLesoCurrentAccount(account) {
  const pool = getLesoAccountPool();
  const idx = pool.indexOf(account);
  if (idx < 0) return false;
  uni.setStorageSync(LESO_ACCOUNT_INDEX_KEY, idx);
  return true;
}

// 账号池状态：记录哪些账号登录过、哪些额度已用完（持久化到本地）
// 结构：{ fx1: { logged: true, exhausted: true }, ... }
const LESO_ACCOUNT_STATUS_KEY = "lesoAccountStatus";

function getAccountStatusMap() {
  try {
    const obj = JSON.parse(uni.getStorageSync(LESO_ACCOUNT_STATUS_KEY));
    return obj && typeof obj === "object" ? obj : {};
  } catch (error) {
    return {};
  }
}

function setAccountStatus(account, patch) {
  const map = getAccountStatusMap();
  map[account] = { ...map[account], ...patch };
  uni.setStorageSync(LESO_ACCOUNT_STATUS_KEY, JSON.stringify(map));
}

// 供设置页展示账号池使用情况
export function getLesoAccountStatus() {
  return getAccountStatusMap();
}

// 手动选择账号池中某个账号登录（设置页点击账号行），并查询其剩余额度
// 注意：重复登录会顶掉旧会话，登录后当前会话即为该账号
export async function lesoSelectPoolAccount(account) {
  const pool = getLesoAccountPool();
  const idx = pool.indexOf(account);
  if (idx < 0) {
    throw new Error("账号不在账号池中");
  }
  uni.setStorageSync(LESO_ACCOUNT_INDEX_KEY, idx);
  // 动态账号池下需要刷新兼容常量
  LESO_ACCOUNT_POOL.length = 0;
  LESO_ACCOUNT_POOL.push(...pool);
  await ensureLesoLogin();
  const sub = await lesoMySubscription();
  const quota = sub?.[0]?.freeQuota;
  const quotaInfo = quota
    ? { remaining: quota.remainingQuantity, total: quota.totalQuantity }
    : undefined;
  if (quotaInfo) {
    // 顺带按真实额度修正 exhausted 标记（额度按天重置，本地标记可能过期）
    setAccountStatus(account, {
      quota: quotaInfo,
      exhausted: Number(quota.remainingQuantity) <= 0,
    });
  }
  return quotaInfo;
}

export function lesoUrl(path, query = {}) {
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return qs ? `${path}?${qs}` : path;
}

async function lesoRawRequest(
  pathWithQuery,
  { method = "GET", body } = {}
) {
  const path = pathWithQuery.split("?")[0];
  const header = { "Content-Type": "application/json" };
  if (path === LESO_LOGIN_PATH) {
    clearMiniProgramSessionCookie(LESO_SESSION_COOKIE_KEY);
  } else {
    const cookie = getMiniProgramSessionCookie(LESO_SESSION_COOKIE_KEY);
    if (cookie) {
      header.Cookie = cookie;
    }
  }
  if (lesoNeedSign(path)) {
    Object.assign(header, lesoSignHeaders(method, pathWithQuery, body ?? null));
  }
  const res = await uni.request({
    url: `${LESO_BASE}${pathWithQuery}`,
    method,
    data: body,
    header,
  });
  if (path === LESO_LOGIN_PATH) {
    saveMiniProgramSessionCookie(
      LESO_SESSION_COOKIE_KEY,
      res?.header,
      res?.cookies
    );
  }
  return res?.data ?? {};
}

let loginPromise = null;

// 自动登录：用账号池中当前账号登录搜联盟
// 并发请求共享同一个登录过程，避免重复登录互相顶掉会话
function ensureLesoLogin() {
  if (!loginPromise) {
    const account = getLesoCurrentAccount();
    const password = getLesoAccountPassword(account);
    loginPromise = lesoRawRequest("/user/login", {
      method: "POST",
      body: {
        account,
        password,
        rememberMe: true,
      },
    })
      .then(resData => {
        if (resData.errCode !== "0000" && resData.errCode !== 0) {
          const err = new Error(
            resData.message || "搜联盟自动登录失败"
          );
          err.errCode = resData.errCode;
          throw err;
        }
        // 记录该账号登录过
        setAccountStatus(account, { logged: true });
        return resData.data;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

let switchingPromise = null;

// 额度用尽：切换到账号池下一个账号并重新登录
// 并发请求共享同一次切换，旧账号的迟到响应不会再次推进账号下标
function switchToNextAccount(failedAccount) {
  if (getLesoCurrentAccount() !== failedAccount) {
    return switchingPromise ?? Promise.resolve();
  }
  if (!switchingPromise) {
    const pool = getLesoAccountPool();
    const nextIdx = (getLesoAccountIndex() + 1) % pool.length;
    uni.setStorageSync(LESO_ACCOUNT_INDEX_KEY, nextIdx);
    console.log("搜联盟额度用尽，切换账号：", getLesoCurrentAccount());
    switchingPromise = ensureLesoLogin().finally(() => {
      switchingPromise = null;
    });
  }
  return switchingPromise;
}

async function lesoRequest(pathWithQuery, { method = "GET", body } = {}) {
  const path = pathWithQuery.split("?")[0];
  if (path === LESO_LOGIN_PATH) {
    const resData = await lesoRawRequest(pathWithQuery, { method, body });
    if (resData.errCode === "0000" || resData.errCode === 0) {
      return resData.data;
    }
    const err = new Error(resData.message || "搜联盟接口请求失败");
    err.errCode = resData.errCode;
    err.requestID = resData.requestID;
    throw err;
  }

  let resData = {};
  let accountAttempts = 0;
  const pool = getLesoAccountPool();
  for (
    let attempt = 0;
    attempt < pool.length;
    attempt += 1
  ) {
    const requestAccount = getLesoCurrentAccount();
    accountAttempts += 1;
    resData = await lesoRawRequest(pathWithQuery, { method, body });

    if (resData.errCode === "0000" || resData.errCode === 0) {
      return resData.data;
    }

    if (resData.errCode === "ERR_UNAUTHORIZED") {
      // 会话失效：自动登录一次并重试
      await ensureLesoLogin();
      resData = await lesoRawRequest(pathWithQuery, { method, body });
      if (resData.errCode === "0000" || resData.errCode === 0) {
        return resData.data;
      }
    }

    if (resData.errCode === "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED") {
      setAccountStatus(requestAccount, { exhausted: true });
      if (attempt < pool.length - 1) {
        await switchToNextAccount(requestAccount);
        continue;
      }
    }
    break;
  }

  const triedAllAccounts =
    resData.errCode === "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED" &&
    accountAttempts >= pool.length;
  const message = triedAllAccounts
    ? `已尝试 ${pool.length} 个账号，均无可用查询额度。${resData.message ?? ""}`
    : resData.message || "搜联盟接口请求失败";
  const err = new Error(message);
  err.errCode = resData.errCode;
  err.requestID = resData.requestID;
  throw err;
}

// 登录（无需签名）；H5 由代理同源自动保存 Cookie，小程序手动转存；account 即用户名
export function lesoLogin({ account, password, rememberMe = true }) {
  return lesoRequest("/user/login", {
    method: "POST",
    body: { account, password, rememberMe },
  });
}

// 注册：username 3-16位数字、字母或中文；phone/email 必填；inviteCode 可选
export function lesoRegister(body) {
  return lesoRequest("/user/register", { method: "POST", body });
}

// 退出登录
export async function lesoLogout() {
  try {
    return await lesoRequest("/user/logout", { method: "POST" });
  } finally {
    clearMiniProgramSessionCookie(LESO_SESSION_COOKIE_KEY);
  }
}

// 当前登录用户
export function lesoMe() {
  return lesoRequest("/user/me");
}

// 我的订阅与免费额度（data[0].freeQuota 为联盟查询每日额度）
export function lesoMySubscription() {
  return lesoRequest("/subscription/my");
}

// 查询玩家（返回 puuid / server_id / 等级），player 格式：游戏名#tagLine
export function lesoQueryRecords(params = {}) {
  const { page = 1, pageSize = 8, player, group = true } = params;
  return lesoRequest(
    lesoUrl("/league/player/query-records", { page, pageSize, player, group })
  );
}

// 发起一次玩家查询（POST）
export function lesoQueryRecord(body) {
  return lesoRequest("/league/player/query-record", { method: "POST", body });
}

// 解析召唤师：游戏名 + tagLine → { puuid, serverId }
// 结果按 `gameName#tagLine` 缓存到本地，命中后不再请求接口
const SUMMONER_CACHE_KEY = "lesoSummonerCache";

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

export async function lesoResolveSummoner({ gameName, tagLine }) {
  const key = `${gameName}#${tagLine}`;
  const cached = getSummonerCache()[key];
  if (cached?.puuid && cached?.serverId) {
    return cached;
  }
  const data = await lesoRequest("/league/player/server_info", {
    method: "POST",
    body: { gameName, tagLine },
  });
  const value = { puuid: data?.puuid, serverId: data?.serverId };
  if (value.puuid && value.serverId) {
    setSummonerCache(key, value);
  }
  return value;
}

// 玩家总览（base: puuid/profileIconId/privacy/level/lastGameDate/gameName/tagLine）
export function lesoOverview({ serverId, puuid }) {
  return lesoRequest("/league/player/overview", {
    method: "POST",
    body: { serverId, puuid },
  });
}

// 对局分析（matchHistory: Riot Match-V5 格式，每页最多 20 场）
// tag: 队列过滤（-1 全部），page 从 1 开始
// 搜联盟 participants 用 championID（大写），这里统一补一份 championId 供下游使用
export function lesoMatchAnalysis({ serverId, puuid, page = 1, size = 20, tag = -1 }) {
  return lesoRequest("/league/player/match_analysis", {
    method: "POST",
    body: { serverId, puuid, page, size, tag },
  }).then(data => {
    (data?.matchHistory ?? []).forEach(m => {
      (m.participants ?? []).forEach(p => {
        if (p.championId === undefined && p.championID !== undefined) {
          p.championId = p.championID;
        }
      });
    });
    return data;
  });
}

/**
 * 获取玩家完整数据（baseInfo + list 结构）
 * 返回 { puuid, serverId, base, matchHistory, statistics }
 * base 包含 lastGameDate/privacy/level 等基础信息
 * matchHistory 为 Riot Match-V5 格式对局数组（participants/gameDuration/queueId 等）
 * statistics.summary 为多页汇总（按场次加权平均）
 */
export async function lesoFetchPlayerFull({ gameName, tagLine, count = 20, queueId = 0 }) {
  const { puuid, serverId } = await lesoResolveSummoner({ gameName, tagLine });
  const totalPages = Math.max(1, Math.ceil(count / 20));
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
  // 模式筛选：tag 即队列过滤（-1 全部），前端统一传 queueId，0 视为全部
  const tag = queueId > 0 ? queueId : -1;
  const [overview, matchPages] = await Promise.all([
    lesoOverview({ serverId, puuid }),
    Promise.all(
      pages.map(page =>
        lesoMatchAnalysis({ serverId, puuid, page, size: 20, tag }).catch(
          () => ({ matchHistory: [] })
        )
      )
    ),
  ]);
  // 按页拼接并按开始时间去重、倒序（最新在前）
  const seen = new Set();
  const matchHistory = [];
  matchPages
    .map(m => m?.matchHistory ?? [])
    .flat()
    .forEach(m => {
      if (m?.gameId && !seen.has(m.gameId)) {
        seen.add(m.gameId);
        matchHistory.push(m);
      }
    });
  matchHistory.sort((a, b) => b.gameStartTimestamp - a.gameStartTimestamp);

  // 每页 statistics.summary 只统计该页的场次，需按场次加权：
  // 如 40 场分两页，(19% × 20 + 24% × 20) / (20 + 20) = 21.5%
  const summaries = matchPages
    .map(m => m?.statistics?.summary)
    .filter(s => s && Number(s.count) > 0);
  const averageOf = key => {
    // 只对返回了该字段的页做加权，避免缺失值被当作 0 稀释结果
    const valid = summaries.filter(s => Number.isFinite(Number(s[key])));
    const weight = valid.reduce((acc, s) => acc + Number(s.count), 0);
    return weight
      ? valid.reduce((acc, s) => acc + Number(s[key]) * Number(s.count), 0) /
          weight
      : undefined;
  };
  const statistics = summaries.length
    ? {
        summary: {
          count: summaries.reduce((acc, s) => acc + Number(s.count), 0),
          averageDamageDealtToChampionShareOfTeam: averageOf(
            "averageDamageDealtToChampionShareOfTeam"
          ),
          averageDamageTakenShareOfTeam: averageOf(
            "averageDamageTakenShareOfTeam"
          ),
        },
      }
    : undefined;

  return {
    puuid,
    serverId,
    // rankedQueues 供战绩卡「排位」区块展示（单双排/灵活组排等）
    base: {
      ...(overview?.base ?? {}),
      rankedQueues: lesoRankedQueueList(overview),
    },
    matchHistory,
    statistics,
  };
}

// 战绩卡数据
export function lesoCardData(body) {
  return lesoRequest("/league/player/card_data", { method: "POST", body });
}

// 大区维护状态
export function lesoLeagueMaintenance() {
  return lesoRequest("/system/league-maintenance");
}

/* ------------------------------------------------------------------ */
/* 云顶之弈（TFT）                                                     */
/* ------------------------------------------------------------------ */

/**
 * 云顶战绩。官网网页端接口：POST /league/player/tft_match_analysis
 * 请求体 { serverId, puuid, page, size }，服务端单页最多返回 20 场。
 * 返回 Riot TFT Match-V5 格式，每场已含 8 名玩家的完整对局详情，
 * 详情页直接渲染列表项，不需要再请求详情接口。
 */
export function lesoTftMatchAnalysis({ serverId, puuid, page = 1, size = 20 }) {
  return lesoRequest("/league/player/tft_match_analysis", {
    method: "POST",
    body: { serverId, puuid, page, size },
  });
}

const LESO_TFT_PAGE_SIZE = 20;
const LESO_TFT_MATCH_CACHE = new Map();

/** 云顶列表已包含完整对局详情，按 game_id 缓存在内存，详情页直接取用 */
export function getLesoTftMatch(gameId) {
  if (gameId === undefined || gameId === null) return null;
  return LESO_TFT_MATCH_CACHE.get(String(gameId)) || null;
}

/** 刷新恢复：把 localStorage 中的 match 数组写回内存 Cache */
export function restoreLesoTftMatchCache(matches) {
  if (!Array.isArray(matches)) return;
  matches.forEach(m => {
    if (m && m.id) LESO_TFT_MATCH_CACHE.set(String(m.id), m);
  });
}

function lesoTftFormatTime(seconds) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** 总览接口里的云顶段位（排位 / 狂暴 / 双人） */
function lesoTftRankList(overview) {
  const queues = overview?.ranked?.queues || {};
  return Object.entries(LESO_TFT_QUEUE_TYPE).map(([queueType, type]) => {
    const rank = queues[queueType] || {};
    return {
      queueType,
      type,
      label: LESO_TFT_MODE_LABEL[type],
      tier: lesoTftRankText(rank),
      rank: rank.rank || "",
      leaguePoints: Number(rank.leaguePoints) || 0,
      wins: Number(rank.wins) || 0,
      losses: Number(rank.losses) || 0,
      highestTier: lesoTftRankText({
        tier: rank.highestTier,
        rank: rank.highestRank,
      }),
      highestRank: rank.highestRank || "",
      highestLabel: LESO_TFT_MODE_LABEL[type],
    };
  });
}

/** 总览接口里的全部排位队列中文名（不止云顶：单双排/灵活组排等） */
const LESO_RANK_QUEUE_LABEL = {
  JADE_RANKED_SOLO_5x5: "单双排",
  RANKED_SOLO_5x5: "单双排",
  RANKED_FLEX_SR: "灵活组排",
  RANKED_FLEX_TT: "灵活组排",
  RANKED_TFT: "云顶排位",
  RANKED_TFT_TURBO: "云顶狂暴",
  RANKED_TFT_DOUBLE_UP: "双人云顶",
  RANKED_PREMADE_5x5: "五人排位",
  RANKED_TEAM_5x5: "战队排位",
};

/** 展示顺序：单双排 → 灵活组排 → 云顶排位 → 双人云顶 → 其他 */
const LESO_RANK_QUEUE_ORDER = [
  "JADE_RANKED_SOLO_5x5",
  "RANKED_SOLO_5x5",
  "RANKED_FLEX_SR",
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
];

/** 排位队列段位：单双排/灵活组排/云顶排位等，没打过的队列不返回 */
function lesoRankedQueueList(overview) {
  const queues = overview?.ranked?.queues || {};
  const list = Object.keys(queues)
    .sort((a, b) => {
      const orderA = LESO_RANK_QUEUE_ORDER.indexOf(a);
      const orderB = LESO_RANK_QUEUE_ORDER.indexOf(b);
      return (orderA < 0 ? 99 : orderA) - (orderB < 0 ? 99 : orderB);
    })
    .map(queueType => {
      const rank = queues[queueType] || {};
      const wins = Number(rank.wins) || 0;
      const losses = Number(rank.losses) || 0;
      const tierCode = String(rank.tier || "").toUpperCase();
      const played = wins + losses;
      // 既没有段位也没有对局记录，说明该队列没打过，不展示
      if ((!tierCode || tierCode === "NONE") && !played) return null;
      return {
        queueType,
        label: LESO_RANK_QUEUE_LABEL[queueType] || "排位",
        tier: lesoTftRankText(rank),
        isUnranked: !tierCode || tierCode === "NONE",
        leaguePoints: Number(rank.leaguePoints) || 0,
        wins,
        losses,
        played,
        total: played,
        rate: played ? ((wins / played) * 100).toFixed(0) : "",
        cumulativeLp: Number(rank.cumulativeLp) || 0,
        provisionalRemaining: Number(rank.provisionalGamesRemaining) || 0,
        provisionalThreshold: Number(rank.provisionalGameThreshold) || 0,
        highestTier: rank.highestTier
          ? lesoTftRankText({ tier: rank.highestTier, rank: rank.highestRank })
          : "",
        highestRank: "",
      };
    })
    .filter(Boolean);
  // JADE_RANKED_SOLO_5x5 与 RANKED_SOLO_5x5 都叫"单双排"，同名只保留场次更多的一条
  const byLabel = new Map();
  list.forEach(item => {
    const prev = byLabel.get(item.label);
    if (!prev || item.wins + item.losses > prev.wins + prev.losses) {
      byLabel.set(item.label, item);
    }
  });
  return [...byLabel.values()];
}

/**
 * 查询云顶战绩并转换成 yundingQuery / YundingRecordCard 使用的数据结构。
 */
export async function lesoFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  count = 10,
  // >0 时走真实分页：只请求该页（size=count），不再循环多页拼凑
  page = 0,
} = {}) {
  const { puuid, serverId } = await lesoResolveSummoner({ gameName, tagLine });
  if (!puuid || !serverId) throw new Error("未找到该召唤师");

  // 段位/头像/等级来自总览接口，失败不影响战绩主链路
  let overview = null;
  try {
    overview = await lesoOverview({ serverId, puuid });
  } catch (error) {
    console.log("搜联盟云顶总览查询失败", error);
  }

  const total = Math.max(1, Number(count) || 10);
  const realPage = Math.max(0, Math.floor(Number(page) || 0));
  const matches = [];
  const seen = new Set();
  let hasMore = false;
  if (realPage > 0) {
    // 真实分页：只拉目标页，size 就是每页条数；接口返回满页视为还有下一页
    const rows = await lesoTftMatchAnalysis({
      serverId,
      puuid,
      page: realPage,
      size: total,
    });
    const list = Array.isArray(rows) ? rows : [];
    hasMore = list.length >= total;
    list.forEach(item => {
      const normalized = normalizeLesoTftMatch(item, puuid);
      if (!normalized || seen.has(String(normalized.id))) return;
      seen.add(String(normalized.id));
      matches.push(normalized);
    });
  } else {
    for (let page = 1; matches.length < total; page += 1) {
      const list = await lesoTftMatchAnalysis({
        serverId,
        puuid,
        page,
        size: LESO_TFT_PAGE_SIZE,
      });
      const rows = Array.isArray(list) ? list : [];
      if (!rows.length) break;
      rows.forEach(item => {
        const normalized = normalizeLesoTftMatch(item, puuid);
        if (!normalized || seen.has(String(normalized.id))) return;
        seen.add(String(normalized.id));
        matches.push(normalized);
      });
      if (rows.length < LESO_TFT_PAGE_SIZE) break;
    }
  }

  // 分页可能因新对局插入而乱序，按开局时间倒序后再截取
  matches.sort((a, b) => (b.gameCreation || 0) - (a.gameCreation || 0));
  const sliced = matches.slice(0, total);
  if (!sliced.length) throw new Error("未查询到云顶战绩");

  const ranks = lesoTftRankList(overview);
  const rankByType = new Map();
  ranks.forEach(rank => {
    if (rank.type) rankByType.set(rank.type, rank);
  });

  const groups = new Map();
  LESO_TFT_MATCH_CACHE.clear();
  const data = sliced.map(match => {
    LESO_TFT_MATCH_CACHE.set(String(match.id), match);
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
      end_time: Math.floor(
        (Number(match.gameCreation) + Number(match.gameDuration) * 1000) / 1000
      ),
      set_number: match.setNumber,
    };
  });

  const mapOneInfoList = [...groups.values()].map(group => {
    const rank = rankByType.get(group.type);
    const tier = rank?.tier || "";
    return {
      type: LESO_TFT_MODE_LABEL[group.type] || "云顶对弈",
      tier,
      winPoint:
        tier && tier !== "未定级" ? Number(rank?.leaguePoints) || 0 : undefined,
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
  const highestRank = ranks.find(
    rank => rank.highestTier && rank.highestTier !== "未定级"
  );
  const base = overview?.base || {};
  const nameInfoNew = tagLine ? `${gameName}#${tagLine}` : gameName;

  return {
    __lesoTft: true,
    puuid,
    serverId,
    areaId,
    name: gameName,
    tagLine,
    nameInfoNew,
    // 真实分页标记：page>0 时 data 只含该页，hasMore 由是否满页推断
    realPaging: realPage > 0,
    page: realPage > 0 ? realPage : 1,
    pageSize: total,
    hasMore: realPage > 0 ? hasMore : undefined,
    iconId: base.profileIconId ?? "",
    level: base.level ?? "",
    privacy: base.privacy ?? null,
    rankedQueues: lesoRankedQueueList(overview),
    message: "",
    totalGames,
    wins,
    losses,
    rate,
    mvp: 0,
    svp: 0,
    blackoutTimes: 0,
    startTime: lesoTftFormatTime(data[data.length - 1].end_time),
    endTime: lesoTftFormatTime(data[0].end_time),
    data,
    battleInfo: {
      nameInfoNew,
      mapOneInfoList,
      seasonInfoMap: {
        totalGames,
        totalRate: `${rate}%`,
        maxTier: highestRank?.highestTier || "",
        maxQueue: highestRank?.highestLabel || "",
      },
    },
  };
}
