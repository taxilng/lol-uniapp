/**
 * 地址9：绩查查（cha.888mb.cn / m.888mb.cn）接口适配
 *
 * 官网前端调用（/api 前缀，POST 的查询参数放在 URL query 上）：
 *   POST /api/public/login               body { userName, password } → data.accessToken
 *   POST /api/league/getUserInfo         query { gameName, tagLine, area } → 玩家基础信息（含 puuid）
 *   POST /api/league/getRecordPage       query { id, area, queue, pageNumber, pageSize } → 对局数组
 *   POST /api/league/getUserRank         query { id, area } → 各队列段位
 *
 * 注：/api/league/getUserAssets 实测查不到数据（账号权限不足时恒返回 code 1002），
 * 已不再调用，资产区块由其他地址链路提供。
 *
 * 两个站点是同一套接口，cha/m 互为备用线路：网络失败时自动切换。
 * 站点 CORS 全开（Access-Control-Allow-Origin: *，允许 authorization/content-type），
 * 所以 H5 可以直连，不需要代理；小程序需把两个域名加入 request 合法域名。
 *
 * 账号密码由用户在设置页添加，和搜联盟/峡谷查个分账号池一样只存本机。
 */

import { areaMap, platformMap } from "@/utils/area";
import {
  buildWuwanMatchStatistics,
  normalizeWuwanMatch,
} from "@/utils/wuwanMatch";
// 云顶数据结构与搜联盟一致（平铺 TFT Match-V5），直接复用其标准化与段位文案
import {
  LESO_TFT_MODE_LABEL,
  lesoTftRankText,
  normalizeLesoTftMatch,
} from "@/utils/lesoTftMatch";

/** 地址9的两个来源站点，按序尝试；第一个失败自动切到第二个 */
export const JCC_BASES = ["https://cha.888mb.cn", "https://m.888mb.cn"];

/**
 * 单页条数上限（2026-12 实测）：
 * 峡谷 getRecordPage / 云顶 getTftRecordPage 的 pageSize 传 10/15/20 都按量返回，
 * 传 30 会被服务端以 `code 500 · 请不要调试接口` 拒绝（两个接口、两个站点一致）。
 * 因此用户要 50/100 条时不能一次传给接口，必须按 20 一页串行拉取后拼接。
 */
export const JCC_MAX_PAGE_SIZE = 20;

const POOL_KEY = "jccAccountPool";
const INDEX_KEY = "jccAccountIndex";
const TOKEN_PREFIX = "jccToken:";

let activeBaseIndex = 0;
let loginPromise = null;
let tokenCache = { account: "", token: "" };

/* ------------------------------------------------------------------ */
/* 账号池                                                              */
/* ------------------------------------------------------------------ */

function readPool() {
  try {
    const raw = uni.getStorageSync(POOL_KEY);
    const list = typeof raw === "string" && raw ? JSON.parse(raw) : raw;
    if (!Array.isArray(list)) return [];
    const map = new Map();
    list.forEach(item => {
      const account = String(
        typeof item === "string" ? item : (item?.account ?? ""),
      ).trim();
      if (!account) return;
      map.set(account, {
        account,
        password: String(item?.password ?? ""),
      });
    });
    return [...map.values()];
  } catch (error) {
    console.log("读取地址9账号池失败", error);
    return [];
  }
}

export function getJccAccountPool() {
  return readPool().map(item => item.account);
}

export function addJccAccount(account, password) {
  const name = String(account || "").trim();
  const pwd = String(password || "");
  if (!name) throw new Error("请输入账号");
  if (!pwd) throw new Error("请输入密码");
  const entries = readPool();
  const idx = entries.findIndex(item => item.account === name);
  if (idx >= 0) entries[idx] = { account: name, password: pwd };
  else entries.push({ account: name, password: pwd });
  uni.setStorageSync(POOL_KEY, JSON.stringify(entries));
  const cur = getJccCurrentAccount();
  if (!cur) uni.setStorageSync(INDEX_KEY, "0");
  return entries.map(item => item.account);
}

export function removeJccAccount(account) {
  const entries = readPool().filter(item => item.account !== account);
  uni.setStorageSync(POOL_KEY, JSON.stringify(entries));
  clearJccToken(account);
  const idx = Number(uni.getStorageSync(INDEX_KEY));
  if (idx >= entries.length) uni.setStorageSync(INDEX_KEY, "0");
  return entries.map(item => item.account);
}

