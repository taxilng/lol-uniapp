/**
 * 地址1/2/3（lzyumi 系）云顶详情数据整理
 *
 * 地址1-3 的云顶详情由两个接口组合：
 *   - getYunDingDetailOneInfo：体量小、先返回，含排名/等级/金币/伤害/羁绊/棋子/装备名
 *   - getYunDingDetailInfo：体量大、后返回，补充小小英雄头像、羁绊图标、棋子/装备图标、存活回合等
 *
 * 这里统一转换成 WuwanTftDetail（地址4 云顶详情组件）使用的 match 结构：
 * 先用 OneInfo 渲染基础详情，再用 Info 增量补全，实现渐进式加载。
 */

import {
  tftUnitIconUrl,
  tftUnitCnName,
  tftTraitIconUrl,
  tftItemIconUrl,
} from "@/utils/tftIconUrl";
import { tftCharacterCnName, tftTraitCnName } from "@/utils/tftCnNames";
import { levelConfig } from "@/utils/area.js";

/** TFT16_Lulu / TFT_Item_IonicSpark → 可读名称（仅作兜底） */
function prettyName(value) {
  return String(value || "")
    .replace(/^TFT\d*_Item_/i, "")
    .replace(/^TFT_Item_/i, "")
    .replace(/^TFT\d*_/i, "")
    .replace(/^TFT_/i, "")
    .replace(/_/g, " ")
    .trim();
}

/** 昵称拆出名称与尾标：GiveMeSunny#76790 → { name: 'GiveMeSunny', tagLine: '76790' } */
function splitNickname(nickname) {
  const raw = String(nickname || "");
  const index = raw.lastIndexOf("#");
  if (index > 0 && /^\d+$/.test(raw.slice(index + 1))) {
    return { name: raw.slice(0, index), tagLine: raw.slice(index + 1) };
  }
  return { name: raw, tagLine: "" };
}

/** OneInfo：羁绊结构 → WuwanTftDetail trait 结构 */
function traitsFromOne(list) {
  return (Array.isArray(list) ? list : [])
    .map(trait => {
      const id = String(trait?.name || "");
      const style = Number(trait?.style ?? trait?.tier_current) || 0;
      return {
        id,
        name: tftTraitCnName(id) || prettyName(id),
        icon: tftTraitIconUrl(id),
        units: Number(trait?.num_units ?? trait?.numUnits) || 0,
        style,
        active: style > 0,
      };
    })
    .filter(trait => trait.active)
    .sort((a, b) => b.style - a.style || b.units - a.units);
}

/** OneInfo：棋子结构 → WuwanTftDetail unit 结构 */
function unitsFromOne(list) {
  return (Array.isArray(list) ? list : []).map(piece => {
    const id = String(
      piece?.character_id || piece?.characterId || piece?.name || ""
    );
    const itemNames = Array.isArray(piece?.itemNames) ? piece.itemNames : [];
    return {
      id,
      name: tftUnitCnName(id) || tftCharacterCnName(id) || prettyName(id),
      icon: tftUnitIconUrl(id),
      starLevel: Math.max(1, Number(piece?.star_num ?? piece?.starLevel) || 1),
      items: itemNames.map(itemName => ({
        id: String(itemName || ""),
        name: prettyName(itemName),
        icon: tftItemIconUrl(itemName),
      })),
    };
  });
}

/** Info：buff_list 羁绊结构 → WuwanTftDetail trait 结构（带图标） */
function traitsFromInfo(buffs, oneTraits = []) {
  return buffs
    .map(buff => {
      const element = String(buff?.element_name || "").toLowerCase();
      const cleanName = String(buff?.name || "").replace(/^\d+/, "");
      const matched =
        oneTraits.find(
          trait => String(trait?.id || "").toLowerCase() === element
        ) ||
        oneTraits.find(trait => cleanName && trait?.name === cleanName);
      const id = matched?.id || element;
      return {
        id,
        name:
          tftTraitCnName(id) ||
          cleanName ||
          matched?.name ||
          prettyName(id),
        icon: String(buff?.picture || "") || tftTraitIconUrl(id),
        units: Number(buff?.quantity) || matched?.units || 0,
        style: Number(buff?.real_color_id ?? buff?.color_id) || matched?.style || 1,
        active: true,
      };
    })
    .filter(trait => trait.name)
    .sort((a, b) => b.style - a.style || b.units - a.units);
}

