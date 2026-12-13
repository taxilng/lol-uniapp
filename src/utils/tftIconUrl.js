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
 *   棋子（常规赛季 TFT16_* / TFT17_*）：
 *     CommunityDragon — /game/assets/characters/{id_lower}/hud/{id_lower}_square.png
 *   棋子（棱彩音乐盛典 DA_18_* / DA_*18）：
 *     game.gtimg.cn — /images/lol/act/img/champion/{ChampionName}.png
 *     这些棋子本质是 LOL 原版英雄在 Set18 回归赛季中的复刻，
 *     CommunityDragon 不收录，但腾讯 game.gtimg.cn 的 champion 图标库完整覆盖。
 *   野怪（回归赛季的 Riftbeast 系列：红Buff / 石甲虫 / 暗影狼 / 远古巨龙等）：
 *     CommunityDragon — /game/assets/characters/tft18_{name}/{tft18_name}_square.png
 *     少数单位（红锐喙雀、各类 mini）的方形图在 hud/ 子目录里。
 *     这类单位不是可玩英雄，gtimg champion 库没有头像，只能用 CommunityDragon。
 *   装备：Data Dragon — https://ddragon.leagueoflegends.com/cdn/{ver}/img/tft-item/{id}.png
 *         ✓ 只覆盖「该版本在架」的装备，老赛季装备 / 纹章 / 部分神器会 403
 *         → 缺图的走 tftItemIconFallback.js（CommunityDragon 资源路径）
 *   装备（腾讯新赛季 S19 棱彩音乐盛典）：game.gtimg.cn
 *         — /images/lol/act/img/tft/equip/{apiName 全小写}.png
 *         ✓ DA_Bloodthirster / DA_Choreographer19_Emblem 这类新赛季装备、纹章、神器
 *         （大数据来源：/images/lol/act/img/tft/js/equip.js 的 englishName + imagePath）
 *   羁绊：暂无公开 CDN（CommunityDragon / Data Dragon 均不提供 TFT trait 图标）
 *         返回空串，组件通过 v-if 降级为只显示文字名称
 */

import { TFT19_UNITS } from "@/utils/tftSet19";
import TFT_ITEM_ICON_FALLBACK from "@/utils/tftItemIconFallback";

const CDN_BASE = "https://raw.communitydragon.org/latest/game";

