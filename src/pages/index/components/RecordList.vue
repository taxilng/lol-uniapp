<template>
  <view>
    <uv-tabs
      class="tabc"
      :key="`tabsMain-${tabsRenderKey}`"
      v-if="!['地址4', '地址5', '地址6', '地址7', '地址8'].includes(batchBaseUrl)"
      :list="tabs"
      @click="tabChange"
      :current="currentTabs"
    ></uv-tabs>
    <uv-tabs
      class="tabc"
      :key="`tabs3-${tabsRenderKey}`"
      v-if="['地址4', '地址5', '地址6', '地址7', '地址8'].includes(batchBaseUrl)"
      :list="tabs3"
      @click="tabChange3"
      :current="currentTabs3"
    ></uv-tabs>
    <view
      class="record-list grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
    >
      <view
        class="record-title text-lg hidden"
        style="padding: 12px; padding-bottom: 0"
      >
        战绩排行
      </view>
      <RecordItem
        v-for="(item, index) in sortList"
        :key="item.oldIndex"
        :item="item"
        :index="index"
        :oldIndex="item.oldIndex"
        :mode="mode"
        :activeTab="activeTab"
        :list="sortList"
        :editStatus="editStatus"
        :dataRange="dataRange"
        @delItem="handleDelItem"
      />
    </view>
  </view>
</template>

<script setup>
import { ref, computed, toRefs, watch } from "vue";
import { EventBus } from "@/utils/event-bus.js";
import { getBatchBaseUrlName, trimLolRecordCache } from "@/utils/auth";
import RecordItem from "./RecordItem.vue";

const props = defineProps({
  list: Array,
  listOnline: Array,
  editStatus: Boolean,
  mode: String,
  dataRange: {
    type: [Object, String],
    default: () => ({}),
  },
});
const { list, listOnline, editStatus, dataRange } = toRefs(props);
const currentTabs = ref(0);
const tabs = ref([
  { name: "总胜场", value: "TotalVictoryField", sort: sortField },
  { name: "在线时间", value: "onlineTimeOld", sort: sortOnlineTimeMixed },
  { name: "总胜率", value: "TotalWinRate", sort: sortTotalWinRateField },
  { name: "总CARRY", value: "allCarry", sort: sortAllCarry },
  { name: "黑胜场", value: "blackField", sort: sortBlackfield },
  // { name: "黑胜率", value: "rate", sort: sortRate },
  { name: "黑CARRY", value: "carry", sort: sortBlackCarry },
]);
const activeTab = ref(tabs.value?.[0]);
function tabChange(item) {
  currentTabs.value = item.index;
  activeTab.value = tabs.value?.find(t => t.value === item.value);
}

const emit = defineEmits(["activeTabChange"]);
// 在线时间 tab（接口1/2/5 为 onlineTimeOld，接口3/4 为 onlineTime）都读 listOnline（lolOnline 缓存）
function isOnlineTab() {
  return ["onlineTimeOld", "onlineTime"].includes(activeTab.value?.value);
}
watch(
  () => activeTab.value?.value,
  val => emit("activeTabChange", val),
  { immediate: true }
);

const currentTabs3 = ref(0);
const tabs3 = ref([
  { name: "总胜场", value: "TotalVictoryField", sort: sortField },
  { name: "在线时间", value: "onlineTime", sort: sortOnlineTimeMixed },
]);
function tabChange3(item) {
  // console.log("item", item);
  currentTabs3.value = item.index;
  activeTab.value = tabs3.value?.find(t => t.value === item.value);
}

const batchBaseUrl = ref(getBatchBaseUrlName());
// 页面重新显示时递增 key，强制 uv-tabs 重挂载并重新测量滑块位置
const tabsRenderKey = ref(0);
EventBus.on("updateBatchBaseUrl", () => {
  // console.log("baseurl地址触发更新哦");
  batchBaseUrl.value = getBatchBaseUrlName();
  initTabs();
});
EventBus.on("resizeTabs", () => {
  tabsRenderKey.value++;
});
initTabs();

