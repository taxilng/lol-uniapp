/**
 * 地址10：WeGame LOL 助手接口适配器
 *
 * 数据来源：WeGame LOL 助手网页端（https://www.wegame.com.cn/helper/lol/）
 * API 基础路径：/api/v1/wegame.pallas.game.LolBattle/{method}
 * 认证方式：WeGame 登录 Cookie（tgp_id + XSRF-TOKEN + session）
 *
 * API 方法列表（全部 POST，Content-Type: application/json）：
 *   SearchPlayer        → 搜索召唤师（用 nickname 搜索，返回 openid + area + level）
 *   GetSummonerInfo     → 获取召唤师详情（需要 account_type:2 + openid + area）
 *   GetBattleList       → 获取战绩列表（分页，返回 battle 摘要数组）
 *   GetBattleDetail     → 获取单场战斗详情（含所有玩家的 teamMadeSize/teamParticipantId）
 *   GetBattleOverview   → 获取战绩总览（胜率/KDA等汇总）
 *   GetBattleReport     → 获取赛季统计（总场次/段位历史）
 *   GetPlayerRecentStat → 获取近期统计
 *   GetGameCareer       → 获取游戏生涯
 *
 * 关键发现（通过抓包验证）：
 *   1. account_type = 2（不是1！），id 为 SearchPlayer 返回的加密 openid
 *   2. SearchPlayer 参数：{ nickname, tag: 0, page_size: 10, from_src: "lol_helper" }
 *   3. GetBattleList 参数：{ area, id, account_type:2, count, offset, filter, from_src }
 *   4. GetBattleDetail 参数：{ area, id, account_type:2, game_id, from_src }
 *   5. 真实开黑数据来自 GetBattleDetail 中的 teamMadeSize + teamParticipantId
 *      - teamMadeSize = 开黑人数（1=单排, 2=双排, 3=三排, 4=四排, 5=五排）
 *      - teamParticipantId = 开黑组ID（同组的人 ID 相同）
 *
 * 与地址1-3（lzyumi）的对比：
 *   地址1-3：lzyumi 服务端代理调用 WeGame 内部接口，返回聚合数据
 *   地址10：直接调用 WeGame LOL 助手 API，返回原始数据
 *   两者数据来源相同，都包含真实开黑标识和自定义模式战绩
 *
 * 与地址4-9（Riot Match-V5）的对比：
 *   地址4-9：通过 LCU/Riot API 获取，不含组队标识，不提供自定义模式
 *   地址10：WeGame 服务端直接标记组队信息，支持自定义模式
 */

import { areaMap, platform2areaId } from "@/utils/area";
import { md5 } from "@/utils/md5";

const WEGAME_API_BASE = "https://www.wegame.com.cn";
const WEGAME_LOL_BATTLE_API = "/api/v1/wegame.pallas.game.LolBattle";

// H5 环境下浏览器不允许手动设置 Cookie 请求头，需要走代理。
// 开发环境：vite proxy /wegame-api → https://www.wegame.com.cn
// 生产环境：netlify edge function /wegame-api/*
// APP / 小程序：直连，header 里带 Cookie 即可
let WEGAME_PROXY_BASE = "";
// #ifdef H5
WEGAME_PROXY_BASE = "/wegame-api";
// #endif

// lzyumi 地址1-3 的服务端代理（可查隐藏战绩）
const LZYUMI_BASES = [
  "https://lol.lzyumi.top",   // 地址1
  "https://6.lzelo.top",      // 地址2
  "https://a.2025lol.top",    // 地址3
];
const LZYUMI_API_PATH = "/lzyumi/lol/info";

// 项目内部 areaId → lzyumi areaId 映射
// WeGame 搜索返回的 area 和 lzyumi 的 areaId 是同一套
const LZYUMI_AREA_NAMES = {
  1: "艾欧尼亚", 2: "祖安", 3: "黑色玫瑰", 4: "男爵领域", 5: "峡谷之巅",
  6: "教育网专区", 7: "巨神峰", 8: "雷瑟守备", 9: "裁决之地",
  10: "黑色玫瑰2", 11: "暗影岛", 12: "钢铁烈阳", 13: "水晶之痕",
  14: "德玛西亚", 15: "班德尔城", 16: "弗雷尔卓德", 17: "皮尔特沃夫",
  18: "比尔吉沃特", 19: "扭曲丛林", 20: "恕瑞玛", 21: "巨龙之巢",
  22: "均衡教派", 23: "影流", 24: "守望之海", 25: "征服之海",
  26: "卡拉曼达", 27: "皮城警备", 28: "无畏先锋", 29: "战争学院", 30: "雷鸣海峡",
  61: "联盟一区", 62: "联盟二区", 63: "联盟三区",
};

// WeGame 大区 ID → 名称映射
// WeGame 的 area 编号与项目内部 areaMap 完全一致（area=1 艾欧尼亚, area=3 祖安, area=14 黑色玫瑰…）
// 直接复用 areaMap，避免维护两份映射导致不一致
const WEGAME_AREA_MAP = Object.fromEntries(
  Object.entries(areaMap).map(([id, info]) => [id, { name: info.name }])
);

// 大区名 → area 编号（反向映射，用于通过名称查找 area）
const AREA_NAME_TO_WEGAME = {};
Object.entries(areaMap).forEach(([id, info]) => {
  AREA_NAME_TO_WEGAME[info.name] = Number(id);
});

// ==================== lzyumi 签名 & fallback ====================

/**
 * 生成 lzyumi 时间签名（与 auth.js 的 getSign 逻辑一致）
 */
function getLzyumiSign() {
  const currentDate = new Date(Date.now() - 5000);
  let signMonth = currentDate.getMonth() + 1 + "";
  let signDay = currentDate.getDate() + "";
  let signHours = currentDate.getHours() + "";
  let signMinutes = currentDate.getMinutes() + "";
  let signSeconds = currentDate.getSeconds() + "";

  const m = (n) => (Number(n) < 10 ? "0" + n : n);
  const signInfoStr =
    "dd" + m(signMonth) + "o" + m(signDay) + "u" + m(signHours) +
    "d" + m(signMinutes) + "o" + m(signSeconds) + "dd";
  const lzyumiSign = md5(signInfoStr);

  const signStr =
    signMonth + signDay + signHours + signMinutes + signSeconds +
    signMonth.length * 3 + "" + signDay.length * 3 + "" +
    signHours.length * 3 + "" + signMinutes.length * 3 + "" +
    signSeconds.length * 3;

  return { lzyumiSign, signStr };
}

/**
 * 通过 lzyumi 接口查询玩家战绩（支持隐藏战绩）
 *
 * lzyumi 服务端代理调用 WeGame 内部接口，拥有更高权限，
 * 即使玩家隐藏了战绩也能返回战斗列表（但开黑成语会被去掉）。
 *
 * @param {Object} params
 * @param {string} params.gameName - 游戏名（不含 #tagLine）
 * @param {string} params.tagLine - tagLine
 * @param {number} params.area - WeGame 大区 ID
 * @param {number} params.count - 获取战绩数量
 * @returns {Promise<Object|null>} lzyumi 原始返回数据，失败返回 null
 */
