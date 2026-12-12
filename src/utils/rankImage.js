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
};

export function getRankImage(tier) {
  const rank = String(tier || "").slice(0, 2);
  const image = rankImages[rank] || rankImages.王者;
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
