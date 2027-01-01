import {
  LESO_TFT_MODE_LABEL,
  LESO_TFT_QUEUE_TYPE,
  lesoTftRankText,
} from "@/utils/lesoTftMatch";
import {
  clearMiniProgramSessionCookie,
  getMiniProgramSessionCookie,
  saveMiniProgramSessionCookie,
} from "@/utils/miniProgramCookie";

/**
 * lolso1.com（搜联盟 / Leso Gaming）接口封装 — 2026-12 大版本更新
 *
 * 新版 API 全部以 /api 为前缀，不再需要 x-leso-* 签名头。
 * 会话 cookie 名从 __Secure-leso.session_token 改为 __Secure-so1.session_token。
 *
 * H5 开发环境走 vite 代理 /leso -> https://r1.lolso1.com（同源下会话 cookie 由浏览器自动携带）
 * 微信小程序和 App 直连时需手动保存并回传 Set-Cookie。
 * 登录：POST /api/sessions { account, password, rememberMe }，成功后服务端 Set-Cookie 会话
 * 注意：同一账号重复登录会顶掉旧会话（浏览器登录会顶掉 App/其他端登录态）
 *
 * 主要接口变更（旧 → 新）：
 *   /user/login              → /api/sessions (POST)
 *   /user/logout             → /api/sessions/current (DELETE)
 *   /user/me                 → /api/users/me (GET)
 *   /user/register           → /api/users (POST)
 *   /subscription/my         → /api/subscriptions (GET, ?projectCode=league)
 *   /league/player/server_info → /api/league/players/resolve (POST)
 *   /league/player/overview  → 已删除，合并到 /api/league/players/report
 *   /league/player/match_analysis → 已删除，合并到 /api/league/players/report
 *   /league/player/card_data → 已删除
 *   /league/player/tft_match_analysis → 已删除（新站暂不支持 TFT）
 *   /system/league-maintenance → 已删除
 *   /league/player/query-records → /api/league/player/query-records (GET)（保留）
 * 新增接口：
 *   /api/league/players/report (POST) — 玩家完整报告（总览+战绩列表+评分+高光标签）
 *   /api/league/matches/{serverId}/{gameId} (GET) — 对局详情（含时间线）
 *   /api/league/servers (GET) — 服务器列表+游戏模式+标签字典
 *   /api/league/players/{serverId}/{puuid}/ratings — 玩家评分
 */

let LESO_BASE = "/leso";
// 小程序和 App 没有开发服务器代理，必须直接请求完整域名。
// #ifndef H5
LESO_BASE = "https://r1.lolso1.com";
// #endif

// 搜联盟账号池：默认预置 fx1 ~ fx80，密码统一 123456
// 首次运行时写入本地存储，设置页可继续增删
const LESO_POOL_KEY = "lesoAccountPool";
const LESO_ACCOUNT_INDEX_KEY = "lesoAccountIndex";
const LESO_SESSION_COOKIE_KEY = "lesoSessionCookie";
const LESO_LOGIN_PATH = "/api/sessions";