async function lzyumiFetchPlayer({ gameName, tagLine, area, count = 20 }) {
  const areaName = LZYUMI_AREA_NAMES[area] || "";
  if (!areaName) {
    console.log("lzyumi fallback: 未知大区", area);
    return null;
  }

  // lzyumi 用 *~*~* 替换 # 来精确搜索
  const nickname = tagLine
    ? `${gameName}*~*~*${tagLine}`
    : gameName;

  const sign = getLzyumiSign();
  const queryParams = {
    nickname,
    allCount: String(count),
    areaId: String(area),
    areaName,
    seleMe: "1",
    filter: "1",
    openId: "",
    lzyumiSign: sign.lzyumiSign,
    signStr: sign.signStr,
  };

  // 依次尝试 lzyumi 的三个地址
  for (const base of LZYUMI_BASES) {
    try {
      const url = `${base}${LZYUMI_API_PATH}`;
    const response = await uni.request({
        url,
        method: "GET",
        data: queryParams,
        timeout: 15000,
      });

      const body =
        typeof response.data === "string"
          ? JSON.parse(response.data)
          : response.data;

      if (body?.code === 1 && body?.battleInfo?.openId) {
        return body;
      }

      // code === 2 表示玩家不存在或大区不对
      if (body?.code === 2) {
        console.log("lzyumi 返回:", body?.data?.[0]?.titleTime || body?.message);
        // 不继续尝试其他地址，因为结果一样
        return null;
      }
    } catch (error) {
      console.log(`lzyumi ${base} 请求失败`, error);
    }
  }

  return null;
}

/**
 * 从 lzyumi 返回数据中提取开黑成语
 * lzyumi 的 title 格式：'海斗(双剑合璧)- 用时17分57秒 9.41(11-10-9)'
 * 隐藏战绩的 title 格式：'海斗-用时19分52秒'（没有括号）
 */
function extractSloganFromLzyumiTitle(title) {
  if (!title) return "";
  const match = title.match(/[（(]([^)）]+)[)）]/);
  return match ? match[1] : "";
}

/**
 * 将 lzyumi 战斗数据归一化为 match 结构
 */
function buildLzyumiMatch(battle, ctx) {
  if (!battle) return null;

  const title = battle.title || "";
  const slogan = extractSloganFromLzyumiTitle(title);
  const titleClean = title.replace(/<[^>]+>/g, " ").trim();

  // 从 title 中解析 KDA：'kda:3.09 (14-12-23)'
  const kdaMatch = title.match(/kda:[\d.]+\s*\((\d+)-(\d+)-(\d+)\)/) ||
    title.match(/\((\d+)-(\d+)-(\d+)\)/);
  const kills = kdaMatch ? Number(kdaMatch[1]) : 0;
  const deaths = kdaMatch ? Number(kdaMatch[2]) : 0;
  const assists = kdaMatch ? Number(kdaMatch[3]) : 0;

  // 从 titleTime 中解析时间
  const timeMatch = title.match(/用时(\d+)分(\d+)秒/);
  const gameDuration = timeMatch ? Number(timeMatch[1]) * 60 + Number(timeMatch[2]) : 0;

  return {
    gameId: String(battle.gameId || ""),
    gameCreation: 0,
    gameStartTimestamp: 0,
    gameDuration,
    queueId: 0,
    gameMode: "",
    gameType: battle.battleTypeStr || "",
    mapId: 0,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: battle.isWin === 1 || battle.isWin === "1" || battle.isWin === true,
    summaryOnly: true,
    participants: [{
      puuid: ctx.puuid,
      championId: Number(battle.championId) || 0,
      kills,
      deaths,
      assists,
      teamId: 0,
      win: battle.isWin === 1 || battle.isWin === "1" || battle.isWin === true,
    }],
    teams: [],
    // WeGame / lzyumi 特有字段
    wegameSlogan: slogan,
    wegameTeamMadeSize: 0, // lzyumi 不返回 teamMadeSize
    wegameMvp: "",
    wegameSvp: "",
    wegameSkinIndex: String(battle.skinIndex || "000"),
    wegameChampionId: Number(battle.championId) || 0,
    wegameSkinName: battle.skinIndexName || "",
    // 保留原始 title 供调试
    wegameTitle: titleClean,
    wegameTitleTime: battle.titleTime || "",
  };
}

/**
 * 从本地存储获取 WeGame Cookie
 */
function getWegameCookie() {
  return uni.getStorageSync("wegameCookie") || "";
}

/**
 * 从本地存储获取 WeGame 默认大区
 */
function getWegameDefaultArea() {
  const area = uni.getStorageSync("wegameDefaultArea");
  return area ? Number(area) : 1; // 默认艾欧尼亚
}

/**
 * 构建请求头
 * H5 环境下浏览器禁止手动设置 Cookie 头，改用自定义头 x-wegame-cookie，
 * 由代理层（vite proxy / netlify edge function）读取后注入为真正的 Cookie 头。
 * APP / 小程序环境直接在 header 中设置 Cookie。
 */
function buildHeaders(cookie, extra = {}) {
  const headers = {
    "Content-Type": "application/json",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Referer: "https://www.wegame.com.cn/helper/lol/",
    Origin: "https://www.wegame.com.cn",
    "trpc-caller": "wegame.pallas.web.LolBattle",
    ...extra,
  };
  if (cookie) {
    // #ifdef H5
    headers["x-wegame-cookie"] = cookie;
    // #endif
    // #ifndef H5
    headers["Cookie"] = cookie;
    // #endif
  }
  return headers;
}

/**
 * 统一请求封装
 *
 * H5：走 /wegame-api 代理（浏览器禁止手动设置 Cookie 头，由代理注入）
 * APP / 小程序：直连 https://www.wegame.com.cn，header 带 Cookie
 */
