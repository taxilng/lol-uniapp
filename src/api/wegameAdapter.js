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
// 注意：WeGame 的 area 体系和项目内部 areaId 体系不完全一致
// WeGame 搜索结果中会返回每个角色所在的大区 area
const WEGAME_AREA_MAP = {
  1: { name: "艾欧尼亚" },
  2: { name: "祖安" },
  3: { name: "黑色玫瑰" },
  4: { name: "男爵领域" },
  5: { name: "峡谷之巅" },
  6: { name: "教育网专区" },
  7: { name: "巨神峰" },
  8: { name: "雷瑟守备" },
  9: { name: "裁决之地" },
  10: { name: "黑色玫瑰2" },
  11: { name: "暗影岛" },
  12: { name: "钢铁烈阳" },
  13: { name: "水晶之痕" },
  14: { name: "德玛西亚" },
  15: { name: "班德尔城" },
  16: { name: "弗雷尔卓德" },
  17: { name: "皮尔特沃夫" },
  18: { name: "比尔吉沃特" },
  19: { name: "扭曲丛林" },
  20: { name: "恕瑞玛" },
  21: { name: "巨龙之巢" },
  22: { name: "均衡教派" },
  23: { name: "影流" },
  24: { name: "守望之海" },
  25: { name: "征服之海" },
  26: { name: "卡拉曼达" },
  27: { name: "皮城警备" },
  28: { name: "无畏先锋" },
  29: { name: "战争学院" },
  30: { name: "雷鸣海峡" },
  // 联盟一区/二区等（大区合并后的新编号）
  61: { name: "联盟一区" },
  62: { name: "联盟二区" },
  63: { name: "联盟三区" },
};

// 项目内部大区名 → WeGame area 映射（用于默认值）
const AREA_NAME_TO_WEGAME = {};
Object.entries(WEGAME_AREA_MAP).forEach(([wgArea, info]) => {
  AREA_NAME_TO_WEGAME[info.name] = Number(wgArea);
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
    headers["Cookie"] = cookie;
  }
  return headers;
}

/**
 * 统一请求封装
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
  const fullUrl = url.startsWith("http") ? url : `${WEGAME_API_BASE}${url}`;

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

  if (statusCode >= 200 && statusCode < 300) {
    return body;
  }

  // 8000102 = 未登录
  if (body?.result?.error_code === 8000102) {
    const error = new Error("WeGame Cookie 已过期，请重新获取");
    error.code = "COOKIE_EXPIRED";
    throw error;
  }

  // 8000004 = 隐藏战绩
  if (body?.result?.error_code === 8000004) {
    const error = new Error("该玩家战绩已隐藏");
    error.code = "PRIVATE";
    throw error;
  }

  // 8000021 = 用户配置限制（隐藏战绩）
  // WeGame LOL 助手网页端无法查隐藏战绩，但 lzyumi 可以
  if (body?.result?.error_code === 8000021) {
    const error = new Error("该玩家战绩已隐藏");
    error.code = "PRIVATE";
    throw error;
  }

  const errorMsg =
    body?.result?.error_message || body?.message || `请求失败 (${statusCode})`;
  const error = new Error(errorMsg);
  error.code = body?.result?.error_code;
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

  if (result?.result?.error_code !== 0) {
    throw new Error(
      result?.result?.error_message || "搜索召唤师失败"
    );
  }

  return result?.players || [];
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
    isMvp: player?.battleHonour?.isMvp || 0,
    isSvp: player?.battleHonour?.isSvp || 0,
    isPentaKills: player?.battleHonour?.isPentaKills || 0,
    isQuadraKills: player?.battleHonour?.isQuadraKills || 0,
    isTripleKills: player?.battleHonour?.isTripleKills || 0,
    isDoubleKills: player?.battleHonour?.isDoubleKills || 0,
    isZeroDeath: player?.battleHonour?.isZeroDeath || 0,
  };
}

/**
 * 将 WeGame 战绩列表中的 battle 摘要归一化为 match 结构（不含详细参与者）
 * 这是战绩列表中每场战斗的摘要信息
 */