export function getJccCurrentAccount() {
  const pool = getJccAccountPool();
  const idx = Number(uni.getStorageSync(INDEX_KEY));
  return pool[idx] || pool[0] || "";
}

export function setJccCurrentAccount(account) {
  const idx = getJccAccountPool().indexOf(account);
  if (idx < 0) return false;
  uni.setStorageSync(INDEX_KEY, String(idx));
  clearJccToken();
  return true;
}

function readToken(account) {
  const name = String(account || getJccCurrentAccount());
  if (!name) return "";
  if (tokenCache.account === name && tokenCache.token) return tokenCache.token;
  try {
    const saved = uni.getStorageSync(`${TOKEN_PREFIX}${name}`);
    if (saved) {
      tokenCache = { account: name, token: String(saved) };
      return tokenCache.token;
    }
  } catch (error) {
    /* ignore */
  }
  return "";
}

function saveToken(account, token) {
  const name = String(account || getJccCurrentAccount());
  const value = String(token || "");
  tokenCache = { account: name, token: value };
  try {
    if (name && value) uni.setStorageSync(`${TOKEN_PREFIX}${name}`, value);
    else if (name) uni.removeStorageSync(`${TOKEN_PREFIX}${name}`);
  } catch (error) {
    /* ignore */
  }
}

export function clearJccToken(account) {
  const name = String(account || tokenCache.account || getJccCurrentAccount());
  tokenCache = { account: "", token: "" };
  loginPromise = null;
  try {
    if (name) uni.removeStorageSync(`${TOKEN_PREFIX}${name}`);
  } catch (error) {
    /* ignore */
  }
}

export function hasJccToken() {
  return Boolean(readToken());
}

/* ------------------------------------------------------------------ */
/* 请求                                                                */
/* ------------------------------------------------------------------ */

function buildQuery(query) {
  // 注意：空字符串要保留（`area=`）——地址9 用空 area 表示「自动搜索大区」，
  // 若被过滤掉，后端可能拿不到该参数而报错。
  const entries = Object.entries(query || {}).filter(
    ([, value]) => value !== undefined && value !== null,
  );
  if (!entries.length) return "";
  return `?${entries
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join("&")}`;
}

function parsePayload(data) {
  if (data == null) return null;
  if (typeof data === "object") return data;
  try {
    return JSON.parse(String(data));
  } catch (error) {
    return null;
  }
}

/**
 * 底层请求。失败时自动切换到另一个站点。
 * 业务码非 200 时抛出带 code 的错误，方便上层识别 401/403 重登。
 */
async function jccRequest(
  path,
  { method = "POST", query = {}, body = {}, auth = true } = {},
) {
  const order = [
    activeBaseIndex,
    ...JCC_BASES.map((_, i) => i).filter(i => i !== activeBaseIndex),
  ];
  let lastError = null;

  for (const baseIndex of order) {
    const base = JCC_BASES[baseIndex];
    const url = `${base}/api${path}${buildQuery(query)}`;
    const header = { "content-type": "application/json" };
    if (auth) {
      const token = readToken();
      if (token) header.Authorization = `Bearer ${token}`;
    }
    let res;
    try {
      res = await uni.request({
        url,
        method,
        // PC 端从 query 取参数，移动端从 body 取；两边都带上，同一套接口通吃
        data: method === "GET" ? {} : { ...(query || {}), ...(body || {}) },
        header,
        timeout: 20000,
      });
    } catch (error) {
      lastError = error;
      continue;
    }

    const payload = parsePayload(res?.data);
    const httpStatus = Number(res?.statusCode) || 0;
    if (!payload) {
      lastError = new Error(`绩查查接口无响应（HTTP ${httpStatus || "无"}）`);
      continue;
    }
    // 网络层成功，记住这个线路，后续优先复用
    activeBaseIndex = baseIndex;

    const code = Number(payload.code);
    if (code === 200) return payload.data;

    const error = new Error(
      payload.msg || payload.message || `查询失败（${code || httpStatus}）`,
    );
    error.code = code || httpStatus;
    error.responseData = payload;
    // 绩查查 code 1003 = 账号已被封禁：打上 errCode 方便上层归类为「账号异常」而非「次数用尽」
    if (code === 1003) {
      error.errCode = "ERR_ACCOUNT_BANNED";
      error.banned = true;
    }
    // 业务拒绝（额度不足、账号被封等）不换线路重试，直接抛给调用方展示原文
    throw error;
  }

  const raw =
    lastError?.errMsg || lastError?.message || String(lastError || "");
  const networkError = new Error(`无法连接绩查查接口：${raw}`);
  networkError.code = "JCC_NETWORK";
  networkError.detail = raw;
  throw networkError;
}

