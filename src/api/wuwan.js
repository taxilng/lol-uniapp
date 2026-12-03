import { areaMap } from "@/utils/area.js";
import {
  BUILTIN_MINI_KEY,
  createMiniEnvelope,
  parseMiniEnvelope,
} from "@/utils/miniCrypto";

/**
 * 吾玩战绩微信小程序（mini.lolcha.cn）接口适配
 *
 * 与网页端 cha.lolcha.cn/open-api/v1 不是同一套接口：
 *   1. 先 wx.login 拿 code，POST /api/wechat/mini-login 换 token
 *   2. 查询接口 POST，带 X-Mini-Token，请求体用 AES-GCM 信封加密
 *   3. 召唤师查询：/api/summoner/preview -> /api/summoner/{puuid}/profile|ranks|matches|assets
 *
 * 这里把返回数据整理成项目里搜联盟/峡谷查个分相同的
 * { puuid, serverId, base, matchHistory, statistics, assets } 结构。
 *
 * 注意：地址6只在 MP-WEIXIN 端开放，其他端不会走到这里。
 */

const WUWAN_BASE = "https://mini.lolcha.cn";
const TOKEN_KEY = "wuwanMiniToken";
const SESSION_KEY_KEY = "wuwanMiniSessionKey";
const MINI_ENVELOPES = ["mini-aes-v2", "mini-aes-v3"];

export function getWuwanToken() {
  return uni.getStorageSync(TOKEN_KEY) || "";
}

// 允许手动填入 token（自动微信登录失败时的兜底）
export function setWuwanToken(token) {
  const value = String(token || "").trim();
  if (value) uni.setStorageSync(TOKEN_KEY, value);
  else uni.removeStorageSync(TOKEN_KEY);
  loginPromise = null;
}

export function clearWuwanSession() {
  uni.removeStorageSync(TOKEN_KEY);
  uni.removeStorageSync(SESSION_KEY_KEY);
  loginPromise = null;
}

function getMiniKey() {
  try {
    const saved = JSON.parse(uni.getStorageSync(SESSION_KEY_KEY));
    if (saved?.encryptKey && saved?.iv) {
      return {
        encryptKey: saved.encryptKey,
        iv: saved.iv,
        version: Number(saved.version) || 3,
      };
    }
  } catch (error) {
    console.log("吾玩战绩会话密钥解析失败", error);
  }
  return BUILTIN_MINI_KEY;
}

function saveMiniKey(keyInfo) {
  if (!keyInfo?.encryptKey || !keyInfo?.iv) return;
  uni.setStorageSync(
    SESSION_KEY_KEY,
    JSON.stringify({
      encryptKey: keyInfo.encryptKey,
      iv: keyInfo.iv,
      version: Number(keyInfo.version) || 3,
      expireTime: keyInfo.expireTime,
    })
  );
}

let loginPromise = null;

