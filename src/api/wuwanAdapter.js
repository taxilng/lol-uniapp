/**
 * 吾玩战绩（地址6）跨平台统一入口
 *
 * H5 / APP / 小程序 一律走 cha.lolcha.cn 网页接口（hybrid-v2 协议 + 账号密码登录）：
 *   H5      → /wuwan-api 反向代理到 cha.lolcha.cn 网页接口
 *   APP     → 直连 cha.lolcha.cn 网页接口（请求头带官方 Origin/Referer）
 *   小程序  → 直连 cha.lolcha.cn 网页接口（需在微信后台把该域名加入 request 合法域名）
 *
 * 不再使用 mini.lolcha.cn 的 /api/wechat/mini-login 小程序接口。
 */

export {
  wuwanWebFetchPlayerFull as wuwanFetchPlayerFull,
  wuwanWebMatchPage as wuwanMatchPage,
} from "@/api/wuwanWeb";