/** 账号密码登录（设置页“测试登录”也走这里） */
export async function jccLogin({ account, password } = {}) {
  const name = String(account || getJccCurrentAccount() || "").trim();
  const pwd = String(
    password ?? readPool().find(item => item.account === name)?.password ?? "",
  );
  if (!name || !pwd) throw new Error("请先填写账号和密码");
  loginPromise = null;
  const data = await jccRequest("/public/login", {
    body: { userName: name, password: pwd },
    auth: false,
  });
  const token = data?.accessToken || data?.token;
  if (!token) throw new Error("登录成功但未返回 token，请重试");
  saveToken(name, token);
  return { success: true, username: name, data };
}

async function ensureLogin(force = false) {
  const token = readToken();
  if (!force && token) return token;
  if (loginPromise) return loginPromise;

  const account = getJccCurrentAccount();
  if (!account) throw new Error("请先在设置页添加地址9账号和密码");

  loginPromise = (async () => {
    const result = await jccLogin({ account });
    return result;
  })().finally(() => {
    loginPromise = null;
  });
  await loginPromise;
  return readToken();
}

/**
 * 是否是登录态问题（需要重登）。
 * 该站点 token 失效时不一定返回 401/403，常见是 code 500 + 「登录态失效，请重新登录」，
 * 所以除了状态码还要看文案。
 */
function isAuthError(error) {
  if ([401, 403].includes(Number(error?.code))) return true;
  const code = Number(error?.code);
  if (code !== 500 && code !== 0) return false;
  const message = String(error?.message || "");
  return /登录态失效|重新登录|登录已过期|登录过期|token\s*(无效|失效)/i.test(
    message,
  );
}

/** 带一次重登的查询请求 */
async function authedRequest(path, options) {
  await ensureLogin();
  try {
    return await jccRequest(path, { ...options, auth: true });
  } catch (error) {
    if (!isAuthError(error)) throw error;
    clearJccToken(getJccCurrentAccount());
    await ensureLogin(true);
    return jccRequest(path, { ...options, auth: true });
  }
}

/**
 * 每日签到（绩查查）
 * 官网接口：GET /api/user/checkIn?signCode=口令
 * 需要登录态（Authorization: Bearer {token}），返回 code 200 表示签到成功。
 * code 非 200 时抛出带 code 和 message 的错误，供调用方展示。
 */
export async function jccCheckin(signCode) {
  const code = String(signCode || "").trim();
  if (!code) throw new Error("请输入签到口令");
  await ensureLogin();
  let data;
  try {
    data = await jccRequest("/user/checkIn", {
      method: "GET",
      query: { signCode: code },
      auth: true,
    });
  } catch (error) {
    if (!isAuthError(error)) throw error;
    clearJccToken(getJccCurrentAccount());
    await ensureLogin(true);
    data = await jccRequest("/user/checkIn", {
      method: "GET",
      query: { signCode: code },
      auth: true,
    });
  }
  return { success: true, data };
}

/* ------------------------------------------------------------------ */
/* 战绩查询                                                            */
/* ------------------------------------------------------------------ */

/** 本地大区映射兜底（翻页时若缓存已失效，用界面选中大区的名字） */
function areaNameOf(areaId) {
  return areaMap?.[areaId]?.name || "";
}

function regionKeyOf(areaId) {
  return areaMap?.[areaId]?.strid || "HN1";
}