// 预置默认账号池（fx1 ~ fx80，密码 123456）
const DEFAULT_LESO_POOL = Array.from({ length: 80 }, (_, i) => ({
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
    // 自动补齐默认池中缺失的账号（如旧版只有 fx1~fx20，补齐到 fx1~fx100）
    let supplemented = false;
    DEFAULT_LESO_POOL.forEach((item) => {
      if (!map.has(item.account)) {
        map.set(item.account, { account: item.account, password: item.password });
        supplemented = true;
      }
    });
    const result = [...map.values()];
    if (supplemented) {
      uni.setStorageSync(LESO_POOL_KEY, JSON.stringify(result));
    }
    return result;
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
  // 新版 API 不再需要 x-leso-* 签名头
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
    loginPromise = lesoRawRequest("/api/sessions", {
      method: "POST",
      body: {
        account,
        password,
        rememberMe: true,
      },
    })
      .then(resData => {
        // 新版登录接口直接返回用户对象（无 errCode/data 包装），HTTP 200 即成功
        // 失败时返回 { error: { code, message } }
        if (resData.error) {
          const err = new Error(
            resData.error.message || "搜联盟自动登录失败"
          );
          err.errCode = resData.error.code;
          throw err;
        }
        // 记录该账号登录过
        setAccountStatus(account, { logged: true });
        return resData;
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

// 额度用尽 / 会员权限过期的错误码（新版接口按会员状态返回多种命名）
const LESO_QUOTA_EXHAUSTED_CODES = new Set([
  "subscription_membership_expired",
  "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED",
  "membership_expired",
  "ERR_MEMBERSHIP_EXPIRED",
]);

async function lesoRequest(pathWithQuery, { method = "GET", body } = {}) {
  const path = pathWithQuery.split("?")[0];
  if (path === LESO_LOGIN_PATH) {
    // 新版登录接口直接返回用户对象（无 errCode/data 包装），HTTP 200 即成功
    const resData = await lesoRawRequest(pathWithQuery, { method, body });
    // 新版 API 错误格式：{ error: { code, message } }
    if (resData.error) {
      const err = new Error(resData.error.message || "搜联盟登录失败");
      err.errCode = resData.error.code;
      throw err;
    }
    return resData;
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

    // 新版 API 成功时直接返回数据对象（无 errCode 包装），失败时返回 { error: { code, message } }
    if (!resData.error) {
      return resData;
    }

    const errCode = resData.error.code;

    if (errCode === "unauthorized") {
      // 会话失效：自动登录一次并重试
      await ensureLesoLogin();
      resData = await lesoRawRequest(pathWithQuery, { method, body });
      if (!resData.error) {
        return resData;
      }
    }

    // 额度用尽 / 会员过期（HTTP 403 + membership_expired 等）：标记当前账号并切换下一个
    if (LESO_QUOTA_EXHAUSTED_CODES.has(errCode)) {
      setAccountStatus(requestAccount, { exhausted: true });
      if (attempt < pool.length - 1) {
        await switchToNextAccount(requestAccount);
        continue;
      }
    }
    break;
  }

  const triedAllAccounts =
    LESO_QUOTA_EXHAUSTED_CODES.has(resData.error?.code) &&
    accountAttempts >= pool.length;
  const message = triedAllAccounts
    ? `已尝试 ${pool.length} 个账号，均无可用查询额度。${resData.error?.message ?? ""}`
    : resData.error?.message || "搜联盟接口请求失败";
  const err = new Error(message);
  err.errCode = resData.error?.code;
  throw err;
}

// 登录；H5 由代理同源自动保存 Cookie，小程序手动转存；account 即用户名
export function lesoLogin({ account, password, rememberMe = true }) {
  return lesoRequest("/api/sessions", {
    method: "POST",
    body: { account, password, rememberMe },
  });
}

// 注册：username 3-16位数字、字母或中文；phone/email 必填；inviteCode 可选
export function lesoRegister(body) {
  return lesoRequest("/api/users", { method: "POST", body });
}

// 退出登录
export async function lesoLogout() {
  try {
    return await lesoRequest("/api/sessions/current", { method: "DELETE" });
  } finally {
    clearMiniProgramSessionCookie(LESO_SESSION_COOKIE_KEY);
  }
}

// 当前登录用户
export function lesoMe() {
  return lesoRequest("/api/users/me");
}

// 我的订阅与免费额度（返回数组，[0].freeQuota 为联盟查询每日额度）
export function lesoMySubscription() {
  return lesoRequest(lesoUrl("/api/subscriptions", { projectCode: "league" }));
}

// 查询历史记录（GET，返回 { total, page, pageSize, queryCount, items }）
export function lesoQueryRecords(params = {}) {
  const { page = 1, pageSize = 8, player, group = true } = params;
  return lesoRequest(
    lesoUrl("/api/league/player/query-records", { page, pageSize, player, group })
  );
}

// 解析召唤师：游戏名 + tagLine → { puuid, serverId, recommendedServerId, candidates }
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
  const data = await lesoRequest("/api/league/players/resolve", {
    method: "POST",
    body: { gameName, tagLine },
  });
  // 新版 resolve 返回 { resolved, puuid, gameName, tagLine, riotId, recommendedServerId, candidates[] }
  // candidates[0] 包含 { serverId, serverName, level, profileIconId, lastGameAt, profileIconUrl }
  const serverId = data?.recommendedServerId || data?.candidates?.[0]?.serverId;
  const value = { puuid: data?.puuid, serverId };
  if (value.puuid && value.serverId) {
    setSummonerCache(key, value);
  }
  return value;
}

/**
 * 玩家完整报告（新版核心接口，替代旧 overview + match_analysis）
 * POST /api/league/players/report
 * 请求体: { serverId, puuid, gameMode, page, pageSize, timezone, forceRefresh }
 * gameMode 可选值: all / ranked_solo / ranked_flex / aram / hextech_aram / arena / normal / urf
 * 返回: { profile, ranked, backgroundSkin, rating, matches { items[], hasMore } , ... }
 */
export function lesoPlayerReport({ serverId, puuid, gameMode = "all", page = 1, pageSize = 20, forceRefresh = false }) {
  return lesoRequest("/api/league/players/report", {
    method: "POST",
    body: {
      serverId,
      puuid,
      gameMode,
      page,
      pageSize,
      timezone: "Asia/Shanghai",
      forceRefresh,
    },
  });
}

/**
 * 对局详情（含时间线）
 * GET /api/league/matches/{serverId}/{gameId}?puuid=xxx&includeTimeline=true
 * 返回: { card: { gameId, queueName, gameMode, ..., self, players[] }, timeline }
 */
export function lesoMatchDetail({ serverId, gameId, puuid, includeTimeline = true }) {
  const path = lesoUrl(`/api/league/matches/${serverId}/${gameId}`, { puuid, includeTimeline });
  return lesoRequest(path);
}

/**
 * 将对局详情接口返回的数据转换为详情页需要的 participants 格式。
 *
 * 接口返回 { card: { self{}, players[] }, participants[], teams[], ... }：
 * - card.self 是 puuid 对应玩家的完整数据（旧版兼容，现已被顶层 participants 取代）
 * - card.players[] 是 10 人精简数据（championId/gameName/score/badge 等）
 * - participants[] 是 10 人完整数据（kills/deaths/assists/items/damage/gold/spells/augments 等）★
 * - teams[] 是队伍统计（金币/推塔/大小龙等）
 *
 * 详情页直接用 participants[] 渲染所有 10 名玩家的完整数据。
 */
export function lesoMatchDetailToParticipants(detailRes) {
  // 优先使用顶层 participants[]（所有 10 人完整数据）
  const rawParticipants = detailRes?.participants || detailRes?.card?.players || [];
  if (!rawParticipants.length) return [];

  const card = detailRes?.card || {};
  const teams = detailRes?.teams || [];

  const participants = rawParticipants.map(p => {
    const badge = p.badge || null;
    const items = p.items || [];
    const spells = p.summonerSpells || [];
    const runes = p.runes || {};
    const augments = p.augments || [];
    const damageAll = Number(p.damageToChampions) || 0;
    const bearingInjuries = Number(p.totalDamageTaken) || 0;

    return {
      participantId: p.participantId,
      puuid: p.puuid,
      teamId: p.teamId,
      win: p.win,
      championId: p.championId,
      championName: p.championName,
      riotIdGameName: p.gameName || "",
      riotIdTagline: p.tagLine || "",
      kills: Number(p.kills) || 0,
      deaths: Number(p.deaths) || 0,
      assists: Number(p.assists) || 0,
      // 伤害
      physicalDamageDealtToChampions: damageAll,
      magicDamageDealtToChampions: 0,
      trueDamageDealtToChampions: 0,
      physicalDamageTaken: bearingInjuries,
      magicDamageTaken: 0,
      trueDamageTaken: 0,
      timeCCingOthers: Number(p.timeCCingOthers) || 0,
      pentaKills: 0,
      tripleKills: 0,
      quadraKills: 0,
      spell1Id: spells[0] || 0,
      spell2Id: spells[1] || 0,
      item0: items[0] || 0,
      item1: items[1] || 0,
      item2: items[2] || 0,
      item3: items[3] || 0,
      item4: items[4] || 0,
      item5: items[5] || 0,
      item6: items[6] || 0,
      // 符文
      perks: {
        styles: [
          {
            selections: runes.keystoneId ? [{ perk: runes.keystoneId }] : [],
          },
          { style: runes.secondaryTreeId || 0 },
        ],
      },
      perks1: runes.keystoneId || undefined,
      perks2: runes.secondaryTreeId || undefined,
      // 海克斯强化
      playerAugment1: augments[0] || 0,
      playerAugment2: augments[1] || 0,
      playerAugment3: augments[2] || 0,
      playerAugment4: augments[3] || 0,
      playerAugment5: augments[4] || 0,
      playerAugment6: augments[5] || 0,
      // MVP/SVP
      wasMvp: badge === "MVP" ? "mvp" : "",
      wasSvp: badge === "SVP" ? "svp" : "",
      // 评分
      score: p.score,
      // 补充展示字段
      champLevel: Number(p.champLevel) || 0,
      goldEarned: Number(p.goldEarned) || 0,
      heal: Number(p.totalHeal) || 0,
      joinGroupPercent: Number(p.killParticipation)
        ? `${Number(p.killParticipation).toFixed(0)}%`
        : "",
      // 伤害/承伤汇总
      damageAll,
      bearingInjuries,
      // 伤害占比
      damageShare: Number(p.damageShare) || 0,
      goldShare: Number(p.goldShare) || 0,
      killParticipation: Number(p.killParticipation) || 0,
      overallRank: p.overallRank,
      teamRank: p.teamRank,
      isSelf: p.isSelf === true,
    };
  });

  // 计算各项最大值标记（与 handlerso1Data 逻辑一致）
  if (participants.length > 1) {
    let damageMaxIndex = 0;
    let defenseMaxIndex = 0;
    let killsMaxIndex = 0;
    let assistsMaxIndex = 0;
    let controlMaxIndex = 0;
    participants.forEach((p, i) => {
      if (p.damageAll > participants[damageMaxIndex].damageAll) damageMaxIndex = i;
      if (p.bearingInjuries > participants[defenseMaxIndex].bearingInjuries) defenseMaxIndex = i;
      if (p.kills > participants[killsMaxIndex].kills) killsMaxIndex = i;
      if (p.assists > participants[assistsMaxIndex].assists) assistsMaxIndex = i;
      if ((Number(p.timeCCingOthers) || 0) > (Number(participants[controlMaxIndex].timeCCingOthers) || 0)) controlMaxIndex = i;
    });
    participants[damageMaxIndex].damageMax = true;
    participants[defenseMaxIndex].defenseMax = true;
    participants[killsMaxIndex].killsMax = true;
    participants[assistsMaxIndex].assistsMax = true;
    if ((Number(participants[controlMaxIndex].timeCCingOthers) || 0) > 0) {
      participants[controlMaxIndex].controlMax = true;
    }
  }

  return participants;
}

// 单局输出/承伤占比缓存：report 列表不含承伤占比，按 gameId 补查详情后持久化，
// 避免翻页或重进页面重复消耗搜联盟查询额度
const LESO_MATCH_SHARE_CACHE_KEY = "lesoMatchShareCache";
const LESO_MATCH_SHARE_CACHE_MAX = 500;

function getLesoMatchShareCache() {
  try {
    const obj = JSON.parse(uni.getStorageSync(LESO_MATCH_SHARE_CACHE_KEY));
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function saveLesoMatchShare(gameId, shares) {
  try {
    const cache = getLesoMatchShareCache();
    cache[String(gameId)] = shares;
    const keys = Object.keys(cache);
    if (keys.length > LESO_MATCH_SHARE_CACHE_MAX) {
      keys.slice(0, keys.length - LESO_MATCH_SHARE_CACHE_MAX).forEach(k => {
        delete cache[k];
      });
    }
    uni.setStorageSync(LESO_MATCH_SHARE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // 缓存写入失败不影响当次展示
  }
}

/**
 * 地址4 单局输出/承伤占比：优先取本地缓存，缺失时按 gameId 补查对局详情。
 * 详情 participants[] 含全部 10 人伤害/承伤，按同队 5 人合计算百分比。
 * 返回 { damageAllPer, bearingInjuriesPer }（形如 "17%"），无数据返回空串。
 */
export async function lesoMatchShares({ serverId, gameId, puuid }) {
  if (!serverId || !gameId || !puuid) return null;
  const cache = getLesoMatchShareCache()[String(gameId)];
  if (cache) return cache;
  const res = await lesoMatchDetail({
    serverId,
    gameId,
    puuid,
    includeTimeline: false,
  });
  const participants = lesoMatchDetailToParticipants(res);
  const self =
    participants.find(p => p.puuid === puuid) ||
    participants.find(p => p.isSelf);
  if (!self) return null;
  const teammates = self.teamId
    ? participants.filter(p => p.teamId === self.teamId)
    : participants;
  const totalDamage = teammates.reduce(
    (acc, p) => acc + (Number(p.damageAll) || 0),
    0
  );
  const totalBearing = teammates.reduce(
    (acc, p) => acc + (Number(p.bearingInjuries) || 0),
    0
  );
  const shares = {
    damageAllPer: totalDamage
      ? `${(((Number(self.damageAll) || 0) / totalDamage) * 100).toFixed(0)}%`
      : "",
    bearingInjuriesPer: totalBearing
      ? `${(((Number(self.bearingInjuries) || 0) / totalBearing) * 100).toFixed(0)}%`
      : "",
  };
  if (shares.damageAllPer || shares.bearingInjuriesPer) {
    saveLesoMatchShare(gameId, shares);
  }
  return shares;
}

/**
 * 从对局详情接口返回中提取 teams[]（队伍统计：金币/推塔/大小龙等）
 */
export function lesoMatchDetailTeams(detailRes) {
  return detailRes?.teams || [];
}

/**
 * 服务器列表 + 游戏模式 + 标签字典
 * GET /api/league/servers
 * 返回: { items: [{ id, name }], gameModes: [{ key, label, queueIds[] }], matchTags: [{ id, label, category, tone, priority, description }] }
 */
export function lesoServers() {
  return lesoRequest("/api/league/servers");
}

/**
 * 按页获取玩家战绩列表（旧格式兼容）
 * 替代旧 lesoMatchAnalysis，内部调用 lesoPlayerReport 并转换格式
 * 返回 { matchHistory: [...], hasMore } — matchHistory 为旧格式对局数组
 */
export async function lesoMatchPage({ serverId, puuid, page = 1, pageSize = 20 }) {
  const report = await lesoPlayerReport({ serverId, puuid, page, pageSize });
  const items = report?.report?.matches?.items ?? [];
  const matchHistory = items
    .map(item => convertReportMatchToLegacy(item))
    .filter(Boolean);
  const hasMore = report?.report?.matches?.hasMore ?? false;
  return { matchHistory, hasMore };
}

/**
 * 获取玩家总览信息（旧格式兼容）
 * 替代旧 lesoOverview，内部调用 lesoPlayerReport 并转换格式
 * 返回 { base, ranked, backgroundSkin, rating, analytics }
 */
export async function lesoOverview({ serverId, puuid }) {
  const report = await lesoPlayerReport({ serverId, puuid, page: 1, pageSize: 1 });
  return convertReportToOverview(report?.report);
}

/* ------------------------------------------------------------------ */
/* 旧格式兼容层：将新版 report 响应转换为 handlerso1Data 期望的格式     */
/* ------------------------------------------------------------------ */

/**
 * 将新版 report 中 match.items[] 的单条对局转换为旧 match_analysis 格式。
 *
 * 新版 match.items[] 每条包含 { gameId, queueId, gameMode, gameDuration, win, self{}, players[] }
 * self 包含 KDA/damage/gold/items/spells/augments/rating/tags 等详细数据
 * players[] 是精简的 10 人列表（含 championId/gameName/score/badge 等）
 *
 * 旧 match_analysis 每条包含 { gameId, queueId, gameDuration, gameStartTimestamp,
 *   gameCreation, gameMode, platformId, win, participants[] }
 * participants[] 是 Riot Match-V5 格式，含 kills/deaths/assists/
 *   physicalDamageDealtToChampions/magicDamageDealtToChampions/trueDamageDealtToChampions/
 *   physicalDamageTaken/magicDamageTaken/trueDamageTaken/timeCCingOthers/
 *   riotIdGameName/riotIdTagline/championId/spell1Id/spell2Id/item0~item6/
 *   pentaKills/tripleKills/quadraKills/perks/styles 等
 */
function convertReportMatchToLegacy(item) {
  if (!item || typeof item !== "object") return null;

  const playedAtMs = item.playedAt
    ? new Date(item.playedAt).getTime()
    : 0;
  const gameDuration = Number(item.gameDuration) || 0;

  // 新版 self 包含详细个人数据
  const self = item.self || {};
  const selfKda = self.kda || {};
  const selfDamage = self.damage || {};
  const selfGold = self.gold || {};
  const selfItems = self.items || [];
  const selfSpells = self.summonerSpells || [];

  // 新版 players[] 是精简列表，需要和 self 合并成完整的 participants[]
  // 旧格式期望 participants 按队伍顺序排列（5人一组），且包含完整的伤害数据
  // 但新版 players[] 不含伤害明细，只有 score/badge/rank
  // 所以我们把 self 的详细数据补到对应的 player 上，其余 player 用精简数据
  const players = item.players || [];
  const participants = players.map(p => {
    const isSelf = p.isSelf === true || p.puuid === self.puuid;
    const kda = isSelf ? selfKda : { kills: 0, deaths: 0, assists: 0 };
    const items = isSelf ? selfItems : [];
    const spells = isSelf ? selfSpells : [];
    const damage = isSelf ? selfDamage : {};

    // 旧格式 participants 需要 damageAll/bearingInjuries 由 handlerso1Data 计算
    // 新版 self.damage.toChampions 对应旧版三伤之和
    const damageAll = Number(damage.toChampions) || 0;

    // 所有玩家都能从 players[] 拿到的精简字段；自己兜底取 self.rating.badge
    const badge = p.badge || (isSelf ? self.rating?.badge : null) || null;

    return {
      participantId: p.participantId,
      puuid: p.puuid,
      teamId: p.teamId,
      win: p.teamId === self.teamId ? item.win : !item.win,
      championId: p.championId,
      championName: p.championName,
      riotIdGameName: p.gameName || "",
      riotIdTagline: p.tagLine || "",
      kills: Number(kda.kills) || 0,
      deaths: Number(kda.deaths) || 0,
      assists: Number(kda.assists) || 0,
      // 伤害明细：新版只给 total，旧版分 physical/magic/true
      // handlerso1Data 里 damageAll = physical + magic + true，所以把 total 拆进去
      physicalDamageDealtToChampions: isSelf ? damageAll : 0,
      magicDamageDealtToChampions: 0,
      trueDamageDealtToChampions: 0,
      physicalDamageTaken: 0,
      magicDamageTaken: 0,
      trueDamageTaken: 0,
      timeCCingOthers: 0,
      pentaKills: 0,
      tripleKills: 0,
      quadraKills: 0,
      spell1Id: spells[0] || 0,
      spell2Id: spells[1] || 0,
      item0: items[0] || 0,
      item1: items[1] || 0,
      item2: items[2] || 0,
      item3: items[3] || 0,
      item4: items[4] || 0,
      item5: items[5] || 0,
      item6: items[6] || 0,
      // 海克斯强化：handlerso1Data 从 playerAugment1~6 构建 augmentIds
      // 新版 self.augments 是 ID 数组，拆到旧格式字段上
      playerAugment1: isSelf ? (self.augments?.[0] || 0) : 0,
      playerAugment2: isSelf ? (self.augments?.[1] || 0) : 0,
      playerAugment3: isSelf ? (self.augments?.[2] || 0) : 0,
      playerAugment4: isSelf ? (self.augments?.[3] || 0) : 0,
      playerAugment5: isSelf ? (self.augments?.[4] || 0) : 0,
      playerAugment6: isSelf ? (self.augments?.[5] || 0) : 0,
      // MVP/SVP：新版 players[].badge 和 self.rating.badge 为 "MVP" / "SVP" / null
      // handlerso1Data 从 yours.wasMvp/wasSvp 统计，详情页也按此展示徽章
      wasMvp: badge === "MVP" ? "mvp" : "",
      wasSvp: badge === "SVP" ? "svp" : "",
      // 评分（所有玩家都有）
      score: p.score,
      // self 独有的补充字段（详情页展示用）
      champLevel: isSelf ? Number(self.championLevel) || 0 : 0,
      goldEarned: isSelf ? Number(selfGold.earned) || 0 : 0,
      heal: 0,
      joinGroupPercent: isSelf
        ? Number(self.killParticipation)
          ? `${Number(self.killParticipation).toFixed(0)}%`
          : ""
        : "",
      // 新版独有的评分和标签（带下划线前缀，避免与旧字段冲突）
      _badge: badge,
      _overallRank: p.overallRank,
      _teamRank: p.teamRank,
      _augments: isSelf ? (self.augments || []) : [],
      _tags: isSelf ? (self.tags || []) : [],
      _rating: isSelf ? (self.rating || {}) : {},
      _killParticipation: isSelf ? Number(self.killParticipation) || 0 : 0,
      _damageShare: isSelf ? Number(damage.share) || 0 : 0,
      _goldShare: isSelf ? Number(selfGold.share) || 0 : 0,
      _cs: isSelf ? (self.cs || {}) : {},
      _vision: isSelf ? (self.vision || {}) : {},
    };
  });

  return {
    gameId: item.gameId,
    queueId: item.queueId,
    queueName: item.queueName,
    gameMode: item.gameMode,
    modeBucket: item.modeBucket,
    gameDuration,
    gameStartTimestamp: playedAtMs,
    gameCreation: playedAtMs,
    platformId: item.serverId,
    serverName: item.serverName,
    win: item.win,
    isRemake: item.isRemake,
    isValidForStats: item.isValidForStats,
    playedAt: item.playedAt,
    participants,
    // 保留 self 供详情页使用
    self: {
      ...self,
      championName: self.championName,
      championIconUrl: self.championIconUrl,
      rating: self.rating || {},
      tags: self.tags || [],
      augments: self.augments || [],
      kda: selfKda,
      damage: selfDamage,
      gold: selfGold,
      cs: self.cs || {},
      vision: self.vision || {},
      killParticipation: self.killParticipation,
      runes: self.runes || {},
      items: selfItems,
      itemIcons: self.itemIcons || [],
      summonerSpells: selfSpells,
      summonerSpellIcons: self.summonerSpellIcons || [],
    },
  };
}

/**
 * 将新版 report.ranked 转换为旧 overview.ranked.queues 格式，并保留全部排位信息。
 *
 * 新版 ranked: { solo: { tier, tierName, division, lp, wins, losses, games, winRate, ... } | null,
 *               flex: { ... } | null, highestTier, highestTierName, previousSeasonTier, extra: [] }
 *
 * 单双排统一映射到 RANKED_SOLO_5x5：卡片会过滤旧链路的 JADE_RANKED_SOLO_5x5，
 * 避免地址4 的单双排被当成过时队列隐藏。
 */
function convertReportRankedToLegacy(ranked) {
  const queues = {};
  const convertQueue = (q, queueType) => {
    if (!q) return null;
    const wins = Number(q.wins) || 0;
    const losses = Number(q.losses) || 0;
    const games = Number(q.games) || wins + losses;
    return {
      // 原样透传新版字段（tierName/displayText/tierScore/isProvisional/previousTier 等）
      ...q,
      queueType,
      tier: q.tier || "NONE",
      // 旧版 rank 对应新版 division（I/II/III/IV）
      rank: q.rank || q.division || "",
      division: q.division || q.rank || "",
      // 旧版 leaguePoints 对应新版 lp
      leaguePoints: Number(q.leaguePoints ?? q.lp) || 0,
      lp: Number(q.lp ?? q.leaguePoints) || 0,
      wins,
      losses,
      games,
      winRate:
        q.winRate != null
          ? Number(q.winRate)
          : games
            ? (wins / games) * 100
            : null,
      cumulativeLp: Number(q.cumulativeLp) || 0,
      provisionalGamesRemaining: Number(q.provisionalGamesRemaining) || 0,
      provisionalGameThreshold: Number(q.provisionalGameThreshold) || 0,
      highestTier: q.highestTier || ranked?.highestTier,
      highestRank: q.highestRank || "",
    };
  };
  const solo = convertQueue(ranked?.solo, "RANKED_SOLO_5x5");
  if (solo) queues.RANKED_SOLO_5x5 = solo;
  const flex = convertQueue(ranked?.flex, "RANKED_FLEX_SR");
  if (flex) queues.RANKED_FLEX_SR = flex;
  (Array.isArray(ranked?.extra) ? ranked.extra : []).forEach((item, idx) => {
    const key = String(item?.queue || item?.queueType || item?.queueId || `EXTRA_${idx}`);
    const converted = convertQueue(item, key);
    if (converted) queues[key] = converted;
  });
  return {
    queues,
    summary: {
      highestTier: ranked?.highestTier || "",
      highestTierName: ranked?.highestTierName || "",
      previousSeasonTier: ranked?.previousSeasonTier || "",
      previousSeasonTierName: ranked?.previousSeasonTierName || "",
      extra: Array.isArray(ranked?.extra) ? ranked.extra : [],
    },
    // 原始 ranked 原样保留，供卡片展示全部排位字段
    raw: ranked || {},
  };
}

/**
 * 将新版 report 转换为旧 overview 格式（供 lesoRankedQueueList 使用）
 */
function convertReportToOverview(report) {
  if (!report) return null;
  const profile = report.profile || {};
  return {
    base: {
      puuid: profile.puuid,
      profileIconId: profile.profileIconId,
      level: profile.level,
      privacy: profile.privacy,
      gameName: profile.gameName,
      tagLine: profile.tagLine,
      lastGameDate: profile.lastGameAt
        ? new Date(profile.lastGameAt).getTime()
        : undefined,
      serverName: profile.serverName,
      // 新版独有
      profileIconUrl: profile.profileIconUrl,
      expPoints: profile.expPoints,
      expToNextLevel: profile.expToNextLevel,
    },
    ranked: convertReportRankedToLegacy(report.ranked),
    // 新版独有字段，透传供前端使用
    backgroundSkin: report.backgroundSkin,
    rating: report.rating,
    analytics: report.analytics,
    meta: report.meta,
  };
}

/**
 * 获取玩家完整数据（baseInfo + list 结构）
 * 返回 { puuid, serverId, base, matchHistory, statistics, assets }
 * base 包含 lastGameDate/privacy/level 等基础信息
 * matchHistory 为转换后的旧格式对局数组（participants/gameDuration/queueId 等）
 * statistics.summary 为多页汇总（按场次加权平均）
 *
 * 新版 report 接口已合并 overview + match_analysis，
 * 此函数内部调用 lesoPlayerReport 并转换格式以兼容下游 handlerso1Data
 */
export async function lesoFetchPlayerFull({ gameName, tagLine, count = 20, queueId = 0 }) {
  const { puuid, serverId } = await lesoResolveSummoner({ gameName, tagLine });
  const totalPages = Math.max(1, Math.ceil(count / 20));
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);

  // 新版 gameMode：旧版 queueId > 0 时用 tag 过滤，新版用 gameMode 字符串
  // 暂时全部拉 all，队列过滤由 handlerso1Data 在前端处理
  const gameMode = "all";

  const reportPages = await Promise.all(
    pages.map(page =>
      lesoPlayerReport({
        serverId,
        puuid,
        gameMode,
        page,
        pageSize: 20,
      }).catch(() => ({ report: { matches: { items: [] } } }))
    )
  );

  // 取第一页的 report 作为 overview 来源（profile/ranked/backgroundSkin/rating 等只取一次）
  const firstReport = reportPages[0]?.report;
  const overview = convertReportToOverview(firstReport);

  // 多页（如查询 100 场 = 5 页）时，每页的 analytics 只覆盖该页对局，
  // 需要把近期英雄、近期队友、对局统计等按页合并，避免只统计到第一页
  const mergedAnalytics = mergeReportAnalytics(
    reportPages
      .map(r => r?.report)
      .filter(Boolean)
      .map(report => ({
        analytics: report.analytics,
        matchCount: Array.isArray(report?.matches?.items)
          ? report.matches.items.length
          : 0,
      }))
  );

  // 按页拼接并按开始时间去重、倒序（最新在前）
  const seen = new Set();
  const matchHistory = [];
  reportPages
    .map(r => r?.report?.matches?.items ?? [])
    .flat()
    .forEach(item => {
      if (item?.gameId && !seen.has(item.gameId)) {
        seen.add(item.gameId);
        const legacy = convertReportMatchToLegacy(item);
        if (legacy) matchHistory.push(legacy);
      }
    });
  matchHistory.sort((a, b) => b.gameStartTimestamp - a.gameStartTimestamp);

  // 新版 report.analytics.performance 包含汇总统计（多页合并后）
  const perf = mergedAnalytics?.performance;
  const statistics = perf
    ? {
        summary: {
          count: Number(perf.games) || 0,
          averageDamageDealtToChampionShareOfTeam:
            Number(perf.avgDamageShare) != null
              ? Number(perf.avgDamageShare) / 100
              : undefined,
          averageDamageTakenShareOfTeam:
            Number(perf.avgDamageTakenShare) != null
              ? Number(perf.avgDamageTakenShare) / 100
              : undefined,
          // 新增：MVP/SVP 次数（analytics 聚合，比遍历 list 统计更准确）
          // 接口未返回该字段时保持 undefined，交由下游遍历 list 统计，避免被误当成 0
          mvpCount: perf.mvpCount != null ? Number(perf.mvpCount) || 0 : undefined,
          svpCount: perf.svpCount != null ? Number(perf.svpCount) || 0 : undefined,
          // 场均 KDA
          avgKills: Number(perf.avgKills) || 0,
          avgDeaths: Number(perf.avgDeaths) || 0,
          avgAssists: Number(perf.avgAssists) || 0,
          kda: Number(perf.kda) || 0,
          // 场均参团率/金币占比
          avgKillParticipation: Number(perf.avgKillParticipation) || 0,
          avgGoldShare: Number(perf.avgGoldShare) || 0,
          // 场均补刀/视野
          avgCsPerMin: Number(perf.avgCsPerMin) || 0,
          avgVisionScorePerMin: Number(perf.avgVisionScorePerMin) || 0,
          // 连胜/连败
          currentStreak: perf.currentStreak || null,
          // 状态趋势 hot/cold
          formMomentum: perf.formMomentum || null,
          // 雷达图
          radar: perf.radar || null,
          // 伤害构成
          damageComposition: perf.damageComposition || null,
          // 时长分布
          durationBuckets: perf.durationBuckets || null,
          // 蓝/红方统计
          sideStats: perf.sideStats || null,
          // 玩法标签
          playstyleTags: perf.playstyleTags || null,
        },
      }
    : undefined;

  return {
    puuid,
    serverId,
    // rankedQueues 供战绩卡「排位」区块展示（单双排/灵活组排等全部队列）
    base: {
      ...(overview?.base ?? {}),
      rankedQueues: lesoRankedQueueList(overview),
      rankedSummary: lesoRankedSummary(overview),
      // 近期英雄 / 近期队友（来自多页合并后的 report.analytics）
      recentChampions: lesoRecentChampions(mergedAnalytics),
      recentTeammates: lesoRecentTeammates(mergedAnalytics),
      // 新版独有字段透传
      backgroundSkin: overview?.backgroundSkin,
      rating: overview?.rating,
      analytics: mergedAnalytics,
    },
    matchHistory,
    statistics,
  };
}

/* ------------------------------------------------------------------ */
/* 旧接口兼容 stub（已废弃，保留导出名以避免编译报错，调用时抛错）       */
/* ------------------------------------------------------------------ */

// 旧版战绩卡数据 — 新版已删除此接口
export function lesoCardData() {
  throw new Error("搜联盟新版已移除战绩卡接口（card_data），请使用 lesoFetchPlayerFull");
}

// 旧版大区维护状态 — 新版已删除此接口
export function lesoLeagueMaintenance() {
  throw new Error("搜联盟新版已移除大区维护状态接口（league-maintenance）");
}

/* ------------------------------------------------------------------ */
/* 云顶之弈（TFT） — 新版暂不支持，保留 stub 供编译通过                  */
/* ------------------------------------------------------------------ */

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

/** 排位队列段位：单双排/灵活组排/extra 全部队列（含未定级队列） */
function lesoRankedQueueList(overview) {
  const queues = overview?.ranked?.queues || {};
  const summary = overview?.ranked?.summary || {};
  const entries = [
    { queueType: "RANKED_SOLO_5x5", data: queues.RANKED_SOLO_5x5 },
    { queueType: "RANKED_FLEX_SR", data: queues.RANKED_FLEX_SR },
  ];
  (Array.isArray(summary.extra) ? summary.extra : []).forEach((item, idx) => {
    const queueType = String(item?.queue || item?.queueType || item?.queueId || `EXTRA_${idx}`);
    entries.push({ queueType, data: queues[queueType] || item });
  });
  Object.keys(queues).forEach(queueType => {
    if (!entries.some(entry => entry.queueType === queueType)) {
      entries.push({ queueType, data: queues[queueType] });
    }
  });
  entries.sort((a, b) => {
    const orderA = LESO_RANK_QUEUE_ORDER.indexOf(a.queueType);
    const orderB = LESO_RANK_QUEUE_ORDER.indexOf(b.queueType);
    return (orderA < 0 ? 99 : orderA) - (orderB < 0 ? 99 : orderB);
  });
  return entries.map(({ queueType, data }) => {
    const rank = data || {};
    const wins = Number(rank.wins) || 0;
    const losses = Number(rank.losses) || 0;
    const tierCode = String(rank.tier || "").toUpperCase();
    const played = Number(rank.games) || wins + losses;
    const isUnranked = !tierCode || tierCode === "NONE";
    const rate =
      rank.winRate != null
        ? Number(rank.winRate)
        : played
          ? (wins / played) * 100
          : null;
    return {
      queueType,
      label:
        LESO_RANK_QUEUE_LABEL[queueType] ||
        rank.label ||
        rank.queueName ||
        "其他排位",
      tier: lesoTftRankText({ tier: tierCode, rank: rank.division || rank.rank }),
      tierCode,
      tierName: rank.tierName || "",
      division: rank.division || rank.rank || "",
      displayText: rank.displayText || "",
      isUnranked,
      leaguePoints: Number(rank.leaguePoints ?? rank.lp) || 0,
      wins,
      losses,
      played,
      total: played,
      rate: rate == null ? "" : Number(rate).toFixed(1).replace(/\.0$/, ""),
      cumulativeLp: Number(rank.cumulativeLp) || 0,
      tierScore: Number(rank.tierScore) || 0,
      isProvisional: Boolean(rank.isProvisional),
      provisionalRemaining: Number(rank.provisionalGamesRemaining) || 0,
      provisionalThreshold: Number(rank.provisionalGameThreshold) || 0,
      highestTier: rank.highestTier
        ? lesoTftRankText({ tier: rank.highestTier, rank: rank.highestRank })
        : "",
      highestRank: rank.highestRank || "",
      previousTier: rank.previousTier
        ? lesoTftRankText({ tier: rank.previousTier })
        : "",
      // 标记地址4 完整排位行，卡片展示全部字段（其余数据源维持原有精简展示）
      showFullRank: true,
    };
  });
}

/** 排位整体汇总：历史最高段位 / 上赛季段位 */
function lesoRankedSummary(overview) {
  const summary = overview?.ranked?.summary || {};
  const raw = overview?.ranked?.raw || {};
  const highestTier = summary.highestTier || raw.highestTier || "";
  const previousSeasonTier =
    summary.previousSeasonTier || raw.previousSeasonTier || "";
  return {
    highestTier: highestTier
      ? summary.highestTierName || lesoTftRankText({ tier: highestTier })
      : "",
    previousSeasonTier: previousSeasonTier
      ? summary.previousSeasonTierName ||
        lesoTftRankText({ tier: previousSeasonTier })
      : "",
  };
}

/** 近期英雄：来自 report.analytics.championUsage，按场次/最近使用排序 */
function lesoRecentChampions(analytics) {
  const usage = Array.isArray(analytics?.championUsage)
    ? analytics.championUsage
    : [];
  return usage
    .filter(item => item && (item.championName || item.championId))
    .sort((a, b) => {
      const gamesDiff =
        (Number(b.games) || 0) - (Number(a.games) || 0);
      if (gamesDiff) return gamesDiff;
      return (
        (Date.parse(b.lastPlayedAt || "") || 0) -
        (Date.parse(a.lastPlayedAt || "") || 0)
      );
    })
    .slice(0, 8)
    .map(item => {
      const wins = Number(item.wins) || 0;
      const losses = Number(item.losses) || 0;
      const games = Number(item.games) || wins + losses;
      const winRate =
        item.winRate != null
          ? Number(item.winRate)
          : games
            ? (wins / games) * 100
            : 0;
      return {
        championId: item.championId,
        championName: item.championName || "",
        iconUrl: item.iconUrl || "",
        games,
        wins,
        losses,
        winRate,
        winPct: games ? (wins / games) * 100 : 0,
        lossPct: games ? (losses / games) * 100 : 0,
        lastPlayedAt: item.lastPlayedAt || "",
      };
    });
}

/** 近期队友：来自 report.analytics.companions.teammates，按共同场次排序 */
function lesoRecentTeammates(analytics) {
  const list = analytics?.companions?.teammates;
  if (!Array.isArray(list)) return [];
  return list
    .filter(item => item && (item.riotId || item.gameName))
    .sort(
      (a, b) =>
        (Number(b.teammate?.games) || 0) - (Number(a.teammate?.games) || 0),
    )
    .slice(0, 8)
    .map(item => {
      const wins = Number(item.teammate?.wins) || 0;
      const losses = Number(item.teammate?.losses) || 0;
      const games = Number(item.teammate?.games) || wins + losses;
      return {
        puuid: item.puuid,
        riotId: item.riotId || `${item.gameName || ""}#${item.tagLine || ""}`,
        gameName: item.gameName || "",
        tagLine: item.tagLine || "",
        level: item.level,
        profileIconId: item.profileIconId,
        profileIconUrl: item.profileIconUrl || "",
        games,
        wins,
        losses,
        winRate:
          item.teammate?.winRate != null
            ? Number(item.teammate.winRate)
            : games
              ? (wins / games) * 100
              : 0,
        relationType: item.relationType || "",
        lastPlayedAt: item.lastPlayedAt || "",
      };
    });
}

/** 多页 analytics 合并：近期英雄 */
function mergeChampionUsage(analyticsList) {
  const map = new Map();
  analyticsList.forEach(analytics => {
    const usage = Array.isArray(analytics?.championUsage)
      ? analytics.championUsage
      : [];
    usage.forEach(item => {
      if (!item) return;
      const key = String(item.championId ?? item.championName ?? "");
      if (!key) return;
      const wins = Number(item.wins) || 0;
      const losses = Number(item.losses) || 0;
      const games = Number(item.games) || wins + losses;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          ...item,
          games,
          wins,
          losses,
          lastPlayedAt: item.lastPlayedAt || "",
        });
      } else {
        prev.games += games;
        prev.wins += wins;
        prev.losses += losses;
        if (!prev.championName && item.championName) {
          prev.championName = item.championName;
        }
        if (!prev.iconUrl && item.iconUrl) {
          prev.iconUrl = item.iconUrl;
        }
        if (
          (Date.parse(item.lastPlayedAt || "") || 0) >
          (Date.parse(prev.lastPlayedAt || "") || 0)
        ) {
          prev.lastPlayedAt = item.lastPlayedAt || "";
        }
      }
    });
  });
  return [...map.values()].map(item => ({
    ...item,
    winRate: item.games ? (item.wins / item.games) * 100 : 0,
  }));
}

/** 多页 analytics 合并：近期队友 */
function mergeTeammates(analyticsList) {
  const map = new Map();
  analyticsList.forEach(analytics => {
    const list = Array.isArray(analytics?.companions?.teammates)
      ? analytics.companions.teammates
      : [];
    list.forEach(item => {
      if (!item) return;
      const key =
        item.puuid ||
        item.riotId ||
        `${item.gameName || ""}#${item.tagLine || ""}`;
      if (!key) return;
      const t = item.teammate || {};
      const wins = Number(t.wins) || 0;
      const losses = Number(t.losses) || 0;
      const games = Number(t.games) || wins + losses;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          ...item,
          teammate: { ...t, games, wins, losses },
          lastPlayedAt: item.lastPlayedAt || "",
        });
      } else {
        prev.teammate.games += games;
        prev.teammate.wins += wins;
        prev.teammate.losses += losses;
        if (!prev.relationType && item.relationType) {
          prev.relationType = item.relationType;
        }
        if (!prev.level && item.level) prev.level = item.level;
        if (!prev.profileIconId && item.profileIconId) {
          prev.profileIconId = item.profileIconId;
        }
        if (!prev.profileIconUrl && item.profileIconUrl) {
          prev.profileIconUrl = item.profileIconUrl;
        }
        if (
          (Date.parse(item.lastPlayedAt || "") || 0) >
          (Date.parse(prev.lastPlayedAt || "") || 0)
        ) {
          prev.lastPlayedAt = item.lastPlayedAt || "";
        }
      }
    });
  });
  return [...map.values()].map(item => ({
    ...item,
    teammate: {
      ...item.teammate,
      winRate: item.teammate.games
        ? (item.teammate.wins / item.teammate.games) * 100
        : 0,
    },
  }));
}