function initTabs() {
  // 切换地址后重置对应 tab 组的选中状态，保证高亮与 activeTab 一致
  if (
    ["地址4", "地址5", "地址6", "地址7", "地址8"].includes(
      batchBaseUrl.value
    )
  ) {
    activeTab.value = tabs3.value?.[0];
    currentTabs3.value = 0;
  } else {
    activeTab.value = tabs.value?.[0];
    currentTabs.value = 0;
  }
}
// watch(props, (val) => {
//   console.log('传来的参数啊', val);
// }, {
//   immediate: true,
//   deep: true,
// })

function sortAllCarry(a, b) {
  // console.log("a", a);
  // console.log("b", b);
  if (a.totalGames && b.totalGames) {
    return (a.mvp + a.svp) / a.totalGames - (b.mvp + b.svp) / b.totalGames;
  } else if (!a.totalGames) {
    return -1;
  } else if (!b.totalGames) {
    return 1;
  }
}

function sortBlackCarry(a, b) {
  if (a.blackoutTimes && b.blackoutTimes) {
    return (
      (a.blackMvp + a.blackSvp) / a.blackoutTimes -
      (b.blackMvp + b.blackSvp) / b.blackoutTimes
    );
  } else if (!a.blackoutTimes) {
    return -1;
  } else if (!b.blackoutTimes) {
    return 1;
  }
}

// 总胜率
function sortTotalWinRateField(a, b) {
  return a.rate - b.rate;
}
function sortRate(a, b) {
  if (a.blackoutTimes && b.blackoutTimes) {
    return a.blackoutWins / a.blackoutTimes - b.blackoutWins / b.blackoutTimes;
  } else if (!a.blackoutTimes) {
    return -1;
  } else if (!b.blackoutTimes) {
    return 1;
  }
}

function sortBlackfield(a, b) {
  return (
    a.blackoutWins * 2 - a.blackoutTimes - b.blackoutWins * 2 + b.blackoutTimes
  );
}

// 统一的"最近活跃时间"提取（毫秒时间戳），兼容接口1/2/5 与接口3/4 混排在同一列表。
// 返回值越大越新：Infinity = 正在游戏中，-Infinity = 无任何时间信息（排最后）
function getOnlineSortTime(item) {
  // 正在游戏中（接口1 的 currentGame/curryMap；接口3/4 无实时对局接口不会命中）
  if (item?.curryMap || item?.currentGame?.gameName) return Infinity;

  const onlineInfo = item?.onlineInfo;
  // 接口1：明确的在线状态，视为最近活跃
  if (onlineInfo === "在线" || onlineInfo === "不在游戏中") return Date.now();

  // 接口3/4：lastGameDate 为毫秒时间戳（兼容秒级）
  const lastGameTime = parseLooseTime(item?.lastGameDate);
  if (lastGameTime) return lastGameTime;

  // 接口1：完整时间文本（"2026-05-06 12:34:56"）
  if (
    typeof onlineInfo === "string" &&
    /^\d{4}-\d{1,2}-\d{1,2}/.test(onlineInfo)
  ) {
    const time = new Date(onlineInfo.replace(/-/g, "/")).getTime();
    if (!Number.isNaN(time)) return time;
  }

  // 接口1：括号内时刻（如 "(05-06 12:34:56)"），按今年该时刻算
  const bracketTime = parseLooseTime(extractTimeFromText(onlineInfo));
  if (bracketTime) return bracketTime;

  // 接口1：相对时间文本（"x分钟前"/"x小时前"/"x天前"）
  if (typeof onlineInfo === "string") {
    const rel = onlineInfo.match(/(\d+)\s*(分钟|小时|天)前/);
    if (rel) {
      const unit = { 分钟: 60e3, 小时: 3600e3, 天: 86400e3 }[rel[2]];
      return Date.now() - Number(rel[1]) * unit;
    }
  }

  // 兜底：拿不到在线时间时，以最后一局的结束时间为准
  // effectiveCompetition[0] 是最近一局（接口1），list[0] 同样是新→旧排列
  const lastTitle =
    item?.effectiveCompetition?.[0]?.titleTime ?? item?.list?.[0]?.titleTime;
  const lastTime = parseLooseTime(lastTitle);
  if (lastTime) return lastTime;

  return -Infinity;
}