/** 按页拉取战绩（历史页滚动加载用），返回 Riot Match-V5 风格数组 */
export async function jccMatchPage({
  puuid,
  areaId,
  area,
  page = 1,
  size = 20,
  queueId = 0,
}) {
  // 服务端单页上限 20，超过会被拒（「请不要调试接口」）
  const pageSize = Math.min(
    Math.max(1, Number(size) || JCC_MAX_PAGE_SIZE),
    JCC_MAX_PAGE_SIZE,
  );
  const raw = await authedRequest("/league/getRecordPage", {
    query: {
      id: puuid,
      // 优先用解析时记住的大区名，避免合并大区与本地 areaMap 不一致
      area: area || JCC_AREA_CACHE.get(String(puuid)) || areaNameOf(areaId),
      queue: queueId || 0,
      pageNumber: page,
      pageSize,
    },
  });
  const seen = new Set();
  const matchedArea = area || JCC_AREA_CACHE.get(String(puuid)) || "";
  const serverKey = regionKeyOfAreaName(matchedArea) || regionKeyOf(areaId);
  return (Array.isArray(raw) ? raw : [])
    .map(item => item?.json || item)
    .map(match => normalizeWuwanMatch(match, serverKey))
    .filter(match => {
      if (!match || seen.has(match.gameId)) return false;
      seen.add(match.gameId);
      return true;
    })
    .sort((a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0))
    .slice(0, pageSize);
}

/** 解析召唤师 → { puuid, info, area }（大区名用接口回传的，避免灰度大区名不一致） */
const JCC_AREA_CACHE = new Map();

/**
 * 地址9 的搜索一律传 `area=`（空字符串），由服务端在全大区内自动匹配。
 * 站点前端下拉里的「自动搜索」就是这个值：命中后回传 data.area（如「联盟一区」），
 * 后续战绩/段位请求都用这个大区名。这样不受本地 areaMap 影响，
 * 界面选什么大区都能查到（含联盟一区~五区这类本地没有映射的合并大区）。
 */
async function jccResolveSummoner({ gameName, tagLine }) {
  await ensureLogin();
  const info = await authedRequest("/league/getUserInfo", {
    query: { gameName, tagLine, area: "" },
  });
  const puuid = info?.puuid || info?.id;
  if (!puuid) throw new Error(info?.msg || "未找到该召唤师");
  const playerArea = info?.area || "";
  // 记住 puuid → 接口回传的大区名，后续分页/翻页不必再解析
  if (playerArea) JCC_AREA_CACHE.set(String(puuid), playerArea);
  return { puuid, info, area: playerArea };
}

/** 大区名 → 平台 key（HN1/NJ100…），用于战绩 platformId 兜底 */
function regionKeyOfAreaName(areaName) {
  const name = String(areaName || "").trim();
  if (!name) return "";
  const matched = Object.values(areaMap || {}).find(
    item => item?.name === name,
  );
  if (matched?.strid) return matched.strid;
  const platform = Object.entries(platformMap || {}).find(
    ([, value]) => value === name,
  );
  return platform ? platform[0] : "";
}

/**
 * 拉取玩家完整数据，结构与其他地址适配器对齐：
 * { puuid, serverId, base, matchHistory, statistics, rankedQueues }
 */
export async function jccFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  queueId = 0,
}) {
  const {
    puuid,
    info,
    area: playerArea,
  } = await jccResolveSummoner({
    gameName,
    tagLine,
  });
  // 服务端自动匹配的大区优先，本地 areaId 只作兜底
  const serverId = regionKeyOfAreaName(playerArea) || regionKeyOf(areaId);
  const matchCount = Math.max(1, Number(count) || 20);

  // 段位只用于卡片「排位」区块，失败不影响查询
  const fetchRank = () =>
    authedRequest("/league/getUserRank", {
      query: { id: puuid, area: playerArea },
    }).catch(() => null);

  let rawMatches = [];
  let rankResult = null;
  if (matchCount <= JCC_MAX_PAGE_SIZE) {
    // 单页够用：战绩与段位并行，少一次往返
    [rawMatches, rankResult] = await Promise.all([
      authedRequest("/league/getRecordPage", {
        query: {
          id: puuid,
          area: playerArea,
          queue: queueId || 0,
          pageNumber: 1,
          pageSize: matchCount,
        },
      }),
      fetchRank(),
    ]);
  } else {
    // 超过单页上限（如用户输入 50/100 条）：固定 20 一页、页码连续，串行拉取后拼接。
    // 每页条数固定才能让服务端的偏移量稳定（(pageNumber-1)*pageSize），避免重复/漏页。
    const pages = [];
    let loaded = 0;
    let pageNumber = 1;
    while (loaded < matchCount) {
      const list = await authedRequest("/league/getRecordPage", {
        query: {
          id: puuid,
          area: playerArea,
          queue: queueId || 0,
          pageNumber,
          pageSize: JCC_MAX_PAGE_SIZE,
        },
      });
      const rows = Array.isArray(list) ? list : [];
      pages.push(...rows);
      loaded += rows.length;
      // 空页或不满一页说明已经到底
      if (rows.length < JCC_MAX_PAGE_SIZE) break;
      pageNumber += 1;
    }
    rawMatches = pages;
    rankResult = await fetchRank();
  }

  const seen = new Set();
  const matchHistory = (Array.isArray(rawMatches) ? rawMatches : [])
    .map(item => item?.json || item)
    .map(match => normalizeWuwanMatch(match, serverId))
    .filter(match => {
      if (!match || seen.has(match.gameId)) return false;
      seen.add(match.gameId);
      return true;
    })
    .sort((a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0))
    .slice(0, matchCount);

  const ranks = rankResult?.queues || rankResult?.ranks || [];
  const rankedQueues = jccRankedQueueList(ranks);
  const regionName = playerArea || areaNameOf(areaId);

  return {
    puuid,
    serverId,
    // 接口不返回 userId，用「昵称#尾标」作为身份标识（与地址8 的 lolId 语义一致）
    lolId: `${info?.name || gameName}#${info?.tagLine || tagLine}`.replace(
      /#$/,
      "",
    ),
    base: {
      puuid,
      profileIconId: info?.profileIconId,
      level: info?.level ?? info?.summonerLevel,
      gameName: info?.name || gameName,
      tagLine: info?.tagLine || tagLine,
      // 大区名（如「联盟一区」）：服务端自动匹配后回传，页面直接展示
      regionName,
      privacy: info?.privacy ?? null,
      lastGameDate: info?.lastGameDate ?? null,
      // 全部段位队列（含未定级/0 场）：卡片「排位」区块读 recordData.rankedQueues
      rankedQueues,
    },
    rankedQueues,
    matchHistory,
    statistics: buildWuwanMatchStatistics(matchHistory, puuid),
    ranks,
  };
}

