/**
 * TFT（云顶之弈）icon URL 生成工具
 *
 * Riot TFT Match-V5 数据中，棋子（unit）、羁绊（trait）、装备（item）
 * 只返回 ID（如 TFT16_Anivia / TFT16_Freljord / TFT_Item_Bloodthirster），
 * 不返回图片 URL。地址4（搜联盟）和地址5（峡谷查个分）的接口也是如此。
 *
 * 而 WuwanTftDetail 组件渲染图片依赖 icon 字段，空字符串会导致图片不显示。
 * 这里统一根据 ID 构建 CDN 图片 URL，供各地址适配器使用。
 *
 * CDN 来源（经过验证）：
 *   棋子：CommunityDragon — /game/assets/characters/{id_lower}/hud/{id_lower}_square.png
 *         ✓ TFT16_* / TFT17_* 可用
 *         ✗ DA_18_* 不在 CommunityDragon 上（回归赛季/国服特有），返回空串
 *   装备：Data Dragon — https://ddragon.leagueoflegends.com/cdn/{ver}/img/tft-item/{id}.png
 *         ✓ TFT_Item_* / TFT16_Item_* / TFT5_Item_* 等均可用
 *   羁绊：暂无公开 CDN（CommunityDragon / Data Dragon 均不提供 TFT trait 图标）
 *         返回空串，组件通过 v-if 降级为只显示文字名称
 */

const CDN_BASE = "https://raw.communitydragon.org/latest/game";

/** Data Dragon 固定版本（TFT 装备图标跨版本稳定，用 16.18.1 即可） */
const DDRAGON_VERSION = "16.18.1";
const DDRAGON_ITEM_BASE = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/tft-item`;

/**
 * 棋子 icon URL
 * @param {string} characterId - Riot TFT character_id，如 TFT16_Anivia
 * @returns {string} CommunityDragon CDN URL，无法识别的返回空串
 */
export function tftUnitIconUrl(characterId) {
  const id = String(characterId || "").trim();
  if (!id) return "";
  // DA_18_* / DA_*18 等回归赛季棋子不在 CommunityDragon 上
  if (/^DA[_]/i.test(id)) return "";
  const lower = id.toLowerCase();
  return `${CDN_BASE}/assets/characters/${lower}/hud/${lower}_square.png`;
}

/**
 * 羁绊 icon URL
 * 暂无公开 CDN 提供 TFT trait 图标，返回空串。
 * 组件通过 v-if="trait.icon" 降级为只显示文字名称。
 * @param {string} _traitId - Riot TFT trait name（未使用）
 * @returns {string} 空串
 */
export function tftTraitIconUrl(_traitId) {
  return "";
}

/**
 * 装备 icon URL
 * @param {string} itemId - Riot TFT item name，如 TFT_Item_Bloodthirster
 * @returns {string} Data Dragon CDN URL
 */
export function tftItemIconUrl(itemId) {
  const id = String(itemId || "").trim();
  if (!id) return "";
  return `${DDRAGON_ITEM_BASE}/${id}.png`;
}
