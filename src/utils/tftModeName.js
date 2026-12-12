/**
 * 已知赛季名 → 对应联赛编号。
 * 用于识别吾玩接口「把历史对局套上当前赛季名」的情况：
 * 比如 S18 的对局被标成当前 S19 的「棱彩音乐盛典」。
 */
const SEASON_NAME_TO_SET = {
  "棱彩音乐盛典": 19,
  "英雄联盟传奇": 16,
};

/**
 * 修正吾玩接口对历史对局错用当前赛季名的 modeName。
 *
 * 接口返回形如「云顶之弈 (棱彩音乐盛典 匹配)」，但老对局实际属于更早赛季。
 * 对局自带两处可信信息：
 *   - dataVersion.name：对局真实赛季名（个别老对局也可能缺失/被污染）
 *   - setNumber：对局所属赛季编号
 *
 * 修正优先级：
 *   1. dataVersion.name 与 modeName 里的赛季名不同 → 用 dataVersion.name
 *   2. modeName 里的赛季名与 setNumber 矛盾 → 用 S{setNumber}
 *   3. 无法判断 → 原样返回
 *
 * 详情页也直接调用该函数，这样即使读到的是修复前缓存下来的对局对象，
 * 也能显示正确的赛季名。
 *
 * @param {object} match - 吾玩对局对象（需包含 modeName / dataVersion / setNumber）
 * @returns {string} 修正后的 modeName，无法修正时原样返回
 */
export function fixTftModeName(match) {
  const modeName = String(match?.modeName || "").trim();
  if (!modeName) return "";

  const matched = modeName.match(/^云顶之弈[\s\u3000]*[（(](.+)[）)]$/);
  if (!matched) return modeName;

  const parts = matched[1].split(/[\s\u3000]+/).filter(Boolean);
  if (parts.length < 2) return modeName;

  const modeLabel = parts[parts.length - 1];
  const seasonLabel = parts.slice(0, -1).join(" ");

  const dvName = String(match?.dataVersion?.name || "").trim();
  const setNumber = Number(match?.setNumber) || 0;

  // 1. dataVersion 与 modeName 不一致时，以对局自带的赛季名为准
  if (dvName && dvName !== seasonLabel) {
    return `云顶之弈 (${dvName} ${modeLabel})`;
  }

  // 2. dataVersion 也缺失/被污染时，用 setNumber 兜底识别
  const impliedSet = SEASON_NAME_TO_SET[seasonLabel];
  if (impliedSet && setNumber && impliedSet !== setNumber) {
    return `云顶之弈 (S${setNumber} ${modeLabel})`;
  }

  // 3. 判断不了，保持原样
  return modeName;
}
