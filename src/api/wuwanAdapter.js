/**
 * 吾玩战绩（地址6）跨平台统一入口
 *
 * H5 / APP / 小程序 一律走 cha.lolcha.cn 网页接口（hybrid-v2 协议 + 账号密码登录）：
 *   H5      → /wuwan-api 反向代理到 cha.lolcha.cn 网页接口
 *   APP     → 直连 cha.lolcha.cn 网页接口（请求头带官方 Origin/Referer）
 *   小程序  → 直连 cha.lolcha.cn 网页接口（需在微信后台把该域名加入 request 合法域名）
 *
 * 不再使用 mini.lolcha.cn 的 /api/wechat/mini-login 小程序接口。
 */

import {
  wuwanWebFetchPlayerFull,
  wuwanWebFetchTftPlayerFull,
  runWuwanPlayerTask,
} from "@/api/wuwanWeb";
import { levelConfig } from "@/utils/area";

export { wuwanWebMatchPage as wuwanMatchPage } from "@/api/wuwanWeb";
export { wuwanWebMatchPageWithMeta as wuwanMatchPageWithMeta } from "@/api/wuwanWeb";
export { wuwanWebPreviewLastOnline as wuwanPreviewLastOnline } from "@/api/wuwanWeb";

/**
 * 云顶列表接口已返回完整对局详情，按 game_id 缓存在内存里，
 * 详情页直接取用，不再请求详情接口。
 * 每次重新查询会清空，避免多份战绩长期占用内存。
 */
const tftMatchCache = new Map();

export function getWuwanTftMatch(gameId) {
  if (gameId === undefined || gameId === null) return null;
  return tftMatchCache.get(String(gameId)) || null;
}

/** 刷新恢复：把 localStorage 中的 match 数组写回内存 Cache */
export function restoreWuwanTftMatchCache(matches) {
  if (!Array.isArray(matches)) return;
  matches.forEach(m => {
    if (m && m.id) tftMatchCache.set(String(m.id), m);
  });
}

/** 云顶队列 → 页面 game_match_type（对齐 levelConfig.yunding_mod） */
const TFT_QUEUE_TYPE = {
  RANKED_TFT: 2,
  RANKED_TFT_TURBO: 3,
  RANKED_TFT_DOUBLE_UP: 5,
};

function tftModeType(match) {
  const queueId = Number(match?.queueId);
  if (queueId === 1100) return 2; // 云顶排位
  if (queueId === 1090) return 1; // 云顶匹配
  if (queueId === 1130 || queueId === 6111) return 3; // 狂暴
  if (queueId === 1160 || queueId === 1180) return 4; // 双人
  if (queueId === 1210) return 6; // 恭喜发财
  const name = String(match?.modeName || "");
  if (name.includes("排位")) return 2;
  if (name.includes("狂暴")) return 3;
  if (name.includes("双人")) return 5;
  if (name.includes("恭喜发财")) return 6;
  return 1;
}