async function wegameRequest(url, data, options = {}) {
  const cookie = getWegameCookie();
  if (!cookie) {
    const error = new Error(
      "请先在设置页配置 WeGame Cookie（登录 wegame.com.cn 后从浏览器复制）"
    );
    error.code = "NO_COOKIE";
    throw error;
  }

  const method = options.method || "POST";

  // H5 走代理，APP/小程序 直连
  let fullUrl;
  // #ifdef H5
  fullUrl = url.startsWith("http")
    ? url.replace(WEGAME_API_BASE, WEGAME_PROXY_BASE)
    : `${WEGAME_PROXY_BASE}${url}`;
  // #endif
  // #ifndef H5
  fullUrl = url.startsWith("http") ? url : `${WEGAME_API_BASE}${url}`;
  // #endif

  const response = await uni.request({
    url: fullUrl,
    method,
    data,
    header: buildHeaders(cookie, options.headers),
    timeout: 30000,
  });

  const statusCode = response.statusCode || response[1]?.statusCode;
  const body =
    typeof response.data === "string"
      ? JSON.parse(response.data)
      : response.data;

  // WeGame API 即使业务出错（如隐藏战绩），HTTP 状态码仍返回 200，
  // 业务错误码在 body.result.error_code 中，必须在 return body 之前判断
  const errCode = body?.result?.error_code;

  // 8000102 = 未登录
  if (errCode === 8000102) {
    const error = new Error("WeGame Cookie 已过期，请重新获取");
    error.code = "COOKIE_EXPIRED";
    throw error;
  }

  // 8000004 / 8000021 = 隐藏战绩
  if (errCode === 8000004 || errCode === 8000021) {
    const error = new Error("该玩家已隐藏战绩");
    error.code = "PRIVATE";
    throw error;
  }

  if (statusCode >= 200 && statusCode < 300) {
    return body;
  }

  const errorMsg =
    body?.result?.error_message || body?.message || `请求失败 (${statusCode})`;
  const error = new Error(errorMsg);
  error.code = errCode;
  error.data = body;
  throw error;
}

/**
 * 搜索召唤师
 * WeGame API: SearchPlayer
 *
 * @param {string} nickname - 召唤师名称（不含 #tagLine）
 * @param {number} pageSize - 每页数量，默认 20
 * @returns {Promise<Array>} 玩家列表 [{ openid, area, level, icon_id, tag_num, tier, queue }]
 */
async function wegameSearchPlayer(nickname, pageSize = 20) {
  const requestData = {
    nickname,
    tag: 0,
    page_size: pageSize,
    from_src: "lol_helper",
  };

  const result = await wegameRequest(
    `${WEGAME_LOL_BATTLE_API}/SearchPlayer`,
    requestData
  );

  // WeGame 搜不到人时返回 error_code=8228001 + error_message="success" + players=[]
  // 这个 error_message 会被弹窗显示成 "success"，需要单独处理
  const players = result?.players || [];
  if (players.length === 0) {
    throw new Error(`未找到召唤师 "${nickname}"，请检查名称是否正确`);
  }

  if (result?.result?.error_code !== 0) {
    throw new Error(
      result?.result?.error_message || "搜索召唤师失败"
    );
  }

  return players;
}

/**
 * 获取召唤师详情
 * WeGame API: GetSummonerInfo
 *
 * @param {string} openid - 从 SearchPlayer 获取的加密 openid
 * @param {number} area - WeGame 大区 ID
 * @returns {Promise<Object>} 召唤师信息
 */
async function wegameGetSummonerInfo(openid, area) {
  const requestData = {
    area,
    from_src: "lol_helper",
    account_type: 2,
    id: openid,
  };

  const result = await wegameRequest(
    `${WEGAME_LOL_BATTLE_API}/GetSummonerInfo`,
    requestData
  );

  if (result?.result?.error_code !== 0) {
    throw new Error(
      result?.result?.error_message || "获取召唤师信息失败"
    );
  }

  return result?.summoner || null;
}

/**
 * 获取战绩列表
 * WeGame API: GetBattleList
 *
 * @param {Object} params
 * @param {string} params.id - 召唤师 openid（加密）
 * @param {number} params.area - WeGame 大区 ID
 * @param {number} params.offset - 分页偏移
 * @param {number} params.count - 每页数量
 * @param {string} params.filter - 过滤条件
 * @returns {Promise<Object>} { battles: [...], total }
 */
async function wegameGetBattleList({
  id,
  area,
  offset = 0,
  count = 20,
  filter = "",
}) {
  const requestData = {
    area,
    id,
    account_type: 2,
    count,
    filter,
    offset,
    from_src: "lol_helper",
  };

  const result = await wegameRequest(
    `${WEGAME_LOL_BATTLE_API}/GetBattleList`,
    requestData
  );

  if (result?.result?.error_code !== 0) {
    throw new Error(
      result?.result?.error_message || "获取战绩列表失败"
    );
  }

  return {
    battles: result?.battles || [],
    total: result?.total || 0,
  };
}

/**
 * 获取单场战斗详情
 * WeGame API: GetBattleDetail
 *
 * @param {string} id - 召唤师 openid
 * @param {number} area - WeGame 大区 ID
 * @param {string} gameId - 游戏 ID
 * @returns {Promise<Object>} 战斗详情（含所有玩家信息和开黑标识）
 */
async function wegameGetBattleDetail(id, area, gameId) {
  const requestData = {
    area,
    id,
    account_type: 2,
    game_id: String(gameId),
    from_src: "lol_helper",
  };

  const result = await wegameRequest(
    `${WEGAME_LOL_BATTLE_API}/GetBattleDetail`,
    requestData
  );

  if (result?.result?.error_code !== 0) {
    throw new Error(
      result?.result?.error_message || "获取战斗详情失败"
    );
  }

  return result?.battle_detail || null;
}

/**
 * 获取战绩总览
 * WeGame API: GetBattleOverview
 *
 * @param {string} id - 召唤师 openid
 * @param {number} area - WeGame 大区 ID
 * @returns {Promise<Object>} 总览数据
 */
async function wegameGetBattleOverview(id, area) {
  const requestData = {
    area,
    id,
    account_type: 2,
    gameids: [],
    source: "lcu",
    from_src: "lol_helper",
  };

  try {
    const result = await wegameRequest(
      `${WEGAME_LOL_BATTLE_API}/GetBattleOverview`,
      requestData
    );
    if (result?.result?.error_code === 0) {
      return result;
    }
  } catch (error) {
    console.log("WeGame GetBattleOverview 失败", error);
  }
  return null;
}

/**
 * 获取赛季统计
 * WeGame API: GetBattleReport
 *
 * @param {string} id - 召唤师 openid
 * @param {number} area - WeGame 大区 ID
 * @returns {Promise<Object>} 赛季统计数据
 */
async function wegameGetBattleReport(id, area) {
  const requestData = {
    area,
    id,
    account_type: 2,
    sids: [255], // 255 表示所有赛季
    from_src: "lol_helper",
  };

  try {
    const result = await wegameRequest(
      `${WEGAME_LOL_BATTLE_API}/GetBattleReport`,
      requestData
    );
    if (result?.result?.error_code === 0) {
      return result;
    }
  } catch (error) {
    console.log("WeGame GetBattleReport 失败", error);
  }
  return null;
}

/**
 * 获取近期统计
 * WeGame API: GetPlayerRecentStat
 */
async function wegameGetPlayerRecentStat({ id, area }) {
  const requestData = {
    area,
    id,
    account_type: 2,
    from_src: "lol_helper",
  };

  try {
    const result = await wegameRequest(
      `${WEGAME_LOL_BATTLE_API}/GetPlayerRecentStat`,
      requestData
    );
    if (result?.result?.error_code === 0) {
      return result;
    }
  } catch (error) {
    console.log("WeGame GetPlayerRecentStat 失败", error);
  }
  return null;
}

