<template>
  <view class="w-full pb-4">
    <!-- 对局概况 -->
    <view class="mx-2 mt-2 p-3 bg-white shadow-md rounded-lg">
      <view class="flex items-center justify-between">
        <view class="text-base font-semibold">
          {{ modeText }}
        </view>
        <view class="text-sm font-semibold" :style="{ color: rankColor(match?.placement) }">
          {{ rankText(match?.placement) }}
        </view>
      </view>
      <view class="mt-1 text-xs text-gray-500">
        {{ timeText }} · 时长 {{ durationText }}
      </view>
      <view class="mt-2 flex flex-wrap text-xs text-gray-600">
        <text class="mr-3">等级 {{ match?.level }}</text>
        <text class="mr-3">金币 {{ match?.goldLeft }}</text>
        <text class="mr-3" v-if="hasDamage(match?.totalDamageToPlayers)">
          伤害 {{ match?.totalDamageToPlayers }}
        </text>
        <text v-if="me?.elimination?.text">{{ me.elimination.text }}</text>
      </view>
    </view>

    <!-- 我的阵容 -->
    <view class="mx-2 mt-2 p-3 bg-white shadow-md rounded-lg">
      <view class="font-semibold mb-2">
        我的阵容
        <text class="ml-1 text-xs text-gray-500">
          {{ me?.name || '' }}{{ me?.tagLine ? `#${me.tagLine}` : '' }}
        </text>
      </view>
      <view class="flex flex-wrap gap-2">
        <view
          v-for="trait in me?.traits || []"
          :key="trait.id"
          class="flex items-center bg-slate-100 rounded px-2 py-1"
        >
          <img v-if="trait.icon" class="w-5 h-5 mr-1" :src="trait.icon" alt="" />
          <text class="text-xs">{{ traitName(trait) }}</text>
          <text class="text-xs text-blue-500 ml-1">{{ trait.units }}</text>
        </view>
      </view>
      <view class="mt-3 flex flex-wrap">
        <view
          v-for="(unit, index) in me?.units || []"
          :key="`${unit.id}-${index}`"
          class="w-14 mr-2 mb-2"
        >
          <view class="relative">
            <img v-if="unit.icon" class="w-14 h-14 rounded" :src="unit.icon" alt="" :style="{ border: `2px solid ${costBorderColor(unit.cost)}` }" />
            <text
              v-if="unit.starLevel"
              class="absolute bottom-0 text-xs text-yellow-300 px-1 rounded whitespace-nowrap"
              style="background: rgba(0, 0, 0, 0.6); font-size: 10px; left: 50%; transform: translateX(-50%)"
            >
              {{ starText(unit.starLevel) }}
            </text>
          </view>
          <view class="text-xs text-center truncate">{{ unit.name }}</view>
          <view class="flex justify-center flex-nowrap">
            <img
              v-for="(item, itemIndex) in unit.items || []"
              v-show="item.icon"
              :key="itemIndex"
              class="tft-item-lg rounded mt-0.5 shrink-0"
              :src="item.icon"
              alt=""
            />
          </view>
        </view>
      </view>
    </view>

    <!-- 全部玩家 -->
    <view class="mx-2 mt-2 p-3 bg-white shadow-md rounded-lg">
      <view class="font-semibold mb-1">全部玩家</view>
      <view
        v-for="player in sortedPlayers"
        :key="player.puuid"
        class="py-2 border-b border-slate-100"
      >
        <view class="flex items-center justify-between">
          <view class="flex items-center min-w-0">
            <img
              v-if="player.littleLegend?.icon"
              class="w-8 h-8 rounded-full mr-2 shrink-0"
              :src="player.littleLegend?.icon"
              alt=""
            />
            <view class="min-w-0">
              <view class="text-sm truncate" @click="handleSelectPlayer(player)">
                {{ player.name }}
                <text class="text-xs text-gray-400">#{{ player.tagLine }}</text>
                <text v-if="player.isMe" class="text-xs text-blue-500 ml-1">我</text>
              </view>
              <view class="text-xs text-gray-500">
                等级 {{ player.level }} · 金币 {{ player.goldLeft }}
                <text v-if="hasDamage(player.damage)">
                  · 伤害 {{ player.damage }}
                </text>
              </view>
            </view>
          </view>
          <view class="ml-2 text-right shrink-0">
            <view
              class="text-sm font-semibold"
              :style="{ color: rankColor(player.placement) }"
            >
              {{ rankText(player.placement) }}
            </view>
            <view v-if="player.elimination?.text" class="text-xs text-gray-400">
              {{ player.elimination.text }}
            </view>
          </view>
        </view>

        <view class="mt-1 flex flex-wrap gap-1">
          <view
            v-for="trait in player.traits || []"
            :key="trait.id"
            class="flex items-center bg-slate-50 rounded px-1"
          >
            <img v-if="trait.icon" class="w-4 h-4 mr-0.5" :src="trait.icon" alt="" />
            <text class="text-xs">{{ traitName(trait) }}</text>
            <text class="text-xs text-blue-500 ml-0.5">{{ trait.units }}</text>
          </view>
        </view>
        <view class="mt-1 flex flex-wrap">
          <view
            v-for="(unit, index) in player.units || []"
            :key="`${unit.id}-${index}`"
            class="w-10 mr-1 mb-1"
          >
            <view class="relative">
              <img v-if="unit.icon" class="w-10 h-10 rounded" :src="unit.icon" alt="" :style="{ border: `2px solid ${costBorderColor(unit.cost)}` }" />
            <text
              v-if="unit.starLevel"
              class="absolute bottom-0 text-xs text-yellow-300 px-0.5 rounded whitespace-nowrap"
              style="background: rgba(0, 0, 0, 0.6); font-size: 9px; left: 50%; transform: translateX(-50%)"
            >
                {{ starText(unit.starLevel) }}
              </text>
            </view>
            <view class="flex justify-center flex-nowrap">
              <img
                v-for="(item, itemIndex) in unit.items || []"
                v-show="item.icon"
                :key="itemIndex"
                class="tft-item-sm rounded mt-0.5 shrink-0"
                :src="item.icon"
                alt=""
              />
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { computed } from "vue";
import { tftTraitCnName } from "@/utils/tftCnNames";
import { fixTftModeName } from "@/utils/tftModeName";