/* ------------------------------------------------------------------ */
/* 云顶之弈                                                            */
/* ------------------------------------------------------------------ */

/**
 * 云顶接口 /league/getTftRecordPage 与普通战绩同一套分页参数
 * （id/area/queue/pageNumber/pageSize）：实测 pageSize 10/15/20 均按量返回、
 * 第 2/3 页与第 1 页无重叠；传 30 返回 code 500「请不要调试接口」，
 * 因此单页以 JCC_MAX_PAGE_SIZE(20) 为上限。
 */
const JCC_TFT_PAGE_SIZE = 20;
const JCC_TFT_CACHE = new Map();

/** 列表返回的就是完整对局（含 8 人阵容），按 game_id 缓存供详情页直接取用 */
export function getJccTftMatch(gameId) {
  if (gameId === undefined || gameId === null) return null;
  return JCC_TFT_CACHE.get(String(gameId)) || null;
}

/** 刷新恢复：把 localStorage 里的 match 数组写回内存缓存 */
export function restoreJccTftMatchCache(matches) {
  if (!Array.isArray(matches)) return;
  matches.forEach(match => {
    if (match && match.id) JCC_TFT_CACHE.set(String(match.id), match);
  });
}

function jccTftFormatTime(seconds) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** 云顶队列 → 页面 game_match_type（与搜联盟口径保持一致） */
const JCC_TFT_QUEUE_TYPE = {
  RANKED_TFT: 2,
  RANKED_TFT_TURBO: 3,
  RANKED_TFT_DOUBLE_UP: 5,
};