/** 多页 analytics 合并：对局统计-时长分布（按场次加权胜率） */
function mergeDurationBuckets(perfs) {
  const map = new Map();
  const order = [];
  perfs.forEach(({ perf }) => {
    const buckets = perf?.durationBuckets;
    if (!Array.isArray(buckets)) return;
    buckets.forEach(bucket => {
      if (!bucket) return;
      const key = String(bucket.key ?? bucket.label ?? "");
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, { ...bucket, games: 0, _winWeighted: 0 });
        order.push(key);
      }
      const entry = map.get(key);
      const games = Number(bucket.games) || 0;
      const rate = Number(bucket.winRate) || 0;
      entry.games += games;
      entry._winWeighted += games * rate;
    });
  });
  if (!map.size) return null;
  return order.map(key => {
    const entry = map.get(key);
    const { _winWeighted, ...rest } = entry;
    return {
      ...rest,
      winRate: entry.games
        ? Number((_winWeighted / entry.games).toFixed(2))
        : 0,
    };
  });
}

/** 多页 analytics 合并：对局统计-蓝/红方（按场次加权胜率） */
function mergeSideStats(perfs) {
  const result = {};
  let hasAny = false;
  ["blue", "red"].forEach(side => {
    let games = 0;
    let winWeighted = 0;
    let has = false;
    let base = null;
    perfs.forEach(({ perf }) => {
      const s = perf?.sideStats?.[side];
      if (!s) return;
      has = true;
      if (!base) base = s;
      const g = Number(s.games) || 0;
      const rate =
        s.winRate != null
          ? Number(s.winRate) || 0
          : g && s.wins != null
            ? ((Number(s.wins) || 0) / g) * 100
            : 0;
      games += g;
      winWeighted += g * rate;
    });
    if (has) {
      hasAny = true;
      result[side] = {
        ...(base || {}),
        games,
        winRate: games ? Number((winWeighted / games).toFixed(2)) : 0,
      };
    }
  });
  return hasAny ? result : null;
}

