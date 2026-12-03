/**
 * 吾玩战绩（地址6）跨平台统一入口
 * 微信小程序 → mini.lolcha.cn；H5 → cha.lolcha.cn 网页接口
 */

// #ifdef MP-WEIXIN
import { wuwanFetchPlayerFull as mpFetch } from "@/api/wuwan";
// #endif
// #ifdef H5
import { wuwanWebFetchPlayerFull as h5Fetch } from "@/api/wuwanWeb";
// #endif

export async function wuwanFetchPlayerFull(params) {
  // #ifdef MP-WEIXIN
  return mpFetch(params);
  // #endif
  // #ifdef H5
  return h5Fetch(params);
  // #endif
}

export async function wuwanMatchPage(params) {
  // #ifdef MP-WEIXIN
  const { wuwanMatchPage: mpPage } = await import("@/api/wuwan");
  return mpPage(params);
  // #endif
  // #ifdef H5
  return [];
  // #endif
}