const JCC_RANK_QUEUE_LABEL = {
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

const JCC_RANK_QUEUE_ORDER = [
  "JADE_RANKED_SOLO_5x5",
  "RANKED_SOLO_5x5",
  "RANKED_FLEX_SR",
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
];

/** 云顶段位列表（排位 / 狂暴 / 双人）。注意：该接口不返回 tier 时按「未定级」展示 */
function jccTftRankList(queues = []) {
  return Object.entries(JCC_TFT_QUEUE_TYPE).map(([queueType, type]) => {
    const rank = queues.find(item => item?.queueType === queueType) || {};
    const tier = lesoTftRankText(rank);
    return {
      queueType,
      type,
      label: LESO_TFT_MODE_LABEL[type],
      tier,
      rank: rank?.rank || "",
      leaguePoints: Number(rank?.leaguePoints) || 0,
      wins: Number(rank?.wins) || 0,
      losses: Number(rank?.losses) || 0,
      highestTier: tier,
      highestRank: rank?.rank || "",
      highestLabel: LESO_TFT_MODE_LABEL[type],
    };
  });
}

/** 已下线队列：RANKED_PREMADE_5x5/RANKED_TEAM_5x5 已不再产出数据，留在列表里只是噪音 */
const JCC_LEGACY_RANK_QUEUES = ["RANKED_PREMADE_5x5", "RANKED_TEAM_5x5"];

/**
 * 排位队列段位（单双排/灵活组排/云顶排位/双人云顶…）。
 * 未定级（接口不返回 tier）或 0 场的队列也要展示——云顶卡片「排位」区块靠它渲染，
 * 否则新号/未定位的号会整块空白；此时用定位赛进度（provisional*）说明状态。
 */
function jccRankedQueueList(queues = []) {
  const orderIndex = queueType => {
    const index = JCC_RANK_QUEUE_ORDER.indexOf(queueType);
    return index < 0 ? 99 : index;
  };
  const list = queues
    .filter(rank => rank && !JCC_LEGACY_RANK_QUEUES.includes(rank.queueType))
    .slice()
    .sort((a, b) => orderIndex(a?.queueType) - orderIndex(b?.queueType))
    .map(rank => {
      const wins = Number(rank?.wins) || 0;
      const losses = Number(rank?.losses) || 0;
      const played = wins + losses;
      const tier = lesoTftRankText(rank);
      const highestTierCode = String(rank?.highestTier || "").toUpperCase();
      return {
        queueType: rank?.queueType,
        label: JCC_RANK_QUEUE_LABEL[rank?.queueType] || "排位",
        tier,
        // 未定级时卡片不展示胜点，改展示定位赛进度
        isUnranked: tier === "未定级",
        leaguePoints: Number(rank?.leaguePoints) || 0,
        total: played,
        played,
        wins,
        losses,
        // 0 场不展示胜率，改用下方的定位赛进度说明
        rate: played ? ((wins / played) * 100).toFixed(2) : "",
        winStreak: Number(rank?.winStreak) || 0,
        nextPoints: Number(rank?.leaguePointsToNextRank) || 0,
        cumulativeLp: Number(rank?.cumulativeLp) || 0,
        provisionalRemaining: Number(rank?.provisionalGamesRemaining) || 0,
        provisionalThreshold: Number(rank?.provisionalGameThreshold) || 0,
        highestTier:
          highestTierCode && highestTierCode !== "NONE"
            ? lesoTftRankText({ tier: highestTierCode })
            : "",
        highestRank: String(rank?.highestRank || ""),
      };
    });
  // JADE_RANKED_SOLO_5x5 与 RANKED_SOLO_5x5 都叫「单双排」，只保留一条：
  // 优先场次多的，其次定位赛进度更完整的（JADE 旧队列常是一条 0/0 的空壳）
  const byLabel = new Map();
  list.forEach(item => {
    const prev = byLabel.get(item.label);
    if (
      !prev ||
      item.total > prev.total ||
      (item.total === prev.total &&
        item.provisionalThreshold > prev.provisionalThreshold)
    ) {
      byLabel.set(item.label, item);
    }
  });
  return [...byLabel.values()];
}

/** 按页拉云顶战绩，返回 normalizeLesoTftMatch 结构（含 8 人阵容，可直出详情） */
export async function jccTftRecordPage({
  puuid,
  areaId,
  area,
  page = 1,
  size = JCC_TFT_PAGE_SIZE,
  queueId = 0,
}) {
  const raw = await authedRequest("/league/getTftRecordPage", {
    query: {
      id: puuid,
      // 优先用接口回传的大区名（合并大区与本地 areaMap 未必一致）
      area: area || JCC_AREA_CACHE.get(String(puuid)) || areaNameOf(areaId),
      queue: queueId || 0,
      pageNumber: Math.max(1, Number(page) || 1),
      // 服务端单页上限 20（30 会被拒：「请不要调试接口」）
      pageSize: Math.min(
        Math.max(1, Number(size) || JCC_TFT_PAGE_SIZE),
        JCC_MAX_PAGE_SIZE,
      ),
    },
  });
  return (Array.isArray(raw) ? raw : [])
    .map(item => item?.json || item)
    .map(match => normalizeLesoTftMatch(match, puuid))
    .filter(Boolean)
    .sort((a, b) => (b.gameCreation || 0) - (a.gameCreation || 0))
    .slice(
      0,
      Math.min(
        Math.max(1, Number(size) || JCC_TFT_PAGE_SIZE),
        JCC_MAX_PAGE_SIZE,
      ),
    );
}

/**
 * 云顶列表数据，输出结构与 lesoFetchYundingRecord 同构，页面可直接复用。
 * - page > 0：真实分页，只请求该页（每页最多 20 条）
 * - page = 0：从第一页连续拉取直到凑够 count 条（每页最多 20 条）
 * 传入 puuid 可跳过解析召唤师，翻页时少一次请求。
 */
export async function jccFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  area,
  count = 10,
  page = 0,
  puuid: providedPuuid,
} = {}) {
  const total = Math.max(1, Number(count) || 10);
  const realPage = Math.max(0, Math.floor(Number(page) || 0));

  let puuid = String(providedPuuid || "");
  // 大区：显式传入 > 解析缓存 > 本地映射（冷启动翻页时缓存可能为空）
  let playerArea =
    String(area || "") || JCC_AREA_CACHE.get(puuid) || areaNameOf(areaId);
  let playerInfo = null;
  if (!puuid) {
    const resolved = await jccResolveSummoner({ gameName, tagLine });
    puuid = resolved.puuid;
    playerArea = resolved.area;
    playerInfo = resolved.info;
  }

  const matches = [];
  const seen = new Set();
  let hasMore = false;
  const collect = list => {
    list.forEach(match => {
      const id = String(match.id);
      if (seen.has(id)) return;
      seen.add(id);
      matches.push(match);
    });
  };

  if (realPage > 0) {
    // 单页最多 20 条；用户要 50 条时也按 20 取一页，再由上层多页拼接
    const pageSize = Math.min(total, JCC_MAX_PAGE_SIZE);
    const list = await jccTftRecordPage({
      puuid,
      areaId,
      area: playerArea,
      page: realPage,
      size: pageSize,
    });
    hasMore = list.length >= pageSize;
    collect(list);
  } else {
    const size = Math.min(total, JCC_MAX_PAGE_SIZE);
    for (let pageNumber = 1; matches.length < total; pageNumber += 1) {
      const list = await jccTftRecordPage({
        puuid,
        areaId,
        area: playerArea,
        page: pageNumber,
        size,
      });
      if (!list.length) break;
      collect(list);
      if (list.length < size) break;
    }
  }

  matches.sort((a, b) => (b.gameCreation || 0) - (a.gameCreation || 0));
  const sliced = matches.slice(0, total);
  if (!sliced.length) throw new Error("未查询到云顶战绩");

  // 段位只做展示补充，失败不影响战绩
  let rankResult = null;
  try {
    rankResult = await authedRequest("/league/getUserRank", {
      query: { id: puuid, area: playerArea },
    });
  } catch (error) {
    console.log("绩查查云顶段位查询失败", error);
  }
  const queues = rankResult?.queues || [];
  const ranks = jccTftRankList(queues);

  const groups = new Map();
  JCC_TFT_CACHE.clear();
  const data = sliced.map(match => {
    JCC_TFT_CACHE.set(String(match.id), match);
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
        (Number(match.gameCreation) + Number(match.gameDuration) * 1000) / 1000,
      ),
      set_number: match.setNumber,
    };
  });

  const mapOneInfoList = [...groups.values()].map(group => {
    const rank = ranks.find(item => item.type === group.type);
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
    rank => rank.highestTier && rank.highestTier !== "未定级",
  );
  const nameInfoNew = tagLine ? `${gameName}#${tagLine}` : gameName;

  return {
    __jccTft: true,
    puuid,
    areaId,
    // 大区名（服务端自动匹配回传，如「联盟一区」），云顶历史页直接展示
    regionName: playerArea || areaNameOf(areaId),
    areaName: playerArea,
    name: gameName,
    tagLine,
    nameInfoNew,
    realPaging: realPage > 0,
    page: realPage > 0 ? realPage : 1,
    pageSize: total,
    hasMore: realPage > 0 ? hasMore : undefined,
    iconId: playerInfo?.profileIconId ?? "",
    level: playerInfo?.level ?? "",
    privacy: playerInfo?.privacy ?? null,
    rankedQueues: jccRankedQueueList(queues),
    message: "",
    totalGames,
    wins,
    losses,
    rate,
    mvp: 0,
    svp: 0,
    blackoutTimes: 0,
    startTime: jccTftFormatTime(data[data.length - 1].end_time),
    endTime: jccTftFormatTime(data[0].end_time),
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