function formatMatchTime(seconds) {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/** 全部排位队列中文名（与地址4 保持一致） */
const RANK_QUEUE_LABEL = {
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

/** 展示顺序：单双排 → 灵活组排 → 云顶排位 → 双人云顶 → 五人排位 → 其他 */
const RANK_QUEUE_ORDER = [
  "JADE_RANKED_SOLO_5x5",
  "RANKED_SOLO_5x5",
  "RANKED_FLEX_SR",
  "RANKED_FLEX_TT",
  "RANKED_TFT",
  "RANKED_TFT_TURBO",
  "RANKED_TFT_DOUBLE_UP",
  "RANKED_PREMADE_5x5",
  "RANKED_TEAM_5x5",
];

const RANK_TIER_CN = {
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
};

const RANK_APEX_TIERS = ["MASTER", "GRANDMASTER", "CHALLENGER"];

/**
 * 吾玩段位文案：tier 多为中文（如「超凡大师 I」「未定位」），
 * 优先用 tierRaw 转成与地址4 一致的中文段位，卡片按前两个字取图标/配色。
 */
function wuwanRankTierText(rank) {
  const raw = String(rank?.tierRaw || "").toUpperCase();
  const tierCn = RANK_TIER_CN[raw];
  if (tierCn) {
    if (RANK_APEX_TIERS.includes(raw)) return tierCn;
    const division = String(rank?.rank || "").trim();
    return division ? `${tierCn} ${division}` : tierCn;
  }
  const tier = String(rank?.tier || "").trim();
  if (!tier || tier === "未定位" || tier === "暂无") return "未定级";
  return tier;
}

/**
 * 各队列段位：单双排/灵活组排/云顶排位…
 * 没打过的队列（tier 为「未定位」、场次 0）同样保留，页面会展示成「未定级 0场」，
 * 避免玩家刚回归/新号时排位区块整块空白。
 */
function wuwanRankedQueueList(rankList) {
  const list = (Array.isArray(rankList) ? [...rankList] : [])
    .filter(rank => rank && rank.queueType)
    .sort((a, b) => {
      const orderA = RANK_QUEUE_ORDER.indexOf(a.queueType);
      const orderB = RANK_QUEUE_ORDER.indexOf(b.queueType);
      return (orderA < 0 ? 99 : orderA) - (orderB < 0 ? 99 : orderB);
    })
    .map(rank => {
      const wins = Number(rank.wins) || 0;
      const losses = Number(rank.losses) || 0;
      const tier = wuwanRankTierText(rank);
      const played = wins + losses;
      const highestTierRaw = String(rank.highestTierRaw || "").toUpperCase();
      const highestTier = highestTierRaw
        ? wuwanRankTierText({ tierRaw: highestTierRaw, rank: rank.highestRank })
        : String(rank.highestTier || "").trim();
      return {
        queueType: rank.queueType,
        label: RANK_QUEUE_LABEL[rank.queueType] || "排位",
        tier,
        // 未定级时页面不展示胜点
        isUnranked: tier === "未定级",
        leaguePoints: Number(rank.leaguePoints) || 0,
        wins,
        losses,
        played,
        // 场次（云顶卡片模板读 total）
        total: played,
        rate: played ? ((wins / played) * 100).toFixed(0) : "",
        // 定位赛进度（未定级但打过定位赛时展示，如 3/5）
        provisionalRemaining: Number(rank.provisionalGamesRemaining) || 0,
        provisionalThreshold: Number(rank.provisionalGameThreshold) || 0,
        winStreak: Number(rank.winStreak) || 0,
        nextPoints: Number(rank.leaguePointsToNextRank) || 0,
        cumulativeLp: Number(rank.cumulativeLp) || 0,
        highestTier:
          highestTier && highestTier !== "暂无" && highestTier !== "未定级"
            ? highestTier
            : "",
        highestRank: String(rank.highestRank || "").trim(),
        // 接口给的段位图标（未定位时是官方灰标），页面优先用它
        tierIcon: rank.tierIcon || "",
      };
    });
  // JADE_RANKED_SOLO_5x5 与 RANKED_SOLO_5x5 都叫「单双排」，同名只保留一条：
  // 优先有段位/场次更多的，其次优先带定位赛进度的，都为空时保留排序靠前的那条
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

/**
 * 峡谷查询：在吾玩原始返回上补一份「全部段位队列」（含未定位/0 场的队列），
 * 同时写进 base —— handlerso1Data 会把 baseInfo 展开到 recordData，
 * 卡片「排位」区块即可直接读 recordData.rankedQueues。
 */
export async function wuwanFetchPlayerFull(options = {}) {
  // 批量查询（lite）防封：按玩家串行 —— 一个玩家的 preview + matches 连续请求，
  // 该玩家完成后至少间隔 2 秒再放行下一个玩家，10 个玩家整体约 20 秒。
  // 单查走完整链路（profile/ranks/matches 并行），assets 异步获取不阻塞渲染。
  const full = options?.lite
    ? await runWuwanPlayerTask(() => wuwanWebFetchPlayerFull(options))
    : await wuwanWebFetchPlayerFull(options);
  const rankedQueues = wuwanRankedQueueList(full?.ranks);
  return {
    ...full,
    rankedQueues,
    base: { ...(full?.base || {}), rankedQueues },
  };
}

/**
 * 查询云顶战绩并转换成 yundingQuery / YundingRecordCard 使用的数据结构。
 * page 与其他来源保持一致用 1 基页码（缺省第 1 页），count 为每页条数，
 * 内部转换成吾玩的 0 基页码；接口按 pageSize 原样返回条数。
 */
export async function wuwanFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  count = 10,
  page = 1,
  // 翻页时传入已解析的 puuid + serverId，跳过 preview/profile/ranks，只调 matches
  puuid: knownPuuid,
  serverId: knownServerId,
} = {}) {
  const realPage = Math.max(1, Number(page) || 1);
  const full = await wuwanWebFetchTftPlayerFull({
    gameName,
    tagLine,
    areaId,
    count,
    page: realPage - 1,
    puuid: knownPuuid,
    serverId: knownServerId,
  });
  const matches = Array.isArray(full.matches) ? full.matches : [];
  if (!matches.length) throw new Error("未查询到云顶战绩");

  const summoner = full.profile?.summoner || full.profile || {};
  // 全队列段位来源：LoL ranks（含单双排/灵活组排）优先，失败时回退云顶 ranks
  const rankQueues = full.lolRanks?.length ? full.lolRanks : full.ranks || [];
  const rankByType = new Map();
  (full.ranks || []).forEach(rank => {
    const type = TFT_QUEUE_TYPE[rank.queueType];
    if (type) rankByType.set(type, rank);
  });

  const groups = new Map();
  tftMatchCache.clear();
  const data = matches.map(match => {
    tftMatchCache.set(String(match.id), match);
    const type = tftModeType(match);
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
    const createdMs = Number(match.gameCreation) || 0;
    const durationMs = (Number(match.gameDuration) || 0) * 1000;
    return {
      game_id: match.id,
      ranking: placement,
      // 评级只到 7（D），第 8 名按最低评级展示
      game_score: Math.min(placement || 7, 7),
      game_match_type: type,
      end_time: Math.floor((createdMs + durationMs) / 1000),
      set_number: match.setNumber,
    };
  });

  const mapOneInfoList = [...groups.values()].map(group => {
    const rank = rankByType.get(group.type);
    const tier = rank?.tier || "";
    return {
      type: levelConfig?.yunding_mod?.[group.type] || "云顶对弈",
      tier,
      winPoint:
        tier && tier !== "未定位" ? Number(rank?.leaguePoints) || 0 : undefined,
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
  const highestRank = (full.ranks || []).find(
    rank => rank.highestTier && rank.highestTier !== "暂无"
  );
  const nameInfoNew = `${gameName}#${tagLine}`;

  // 近十场排名走势（按时间正序：旧 → 新），用于首页云顶 Tab 走势图
  const recentTrend = matches
    .slice(0, 10)
    .map(match => ({
      placement: Number(match.placement) || 0,
      modeType: tftModeType(match),
    }))
    .filter(item => item.placement > 0)
    .reverse();
  const avgPlacement = recentTrend.length
    ? (
        recentTrend.reduce((sum, item) => sum + item.placement, 0) /
        recentTrend.length
      ).toFixed(1)
    : "";

  // 按赛季（Set）分组统计，只能基于本次已拉取的对局场次
  const setGroups = new Map();
  matches.forEach(match => {
    const placement = Number(match.placement) || 0;
    if (!placement) return;
    const setNumber = Number(match.setNumber) || 0;
    const setName = String(match.dataVersion?.name || "").trim();
    const key = setNumber ? `Set${setNumber}` : setName || "未知赛季";
    let group = setGroups.get(key);
    if (!group) {
      group = {
        key,
        label: setName ? `${key} · ${setName}` : key,
        total: 0,
        top1: 0,
        top3: 0,
      };
      setGroups.set(key, group);
    }
    group.total += 1;
    if (placement === 1) group.top1 += 1;
    if (placement <= 3) group.top3 += 1;
  });
  const setStats = [...setGroups.values()]
    .sort((a, b) => b.total - a.total)
    .map(group => ({
      ...group,
      top1Rate: ((group.top1 / group.total) * 100).toFixed(1),
      top3Rate: ((group.top3 / group.total) * 100).toFixed(1),
    }));

  return {
    __wuwanTft: true,
    puuid: full.puuid,
    serverId: full.serverId || "",
    areaId,
    page: realPage,
    hasMore: full.hasMore !== false,
    name: gameName,
    tagLine,
    nameInfoNew,
    // 大区名（如「联盟三区」）：preview/profile 返回，云顶页头部展示用
    regionName: full.regionName || summoner.regionName || "",
    iconId: summoner.profileIconId ?? summoner.iconId ?? "",
    level: summoner.level ?? summoner.summonerLevel ?? "",
    privacy: summoner.privacy ?? null,
    rankedQueues: wuwanRankedQueueList(rankQueues),
    tftSummary: {
      recentTrend,
      avgPlacement,
      setStats,
    },
    message: "",
    totalGames,
    wins,
    losses,
    rate,
    mvp: 0,
    svp: 0,
    blackoutTimes: 0,
    startTime: formatMatchTime(data[data.length - 1].end_time),
    endTime: formatMatchTime(data[0].end_time),
    data,
    battleInfo: {
      nameInfoNew,
      mapOneInfoList,
      seasonInfoMap: {
        totalGames,
        totalRate: `${rate}%`,
        maxTier: highestRank?.highestTier || "",
        maxQueue: highestRank?.label || "",
      },
    },
  };
}
