import baiyin from "@/assets/rank/baiyin.png";
import bojin from "@/assets/rank/bojin.png";
import dashi from "@/assets/rank/dashi.png";
import feicui from "@/assets/rank/feicui.png";
import heities from "@/assets/rank/heities.png";
import huangjin from "@/assets/rank/huangjin.png";
import qingtong from "@/assets/rank/qingtong.png";
import wangzhe from "@/assets/rank/wangzhe.png";
import zongshi from "@/assets/rank/zongshi.png";
import zuanshi from "@/assets/rank/zuanshi.png";
// 未定级/未定位（接口 tier 为「未定位」或缺省）专用灰色图标，避免回落到王者图标
import weidingji from "@/assets/rank/weidingji.png";

const rankImages = {
  黑铁: heities,
  // 新赛季最低段位 WOOD，图标复用黑铁
  WO: heities,
  青铜: qingtong,
  白银: baiyin,
  黄金: huangjin,
  铂金: bojin,
  翡翠: feicui,
  钻石: zuanshi,
  大师: dashi,
  宗师: zongshi,
  王者: wangzhe,
  // 未定级 / 未定位 / 暂无：统一显示灰色未定级图标
  未定: weidingji,
  未定级: weidingji,
  未定位: weidingji,
  暂无: weidingji,
};

export function getRankImage(tier) {
  const text = String(tier || "");
  // 段位名固定是前两个字（黄金/白银/青铜…），后缀可能是罗马数字（Ⅰ/Ⅱ/Ⅲ/Ⅳ）
  // 或"不屈白银"等全称，统一取前两个字匹配，再回退取最后两个字
  const image = rankImages[text.slice(0, 2)] || rankImages[text.slice(-2)] || rankImages.未定级;
  // #ifdef APP-PLUS
  if (typeof plus !== "undefined" && image.startsWith("/")) {
    return plus.io.convertLocalFileSystemURL(`_www${image}`);
  }
  return image.startsWith("/") ? `.${image}` : image;
  // #endif
  // #ifndef APP-PLUS
  return image;
  // #endif
}