/** 多页 analytics 合并：按页对局数加权平均单个数值字段 */
function weightedPerformanceAverage(perfs, field) {
  let sum = 0;
  let weight = 0;
  perfs.forEach(({ perf, weight: w }) => {
    const raw = perf?.[field];
    if (raw === null || raw === undefined || raw === "") return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    const useWeight = Number(w) > 0 ? Number(w) : 1;
    sum += val * useWeight;
    weight += useWeight;
  });
  return weight ? sum / weight : undefined;
}

/** 多页 analytics 合并：雷达图各维度加权平均 */
function mergeRadar(perfs) {
  const keys = new Set();
  perfs.forEach(({ perf }) => {
    Object.keys(perf?.radar || {}).forEach(key => keys.add(key));
  });
  if (!keys.size) return null;
  const result = {};
  keys.forEach(key => {
    let sum = 0;
    let weight = 0;
    perfs.forEach(({ perf, weight: w }) => {
      const raw = perf?.radar?.[key];
      if (raw === null || raw === undefined || raw === "") return;
      const val = Number(raw);
      if (!Number.isFinite(val)) return;
      const useWeight = Number(w) > 0 ? Number(w) : 1;
      sum += val * useWeight;
      weight += useWeight;
    });
    if (weight) result[key] = Number((sum / weight).toFixed(2));
  });
  return Object.keys(result).length ? result : null;
}

