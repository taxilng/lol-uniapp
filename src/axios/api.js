import { getBaseUrl, getSign } from "@/utils/auth";

// #ifdef APP-PLUS
function requestAndroidGet(url, referer) {
  return new Promise((resolve, reject) => {
    const xhr = new plus.net.XMLHttpRequest();
    xhr.open("GET", url, true);
    xhr.setRequestHeader("Accept", "application/json, text/plain, */*");
    xhr.setRequestHeader("Accept-Language", "zh-CN,zh;q=0.9");
    // 地址1会按请求来源选择上游链路，缺少 Referer 时会走进异常分支返回 NPE。
    xhr.setRequestHeader("Referer", referer);
    xhr.timeout = 30000;
    xhr.onreadystatechange = () => {
      if (xhr.readyState !== 4) return;

      let data = xhr.responseText;
      try {
        data = JSON.parse(data);
      } catch {
        // Keep non-JSON responses compatible with uni.request.
      }

      const response = {
        data,
        statusCode: xhr.status,
        header: {},
      };
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(response);
      } else {
        reject({
          errMsg: `request:fail statusCode ${xhr.status}`,
          ...response,
        });
      }
    };
    xhr.onerror = () => reject({ errMsg: "request:fail" });
    xhr.ontimeout = () => reject({ errMsg: "request:fail timeout" });
    xhr.send();
  });
}
// #endif

