/**
 * 吾玩战绩（地址6）跨平台统一入口
 *
 * H5      → /wuwan-api 反向代理到 cha.lolcha.cn 网页接口
 * APP     → 直连 cha.lolcha.cn 网页接口（请求头带官方 Origin/Referer）
 * 小程序  → 直连 mini.lolcha.cn 小程序接口（请求头带官方 Origin/Referer）
 */

// #ifdef MP-WEIXIN
import {
  wuwanFetchPlayerFull as mpFetch,
  wuwanMatchPage as mpPage,
} from "@/api/wuwan";
// #endif
// #ifndef MP-WEIXIN
import {
  wuwanWebFetchPlayerFull as webFetch,
  wuwanWebMatchPage as webPage,
} from "@/api/wuwanWeb";
// #endif

export async function wuwanFetchPlayerFull(params) {
  // #ifdef MP-WEIXIN
  return mpFetch(params);
  // #endif
  // #ifndef MP-WEIXIN
  return webFetch(params);
  // #endif
}

export async function wuwanMatchPage(params) {
  // #ifdef MP-WEIXIN
  return mpPage(params);
  // #endif
  // #ifndef MP-WEIXIN
  return webPage(params);
  // #endif
}