function buildWegameMatchFromList(battle, ctx) {
  if (!battle) return null;

  // 从 battle 摘要中构建当前玩家的 participant
  const participant = normalizeWegameParticipant({
    openid: ctx.puuid,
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
    battleHonour: {
      isMvp: battle.was_mvp,
      isSvp: battle.was_svp,
    },
  }, { requestAreaId: ctx.requestAreaId });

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
  // 1. 搜索召唤师（WeGame 搜索不支持带 #tagLine，只用 gameName 搜索）
  const players = await wegameSearchPlayer(gameName, 50);

  if (!players || players.length === 0) {
    throw new Error(`未找到召唤师 "${gameName}"，请检查名称是否正确`);
  }

  // 2. 从搜索结果中找到匹配的玩家
  // WeGame 的 tag_num 和 Riot ID 的 tagLine 不是同一个体系
  // 但如果有 tagLine，优先匹配 tag_num；否则取等级最高的
  let targetPlayer = null;

  if (tagLine) {
    // 尝试通过 tag_num 匹配
    const tagNum = Number(tagLine);
    targetPlayer = players.find(p => Number(p.tag_num) === tagNum);
  }

  if (!targetPlayer) {
    // 没有匹配 tagLine，取搜索结果中等级最高的
    targetPlayer = players.sort((a, b) => (b.level || 0) - (a.level || 0))[0];
  }

  const openId = targetPlayer.openid;
  const playerArea = targetPlayer.area;

  if (!openId) {
    throw new Error("搜索结果异常：无法获取 openid");
  }

  // 3. 获取召唤师详情（可能抛出 PRIVATE 错误 = 隐藏战绩）
  let summoner = null;
  let isHidden = false;

  try {
    summoner = await wegameGetSummonerInfo(openId, playerArea);
  } catch (error) {
    if (error.code === "PRIVATE") {
      // 隐藏战绩：WeGame LOL 助手网页端无法查询
      // 标记后走 lzyumi fallback
      isHidden = true;
      console.log("WeGame 返回隐藏战绩，尝试 lzyumi fallback");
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

  // ============ 隐藏战绩 fallback：通过 lzyumi 查询 ============
  if (isHidden) {
    const lzyumiResult = await lzyumiFetchPlayer({
      gameName,
      tagLine,
      area: playerArea,
      count,
    });

    if (lzyumiResult) {
      // lzyumi 成功查到隐藏战绩
      const lzyumiBattles = lzyumiResult.data || [];
      const lzyumiBattleInfo = lzyumiResult.battleInfo || {};
      const lzyumiOpenId = lzyumiBattleInfo.openId || openId;

      // 用 lzyumi 的 openId 更新 ctx
      ctx.puuid = lzyumiOpenId;

      const matchHistory = lzyumiBattles
        .map(battle => buildLzyumiMatch(battle, ctx))
        .filter(Boolean);

      const areaInfo = WEGAME_AREA_MAP[playerArea] || {};
      const regionName = areaInfo.name || "";

      const base = {
        puuid: lzyumiOpenId,
        profileIconId: String(lzyumiBattleInfo.iconId || targetPlayer.icon_id || ""),
        iconId: String(lzyumiBattleInfo.iconId || targetPlayer.icon_id || ""),
        level: Number(lzyumiBattleInfo.level || targetPlayer.level) || 0,
        gameName: lzyumiBattleInfo.name || gameName,
        tagLine: tagLine || "",
        regionName,
        privacy: "PRIVATE",
        lastGameDate: 0,
      };

      const statistics = buildWegameStatistics(matchHistory, lzyumiOpenId);

      return {
        puuid: lzyumiOpenId,
        lolId: lzyumiOpenId,
        areaId: String(playerArea),
        haitunAreaId: String(playerArea),
        serverId: String(playerArea),
        base,
        matchHistory,
        hasMore: lzyumiBattles.length >= count,
        nextStartIdx: lzyumiBattles.length,
        historySource: "lzyumi",
        recentOnly: false,
        statistics,
        ranks: [],
        wegameCtx: ctx,
        wegameTitle: "隐藏战绩（通过 lzyumi 查询，开黑标识不可用）",
      };
    }

    // lzyumi 也查不到，抛出错误
    throw new Error("该玩家战绩已隐藏，lzyumi 也无法查询");
  }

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
 * 从 GetBattleReport 结果提取段位队列
 */
function extractRankedQueues(reportResult, summoner) {
  if (!reportResult) return [];

  const ranks = [];
  const seasonList = reportResult?.season_list || [];

  // 找到最新有数据的赛季
  const activeSeason = seasonList.find(s => s.total > 0 || s.team_total > 0);
  if (!activeSeason) return [];

  // 单排/双排
  if (activeSeason.total > 0) {
    ranks.push({
      queueType: "RANKED_SOLO_5x5",
      tier: tierNumToName(activeSeason.tier),
      rank: "-",
      wins: activeSeason.wins,
      losses: activeSeason.losses,
      total: activeSeason.total,
      rate: activeSeason.total > 0
        ? ((activeSeason.wins / activeSeason.total) * 100).toFixed(1)
        : "0",
      winPoint: activeSeason.win_point || 0,
    });
  }

  // 灵活组排
  if (activeSeason.team_total > 0) {
    ranks.push({
      queueType: "RANKED_FLEX_SR",
      tier: tierNumToName(activeSeason.team_tier),
      rank: "-",
      wins: activeSeason.team_wins,
      losses: activeSeason.team_losses,
      total: activeSeason.team_total,
      rate: activeSeason.team_total > 0
        ? ((activeSeason.team_wins / activeSeason.team_total) * 100).toFixed(1)
        : "0",
      winPoint: activeSeason.team_win_point || 0,
    });
  }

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
 * 提取段位列表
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