/**
 * 获取游戏生涯
 * WeGame API: GetGameCareer
 */
async function wegameGetGameCareer({ id, area }) {
  const requestData = {
    account_type: 2,
    id,
    area,
    offset: 0,
    filter: "",
    from_src: "lol_helper",
  };

  try {
    const result = await wegameRequest(
      `${WEGAME_LOL_BATTLE_API}/GetGameCareer`,
      requestData
    );
    if (result?.result?.error_code === 0) {
      return result;
    }
  } catch (error) {
    console.log("WeGame GetGameCareer 失败", error);
  }
  return null;
}

// ==================== 数据归一化 ====================

/**
 * 开黑人数 → 成语映射
 * WeGame 用 teamMadeSize 表示开黑人数，这里映射为地址1-3使用的成语
 */
const TEAM_SIZE_SLOGAN_MAP = {
  1: "独闯天涯",
  2: "双剑合璧",
  3: "桃园三杰",
  4: "四大天王",
  5: "五子登科",
};

/**
 * 将 WeGame 战斗详情中的玩家数据归一化为 Match-V5 风格的 participant
 *
 * WeGame 字段名是 camelCase（如 championId, championsKilled），
 * 而战绩列表中是 snake_case（如 champion_id, kills），
 * 所以需要同时处理两种命名风格。
 */
