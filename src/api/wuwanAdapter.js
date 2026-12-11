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

import { wuwanWebFetchTftPlayerFull } from "@/api/wuwanWeb";
import { levelConfig } from "@/utils/area";

export {
  wuwanWebFetchPlayerFull as wuwanFetchPlayerFull,
  wuwanWebMatchPage as wuwanMatchPage,
} from "@/api/wuwanWeb";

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

/**
 * 查询云顶战绩并转换成 yundingQuery / YundingRecordCard 使用的数据结构。
 */
export async function wuwanFetchYundingRecord({
  gameName,
  tagLine,
  areaId,
  count = 10,
} = {}) {
  const full = await wuwanWebFetchTftPlayerFull({
    gameName,
    tagLine,
    areaId,
    count,
  });
  const matches = Array.isArray(full.matches) ? full.matches : [];
  if (!matches.length) throw new Error("未查询到云顶战绩");

  const summoner = full.profile?.summoner || full.profile || {};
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

  return {
    __wuwanTft: true,
    puuid: full.puuid,
    areaId,
    name: gameName,
    tagLine,
    nameInfoNew,
    iconId: summoner.profileIconId ?? summoner.iconId ?? "",
    level: summoner.level ?? summoner.summonerLevel ?? "",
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