/** Info：piece_list 棋子结构 → WuwanTftDetail unit 结构（带图标） */
function unitsFromInfo(list) {
  return (Array.isArray(list) ? list : []).map(piece => {
    const id = String(
      piece?.piece_en_name || piece?.tft_hero_id || piece?.piece_id || ""
    );
    const equips = Array.isArray(piece?.equips) ? piece.equips : [];
    return {
      id,
      name:
        String(piece?.hero_name || "") ||
        tftUnitCnName(id) ||
        tftCharacterCnName(id) ||
        prettyName(id),
      icon: String(piece?.picture || "") || tftUnitIconUrl(id),
      starLevel: Math.max(1, Number(piece?.star_num) || 1),
      items: equips
        .map(equip => ({
          id: String(equip?.equip_id ?? ""),
          name: String(equip?.equip_name || ""),
          icon: String(equip?.equip_img || ""),
        }))
        .filter(item => item.icon || item.name),
    };
  });
}

/** 标记“我”是哪位玩家：优先按昵称匹配，其次按本人排名匹配 */
function markMe(participants, nameInfoNew, ranking) {
  const target = String(nameInfoNew || "").trim().toLowerCase();
  let me = null;
  if (target) {
    me =
      participants.find(
        player => String(player.nickname || "").toLowerCase() === target
      ) || null;
  }
  if (!me && ranking) {
    me = participants.find(player => player.placement === Number(ranking)) || null;
  }
  if (!me) me = participants[0] || null;
  participants.forEach(player => {
    player.isMe = player === me;
  });
  return me;
}

function withMeSummary(match, me) {
  return {
    ...match,
    placement: Number(me?.placement) || 0,
    level: me?.level ?? 0,
    goldLeft: me?.goldLeft ?? 0,
    totalDamageToPlayers: me?.damage ?? 0,
    playersEliminated: me?.playersEliminated ?? 0,
    elimination: me?.elimination || { text: "" },
    me,
  };
}

/**
 * 第一步（OneInfo）：生成可立即渲染的云顶对局详情
 * @param {object} data - getYunDingDetailOneInfo 响应中的 data
 * @param {{ nameInfoNew?: string, ranking?: number|string }} context
 */
export function normalizeLzyumiTftDetail(data, context = {}) {
  if (!data || typeof data !== "object") return null;
  const members = Array.isArray(data.member_exploit_list)
    ? data.member_exploit_list
    : [];
  if (!members.length) return null;

  const participants = members.map(member => {
    const nickname = String(member?.nickname || "");
    const { name, tagLine } = splitNickname(nickname);
    const placement = Number(member?.ranking) || 0;
    return {
      puuid: String(member?.openid || nickname),
      name,
      tagLine,
      nickname,
      placement,
      level: Number(member?.level) || 0,
      goldLeft: Number(member?.gold_left) || 0,
      damage: Number(member?.total_damage_to_players) || 0,
      playersEliminated: Number(member?.players_eliminated) || 0,
      traits: traitsFromOne(member?.traits),
      units: unitsFromOne(member?.piece_list),
      elimination: { text: placement === 1 ? "最终获胜" : "" },
      areaId: member?.areaId,
      isMe: false,
    };
  });

  const me = markMe(participants, context.nameInfoNew, context.ranking);
  const duration = Number(data.duration) || 0;
  const endTime = Number(data.end_time) || 0;
  // OneInfo 的 end_time 是结束时间（秒），换算成开局时间（毫秒）
  const gameCreation = endTime ? Math.max(0, endTime - duration) * 1000 : 0;
  const matchType = Number(data.game_match_type) || 0;
  const modeName =
    levelConfig?.yunding_mod?.[matchType] ||
    String(data.set_name || "") ||
    "云顶之弈";

  return withMeSummary(
    {
      id: String(data.game_id ?? ""),
      gameCreation,
      gameDuration: duration,
      gameEndTimestamp: gameCreation + duration * 1000,
      modeType: matchType,
      modeName,
      setNumber: Number(data.tft_set_number) || 0,
      participants,
      __lzyumiTftPartial: true,
    },
    me
  );
}