function normalizeWegameParticipant(player, options = {}) {
  const name = decodeURIComponent(player?.name || player?.tagName || player?.game_name || "");
  const tagMatch = name.match(/#(\d+)$/);
  const gameName = tagMatch ? name.slice(0, name.length - tagMatch[0].length) : name;
  const tagLine = tagMatch ? tagMatch[1] : "";

  return {
    puuid: String(player?.openid || player?.open_id || player?.puuId || ""),
    championId: Number(player?.championId || player?.champion_id || player?.originchampionId) || 0,
    spell1Id: Number(player?.summonSpell1Id || player?.summoner_spell1) || 0,
    spell2Id: Number(player?.summonSpell2Id || player?.summoner_spell2) || 0,
    item0: Number(player?.item0 || player?.new_item0) || 0,
    item1: Number(player?.item1 || player?.new_item1) || 0,
    item2: Number(player?.item2 || player?.new_item2) || 0,
    item3: Number(player?.item3 || player?.new_item3) || 0,
    item4: Number(player?.item4 || player?.new_item4) || 0,
    item5: Number(player?.item5 || player?.new_item5) || 0,
    item6: Number(player?.item6 || player?.new_item6) || 0,
    riotIdGameName: gameName,
    riotIdTagline: tagLine,
    summonerName: name,
    teamId: Number(player?.teamId || player?.team_id) || 0,
    win: player?.win === "Win" || player?.is_win === 1 || player?.win === true,
    kills: Number(player?.championsKilled || player?.kills) || 0,
    deaths: Number(player?.numDeaths || player?.deaths) || 0,
    assists: Number(player?.assists) || 0,
    champLevel: Number(player?.level) || 0,
    totalDamageDealtToChampions:
      Number(player?.totalDamageToChampions || player?.total_damage_to_champion) || 0,
    physicalDamageDealtToChampions:
      Number(player?.physicalDamageToChampions || player?.physical_damage_to_champion) || 0,
    magicDamageDealtToChampions:
      Number(player?.magicDamageToChampions || player?.magic_damage_to_champion) || 0,
    trueDamageDealtToChampions:
      Number(player?.trueDemageToChampions || player?.true_damage_to_champion) || 0,
    totalDamageTaken: Number(player?.totalDamageTaken || player?.total_damage_taken) || 0,
    physicalDamageTaken: Number(player?.physicalDamageTaken || player?.physical_damage_taken) || 0,
    magicDamageTaken: Number(player?.magicDamageTaken || player?.magic_damage_taken) || 0,
    trueDamageTaken: Number(player?.trueDamageTaken || player?.true_damage_taken) || 0,
    goldEarned: Number(player?.goldEarned || player?.gold_earned) || 0,
    totalMinionsKilled: Number(player?.allMinionsKilled || player?.total_minions_killed) || 0,
    visionScore: Number(player?.visionScore) || 0,
    pentaKills: Number(player?.pentaKills || player?.penta_kills) || 0,
    quadraKills: Number(player?.quadraKills || player?.quadra_kills) || 0,
    tripleKills: Number(player?.tripleKills || player?.triple_kills) || 0,
    doubleKills: Number(player?.doubleKills || player?.double_kills) || 0,
    largestMultiKill: Number(player?.largestMultiKill || player?.largest_multikill) || 0,
    largestKillingSpree: Number(player?.largestKillingSpree || player?.largest_killing_spree) || 0,
    profileIcon: Number(player?.icon_id || player?.profile_icon_id) || 0,
    areaId: options.requestAreaId,
    haitunAreaId: options.requestAreaId,
    // WeGame 特有：真实开黑标识
    teamMadeSize: Number(player?.teamMadeSize || player?.team_made_size) || 0,
    teamParticipantId: Number(player?.teamParticipantId || player?.team_participant_id) || 0,
    // battleHonour：GetBattleDetail 用驼峰（player.battleHonour），
    // GetBattleList 摘要手动构建，WeGame 原始字段为下划线（battle_honour），
    // 同时兼容两种命名
    isMvp: player?.battleHonour?.isMvp || player?.battle_honour?.isMvp || 0,
    isSvp: player?.battleHonour?.isSvp || player?.battle_honour?.isSvp || 0,
    isPentaKills: player?.battleHonour?.isPentaKills || player?.battle_honour?.isPentaKills || 0,
    isQuadraKills: player?.battleHonour?.isQuadraKills || player?.battle_honour?.isQuadraKills || 0,
    isTripleKills: player?.battleHonour?.isTripleKills || player?.battle_honour?.isTripleKills || 0,
    isDoubleKills: player?.battleHonour?.isDoubleKills || player?.battle_honour?.isDoubleKills || 0,
    isZeroDeath: player?.battleHonour?.isZeroDeath || player?.battle_honour?.isZeroDeath || 0,
    // 与地址1/8统一的 MVP/SVP 字符串字段（"mvp"/"svp"/""），
    // handlerso1Data 通过 pick(yours, ["wasMvp", "wasSvp"]) 提取，
    // HeroAvatar 也按此值渲染图标
    wasMvp: (player?.battleHonour?.isMvp || player?.battle_honour?.isMvp || player?.was_mvp) ? "mvp" : "",
    wasSvp: (player?.battleHonour?.isSvp || player?.battle_honour?.isSvp || player?.was_svp) ? "svp" : "",
    // 荣誉标记（布尔）：摘要模式无全队数据无法计算，详情模式由 buildWegameMatchFromDetail 补算
    damageMax: false,
    defenseMax: false,
    killsMax: false,
    assistsMax: false,
    healMax: false,
    godLike: false,
  };
}

/**
 * 将 WeGame 战绩列表中的 battle 摘要归一化为 match 结构（不含详细参与者）
 * 这是战绩列表中每场战斗的摘要信息
 */
function buildWegameMatchFromList(battle, ctx) {
  if (!battle) return null;

  // 从 battle 摘要中构建当前玩家的 participant
  // 传入 ctx 中的 gameName/tagLine，让 normalizeWegameParticipant 能解析出
  // riotIdGameName 和 riotIdTagline，否则 handlerso1Data 会用空字符串覆盖
  // recordData.name，导致 RecordCard 的 v-if="recordData.name" 不渲染头像和昵称
  const participantName = ctx.tagLine
    ? `${ctx.gameName}#${ctx.tagLine}`
    : ctx.gameName || "";
  const participant = normalizeWegameParticipant({
    openid: ctx.puuid,
    name: participantName,
    championId: battle.champion_id,
    teamId: battle.team_id,
    win: battle.win,
    kills: battle.kills,
    deaths: battle.deaths,
    assists: battle.assists,
    goldEarned: battle.gold_earned,
    level: battle.level,
    allMinionsKilled: 0, // 摘要中没有 CS
    teamMadeSize: battle.team_made_size,
    teamParticipantId: 0,
    doubleKills: battle.double_kills,
    tripleKills: battle.triple_kills,
    quadraKills: battle.quadra_kills,
    pentaKills: battle.penta_kills,
    // WeGame GetBattleList 摘要自带 was_mvp/was_svp（1/0），
    // 同时也携带 battle_honour 对象（含 isPentaKills/isQuadraKills 等）
    was_mvp: battle.was_mvp,
    was_svp: battle.was_svp,
    battleHonour: battle.battle_honour || {
      isMvp: battle.was_mvp,
      isSvp: battle.was_svp,
    },
  }, { requestAreaId: ctx.requestAreaId });

  // WeGame GetBattleList 摘要自带 most_* 标记（1/0），直接覆盖到 participant 上，
  // 这样列表页无需全队数据即可展示「最大伤害/承伤/人头/助攻」荣誉图标
  participant.damageMax = !!battle.most_damage_dealt_to_champions;
  participant.defenseMax = !!battle.most_total_damage_taken;
  participant.killsMax = !!battle.most_kills;
  participant.assistsMax = !!battle.most_assists;

  // 开黑成语
  const teamSize = Number(battle.team_made_size) || 0;
  const slogan = TEAM_SIZE_SLOGAN_MAP[teamSize] || "";

  return {
    gameId: String(battle.game_id || ""),
    gameCreation: Number(battle.game_start_time) || 0,
    gameStartTimestamp: Number(battle.game_start_time) || 0,
    gameDuration: Number(battle.game_time_played) || 0,
    queueId: Number(battle.game_queue_id) || 0,
    gameMode: battle.game_mode || "",
    gameType: battle.battle_type ? String(battle.battle_type) : "",
    mapId: Number(battle.map_id) || 0,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: battle.win === "Win",
    // 摘要模式：只有当前玩家信息，没有全部参与者
    summaryOnly: true,
    participants: [participant],
    teams: [],
    // WeGame 特有字段
    wegameSlogan: slogan,
    wegameTeamMadeSize: teamSize,
    wegameMvp: battle.was_mvp ? "mvp" : "",
    wegameSvp: battle.was_svp ? "svp" : "",
    wegameSkinIndex: String(battle.skin_index || "000"),
    wegameChampionId: Number(battle.champion_id) || 0,
    wegameGameScore: Number(battle.game_score) || 0,
    // 提前投降（3分钟重开），列表页用黄色背景区分
    wasEarlySurrender: !!battle.was_early_surrender,
  };
}

/**
 * 将 WeGame 战斗详情归一化为完整 match 结构（含所有参与者）
 */
function buildWegameMatchFromDetail(detail, ctx) {
  if (!detail) return null;

  const allParticipants = (detail.player_details || []).map(p =>
    normalizeWegameParticipant(p, { requestAreaId: ctx.requestAreaId })
  );

  // 按 teamId 排序
  allParticipants.sort((a, b) => a.teamId - b.teamId);

  // 计算荣誉标记（最大伤害/承伤/人头/助攻），与 handlerso1Data/haitunAdapter 逻辑一致
  if (allParticipants.length > 1) {
    let damageMaxIndex = 0, defenseMaxIndex = 0, killsMaxIndex = 0, assistsMaxIndex = 0;
    allParticipants.forEach((p, i) => {
      const dmg = p.totalDamageDealtToChampions || 0;
      const def = p.totalDamageTaken || 0;
      if (dmg > (allParticipants[damageMaxIndex].totalDamageDealtToChampions || 0)) damageMaxIndex = i;
      if (def > (allParticipants[defenseMaxIndex].totalDamageTaken || 0)) defenseMaxIndex = i;
      if (p.kills > allParticipants[killsMaxIndex].kills) killsMaxIndex = i;
      if (p.assists > allParticipants[assistsMaxIndex].assists) assistsMaxIndex = i;
    });
    allParticipants[damageMaxIndex].damageMax = true;
    allParticipants[defenseMaxIndex].defenseMax = true;
    allParticipants[killsMaxIndex].killsMax = true;
    allParticipants[assistsMaxIndex].assistsMax = true;
  }

  // 构建队伍统计
  const teamDetails = detail.team_details || [];
  const teamsNormalized = teamDetails.map(team => ({
    teamId: Number(team.teamId) || 0,
    win: team.win === "Win",
    totalKills: Number(team.totalKills) || 0,
    totalDeaths: Number(team.totalDeaths) || 0,
    totalAssists: Number(team.totalAssists) || 0,
    totalGoldEarned: Number(team.totalGoldEarned) || 0,
    totalTurretsKilled: Number(team.totalTurretsKilled) || 0,
    totalDragonKills: Number(team.totalDragonKills) || 0,
    totalBaronKills: Number(team.totalBaronKills) || 0,
    isSurrender: team.isSurrender || 0,
  }));

  // 找到当前玩家
  const myParticipant = allParticipants.find(p => p.puuid === ctx.puuid) || allParticipants[0];
  const teamSize = myParticipant?.teamMadeSize || 0;
  const slogan = TEAM_SIZE_SLOGAN_MAP[teamSize] || "";

  return {
    gameId: String(detail.game_id || ""),
    gameCreation: Number(detail.game_start_time) || 0,
    gameStartTimestamp: Number(detail.game_start_time) || 0,
    gameDuration: Number(detail.game_time_played) || 0,
    queueId: Number(detail.game_queue_id) || 0,
    gameMode: detail.game_mode || "",
    gameType: detail.game_type || "",
    mapId: Number(detail.map_id) || 0,
    platformId: ctx.serverId,
    areaId: ctx.areaId,
    haitunAreaId: ctx.requestAreaId,
    win: myParticipant?.win || false,
    summaryOnly: false,
    participants: allParticipants,
    teams: teamsNormalized,
    // WeGame 特有字段
    wegameSlogan: slogan,
    wegameTeamMadeSize: teamSize,
    wegameMvp: myParticipant?.isMvp ? "mvp" : "",
    wegameSvp: myParticipant?.isSvp ? "svp" : "",
    wegameChampionId: myParticipant?.championId || 0,
    wegameGameScore: 0,
    // 保留原始详情供后续使用
    wegameBattleDetail: detail,
  };
}

/**
 * 从战绩列表构建统计信息
 */
function buildWegameStatistics(matchHistory, puuid) {
  let wins = 0;
  let losses = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let totalGames = 0;
  let mvp = 0;
  let svp = 0;
  let pentaKills = 0;
  let damageMax = 0;
  let defenseMax = 0;
  let killsMax = 0;
  let assistsMax = 0;
  let healMax = 0;
  let godLike = 0;
  let tripleKills = 0;
  let quadraKills = 0;
  let netVictoryField = 0;

  // 开黑统计（从 wegameTeamMadeSize 提取，这是真实数据）
  let twoBlack = 0;
  let twoBlackWins = 0;
  let threeBlack = 0;
  let threeBlackWins = 0;
  let fourBlack = 0;
  let fourBlackWins = 0;
  let fiveBlack = 0;
  let fiveBlackWins = 0;
  let soloTotal = 0;
  let soloWins = 0;

  matchHistory.forEach(match => {
    const yours = match.participants?.find(p => p.puuid === puuid);
    if (!yours) return;

    // 跳过重开局和过短对局
    if (match.gameDuration < 180 && match.queueId === 0) return;

    totalGames += 1;
    if (yours.win) {
      wins += 1;
    } else {
      losses += 1;
    }

    kills += yours.kills || 0;
    deaths += yours.deaths || 0;
    assists += yours.assists || 0;

    if (yours.kills > killsMax) killsMax = yours.kills;
    if (yours.assists > assistsMax) assistsMax = yours.assists;
    if (yours.totalDamageDealtToChampions > damageMax)
      damageMax = yours.totalDamageDealtToChampions;
    if (yours.totalDamageTaken > defenseMax)
      defenseMax = yours.totalDamageTaken;
    if (yours.pentaKills) pentaKills += yours.pentaKills;

    // MVP/SVP
    if (match.wegameMvp === "mvp") mvp += 1;
    if (match.wegameSvp === "svp") svp += 1;

    // 开黑统计（基于 teamMadeSize，这是 WeGame 服务端标记的真实组队信息）
    const teamSize = match.wegameTeamMadeSize || 0;
    if (teamSize === 2) {
      twoBlack += 1;
      if (yours.win) twoBlackWins += 1;
    } else if (teamSize === 3) {
      threeBlack += 1;
      if (yours.win) threeBlackWins += 1;
    } else if (teamSize === 4) {
      fourBlack += 1;
      if (yours.win) fourBlackWins += 1;
    } else if (teamSize === 5) {
      fiveBlack += 1;
      if (yours.win) fiveBlackWins += 1;
    } else if (teamSize === 1 || teamSize === 0) {
      soloTotal += 1;
      if (yours.win) soloWins += 1;
    }
  });

  return {
    wins,
    losses,
    kills,
    deaths,
    assists,
    totalGames,
    mvp,
    svp,
    pentaKills,
    damageMax,
    defenseMax,
    killsMax,
    assistsMax,
    healMax,
    godLike,
    tripleKills,
    quadraKills,
    netVictoryField: wins * 2 - totalGames,
    // 开黑统计（真实数据，来自 WeGame 服务端的 teamMadeSize）
    blackoutInfo: {
      twoBlack,
      twoBlackWins,
      threeBlack,
      threeBlackWins,
      fourBlack,
      fourBlackWins,
      fiveBlack,
      fiveBlackWins,
      soloTotal,
      soloWins,
    },
  };
}

/**
 * 地址10 主入口：WeGame LOL 助手完整战绩查询
 *
 * 流程：
 *   1. SearchPlayer(nickname) → 获取 openid + area
 *   2. GetSummonerInfo(openid, area) → 获取召唤师详情
 *   3. GetBattleList(openid, area, offset, count) → 获取战绩列表
 *   4. 并行获取 GetBattleReport + GetBattleOverview + GetPlayerRecentStat
 *   5. 归一化为统一格式
 *
 * @param {Object} params
 * @param {string} params.gameName - 游戏名（不含 #tagLine）
 * @param {string} params.tagLine - tagLine
 * @param {number} params.areaId - 大区 ID（项目内部格式，用于匹配）
 * @param {number} params.count - 获取战绩数量
 * @param {number} params.queueId - 队列 ID 过滤
 * @returns {Promise<Object>} 统一格式的玩家数据
 */
export async function wegameFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  queueId = 0,
}) {
  // 1. 搜索召唤师
  // WeGame SearchPlayer 接口原生支持 "游戏名#tagLine" 格式（抓包验证），
  // 直接传完整 nickname 精确搜索；搜不到再用 gameName 模糊搜兜底
  let players = [];
  if (tagLine) {
    try {
      players = await wegameSearchPlayer(`${gameName}#${tagLine}`, 50);
    } catch (e) {
      // 精确搜失败，继续走模糊搜
    }
  }
  if (players.length === 0) {
    players = await wegameSearchPlayer(gameName, 50);
  }

  if (!players || players.length === 0) {
    throw new Error(`未找到召唤师 "${gameName}"，请检查名称是否正确`);
  }

  // 将用户选择的大区（项目 areaId）转为 WeGame area 编号
  // WeGame 的 area 编号与项目 areaMap 完全一致，直接使用
  let expectedWegameArea = undefined;
  if (areaId) {
    expectedWegameArea = Number(areaId);
  }

  // 2. 从搜索结果中找到匹配的玩家
  // WeGame 的 tag_num 和 Riot ID 的 tagLine 不是同一个体系，
  // 匹配优先级：tag_num 精确匹配 > 用户选择的大区匹配 > 等级最高
  let targetPlayer = null;

  // 2a. 尝试通过 tag_num 匹配
  if (tagLine) {
    const tagNum = Number(tagLine);
    targetPlayer = players.find(p => Number(p.tag_num) === tagNum);
  }

  // 2b. tag_num 匹配失败，用用户选择的大区来匹配
  if (!targetPlayer && expectedWegameArea !== undefined) {
    const areaMatches = players
      .filter(p => Number(p.area) === expectedWegameArea)
      .sort((a, b) => (b.level || 0) - (a.level || 0));
    if (areaMatches.length > 0) {
      targetPlayer = areaMatches[0];
    }
  }

  // 2c. 精确搜索结果中没有目标大区的玩家，补充模糊搜索扩大范围后重试大区匹配
  // （WeGame 精确搜 "名字#tag" 可能只返回部分大区的结果，模糊搜能覆盖更多大区）
  if (!targetPlayer && expectedWegameArea !== undefined && tagLine) {
    try {
      const fuzzyPlayers = await wegameSearchPlayer(gameName, 50);
      // 合并去重（按 openid）
      const seenIds = new Set(players.map(p => p.openid));
      fuzzyPlayers.forEach(p => {
        if (p.openid && !seenIds.has(p.openid)) {
          players.push(p);
          seenIds.add(p.openid);
        }
      });
      // 在合并后的结果中重新按大区匹配
      const areaMatches = players
        .filter(p => Number(p.area) === expectedWegameArea)
        .sort((a, b) => (b.level || 0) - (a.level || 0));
      if (areaMatches.length > 0) {
        targetPlayer = areaMatches[0];
      }
    } catch (e) {
      // 模糊搜失败，忽略
    }
  }

  // 2d. 仍然没匹配到，取搜索结果中等级最高的
  if (!targetPlayer) {
    targetPlayer = players.sort((a, b) => (b.level || 0) - (a.level || 0))[0];
  }

  const openId = targetPlayer.openid;
  const playerArea = targetPlayer.area;

  if (!openId) {
    throw new Error("搜索结果异常：无法获取 openid");
  }

  // 3. 获取召唤师详情（可能抛出 PRIVATE 错误 = 隐藏战绩）
  let summoner = null;

  try {
    summoner = await wegameGetSummonerInfo(openId, playerArea);
  } catch (error) {
    if (error.code === "PRIVATE") {
      // 隐藏战绩：WeGame LOL 助手网页端无法查询，直接提示用户
      throw new Error("该玩家已隐藏战绩");
    } else {
      throw error;
    }
  }

  const ctx = {
    puuid: openId,
    serverId: String(playerArea),
    areaId: String(playerArea),
    requestAreaId: String(playerArea),
    gameName,
    tagLine,
  };

  // ============ 正常流程：WeGame API 查询 ============
  // 4. 并行获取战绩列表 + 赛季统计 + 总览
  const [battleListResult, reportResult, overviewResult, recentStatResult, careerResult] = await Promise.all([
    wegameGetBattleList({
      id: openId,
      area: playerArea,
      offset: 0,
      count,
      filter: queueId > 0 ? `queue_id:${queueId}` : "",
    }),
    wegameGetBattleReport(openId, playerArea).catch(e => {
      console.log("WeGame report 失败", e);
      return null;
    }),
    wegameGetBattleOverview(openId, playerArea).catch(e => {
      console.log("WeGame overview 失败", e);
      return null;
    }),
    wegameGetPlayerRecentStat({ id: openId, area: playerArea }).catch(e => {
      console.log("WeGame recentStat 失败", e);
      return null;
    }),
    wegameGetGameCareer({ id: openId, area: playerArea }).catch(e => {
      console.log("WeGame career 失败", e);
      return null;
    }),
  ]);

  // 5. 构建战绩列表（从列表摘要，不含详细参与者）
  const battles = battleListResult?.battles || [];
  let matches = battles
    .map(battle => buildWegameMatchFromList(battle, ctx))
    .filter(Boolean);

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

  // 6. 构建玩家基础信息
  const areaInfo = WEGAME_AREA_MAP[playerArea] || {};
  const regionName = areaInfo.name || "";

  const base = {
    puuid: openId,
    profileIconId: String(summoner?.icon_id || targetPlayer.icon_id || ""),
    iconId: String(summoner?.icon_id || targetPlayer.icon_id || ""),
    level: Number(summoner?.level || targetPlayer.level) || 0,
    gameName: summoner?.name || gameName,
    tagLine: tagLine || "",
    regionName,
    privacy: "PUBLIC",
    lastGameDate: matchHistory[0]?.gameStartTimestamp || 0,
    // WeGame 特有字段
    experience: Number(summoner?.experience) || 0,
    praise: Number(summoner?.praise) || 0,
    discredit: Number(summoner?.discredit) || 0,
    // 段位信息从 season 中提取
    rankedQueues: extractRankedQueues(reportResult, summoner),
  };

  // 7. 构建统计信息
  const statistics = buildWegameStatistics(matchHistory, openId);

  // 8. 提取段位
  const ranks = extractRanks(reportResult, summoner);

  return {
    puuid: openId,
    lolId: openId,
    areaId: String(playerArea),
    haitunAreaId: String(playerArea),
    serverId: String(playerArea),
    base,
    matchHistory,
    hasMore: battles.length >= count,
    nextStartIdx: battles.length,
    historySource: "wegame",
    recentOnly: false,
    statistics,
    ranks,
    // WeGame 特有：保留原始数据
    wegameReport: reportResult,
    wegameOverview: overviewResult,
    wegameRecentStat: recentStatResult,
    wegameCareer: careerResult,
    // 保留 ctx 供分页使用
    wegameCtx: ctx,
  };
}

