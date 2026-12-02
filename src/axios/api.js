import { getBaseUrl } from "@/utils/auth";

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

export const searchPlayerAll = (data, baseUrl = getBaseUrl()) => {
  const url = `${baseUrl}/lzyumi/lol/info`;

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
};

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

// 同步账号接口
export const getBspapp = data => {
  let url = BSPAPP_ORIGIN;
  // #ifdef H5
  url = import.meta.env.VITE_APP_BASE_URL || BSPAPP_ORIGIN;
  if (import.meta.env.DEV) url = "/bspapp";
  // #endif
  return uni.request({
    url,
    method: "post",
    data,
  });
};