/**
 * 第二步（Info）：把体量更大的详情数据增量合并到已有 match 上
 * @param {object} match - normalizeLzyumiTftDetail 生成的 match
 * @param {object} data - getYunDingDetailInfo 响应中的 data
 */
export function enrichLzyumiTftMatch(match, data) {
  if (!match || !data || typeof data !== "object") return match;
  const infoMembers = Array.isArray(data.member_exploit_list)
    ? data.member_exploit_list
    : [];
  if (!infoMembers.length) return match;

  const used = new Set();
  const findInfoMember = (participant, index) => {
    const nickname = String(participant.nickname || "").toLowerCase();
    let foundIndex = -1;
    if (nickname) {
      foundIndex = infoMembers.findIndex(
        (member, i) =>
          !used.has(i) &&
          String(member?.nickname || "").toLowerCase() === nickname
      );
    }
    if (foundIndex < 0 && participant.placement) {
      foundIndex = infoMembers.findIndex(
        (member, i) =>
          !used.has(i) && Number(member?.ranking) === Number(participant.placement)
      );
    }
    if (foundIndex < 0 && !used.has(index) && infoMembers[index]) {
      foundIndex = index;
    }
    if (foundIndex < 0) return null;
    used.add(foundIndex);
    return infoMembers[foundIndex];
  };

  const participants = (match.participants || []).map((participant, index) => {
    const info = findInfoMember(participant, index);
    if (!info) return participant;
    const stat = info.statistical_data || {};
    const placement = Number(participant.placement) || Number(info.ranking) || 0;
    const oneTraits = participant.traits || [];
    const buffs = Array.isArray(info.buff_list) ? info.buff_list : [];
    const traits = buffs.length ? traitsFromInfo(buffs, oneTraits) : oneTraits;
    const pieces = Array.isArray(info.piece_list) ? info.piece_list : [];
    const units = pieces.length ? unitsFromInfo(pieces) : participant.units || [];
    const survivalRound = String(stat.survival_round || "").trim();
    const eliminationText =
      placement === 1
        ? "最终获胜"
        : survivalRound
        ? `${survivalRound} 回合出局`
        : participant.elimination?.text || "";
    const headIcon = String(info.head_icon || "");
    return {
      ...participant,
      level:
        Number(info.game_level) ||
        Number(stat.level) ||
        participant.level,
      goldLeft: Number(stat.remaining_gold_coins ?? participant.goldLeft) || 0,
      damage: Number(stat.damage_to_players ?? participant.damage) || 0,
      playersEliminated:
        Number(stat.knockout_player_num ?? participant.playersEliminated) || 0,
      littleLegend: headIcon
        ? { icon: headIcon }
        : participant.littleLegend,
      traits,
      units,
      elimination: { text: eliminationText },
      areaId: info.area_id ?? participant.areaId,
    };
  });

  const me = participants.find(player => player.isMe) || participants[0];
  const duration = Number(data.duration) || match.gameDuration || 0;
  // Info 的 end_time 实际为开局时间（秒）
  const gameCreation =
    match.gameCreation || (Number(data.end_time) || 0) * 1000;
  const matchType = Number(data.game_match_type) || match.modeType || 0;
  const modeName =
    String(data.game_match_type_name || "").trim() ||
    levelConfig?.yunding_mod?.[matchType] ||
    match.modeName;
  const setNumber = match.setNumber || 0;

  return withMeSummary(
    {
      ...match,
      gameCreation,
      gameDuration: duration,
      gameEndTimestamp: gameCreation + duration * 1000,
      modeType: matchType,
      modeName,
      setNumber,
      dataVersion: data.set_name ? { name: String(data.set_name) } : undefined,
      participants,
      __lzyumiTftPartial: false,
    },
    me
  );
}