/**
 * WeGame sid → 赛季名称映射
 *
 * WeGame 的 season_list 中每个 sid 对应一个赛季的一个阶段（赛段/季前赛），
 * 从 sid=1（S3）到 sid=27（S16第三赛段），共 27 个阶段。
 * 每个 sid 同时包含单双排（total/wins/losses）和灵活排位（team_total/team_wins/team_losses）数据。
 *
 * 映射规则（与 lzyumi 的赛季列表结构对齐）：
 *   S16: 3 个赛段 → sid 25/26/27
 *   S15: 3 个赛段 → sid 22/23/24
 *   S14: 3 个赛段 → sid 19/20/21
 *   S13: 2 赛段 + 季前赛 → sid 16/17/18
 *   S12: 正赛 + 季前赛 → sid 14/15
 *   S11: 正赛 + 季前赛 → sid 12/13
 *   S10: 正赛 + 季前赛 → sid 10/11
 *   S9:  正赛 + 季前赛 → sid 8/9
 *   S8:  正赛 → sid 7
 *   S7:  正赛 + 季前赛 → sid 5/6
 *   S6:  季前赛 → sid 4
 *   S5:  排位赛 → sid 3
 *   S4:  排位赛 → sid 2
 *   S3:  排位赛 → sid 1
 */