const props = defineProps({
  match: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(["select-player"]);

/** 点击其他玩家名字：通知父页面查询该玩家的云顶战绩 */
function handleSelectPlayer(player) {
  if (!player || player.isMe) return;
  emit("select-player", {
    name: player.name,
    tagLine: player.tagLine,
    puuid: player.puuid,
  });
}

const CN_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八"];

function rankText(placement) {
  const index = Number(placement);
  return index > 0 ? `第${CN_NUM[index] || index}名` : "";
}

function rankColor(placement) {
  const index = Number(placement);
  if (index === 1) return "#d4a017";
  if (index === 2) return "#8a9bb5";
  if (index === 3) return "#b87333";
  if (index > 0 && index <= 4) return "#1f71b7";
  return "#6b7280";
}

function starText(star) {
  const count = Math.max(0, Number(star) || 0);
  return "★".repeat(count);
}

/** 伤害为 0 或缺失时（地址7/地址8 上游不返回玩家伤害）直接隐藏 */
function hasDamage(value) {
  return Number(value) > 0;
}

/** TFT 棋子费用 → 边框颜色 */
const COST_BORDER = {
  1: "#9ca3af",
  2: "#22c55e",
  3: "#3b82f6",
  4: "#a855f7",
  5: "#f59e0b",
};

function costBorderColor(cost) {
  return COST_BORDER[Number(cost)] || "#d1d5db";
}

const sortedPlayers = computed(() =>
  [...(props.match?.participants || [])].sort(
    (a, b) => (Number(a.placement) || 99) - (Number(b.placement) || 99)
  )
);

const me = computed(() => {
  const player = (props.match?.participants || []).find(item => item.isMe);
  return player || props.match || {};
});

const modeText = computed(
  () =>
    fixTftModeName(props.match) ||
    props.match?.dataVersion?.name ||
    "云顶之弈"
);

/** 羁绊名兜底翻译，兼容修复前缓存下来的英文羁绊 */
function traitName(trait) {
  return tftTraitCnName(trait?.name || trait?.id) || trait?.name || "";
}

const timeText = computed(() => {
  const created = Number(props.match?.gameCreation);
  if (!created) return "";
  const date = new Date(created);
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
});

const durationText = computed(() => {
  const seconds = Math.max(0, Math.round(Number(props.match?.gameDuration) || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}分${rest}秒`;
});
</script>

<style scoped>
/* 装备图标宽度 = 英雄格子宽度 / 3，3 件正好一行铺满、不换行 */
/* 我的阵容：英雄格子 w-14 = 112rpx → 112 / 3 ≈ 37rpx */
.tft-item-lg {
  width: 37rpx;
  height: 37rpx;
}

/* 全部玩家：英雄格子 w-10 = 80rpx → 80 / 3 ≈ 26rpx */
.tft-item-sm {
  width: 26rpx;
  height: 26rpx;
}
</style>