function requestLzyumiGet(path, data, baseUrl = getBaseUrl()) {
  const url = `${baseUrl}${path}`;

  // #ifdef APP-PLUS
  if (uni.getSystemInfoSync().platform === "android") {
    const query = Object.entries(data || {})
      .filter(([, value]) => value !== undefined && value !== null)
      .map(
        ([key, value]) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`
      )
      .join("&");

    return requestAndroidGet(
      query ? `${url}?${query}` : url,
      `${baseUrl.replace(/\/+$/, "")}/`
    );
  }
  // #endif

  return uni.request({ url, data, method: "GET" });
}

function parseResponseData(data) {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch (error) {
    return data;
  }
}

function normalizeAssetCount(value) {
  const match = String(value ?? "").match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function normalizeSkinName(value) {
  return String(value || "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findBaseSkin(chroma, skinList) {
  const chromaName = normalizeSkinName(chroma?.skinName);
  if (!chromaName) return null;

  return skinList
    .map(skin => ({
      skin,
      name: normalizeSkinName(skin?.skinName),
    }))
    .filter(({ name }) => name && chromaName.startsWith(name))
    .sort((left, right) => right.name.length - left.name.length)[0]?.skin;
}

export function normalizeLzyumiAssets(payload) {
  const source =
    payload?.data && !Array.isArray(payload.data) ? payload.data : payload;
  const allList = Array.isArray(source?.skinListInfoAll)
    ? source.skinListInfoAll
    : [];
  const skinList = Array.isArray(source?.skinListInfo)
    ? source.skinListInfo
    : allList.filter(skin => Number(skin?.chromas) !== 1);
  const chromaSource = Array.isArray(source?.skinListInfoXuanCai)
    ? source.skinListInfoXuanCai
    : [];
  const chromaList = chromaSource.map(chroma => {
    const baseSkin = findBaseSkin(chroma, skinList);
    return baseSkin?.instance_id
      ? {
          ...chroma,
          previewInstanceId: baseSkin.instance_id,
        }
      : chroma;
  });

  return {
    heroes: normalizeAssetCount(source?.championStr),
    skins: normalizeAssetCount(source?.skinNumStr),
    chromas: normalizeAssetCount(source?.skinNumStrXuanCai),
    skinList,
    chromaList,
    source: "lzyumi",
  };
}

// 玩家资产内存缓存：以 openId+areaId 为 key，峡谷tab查询后缓存，预览页优先读取
const playerAssetsCache = new Map();

export function getCachedPlayerAssets(openId, areaId) {
  const key = `${openId}_${areaId}`;
  return playerAssetsCache.get(key) || null;
}

// 地址1/2/5 玩家资产：英雄、皮肤、炫彩数量及预览列表
export async function searchPlayerAssets(
  { openId, areaId, praise },
  baseUrl = getBaseUrl()
) {
  const params = {
    openId,
    areaId,
    ...getSign(),
  };
  // 官网请求 findSkinListInfoAll 会带上 battleInfo.praise，缺少时接口会报错
  if (praise !== undefined && praise !== null && praise !== "") {
    params.praise = praise;
  }
  const response = await requestLzyumiGet(
    "/lzyumi/lol/info/findSkinListInfoAll",
    params,
    baseUrl
  );
  const payload = parseResponseData(response?.data);
  if (!payload || payload.code !== 1) {
    const error = new Error(payload?.message || "玩家资产查询失败");
    error.code = payload?.code;
    error.data = payload;
    throw error;
  }
  const assets = normalizeLzyumiAssets(payload);
  // 缓存到内存，供皮肤/炫彩预览页直接读取
  playerAssetsCache.set(`${openId}_${areaId}`, assets);
  return assets;
}

export const searchPlayerAll = (data, baseUrl = getBaseUrl(), options = {}) =>
  requestLzyumiGet("/lzyumi/lol/info", data, baseUrl).then(response => {
    if (options.skipAssets) return response;

    const payload = parseResponseData(response?.data);
    const openId = payload?.battleInfo?.openId;
    if (payload?.code !== 1 || !openId) {
      return response;
    }

    // info 接口已返回，立即把主数据交给调用方渲染，不等皮肤接口
    // 皮肤接口 findSkinListInfoAll 是附加展示项，异步请求：
    //   - 成功：通过 options.onAssets 回调通知调用方更新 assets
    //   - 失败：静默忽略，不影响已渲染的主数据（与 getRankEloInfo 行为一致）
    if (typeof options.onAssets === "function") {
      searchPlayerAssets(
        {
          openId,
          areaId: payload?.battleInfo?.areaId ?? data?.areaId,
          praise: payload?.battleInfo?.praise ?? payload?.praise,
        },
        baseUrl
      )
        .then(assets => {
          try {
            options.onAssets(assets, openId);
          } catch (callbackError) {
            console.log("onAssets 回调执行异常", callbackError);
          }
        })
        .catch(error => {
          console.log("地址1/2/5玩家资产查询失败", error);
        });
    }

    return response;
  });

// 查询战绩列表
// openId: HKrfJ4eSdQZsr9zzTJKVww==
// gameId: 600106534682
// areaId: 4
// lzyumiSign: 6341b4f8c72ca58938779f1338f7b5b1
// signStr: 6121444383666
export const searchPlayerHistory = data =>
  uni.request({
    url: `${getBaseUrl()}/lzyumi/lol/info/findOrderDetailInfoAll`,
    data,
  });

// "banInfoList": [],  // 被禁用的英雄列表（此处为空）
// "totalBaseKilled": 0,  // 摧毁的基地数量
// "totalKills": 53,  // 队伍总击杀数
// "isSurrender": 0,  // 是否投降（0 表示未投降）
// "totalTurretsKilled": 0,  // 摧毁的防御塔数量
// "totalDampenKilled": 0,  // 摧毁的抑制器数量
// "totalAssists": 103,  // 队伍总助攻数
// "totalDeaths": 70,  // 队伍总死亡数
// "totalDragonKills": 0,  // 击杀的龙数量
// "teamId": "100",  // 队伍 ID（此处为 100）
// "totalGoldEarned": 65614,  // 队伍总获得的金币数
// "totalBaronKills": 0,  // 击杀的大龙数量
// "win": "Fail",  // 比赛结果（Fail 表示失败）
// "teamElo": "1146"  // 队伍的 Elo 评分

/**
 * 隐藏分接口
 * https://lol.lzyumi.top/lzyumi/lol/info/getRankEloInfo
 * 入参
 * openId
 * areaId
 * lzyumiSign
 * signStr
 */
export const getRankEloInfo = data =>
  uni.request({ url: `${getBaseUrl()}/lzyumi/lol/info/getRankEloInfo`, data });

// 查询云顶战绩详情
export const getYunDingDetailOneInfo = data =>
  uni.request({
    url: `${getBaseUrl()}/lzyumi/lol/info/getYunDingDetailOneInfo`,
    data,
  });

// 查询云顶战绩详情2
export const getYunDingDetailInfo = data =>
  uni.request({
    url: `${getBaseUrl()}/lzyumi/lol/info/getYunDingDetailInfo`,
    data,
  });

const BSPAPP_ORIGIN = "https://fund-api-url.rabt.top/http/user-center/";
// H5 端直连部署在 workbuddy 的中转（CORS 全开、响应约 0.4s）。
// 自己的服务端到 Netlify/workbuddy 出口超时，而 user-center 对机房 IP 会返回 50008，
// 因此 H5 用浏览器直连，不再走本服务的 /bspapp 代理。
const BSPAPP_H5_ORIGIN =
  "https://lol-history-query.app.workbuddy.host/bspapp?sharecode=LQF2BHLVK2";

// 同步账号接口
export const getBspapp = data => {
  let url;
  // #ifdef H5
  url = BSPAPP_H5_ORIGIN;
  // #endif
  // #ifndef H5
  url = BSPAPP_ORIGIN;
  // #endif
  return uni.request({
    url,
    method: "post",
    data,
  });
};