const SID_TO_SEASON_NAME = {
  27: "S16第三赛段",
  26: "S16第二赛段",
  25: "S16第一赛段",
  24: "S15第三赛段",
  23: "S15第二赛段",
  22: "S15第一赛段",
  21: "S14第三赛段",
  20: "S14第二赛段",
  19: "S14第一赛段",
  18: "S13第二赛段",
  17: "S13第一赛段",
  16: "S13季前赛",
  15: "S12",
  14: "S12季前赛",
  13: "S11",
  12: "S11季前赛",
  11: "S10",
  10: "S10季前赛",
  9:  "S9",
  8:  "S9季前赛",
  7:  "S8",
  6:  "S7",
  5:  "S7季前赛",
  4:  "S6",
  3:  "S5",
  2:  "S4",
  1:  "S3",
};

/**
 * 从 GetBattleReport 结果提取赛季排位队列
 *
 * 将 season_list 中每个有数据（有场次或有段位）的赛季阶段转换为排位条目，
 * 生成类似 lzyumi mapOneInfoList 的赛季排位列表（如 "S16第三赛段单双排"、"S16第三赛段灵活排位"）。
 *
 * @param {Object} reportResult - GetBattleReport 返回数据
 * @param {Object} summoner - 召唤师信息（未使用，保留兼容）
 * @returns {Array} 排位队列数组，每条含 label/tier/wins/losses/total/rate/winPoint
 */
