<template>
  <uv-popup
    ref="popupRef"
    mode="center"
    :customStyle="{ width: '100vw', maxWidth: '500px' }"
  >
    <view class="w-full px-2 py-4">
      <view class="text-base font-bold text-gray-800 mb-3 text-center"
        >对局时间段分布</view
      >
      <!-- 柱状图区域 -->
      <view class="relative w-full" style="height: 220px">
        <!-- 左Y轴场次 -->
        <view
          class="absolute left-0 top-5 bottom-6 flex flex-col justify-between text-xs text-blue-500"
          style="width: 24px"
        >
          <text>{{ hourlyMaxCount }}</text>
          <text>{{ hourlyMaxCount / 2 }}</text>
          <text>0</text>
        </view>
        <!-- 右Y轴百分比 -->
        <view
          class="absolute top-5 bottom-6 flex flex-col justify-between text-xs text-green-500 text-right"
          style="right: 8px; width: 44px; padding-right: 4px"
        >
          <text>{{ hourlyMaxPercent }}%</text>
          <text>{{ (hourlyMaxPercent / 2).toFixed(1) }}%</text>
          <text>0%</text>
        </view>
        <!-- 柱状图主体：24个柱子，每柱代表1小时 -->
        <view
          class="absolute left-7 right-14 top-5 bottom-6 flex items-end justify-between"
          style="gap: 2px"
        >
          <view
            v-for="b in 24"
            :key="b"
            class="relative flex-1 flex items-end justify-center"
            style="min-width: 0; height: 100%"
          >
            <text
              v-if="hourlyStats[b - 1].count > 0"
              class="absolute text-xs text-blue-600 whitespace-nowrap"
              :style="{
                bottom:
                  'calc(' +
                  (
                    (hourlyStats[b - 1].count / hourlyMaxCount) *
                    100
                  ).toFixed(2) +
                  '% + 2px)',
              }"
              >{{ hourlyStats[b - 1].count }}</text
            >
            <view
              class="bg-blue-400 rounded-t transition-all"
              style="width: 70%"
              :style="{
                height:
                  hourlyStats[b - 1].count > 0
                    ? (hourlyStats[b - 1].count / hourlyMaxCount) *
                        100 +
                      '%'
                    : '0px',
                minHeight:
                  hourlyStats[b - 1].count > 0 ? '4px' : '0px',
              }"
            ></view>
          </view>
        </view>
        <!-- X轴：每隔1个柱子显示文字（0,2,4...22），奇数柱留空 -->
        <view
          class="absolute left-7 right-14 bottom-0 flex justify-between text-gray-400"
        >
          <text
            v-for="b in 24"
            :key="b"
            class="flex-1 text-center"
            :style="{
              fontSize: '10px',
              lineHeight: '14px',
              visibility: b % 2 === 1 ? 'visible' : 'hidden',
            }"
            >{{ b - 1 }}</text
          >
        </view>
      </view>
      <!-- 图例 -->
      <view class="flex justify-center gap-4 mt-3 text-xs text-gray-500">
        <view class="flex items-center gap-1">
          <view class="w-3 h-3 bg-blue-400 rounded"></view>
          <text>场次（左轴）</text>
        </view>
        <view class="flex items-center gap-1">
          <view class="w-3 h-3 bg-green-400 rounded"></view>
          <text>百分比（右轴）</text>
        </view>
      </view>
      <view class="flex justify-center mt-3">
        <uv-button
          text="关闭"
          type="primary"
          size="small"
          @click="popupRef?.close()"
        />
      </view>
    </view>
  </uv-popup>
</template>

<script setup>
import { ref, computed } from "vue";

const props = defineProps({
  /**
   * 战绩数据对象，需包含 list（新链路）或 effectiveCompetition（旧链路）
   * - 新链路（地址4-7）：list，每条含 gameStartTimestamp（毫秒）
   * - 旧链路（地址1-3）：effectiveCompetition，每条含 titleTime（"12-20 15:30"）
   */
  recordData: {
    type: Object,
    default: () => ({}),
  },
});

const popupRef = ref();

function open() {
  popupRef.value?.open();
}
function close() {
  popupRef.value?.close();
}
defineExpose({ open, close });

/**
 * 逐小时场次统计（0-23小时），用于弹窗柱状图
 */
const hourlyStats = computed(() => {
  const hours = Array.from({ length: 24 }, (_, i) => ({
    hour: i,
    count: 0,
  }));
  const newList = props.recordData?.list;
  const oldList = props.recordData?.effectiveCompetition;
  let total = 0;
  if (Array.isArray(newList) && newList.length) {
    newList.forEach(v => {
      const ts = Number(v?.gameStartTimestamp);
      if (!Number.isFinite(ts) || ts <= 0) return;
      const h = new Date(ts).getHours();
      hours[h].count++;
      total++;
    });
  } else if (Array.isArray(oldList) && oldList.length) {
    oldList.forEach(v => {
      const titleTime = String(v?.titleTime ?? "");
      const m = titleTime.match(/(\d{1,2}):(\d{2})/);
      if (!m) return;
      const h = Number(m[1]);
      if (!Number.isFinite(h)) return;
      hours[h].count++;
      total++;
    });
  }
  return hours.map(h => ({
    ...h,
    total,
    percent: total > 0 ? ((h.count / total) * 100).toFixed(1) : "0.0",
  }));
});

// 柱高按「1小时场次」计算，Y轴上限也必须用同一口径，否则高柱会溢出容器被压平
const hourlyMaxCount = computed(() => {
  const max = Math.max(...hourlyStats.value.map(h => h.count), 0);
  return max > 0 ? Math.ceil(max / 5) * 5 : 5;
});
// 右轴百分比与左轴场次严格对应（同一分母：总场次）
const hourlyMaxPercent = computed(() => {
  const total = hourlyStats.value[0]?.total || 0;
  return total > 0
    ? +((hourlyMaxCount.value / total) * 100).toFixed(1)
    : 5;
});
</script>
