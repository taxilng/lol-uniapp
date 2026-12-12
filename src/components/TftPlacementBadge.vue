<!--
 * @Description: 云顶名次徽章
 * 用「名次数字」替代原来的 S / SS / SSS / A / B 字母评分，
 * 第 1 / 2 / 3 名分别用金 / 银 / 铜绶带样式，第 4 名紫色，其余灰色。
-->
<template>
  <view
    class="tft-place-badge"
    :class="`tft-place-badge--${level}`"
    :style="badgeStyle"
  >
    <text class="tft-place-badge__num" :style="numStyle">
      {{ placementNumber || "-" }}
    </text>
  </view>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  placement: [String, Number],
  size: { type: [String, Number], default: 80 },
});

const placementNumber = computed(() => {
  const value = Number(props.placement);
  return Number.isFinite(value) && value > 0 ? value : 0;
});

const level = computed(() => {
  switch (placementNumber.value) {
    case 1:
      return "first";
    case 2:
      return "second";
    case 3:
      return "third";
    case 4:
      return "fourth";
    default:
      return "normal";
  }
});

const size = computed(() => Number(props.size) || 80);

const badgeStyle = computed(() => ({
  width: `${Math.round(size.value * 0.72)}rpx`,
  height: `${Math.round(size.value * 0.9)}rpx`,
}));

const numStyle = computed(() => ({
  fontSize: `${Math.round(size.value * 0.4)}rpx`,
  lineHeight: `${Math.round(size.value * 0.9)}rpx`,
}));
</script>

<style lang="scss" scoped>
.tft-place-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10rpx 10rpx 4rpx 4rpx;
  // 顶部高光，让绶带更有质感
  background-image: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.5) 0%,
      rgba(255, 255, 255, 0) 42%
    ),
    var(--badge-bg);
  // 底部收成绶带尖角
  clip-path: polygon(0 0, 100% 0, 100% 74%, 50% 100%, 0 74%);
}

.tft-place-badge__num {
  color: #ffffff;
  font-weight: 700;
  text-shadow: 0 2rpx 2rpx rgba(0, 0, 0, 0.22);
}

.tft-place-badge--first {
  --badge-bg: linear-gradient(180deg, #ffe27a 0%, #f2b937 55%, #d9961f 100%);
}

.tft-place-badge--second {
  --badge-bg: linear-gradient(180deg, #c9d8ea 0%, #8aa6c8 55%, #5f7fa6 100%);
}

.tft-place-badge--third {
  --badge-bg: linear-gradient(180deg, #e6bb95 0%, #c08a5c 55%, #96582f 100%);
}

.tft-place-badge--fourth {
  --badge-bg: linear-gradient(180deg, #cdc1ee 0%, #9a86d6 55%, #6f5aad 100%);
}

.tft-place-badge--normal {
  --badge-bg: linear-gradient(180deg, #d7dbe2 0%, #a5adba 55%, #7c8592 100%);
}
</style>