function extractRankedQueues(reportResult, summoner) {
  if (!reportResult) return [];

  const ranks = [];
  const seasonList = reportResult?.season_list || [];

  // season_list 按 sid 从大到小排列（最新赛季在前），
  // 遍历所有赛季，将每个有数据（有场次或有段位）的赛季阶段转为排位条目
  seasonList.forEach(season => {
    const sid = season.sid;
    const seasonName = SID_TO_SEASON_NAME[sid];
    if (!seasonName) return; // 未知 sid 跳过

    // 单排/双排：有场次或有段位（tier 非 0/255）才生成条目
    const hasSoloData = season.total > 0 ||
      (season.tier !== undefined && season.tier !== 0 && season.tier !== 255);
    if (hasSoloData) {
      const total = season.total || 0;
      const wins = season.wins || 0;
      const losses = season.losses || 0;
      const soloTier = tierNumToName(season.tier);
      ranks.push({
        queueType: `SEASON_SOLO_${sid}`,
        label: `${seasonName}单双排`,
        tier: soloTier,
        rank: "-",
        wins,
        losses,
        total,
        rate: total > 0
          ? ((wins / total) * 100).toFixed(1)
          : "0",
        winPoint: season.win_point || 0,
        // RecordCard 的 kind="rank" 模板读取 leaguePoints 显示胜点
        leaguePoints: season.win_point || 0,
        // 无段位时不显示胜点
        isUnranked: soloTier === "无段位",
      });
    }

    // 灵活组排：有场次或有段位（team_tier 非 0/255）才生成条目
    const hasFlexData = season.team_total > 0 ||
      (season.team_tier !== undefined && season.team_tier !== 0 && season.team_tier !== 255);
    if (hasFlexData) {
      const teamTotal = season.team_total || 0;
      const teamWins = season.team_wins || 0;
      const teamLosses = season.team_losses || 0;
      const flexTier = tierNumToName(season.team_tier);
      ranks.push({
        queueType: `SEASON_FLEX_${sid}`,
        label: `${seasonName}灵活排位`,
        tier: flexTier,
        rank: "-",
        wins: teamWins,
        losses: teamLosses,
        total: teamTotal,
        rate: teamTotal > 0
          ? ((teamWins / teamTotal) * 100).toFixed(1)
          : "0",
        winPoint: season.team_win_point || 0,
        // RecordCard 的 kind="rank" 模板读取 leaguePoints 显示胜点
        leaguePoints: season.team_win_point || 0,
        // 无段位时不显示胜点
        isUnranked: flexTier === "无段位",
      });
    }
  });

  return ranks;
}

/**
 * WeGame 段位数字 → 名称
 * 255 = 无段位, 0-9 从黑铁到王者
 */
function tierNumToName(tierNum) {
  const map = {
    0: "无段位",
    1: "黑铁",
    2: "青铜",
    3: "白银",
    4: "黄金",
    5: "铂金",
    6: "翡翠",
    7: "钻石",
    8: "大师",
    9: "宗师",
    10: "王者",
    255: "无段位",
  };
  return map[tierNum] || "无段位";
}

/**
 * 提取段位列表（过滤掉 0 场 0 胜的赛季，只保留有实际数据的排位记录）
 */
function extractRanks(reportResult, summoner) {
  const rankedQueues = extractRankedQueues(reportResult, summoner);
  return rankedQueues.filter(
    q => q && (Number(q.wins) > 0 || Number(q.losses) > 0)
  );
}

/**
 * 战绩分页（滚动加载更多）
 */
export async function wegameHistoryPage({
  id,
  area,
  start = 0,
  ctx,
}) {
  const result = await wegameGetBattleList({
    id,
    area,
    offset: start,
    count: 20,
  });

  const battles = result?.battles || [];
  const matches = battles
    .map(battle => buildWegameMatchFromList(battle, ctx))
    .filter(Boolean);

  return {
    matches,
    hasMore: battles.length >= 20,
    rawCount: battles.length,
    nextStartIdx: start + battles.length,
  };
}

/**
 * 获取单场战斗详情（含所有玩家和开黑信息）
 * 用于战绩详情页展示完整的对局信息
 *
 * @param {string} id - 召唤师 openid
 * @param {number} area - WeGame 大区 ID
 * @param {string} gameId - 游戏 ID
 * @param {Object} ctx - 上下文（含 puuid 等）
 * @returns {Promise<Object>} 归一化后的 match 结构
 */
export async function wegameGetMatchDetail({
  id,
  area,
  gameId,
  ctx,
}) {
  const detail = await wegameGetBattleDetail(id, area, gameId);
  if (!detail) return null;

  return buildWegameMatchFromDetail(detail, ctx || {
    puuid: id,
    serverId: String(area),
    areaId: String(area),
    requestAreaId: String(area),
  });
}

/**
 * 验证 WeGame Cookie 是否有效
 * 通过调用 SearchPlayer 接口来验证（需要登录态）
 */
export async function verifyWegameCookie() {
  const cookie = getWegameCookie();
  if (!cookie) {
    return { valid: false, message: "未配置 Cookie" };
  }

  try {
    // 用 SearchPlayer 验证 Cookie 有效性（轻量级，搜一个常见名字）
    const result = await wegameRequest(
      `${WEGAME_LOL_BATTLE_API}/SearchPlayer`,
      {
        nickname: "test",
        tag: 0,
        page_size: 1,
        from_src: "lol_helper",
      }
    );
    if (result?.result?.error_code === 0) {
      return { valid: true, message: "Cookie 有效" };
    }
    return { valid: false, message: "Cookie 无效或已过期" };
  } catch (error) {
    if (error.code === "COOKIE_EXPIRED" || error.code === "NO_COOKIE") {
      return { valid: false, message: error.message };
    }
    // 其他错误也可能是 Cookie 问题
    return { valid: false, message: error.message };
  }
}