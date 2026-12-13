/**
 * 云顶战绩 localStorage 持久化精简工具
 *
 * 只保留列表页 / 详情页实际渲染用到的字段，
 * 去掉原始 API 返回的大体积无用数据（如 battleInfo、mapOneInfoList、raw 等），
 * 节省 localStorage 空间。
 */

import { restoreLesoTftMatchCache } from "@/api/leso.js";
import { restoreCzjTftMatchCache } from "@/api/czj.js";
import { restoreWuwanTftMatchCache } from "@/api/wuwanAdapter.js";
import { restoreHaitunTftMatchCache } from "@/api/haitunAdapter.js";
import { restoreJccTftMatchCache } from "@/api/jcc.js";

/**
 * 精简列表页 recordData，只保留页面用到的字段
 * @param {object} raw - 完整的 recordData
 * @returns {object} 精简后的数据
 */
export function slimYundingList(raw) {
  if (!raw || typeof raw !== "object") return {};
  const isTft =
    raw.__lesoTft || raw.__czjTft || raw.__wuwanTft || raw.__haitunTft || raw.__jccTft;

  const result = {
    // 来源标识
    __lesoTft: raw.__lesoTft || false,
    __czjTft: raw.__czjTft || false,
    __wuwanTft: raw.__wuwanTft || false,
    __haitunTft: raw.__haitunTft || false,
    __jccTft: raw.__jccTft || false,
    // 头部信息
    iconId: raw.iconId ?? "",
    nameInfoNew: raw.nameInfoNew ?? "",
    name: raw.name ?? "",
    tagLine: raw.tagLine ?? "",
    level: raw.level ?? "",
    // 大区名（地址6 的 preview/profile 返回，云顶页头部展示）
    regionName: raw.regionName ?? "",
    messageDetail: raw.messageDetail ?? "",
    privacy: raw.privacy ?? "",
    areaName: raw.areaName ?? "",
    onlineText: raw.onlineText ?? "",
    gender: raw.gender ?? "",
    latestLocation: raw.latestLocation ?? "",
    ipUpdateTime: raw.ipUpdateTime ?? "",
    tftCareer: raw.tftCareer ?? null,
    // 更新战绩需要
    areaId: raw.areaId ?? "",
    openId: raw.openId ?? "",
    puuid: raw.puuid ?? "",
    serverId: raw.serverId ?? "",
    // 统计信息
    totalGames: raw.totalGames ?? 0,
    wins: raw.wins ?? 0,
    losses: raw.losses ?? 0,
    rate: raw.rate ?? "",
    startTime: raw.startTime ?? "",
    endTime: raw.endTime ?? "",
    // 列表数据（每项只有 6 个字段，体积小）
    data: Array.isArray(raw.data)
      ? raw.data.map(item => ({
          game_id: item.game_id ?? "",
          game_score: item.game_score ?? 0,
          ranking: item.ranking ?? 0,
          game_match_type: item.game_match_type ?? 0,
          end_time: item.end_time ?? 0,
          set_number: item.set_number ?? 0,
        }))
      : [],
  };

  // 当前对局（可能不存在，存在时保留少量字段）
  if (raw.curryMap?.gameId) {
    result.curryMap = {
      gameId: raw.curryMap.gameId,
      championId: raw.curryMap.championId ?? "",
      titleTime: raw.curryMap.titleTime ?? "",
      title: raw.curryMap.title ?? "",
    };
  }

  // TFT 来源不需要 battleInfo / mapOneInfoList 等大体积字段
  if (!isTft && raw.battleInfo) {
    result.battleInfo = {
      nameInfoNew: raw.battleInfo.nameInfoNew ?? "",
    };
  }

  return result;
}

/**
 * 精简详情页 detail 数据
 * TFT 场景：保留来源标识 + match（传给 WuwanTftDetail 的完整对局）
 * 普通场景：保留 game_id / profileIcon / riotIdGameName
 * @param {object} raw - 完整的 detail 数据
 * @returns {object} 精简后的数据
 */
export function slimYundingDetail(raw) {
  if (!raw || typeof raw !== "object") return {};

  // TFT 场景：{ __lesoTft: true, match: {...} }
  if (
    raw.__lesoTft ||
    raw.__czjTft ||
    raw.__wuwanTft ||
    raw.__haitunTft ||
    raw.__jccTft
  ) {
    const match = raw.match ?? null;
    // 精简 match：去掉 raw（原始 Riot 数据，体积大），保留所有渲染字段
    let slimMatch = match;
    if (match && typeof match === "object") {
      slimMatch = { ...match };
      delete slimMatch.raw;
    }
    return {
      __lesoTft: raw.__lesoTft || false,
      __czjTft: raw.__czjTft || false,
      __wuwanTft: raw.__wuwanTft || false,
      __haitunTft: raw.__haitunTft || false,
      __jccTft: raw.__jccTft || false,
      match: slimMatch,
    };
  }

  // 普通云顶详情：列表项本身就很小，直接保留
  return { ...raw };
}

/**
 * 精简单个 TFT match
 *
 * 适配器（leso/czj/wuwan/haitun）返回的 match 已经过格式化：
 *   { id, placement, level, goldLeft, totalDamageToPlayers, gameCreation,
 *     gameDuration, modeType, modeName, setNumber, elimination,
 *     participants: [{ puuid, name, tagLine, placement, level, goldLeft,
 *       damage, traits: [{ id, name, icon, units, style, active }],
 *       units: [{ id, name, icon, starLevel, items: [{ id, name, icon }] }],
 *       isMe }],
 *     me: { ... },
 *     raw: <原始 Riot 数据，体积巨大，详情页不用> }
 *
 * 这里只去掉 raw 字段（可能几十 KB），保留所有渲染字段。
 * @param {object} match - 适配器格式化后的 match 对象
 * @returns {object} 精简后的 match
 */
function slimTftMatch(match) {
  if (!match || typeof match !== "object") return null;
  // 浅拷贝后删除 raw（原始 Riot 数据，体积大且详情页不使用）
  const slimmed = { ...match };
  delete slimmed.raw;
  return slimmed;
}

/**
 * 把所有 TFT match 数据保存到 localStorage（精简后）
 * @param {Array} matches - match 数组
 */
export function saveAllTftMatches(matches) {
  if (!Array.isArray(matches)) return;
  const slim = matches.map(slimTftMatch).filter(Boolean);
  try {
    uni.setStorageSync("tftMatchCache", JSON.stringify(slim));
  } catch (e) {
    console.warn("[yundingCache] tftMatchCache 存储失败", e);
  }
}

/**
 * 从 localStorage 恢复所有 TFT match 到各适配器内存 Cache
 * @param {object} source - 来源标识 { __lesoTft, __czjTft, __wuwanTft, __haitunTft }
 */
export function restoreAllTftMatches(source) {
  if (!source) return;
  let matches = [];
  try {
    const raw = uni.getStorageSync("tftMatchCache");
    if (raw) matches = JSON.parse(raw);
  } catch (e) {
    console.warn("[yundingCache] tftMatchCache 读取失败", e);
    return;
  }
  if (!Array.isArray(matches) || matches.length === 0) return;

  if (source.__lesoTft) {
    restoreLesoTftMatchCache(matches);
  } else if (source.__jccTft) {
    restoreJccTftMatchCache(matches);
  } else if (source.__czjTft) {
    restoreCzjTftMatchCache(matches);
  } else if (source.__wuwanTft) {
    restoreWuwanTftMatchCache(matches);
  } else if (source.__haitunTft) {
    restoreHaitunTftMatchCache(matches);
  }
}