/** Data Dragon 固定版本（TFT 装备图标跨版本稳定，用 16.18.1 即可） */
const DDRAGON_VERSION = "16.18.1";
const DDRAGON_ITEM_BASE = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/tft-item`;

/** 装备兜底表的小写索引：个别接口返回的 id 大小写不一致 */
const ITEM_FALLBACK_LOWER = Object.create(null);
Object.keys(TFT_ITEM_ICON_FALLBACK).forEach(key => {
  ITEM_FALLBACK_LOWER[key.toLowerCase()] = TFT_ITEM_ICON_FALLBACK[key];
});

/** 腾讯官方云顶装备图标 CDN（S19 棱彩音乐盛典等新赛季，ddragon / cdragon 都还没收录） */
const GT_EQUIP_BASE = "https://game.gtimg.cn/images/lol/act/img/tft/equip";

/** game.gtimg.cn LOL 英雄头像 CDN（用于 DA_18 回归赛季棋子） */
const GT_CHAMPION_BASE = "https://game.gtimg.cn/images/lol/act/img/champion";

/**
 * DA_18 棋子 ID → 英雄名（用于构建 gtimg CDN URL）
 * 从 DA_18_Sivir / DA_Draven18 等格式中提取英雄英文名。
 * 特殊棋子（野怪/非英雄）映射到 null，由 tftDaUnitName 提供中文名。
 *
 * 规则：
 *   DA_18_Sivir     → Sivir
 *   DA_Draven18     → Draven
 *   DA_18_GnarSmall → Gnar（小纳尔，用纳尔头像）
 *   DA_Brambleback18 → null（红蓝Buff野怪，无英雄头像）
 */
const DA_CHAMPION_MAP = {
  // 标准英雄 — 图片直接可用
  Ahri: "Ahri", Akali: "Akali", Alistar: "Alistar", Ashe: "Ashe",
  Azir: "Azir", Caitlyn: "Caitlyn", Camille: "Camille",
  Cassiopeia: "Cassiopeia", Diana: "Diana", Elise: "Elise",
  Ezreal: "Ezreal", Hecarim: "Hecarim", Ivern: "Ivern",
  Kayle: "Kayle", Kennen: "Kennen", Leona: "Leona",
  Lillia: "Lillia", Malphite: "Malphite", Maokai: "Maokai",
  MasterYi: "MasterYi", Morgana: "Morgana", Ornn: "Ornn",
  Rakan: "Rakan", Rammus: "Rammus", RekSai: "RekSai",
  Rengar: "Rengar", Sejuani: "Sejuani", Sett: "Sett",
  Shen: "Shen", Sivir: "Sivir", Soraka: "Soraka",
  Teemo: "Teemo", Tristana: "Tristana", Varus: "Varus",
  Veigar: "Veigar", Warwick: "Warwick", Xayah: "Xayah",
  Yorick: "Yorick", Zyra: "Zyra",
  Amumu: "Amumu", Draven: "Draven", Fiddlesticks: "Fiddlesticks",
  Karma: "Karma", KogMaw: "KogMaw", Lux: "Lux",
  Nidalee: "Nidalee", Taric: "Taric", Vi: "Vi",

  // 大小写修正（gtimg CDN 用全小写首字母后的正确形式）
  KhaZix: "Khazix", LeBlanc: "Leblanc",

  // 变体/皮肤 → 映射到基础英雄
  GnarSmall: "Gnar",           // 小纳尔
  Akali_AD: "Akali",            // AD 阿卡丽
  MasterYi_AD: "MasterYi",      // AD 剑圣
  KogMaw18_AD: "KogMaw",        // AD 大嘴
  Nidalee18_AP: "Nidalee",      // AP 豹女
  Gromp18_AP: null,             // 巨型魔沼蛙（野怪）
  Lux18_Base: "Lux",            // 基础拉克丝

  // 非英雄棋子（野怪/特殊单位）— gtimg 无 champion 头像，
  // 实际图片由上方 DA_MONSTER_MAP 走 CommunityDragon 提供
  ElderDragon: null,            // 远古巨龙
  Brambleback: null,            // 红Buff（荆棘背甲兽）
  Cinderling: null,             // 石甲虫
  CrimsonRaptor: null,          // 红锐喙雀
  Gromp: null,                  // 巨型魔沼蛙
  Krug: null,                   // 魔沼蛙
  Murkwolf: null,               // 暗影狼
  Scuttlecrab: null,            // 峡谷蟹
  Sentry: null,                 // 峡谷哨兵
  Sentinel: null,               // 石像鬼
  Kobuko: null,                 // 河道蟹
  Alune: "Aphelios",            // 月皎女神（非可玩英雄，用厄斐琉斯头像替代）
  Yunara: "Yunara",             // 新英雄，已在 gtimg 上
  Aphelios: "Aphelios",         // 厄斐琉斯
};

/**
 * DA_18 野怪/非英雄单位 → CommunityDragon tft18_* 角色目录
 *
 * 这些单位在 Set18 回归赛季中作为「瑞兽」野怪登场，不是可玩英雄，
 * 腾讯 gtimg 的 champion 图标库里没有它们，但 CommunityDragon 完整收录了
 * 每个角色的方形头像（{folder}_square.png）。
 *
 * hud: true 表示该单位的方形图放在角色的 hud/ 子目录（实测只有红锐喙雀如此）。
 */
const DA_MONSTER_MAP = {
  Sentry: { folder: "tft18_sentry" },            // 峡谷哨兵
  Cinderling: { folder: "tft18_cinderling" },    // 石甲虫
  Brambleback: { folder: "tft18_brambleback" },  // 红Buff
  Murkwolf: { folder: "tft18_murkwolf" },        // 暗影狼
  ElderDragon: { folder: "tft18_elderdragon" },  // 远古巨龙
  Sentinel: { folder: "tft18_sentinel" },        // 石像鬼
  Krug: { folder: "tft18_krug" },                // 石甲虫（大）
  Gromp: { folder: "tft18_gromp" },              // 魔沼蛙
  Gromp18_AP: { folder: "tft18_gromp" },         // 魔沼蛙（AP 变体）
  Scuttlecrab: { folder: "tft18_scuttlecrab" },  // 峡谷蟹
  CrimsonRaptor: { folder: "tft18_raptor", hud: true }, // 红锐喙雀
  Kobuko: { folder: "tft18_kobuko" },            // 河道蟹
};

/**
 * DA_18 棋子 ID → 中文名称
 * 用于在 name 字段为英文 ID 时提供中文名。
 */
const DA_UNIT_CN_NAME = {
  Ahri: "阿狸", Akali: "阿卡丽", Akali_AD: "阿卡丽",
  Alistar: "牛头酋长", Alune: "厄露涅", Aphelios: "厄斐琉斯",
  Ashe: "艾希", Azir: "沙皇", Caitlyn: "凯特琳",
  Camille: "卡蜜尔", Cassiopeia: "蛇女", Diana: "黛安娜",
  ElderDragon: "远古巨龙", Elise: "蜘蛛女皇",
  Ezreal: "伊泽瑞尔", GnarSmall: "纳尔",
  Hecarim: "人马", Ivern: "艾翁",
  Kayle: "天使", Kennen: "凯南", KhaZix: "螳螂",
  Kobuko: "河道蟹", LeBlanc: "妖姬", Leona: "蕾欧娜",
  Lillia: "莉莉娅", Malphite: "石头人", Maokai: "大树",
  MasterYi: "剑圣", MasterYi_AD: "剑圣",
  Morgana: "莫甘娜", Ornn: "奥恩",
  Rakan: "洛", Rammus: "拉莫斯", RekSai: "雷克塞",
  Rengar: "狮子狗", Sejuani: "猪妹",
  Sentry: "峡谷哨兵", Sentinel: "石像鬼",
  Sett: "瑟提", Shen: "慎", Sivir: "轮子妈",
  Soraka: "索拉卡", Teemo: "提莫",
  Tristana: "小炮", Varus: "韦鲁斯", Veigar: "维迦",
  Warwick: "狼人", Xayah: "霞",
  Yorick: "约里克", Yunara: "云娜拉", Zyra: "荆棘女皇",
  Amumu: "阿木木", Draven: "德莱文",
  Fiddlesticks: "稻草人", Karma: "天启者",
  KogMaw: "大嘴", KogMaw18_AD: "大嘴",
  Lux: "拉克丝", Lux18_Base: "拉克丝",
  Nidalee: "豹女", Nidalee18_AP: "豹女",
  Taric: "宝石骑士", Vi: "蔚",
  Brambleback: "红Buff", Cinderling: "石甲虫",
  CrimsonRaptor: "红锐喙雀", Gromp: "魔沼蛙", Gromp18_AP: "魔沼蛙",
  Krug: "暗影狼", Murkwolf: "暗影狼",
  Scuttlecrab: "峡谷蟹",
};

/**
 * 从 DA 格式棋子 ID 中提取英雄名 key
 * DA_18_Sivir → Sivir, DA_Draven18 → Draven, DA_18_GnarSmall → GnarSmall
 * @param {string} id
 * @returns {string|null}
 */
function parseDaChampionKey(id) {
  // 去掉 DA_ 前缀
  let rest = id.replace(/^DA_/i, "");
  // 去掉 18 前缀或后缀
  rest = rest.replace(/^18_/, "").replace(/18$/, "").replace(/^18_/, "");
  if (!rest) return null;
  // 特殊处理：AP/AD/Base 后缀需要保留（因为映射表里有对应 key）
  return rest;
}

/**
 * 棋子 icon URL
 * @param {string} characterId - Riot TFT character_id，如 TFT16_Anivia / DA_18_Sivir
 * @returns {string} CDN URL，无法识别的返回空串
 */
export function tftUnitIconUrl(characterId) {
  const id = String(characterId || "").trim();
  if (!id) return "";

  // S19（棱彩音乐盛典）棋子 — 腾讯官方 TFT 头像
  const set19Unit = TFT19_UNITS[id];
  if (set19Unit?.icon) return set19Unit.icon;

  // DA_18_* / DA_*18 — 棱彩音乐盛典回归赛季棋子
  if (/^DA[_]/i.test(id)) {
    const key = parseDaChampionKey(id);
    if (!key) return "";

    // 野怪走 CommunityDragon 的角色方形头像
    const monster = DA_MONSTER_MAP[key];
    if (monster) {
      const dir = monster.hud ? "hud/" : "";
      return `${CDN_BASE}/assets/characters/${monster.folder}/${dir}${monster.folder}_square.png`;
    }

    const championName = DA_CHAMPION_MAP[key];
    if (!championName) return ""; // null = 暂无头像
    return `${GT_CHAMPION_BASE}/${championName}.png`;
  }

  // 常规赛季棋子 — CommunityDragon
  const lower = id.toLowerCase();
  return `${CDN_BASE}/assets/characters/${lower}/hud/${lower}_square.png`;
}

/**
 * 棋子中文名称（仅 DA_18 回归赛季棋子需要，常规赛季由接口提供中文名）
 * @param {string} characterId - Riot TFT character_id
 * @returns {string} 中文名，无映射的返回空串
 */
export function tftUnitCnName(characterId) {
  const id = String(characterId || "").trim();
  if (!id) return "";
  if (!/^DA[_]/i.test(id)) return "";
  const key = parseDaChampionKey(id);
  if (!key) return "";
  return DA_UNIT_CN_NAME[key] || "";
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
 *
 * 三个来源，按顺序命中：
 *   1. 腾讯系新赛季装备（id 形如 DA_Bloodthirster / DA_Choreographer19_Emblem / DA_Artifact_XXX）
 *      → game.gtimg.cn 的 /tft/equip/{全小写}.png，ddragon、cdragon 都还没有这个赛季
 *   2. 兜底表（老赛季装备、各类纹章、神器，ddragon 只收录「当时在架」的装备，其余都会 403）
 *      → CommunityDragon 资源路径
 *   3. 其余走 Data Dragon
 *
 * 之前只有第 3 步，所以纹章这类装备在页面上就是一个个空白方块。
 *
 * @param {string} itemId - Riot TFT item name，如 TFT_Item_Bloodthirster / DA_Choreographer19_Emblem
 * @returns {string} 图标 URL
 */
export function tftItemIconUrl(itemId) {
  const id = String(itemId || "").trim();
  if (!id) return "";

  // DA_18_* 是上一个回归赛季（棱彩音乐盛典之前）的装备，走下面兜底表 / ddragon，
  // 只有「DA_ + 字母开头」才是新赛季这套命名。
  if (/^DA_/i.test(id) && !/^DA_\d+_/i.test(id)) {
    return `${GT_EQUIP_BASE}/${id.toLowerCase()}.png`;
  }

  const fallback =
    TFT_ITEM_ICON_FALLBACK[id] || ITEM_FALLBACK_LOWER[id.toLowerCase()];
  if (fallback) return `${CDN_BASE}/${fallback}`;
  return `${DDRAGON_ITEM_BASE}/${id}.png`;
}

/**
 * 补全 unit 的 icon 和 name（如果为空）
 * 用于吾玩接口返回的 DA_18 棋子数据，icon 和 name 字段为空的情况。
 * @param {{id?: string, icon?: string, name?: string}} unit
 * @returns {{icon: string, name: string}} 补全后的 icon 和 name
 */
export function tftFillUnitIconName(unit) {
  const id = String(unit?.id || unit?.key || "").trim();
  const icon = String(unit?.icon || "").trim();
  const name = String(unit?.name || "").trim();
  const result = { icon, name };

  if (!result.icon && id) {
    result.icon = tftUnitIconUrl(id);
  }
  // name 为空或者是原始 ID 格式（含下划线/大写英文）时，尝试用中文名替换
  if (id && /^DA[_]/i.test(id)) {
    const cn = tftUnitCnName(id) || TFT19_UNITS[id]?.name || "";
    if (cn) result.name = cn;
  }

  return result;
}