// 宽松解析时间：支持毫秒/秒级时间戳、"MM-DD HH:mm"（自动补年）、"yyyy-MM-dd HH:mm..."
function parseLooseTime(text) {
  if (!text) return null;
  const str = String(text).trim();
  if (/^\d{9,13}$/.test(str)) {
    const num = Number(str);
    return num > 1e12 ? num : num * 1000;
  }
  const now = new Date();
  let full = str;
  // "MM-DD ..." 开头的补上当前年份
  if (/^\d{1,2}-\d{1,2}/.test(str)) {
    full = `${now.getFullYear()}-${str}`;
  }
  if (!/^\d{4}-\d{1,2}-\d{1,2}/.test(full)) return null;
  const time = new Date(full.slice(0, 19).replace(/-/g, "/")).getTime();
  if (Number.isNaN(time)) return null;
  // 未来时间视为去年同日（跨年的旧战绩，"12-30" 在 1 月看不能当成今年年底）
  if (time > Date.now() + 60e3) {
    const date = new Date(time);
    date.setFullYear(date.getFullYear() - 1);
    return date.getTime();
  }
  return time;
}

// 在线时间排序（升序，sortList 会 reverse 成新→旧），接口1/3/4 混排统一走这里
function sortOnlineTimeMixed(a, b) {
  const timeA = getOnlineSortTime(a);
  const timeB = getOnlineSortTime(b);
  if (timeA > timeB) return 1;
  if (timeA < timeB) return -1;
  return 0;
}

function extractTimeFromText(text) {
  // 使用正则表达式匹配括号内的内容
  const regex = /\(([^)]+)\)/;
  const match = text?.match(regex);
  if (match && match[1]) {
    return match[1];
  } else {
    return null;
  }
}

// function sortCarry(a, b) {
//   return (a.mvp + a.svp) / a.totalGames > (b.mvp + b.svp) / b.totalGames
// }

function sortField(a, b) {
  return a.wins - a.losses - b.wins + b.losses;
}

// function sortAllChaotic(a, b) {
//   return a.allChaotic.wins - a.allChaotic.losses - b.allChaotic.wins + b.allChaotic.losses
// }

// function sortBlackRate(a, b) {
//   if (!a.blackoutTimes) return false
//   if (!b.blackoutTimes) return true
//   return a.blackoutWins / a.blackoutTimes > b.blackoutWins / b.blackoutTimes
// }

// function sortSingleRate(a, b) {
//   if (!(a.totalGames - a.blackoutTimes)) return false
//   if (!(b.totalGames - b.blackoutTimes)) return true
//   return (
//     (a.wins - a.blackoutWins) / (a.totalGames - a.blackoutTimes) >
//     (b.wins - b.blackoutWins) / (b.totalGames - b.blackoutTimes)
//   )
// }

const sortList = computed(() => {
  const mylist = isOnlineTab() ? listOnline.value : list.value;

  const result = mylist?.map((item, index) => ({
    ...item,
    oldIndex: index,
  }));
  const targetSort = activeTab.value?.sort;
  // console.log("排序方法", targetSort);
  return result?.sort(targetSort).reverse();
});

function handleDelItem(index) {
  const mylist = isOnlineTab() ? listOnline.value : list.value;
  mylist.splice(index, 1);

  if (uni.getStorageSync("lol")) {
    uni.setStorageSync(
      "lol",
      JSON.stringify(props.list?.map(trimLolRecordCache))
    );
  }
  if (uni.getStorageSync("lolOnline")) {
    uni.setStorageSync("lolOnline", JSON.stringify(listOnline.value));
  }
}
</script>

<style lang="scss" scoped>
.share {
  .record-list {
    gap: 6px;
    margin-top: 12px;
  }

  .tabc {
    display: none;
  }
}
</style>