/** 多页 analytics 合并：伤害构成加权平均 */
function mergeDamageComposition(perfs) {
  let hasAny = false;
  const result = {};
  ["physicalPct", "magicPct", "truePct"].forEach(field => {
    let sum = 0;
    let weight = 0;
    perfs.forEach(({ perf, weight: w }) => {
      const raw = perf?.damageComposition?.[field];
      if (raw === null || raw === undefined || raw === "") return;
      const val = Number(raw);
      if (!Number.isFinite(val)) return;
      hasAny = true;
      const useWeight = Number(w) > 0 ? Number(w) : 1;
      sum += val * useWeight;
      weight += useWeight;
    });
    if (weight) result[field] = Number((sum / weight).toFixed(2));
  });
  return hasAny ? result : null;
}

/** 多页 analytics 合并：对局统计性能汇总（场次累计，均值按场次加权） */
function mergePerformance(entries) {
  const perfs = entries
    .map(entry => ({
      perf: entry.analytics?.performance,
      weight:
        Number(entry.matchCount) ||
        Number(entry.analytics?.performance?.games) ||
        0,
    }))
    .filter(item => item.perf);
  if (!perfs.length) return undefined;
  if (perfs.length === 1) return perfs[0].perf;

  const merged = { ...perfs[0].perf };
  [
    "avgDamageShare",
    "avgDamageTakenShare",
    "avgKillParticipation",
    "avgGoldShare",
    "avgCsPerMin",
    "avgVisionScorePerMin",
    "avgPerformanceScore",
    "avgKills",
    "avgDeaths",
    "avgAssists",
    "kda",
  ].forEach(field => {
    const avg = weightedPerformanceAverage(perfs, field);
    if (avg !== undefined) merged[field] = avg;
  });

  ["games", "mvpCount", "svpCount"].forEach(field => {
    if (perfs.some(({ perf }) => perf?.[field] != null)) {
      merged[field] = perfs.reduce(
        (sum, { perf }) => sum + (Number(perf?.[field]) || 0),
        0
      );
    }
  });

  const durationBuckets = mergeDurationBuckets(perfs);
  if (durationBuckets) merged.durationBuckets = durationBuckets;
  const sideStats = mergeSideStats(perfs);
  if (sideStats) merged.sideStats = sideStats;
  const radar = mergeRadar(perfs);
  if (radar) merged.radar = radar;
  const damageComposition = mergeDamageComposition(perfs);
  if (damageComposition) merged.damageComposition = damageComposition;

  // 玩法标签跨页去重，保留首次出现的顺序
  const tags = [];
  const tagSeen = new Set();
  perfs.forEach(({ perf }) => {
    (Array.isArray(perf?.playstyleTags) ? perf.playstyleTags : []).forEach(
      tag => {
        const key = tag?.code ?? tag?.label;
        if (key && !tagSeen.has(key)) {
          tagSeen.add(key);
          tags.push(tag);
        }
      }
    );
  });
  if (tags.length) merged.playstyleTags = tags;

  return merged;
}

/**
 * 合并多页 report.analytics：
 * 近期英雄、近期队友、对局统计（时长分布/蓝红方/性能均值等）都按页累计
 */
function mergeReportAnalytics(entries) {
  const list = (entries || []).filter(entry => entry?.analytics);
  if (!list.length) return undefined;
  if (list.length === 1) return list[0].analytics;

  const firstAnalytics = list[0].analytics;
  const analyticsList = list.map(entry => entry.analytics);
  const performance = mergePerformance(list);
  return {
    ...firstAnalytics,
    championUsage: mergeChampionUsage(analyticsList),
    companions: {
      ...(firstAnalytics.companions || {}),
      teammates: mergeTeammates(analyticsList),
    },
    performance,
  };
}

/**
 * 查询云顶战绩并转换成 yundingQuery / YundingRecordCard 使用的数据结构。
 *
 * 注意：搜联盟新版网页端暂不支持 TFT 接口，此函数调用时会抛错。
 * 保留函数签名以兼容已有调用代码，待新版恢复 TFT 后再适配。
 */
export async function lesoFetchYundingRecord() {
  throw new Error("搜联盟新版暂不支持云顶之弈（TFT）战绩查询");
}