// 微信登录：用本项目小程序的 wx.login code 换吾玩战绩 token
export function wuwanLogin() {
  if (!loginPromise) {
    loginPromise = new Promise((resolve, reject) => {
      // #ifdef MP-WEIXIN
      uni.login({ provider: "weixin", success: res => resolve(res?.code), fail: reject });
      // #endif
      // #ifndef MP-WEIXIN
      reject(new Error("吾玩战绩小程序接口仅支持微信小程序"));
      // #endif
    })
      .then(code => {
        if (!code) throw new Error("微信登录未返回 code");
        return wuwanRawRequest(
          "/api/wechat/mini-login",
          { code, inviteCode: "" },
          { auth: false, encrypted: false }
        );
      })
      .then(data => {
        if (!data?.success || !data?.token) {
          throw new Error(data?.message || "吾玩战绩登录失败");
        }
        setWuwanToken(data.token);
        if (data.sessionKey) saveMiniKey(data.sessionKey);
        if (data.accessToken) {
          // v3 动态密钥随 accessToken 一起下发时一并保存
          saveMiniKey(data.sessionKey || data.key || data.crypto);
        }
        return data;
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  return loginPromise;
}

async function wuwanRawRequest(
  path,
  data = {},
  { auth = true, encrypted = true } = {}
) {
  const token = getWuwanToken();
  const header = { "content-type": "application/json" };
  let body = data;
  let keyInfo = null;

  if (auth && token && encrypted) {
    keyInfo = getMiniKey();
    body = createMiniEnvelope(data, keyInfo);
    header["X-Mini-Token"] = token;
  } else if (auth && token) {
    header["X-Mini-Token"] = token;
  }

  const res = await uni.request({
    url: `${WUWAN_BASE}${path}`,
    method: "POST",
    data: body,
    header,
    timeout: 30000,
  });

  if (res?.statusCode === 401) {
    clearWuwanSession();
    const error = new Error("吾玩战绩登录态已失效，请重试");
    error.code = "AUTH_EXPIRED";
    throw error;
  }

  let payload = res?.data ?? {};
  if (
    keyInfo &&
    payload &&
    MINI_ENVELOPES.includes(payload.__d)
  ) {
    try {
      const result = parseMiniEnvelope(payload, keyInfo);
      if (result.mismatch) {
        // 服务端换了密钥：清空本地动态密钥，下次请求用内置密钥重试
        uni.removeStorageSync(SESSION_KEY_KEY);
        const error = new Error("加密密钥已更新，请重试");
        error.code = "MINI_CRYPTO_KEY_MISMATCH";
        throw error;
      }
      payload = result.data ?? {};
    } catch (error) {
      if (error?.code === "MINI_CRYPTO_KEY_MISMATCH") throw error;
      console.log("吾玩战绩响应解密失败", error);
      payload = {};
    }
  }

  // 网关返回的 403 密文不是业务信封，说明请求被服务端渠道校验拦下
  if (res?.statusCode === 403 && !payload?.code) {
    const isLogin = path === "/api/wechat/mini-login";
    const error = new Error(
      isLogin
        ? "吾玩战绩服务端未授权本小程序 appid，自动登录失败；请手动粘贴 token，或联系服务端加白名单"
        : "吾玩战绩令牌无效或渠道校验失败，请重新授权"
    );
    error.statusCode = 403;
    error.code = "WUWAN_CHANNEL_DENIED";
    throw error;
  }

  return payload;
}

const AUTH_ERROR_CODES = [
  "ACCESS_DENIED",
  "AUTH_EXPIRED",
  "TOKEN_EXPIRED",
  "UNAUTHORIZED",
  "USER_BANNED",
];

async function wuwanRequest(path, data = {}, options = {}) {
  if (!getWuwanToken()) await wuwanLogin();
  let payload = await wuwanRawRequest(path, data, options);

  if (AUTH_ERROR_CODES.includes(payload?.code)) {
    clearWuwanSession();
    await wuwanLogin();
    payload = await wuwanRawRequest(path, data, options);
  }

  const success = payload?.success;
  const hasData = payload?.data !== undefined || payload?.ranks || payload?.matches;
  if (success === false && payload?.code) {
    const error = new Error(payload.message || "吾玩战绩接口请求失败");
    error.code = payload.code;
    error.data = payload.data;
    throw error;
  }
  if (!payload || (payload.code && !hasData)) {
    const error = new Error(payload?.message || "吾玩战绩接口请求失败");
    error.code = payload?.code;
    throw error;
  }
  return payload;
}

function unwrap(payload, ...keys) {
  let data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  for (const key of keys) {
    if (data?.[key] !== undefined) return data[key];
  }
  return data;
}

function regionKeyOf(areaId) {
  return areaMap?.[areaId]?.strid || "HN1";
}

function normalizeAssetCount(value) {
  const match = String(value ?? "").match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function averageOf(list) {
  return list.length
    ? list.reduce((acc, value) => acc + value, 0) / list.length
    : undefined;
}

function buildStatistics(matchHistory, puuid) {
  const damageShares = [];
  const takenShares = [];
  matchHistory.forEach(match => {
    const me = (match.participants ?? []).find(p => p?.puuid === puuid);
    const damageShare = Number(me?.challenges?.teamDamagePercentage);
    const takenShare = Number(
      me?.challenges?.damageTakenOnTeamPercentage
    );
    if (Number.isFinite(damageShare)) damageShares.push(damageShare);
    if (Number.isFinite(takenShare)) takenShares.push(takenShare);
  });
  if (!matchHistory.length) return undefined;
  return {
    summary: {
      count: matchHistory.length,
      averageDamageDealtToChampionShareOfTeam: averageOf(damageShares),
      averageDamageTakenShareOfTeam: averageOf(takenShares),
    },
  };
}

// 官方小程序每页固定 10 场，这里按项目分页大小（默认 20）合并两页
async function wuwanMatchPageRaw({ puuid, serverId, page = 0, queueId = 0 }) {
  const region = serverId || "HN1";
  const payload = await wuwanRequest(
    `/api/summoner/${encodeURIComponent(puuid)}/matches`,
    {
      region,
      region_key: region,
      regionKey: region,
      puuid,
      usePuuid: true,
      page,
      startIndex: page * 10,
      count: 10,
      pageSize: 10,
      queue: queueId > 0 ? String(queueId) : "",
    }
  );
  const data = unwrap(payload, "data");
  return data?.matches ?? payload?.matches ?? [];
}

// 单页战绩（0-based page），供历史页滚动加载复用
export async function wuwanMatchPage({
  puuid,
  serverId,
  page = 0,
  size = 20,
  queueId = 0,
}) {
  const rawPages = Math.max(1, Math.ceil(Number(size || 20) / 10));
  const pages = await Promise.all(
    Array.from({ length: rawPages }, (_, index) =>
      wuwanMatchPageRaw({
        puuid,
        serverId,
        page: page * rawPages + index,
        queueId,
      })
    )
  );
  return pages.flat();
}

/**
 * 拉取玩家完整数据，结构与 lesoFetchPlayerFull / czjFetchPlayerFull 对齐
 */
export async function wuwanFetchPlayerFull({
  gameName,
  tagLine,
  areaId,
  count = 20,
  queueId = 0,
}) {
  const regionKey = regionKeyOf(areaId);
  const name = tagLine ? `${gameName}#${tagLine}` : gameName;

  const previewPayload = await wuwanRequest("/api/summoner/preview", {
    name,
    region: regionKey,
  });
  const preview = unwrap(previewPayload, "data", "summoner") ?? {};
  const puuid = preview.puuid || preview.id || preview.summonerId;
  const serverId = preview.regionKey || regionKey;
  if (!puuid) throw new Error(preview.error || preview.message || "未找到该召唤师");

  const basePayload = {
    region: serverId,
    region_key: serverId,
    regionKey: serverId,
    puuid,
    usePuuid: true,
  };
  const url = `/api/summoner/${encodeURIComponent(puuid)}`;
  // 官方小程序每页 10 场，项目按 20 场一页展示
  const pageCount = Math.max(1, Math.ceil(Number(count || 20) / 10));

  const [profilePayload, ranksPayload, assetsPayload, matchPages] =
    await Promise.all([
      wuwanRequest(`${url}/profile`, basePayload),
      wuwanRequest(`${url}/ranks`, basePayload).catch(() => ({})),
      wuwanRequest(`${url}/assets`, basePayload).catch(() => ({})),
      Promise.all(
        Array.from({ length: pageCount }, (_, index) =>
          wuwanRequest(`${url}/matches`, {
            ...basePayload,
            page: index,
            startIndex: index * 10,
            count: 10,
            pageSize: 10,
            queue: queueId > 0 ? String(queueId) : "",
          }).catch(() => ({ matches: [] }))
        )
      ),
    ]);

  const profileData = unwrap(profilePayload, "data");
  const summoner = profileData?.summoner || profileData || {};

  const seen = new Set();
  const matchHistory = [];
  matchPages
    .map(page => unwrap(page, "data")?.matches ?? page?.matches ?? [])
    .flat()
    .forEach(match => {
      const gameId = match?.gameId || match?.matchId;
      if (!gameId || seen.has(gameId)) return;
      seen.add(gameId);
      matchHistory.push(match);
    });
  matchHistory.sort(
    (a, b) => (b.gameStartTimestamp || 0) - (a.gameStartTimestamp || 0)
  );

  const ranks = unwrap(ranksPayload, "data")?.ranks ?? ranksPayload?.ranks ?? [];
  const assetsData = unwrap(assetsPayload, "data");
  const masteries = assetsData?.masteries ?? [];

  return {
    puuid,
    serverId,
    base: {
      puuid,
      profileIconId: summoner.profileIconId,
      level: summoner.level ?? summoner.summonerLevel,
      privacy: summoner.privacy,
      lastGameDate:
        summoner.lastGameDate ||
        summoner.lastOnlineTime ||
        summoner.lastOnlineAt ||
        summoner.lastLoginTime ||
        summoner.lastOnline,
      gameName: summoner.gameName || gameName,
      tagLine: summoner.tagLine || tagLine,
      expPoints: summoner.expPoints,
      expToNextLevel: summoner.expToNextLevel,
      regionName: profileData?.regionName || regionKey,
    },
    matchHistory,
    statistics: buildStatistics(matchHistory, puuid),
    ranks,
    masteries,
    assets: assetsData
      ? {
          heroes: normalizeAssetCount(
            assetsData.champions ?? assetsData.heroCount ?? assetsData.heroes
          ),
          skins: normalizeAssetCount(assetsData.skins ?? assetsData.skinCount),
          chromas: normalizeAssetCount(
            assetsData.chromas ?? assetsData.colorfuls ?? assetsData.skinNumStrXuanCai
          ),
          championList: assetsData.champions ?? [],
          skinList: assetsData.skins ?? [],
        }
      : undefined,
  };
}
