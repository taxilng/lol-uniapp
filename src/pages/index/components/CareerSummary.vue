<template>
  <view
    v-if="career && (hasLol || hasTft)"
    class="grid grid-cols-1 md:grid-cols-2 gap-3 w-full"
  >
    <view
      v-if="hasLol"
      class="rounded-lg border border-blue-100 bg-blue-50/40 p-3 min-w-0"
    >
      <view class="flex items-center text-base font-semibold text-indigo-600">
        <text
          class="mr-2 w-6 h-6 flex items-center justify-center rounded-full border border-blue-200 text-sm"
        >
          L
        </text>
        <text>英雄联盟生涯</text>
      </view>
      <view class="mt-2 text-sm font-medium text-slate-800">
        {{ career.lol.rankInfo || "暂无段位" }}
      </view>
      <view class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
        <text>
          总场次
          <text class="font-semibold text-indigo-600">{{
            career.lol.totalGames || "-"
          }}</text>
        </text>
        <text>
          胜率
          <text class="font-semibold text-indigo-600"
            >{{ career.lol.winRate || "-" }}%</text
          >
        </text>
      </view>
      <view class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
        <text>
          MVP/SVP
          <text class="font-semibold text-indigo-600">{{
            career.lol.mvpSvpCount || "-"
          }}</text>
          <text v-if="mvpSvpRate" class="ml-1 text-slate-400">{{
            mvpSvpRate
          }}</text>
        </text>
        <text v-if="career.lol.gameMode">{{ career.lol.gameMode }}</text>
      </view>
      <view
        v-if="career.lol.frequentChampions?.length"
        class="mt-3 flex items-center gap-2"
      >
        <image
          v-for="(champion, index) in career.lol.frequentChampions"
          :key="`${champion.iconUrl}-${index}`"
          :src="champion.iconUrl"
          mode="aspectFill"
          class="w-8 h-8 rounded-full bg-slate-200"
        />
      </view>
    </view>

    <view
      v-if="hasTft"
      class="rounded-lg border border-violet-100 bg-violet-50/50 p-3 min-w-0"
    >
      <view class="flex items-center text-base font-semibold text-violet-600">
        <text
          class="mr-2 w-6 h-6 flex items-center justify-center rounded-full border border-violet-200 text-sm"
        >
          T
        </text>
        <text>云顶之弈生涯</text>
      </view>
      <view class="mt-2 text-sm font-medium text-slate-800">
        {{ career.tft.rankInfo || "暂无段位" }}
      </view>
      <view class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
        <text>
          总场次
          <text class="font-semibold text-violet-600">{{
            career.tft.totalGames || "-"
          }}</text>
        </text>
        <text>
          登顶
          <text class="font-semibold text-violet-600">{{
            career.tft.topCount || "-"
          }}</text>
        </text>
      </view>
      <view class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
        <text>
          前四
          <text class="font-semibold text-violet-600">{{
            career.tft.top4Count || "-"
          }}</text>
        </text>
        <text>
          近10排名
          <text class="font-semibold text-violet-600">{{
            career.tft.recentRank || "-"
          }}</text>
        </text>
        <text v-if="career.tft.collection">
          收藏 {{ career.tft.collection }}
        </text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  career: Object,
});

const hasLol = computed(
  () =>
    !!props.career?.lol &&
    !!(
      props.career.lol.rankInfo ||
      props.career.lol.totalGames ||
      props.career.lol.winRate ||
      props.career.lol.mvpSvpCount
    ),
);

const hasTft = computed(
  () =>
    !!props.career?.tft &&
    !!(
      props.career.tft.rankInfo ||
      props.career.tft.totalGames ||
      props.career.tft.topCount ||
      props.career.tft.top4Count ||
      props.career.tft.recentRank
    ),
);

// MVP/SVP 占比：MVP+SVP 数量 / 总场次，四舍五入到整数百分比（如 48/323 → 15%）
const mvpSvpRate = computed(() => {
  const countText = props.career?.lol?.mvpSvpCount;
  const total = Number(props.career?.lol?.totalGames);
  const count = Number(countText);
  if (!countText || !Number.isFinite(count) || !total) return "";
  return `${Math.round((count / total) * 100)}%`;
});
</script>
