/**
 * 搜联盟（lolso1.com）云顶战绩数据整理
 *
 * 官网网页端接口 /league/player/tft_match_analysis 返回 Riot TFT Match-V5 格式，
 * 每场对局已包含 8 名玩家的名次、等级、金币、伤害、羁绊、棋子和装备，
 * 详情页可直接渲染，不需要再请求详情接口。
 *
 * 这里统一整理成 WuwanTftDetail（地址5/6 共用）能渲染的结构。
 */

import { tftUnitIconUrl, tftUnitCnName, tftTraitIconUrl, tftItemIconUrl } from "@/utils/tftIconUrl";
import { tftCharacterCnName, tftTraitCnName } from "@/utils/tftCnNames";

/** 云顶队列 → 页面 game_match_type（对齐 levelConfig.yunding_mod） */
export const LESO_TFT_QUEUE_TYPE = {
  RANKED_TFT: 2,
  RANKED_TFT_TURBO: 3,
  RANKED_TFT_DOUBLE_UP: 5,
};

export const LESO_TFT_MODE_LABEL = {
  1: "匹配赛",
  2: "排位赛",
  3: "狂暴赛",
  4: "双人模式",
  5: "双人排位",
  6: "恭喜发财",
};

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

/** 队列模式：queueId 优先，其次看 tft_game_type */
export function lesoTftModeType(source = {}) {
  const queueId = Number(source?.queueId ?? source?.queue_id) || 0;
  if (queueId === 1100) return 2;
  if (queueId === 1090 || queueId === 6110) return 1;
  if (queueId === 1130 || queueId === 6111) return 3;
  if (queueId === 1160 || queueId === 1180) return 4;
  if (queueId === 1210) return 6;
  const gameType = String(source?.tft_game_type || "");
  if (/turbo/i.test(gameType)) return 3;
  if (/double/i.test(gameType)) return 5;
  return 1;
}

export function lesoTftModeName(queueId, modeType) {
  if (queueId === 1090) return "匹配模式";
  if (queueId === 1100) return "排位赛";
  if (queueId === 1130) return "狂暴模式";
  if (queueId === 1160) return "双人作战";
  if (queueId === 1210) return "恭喜发财";
  return LESO_TFT_MODE_LABEL[modeType] || "云顶之弈";
}

/** 段位英文 → 中文（如 DIAMOND + II → 钻石 II） */
export function lesoTftRankText(rank) {
  const tier = String(rank?.tier || "").toUpperCase();
  if (!tier || tier === "NONE") return "未定级";
  const tierCn = TFT_TIER_CN[tier] || rank.tier;
  if (TFT_APEX_TIERS.includes(tier)) return tierCn;
  const division = String(rank?.rank || "").trim();
  return division ? `${tierCn} ${division}` : tierCn;
}

/** TFT_Item_GiantsBelt → Giants Belt（没有中文资源时至少可读） */
export function lesoTftPrettyName(value) {
  return String(value || "")
    .replace(/^TFT_Item_/i, "")
    .replace(/^TFT[0-9a-z]*_/i, "")
    .replace(/^TFT_/i, "")
    .replace(/_/g, " ")
    .trim();
}

function normalizeUnit(raw) {
  const unit = raw && typeof raw === "object" ? raw : { character_id: raw };
  const id = String(unit.character_id || unit.characterId || unit.name || "");
  const items = Array.isArray(unit.itemNames) ? unit.itemNames : [];
  // DA_18 回归赛季棋子优先用中文名，常规赛季查静态中文名表
  const cnName = tftUnitCnName(id) || tftCharacterCnName(id);
  return {
    id,
    name: cnName || lesoTftPrettyName(unit.name || id),
    icon: tftUnitIconUrl(id),
    starLevel: Math.max(1, Number(unit.tier ?? unit.starLevel) || 1),
    items: items.map(item => {
      const itemId = typeof item === "object" ? item.name || item.id : item;
      return { id: itemId, name: lesoTftPrettyName(itemId), icon: tftItemIconUrl(itemId) };
    }),
  };
}

function normalizeTrait(raw) {
  const trait = raw && typeof raw === "object" ? raw : { name: raw };
  const id = String(trait.name || trait.id || "");
  const style = Number(trait.style ?? trait.tier_current) || 0;
  return {
    id,
    name: tftTraitCnName(id) || lesoTftPrettyName(trait.displayName || trait.name || id),
    icon: tftTraitIconUrl(id),
    units: Number(trait.num_units ?? trait.numUnits) || 0,
    style,
    active: style > 0,
  };
}

function normalizeParticipant(raw, puuid) {
  const source = raw && typeof raw === "object" ? raw : {};
  const playerPuuid = String(source.puuid || "");
  const traits = (Array.isArray(source.traits) ? source.traits : [])
    .map(normalizeTrait)
    .filter(trait => trait.active)
    .sort(
      (left, right) => right.style - left.style || right.units - left.units
    );
  return {
    puuid: playerPuuid,
    name: String(source.riotIdGameName || source.name || ""),
    tagLine: String(source.riotIdTagline || ""),
    placement: Number(source.placement) || 0,
    level: Number(source.level) || 0,
    goldLeft: Number(source.gold_left ?? source.goldLeft) || 0,
    damage: Number(
      source.total_damage_to_players ?? source.totalDamageToPlayers
    ) || 0,
    playersEliminated: Number(source.players_eliminated) || 0,
    lastRound: Number(source.last_round) || 0,
    traits,
    units: (Array.isArray(source.units) ? source.units : []).map(normalizeUnit),
    isMe: Boolean(playerPuuid && playerPuuid === puuid),
  };
}

/**
 * 单场云顶对局 → 详情页结构
 * 返回 { id, placement, level, ..., participants[], me }
 */
export function normalizeLesoTftMatch(raw, puuid) {
  const source = raw && typeof raw === "object" ? raw : {};
  const allParticipants = Array.isArray(source.participants)
    ? source.participants
    : [];
  if (!allParticipants.length) return null;

  const participants = allParticipants.map(item =>
    normalizeParticipant(item, puuid)
  );
  const me =
    participants.find(player => player.isMe) ||
    participants.find(player => player.puuid && player.puuid === puuid) ||
    participants[0];

  const queueId = Number(source.queueId ?? source.queue_id) || 0;
  const modeType = lesoTftModeType(source);
  const gameCreation = Number(source.gameCreation ?? source.game_datetime) || 0;
  const gameDuration = Number(source.game_length ?? source.gameDuration) || 0;
  const matchId = String(
    source.game_id ?? source.gameId ?? `${gameCreation}-${me.puuid || "tft"}`
  );

  return {
    id: matchId,
    puuid,
    placement: me.placement,
    level: me.level,
    goldLeft: me.goldLeft,
    totalDamageToPlayers: me.damage,
    playersEliminated: me.playersEliminated,
    gameCreation,
    gameDuration,
    gameEndTimestamp: gameCreation + gameDuration * 1000,
    queueId,
    modeType,
    modeName: lesoTftModeName(queueId, modeType),
    setNumber: Number(source.tft_set_number) || 0,
    elimination: {
      text:
        me.placement === 1
          ? "最终获胜"
          : me.lastRound
          ? `${me.lastRound} 回合出局`
          : "",
    },
    participants,
    me,
    raw: source,
  };
}
