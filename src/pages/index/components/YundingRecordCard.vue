<template>
  <view>
    <view class="max-w-7xl mx-auto p-3 sm:p-6 bg-white shadow-md rounded-lg">
      <view class="flex flex-col items-center">
        <!-- 用户头像和姓名 -->
        <view
          v-if="recordData.name"
          class="flex flex-col items-center justify-center mb-4 cursor-pointer"
          @click="handleOpenHistory"
        >
          <view class="relative">
            <LolAvartar :size="60" :iconId="recordData.iconId" />
            <view class="tooltips" v-if="!showTips">
              <view class="tooltipsText">点击头像查看历史战绩</view>
              <view class="tooltipsArrow"></view>
            </view>
          </view>
          <view class="flex items-center justify-center flex-wrap">
            <h2 class="text-2xl font-semibold text-gray-800">
              {{ recordData.nameInfoNew }}
            </h2>
            <!-- 大区名（地址7 由服务端自动匹配回传，如「联盟一区」） -->
            <text
              v-if="recordData.regionName"
              class="ml-2 text-xs px-1 rounded bg-slate-200 text-gray-600"
            >
              {{ recordData.regionName }}
            </text>
          </view>
          <view class="mt-2">
            <text class="text-purple-600">
              {{ loading ? "隐藏分" : dataRankEloNum }}
            </text>
          </view>
        </view>
        <!-- 用户信息 -->
        <view class="flex-1">
          <view class="flex flex-wrap gap-4">
            <template v-for="(item, index) in descriptionItems" :key="index">
              <view
                v-if="item.value"
                :key="index"
                class="flex items-center mb-2 text-sm"
              >
                <view class="font-medium text-gray-600 whitespace-nowrap">
                  {{ item.label }}:
                </view>
                <view
                  class="text-blue-500 ml-2"
                  v-html="
                    typeof item.value == 'number'
                      ? String(item.value)
                      : item.value
                  "
                ></view>
              </view>
            </template>
          </view>
        </view>
        <view
          v-if="recordData?.currentGame?.gameName"
          class="flex justify-center bg-violet-200 w-full p-2 items-center"
          @click="handleOpenCurrentDetail()"
        >
          <view class="mr-4">
            <HeroAvatar
              :championId="recordData?.currentGame?.championId"
              :size="32"
            />
          </view>
          <view>
            <view class="mb-2">
              {{
                parseTime(
                  recordData?.currentGame?.playerCredentials?.gameCreateDate,
                  "{m}月{d}日 {h}:{i}"
                )
              }}
            </view>
            <view>
              <text class="mr-2 ml-4 greenRound">
                {{
                  levelConfig.game_mod[
                    recordData?.currentGame?.playerCredentials?.queueId
                  ] ?? "新模式"
                }}
              </text>
              <text>
                已开始{{
                  timePassed(
                    recordData?.currentGame?.playerCredentials?.gameCreateDate
                  )
                }}分钟
              </text>
            </view>
          </view>
        </view>
        <view
          v-if="recordData?.curryMap?.gameId"
          class="flex justify-center bg-violet-200 w-full p-2 items-center"
          @click="handleOpenCurrentDetailCorn()"
        >
          <view class="mr-4">
            <HeroAvatar
              :championId="recordData?.curryMap?.championId"
              :size="32"
            />
          </view>
          <view>
            <view class="mb-2">{{ recordData?.curryMap?.titleTime }}</view>
            <view>
              <view class="mr-2 ml-4 greenRound">
                <view v-html="replaceStrings(recordData?.curryMap?.title)"></view>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="max-w-7xl mx-auto mt-4 bg-white shadow-md rounded-lg">
      <!-- 云顶历史总览：总局数 / 匹配模式 / 总第一名 / 总前三，用进度条直观展示 -->
      <view
        v-if="tftHistoryStats"
        class="w-full px-3 sm:px-6 pt-3 mb-4"
      >
        <view class="text-sm font-semibold text-gray-600 mb-2">云顶历史总览</view>
        <view class="space-y-3">
          <!-- 总局数 -->
          <view class="flex items-center">
            <view class="w-20 text-xs text-gray-500 shrink-0">
              <view>总局数</view>
              <view class="text-blue-500 font-semibold">
                {{ tftHistoryStats.totalNum }}场
              </view>
            </view>
            <view class="flex-1 ml-2">
              <view class="text-xs text-gray-400 mb-1">
                前三率 {{ tftHistoryStats.top3RateTotal }}%
              </view>
              <uv-line-progress
                :percentage="Number(tftHistoryStats.top3RateTotal)"
                activeColor="#6b7280"
              ></uv-line-progress>
            </view>
          </view>
          <!-- 匹配模式 -->
          <view v-if="tftHistoryStats.matchMode" class="flex items-center">
            <view class="w-20 text-xs text-gray-500 shrink-0">
              <view>匹配模式</view>
              <view class="text-blue-500 font-semibold">
                {{ tftHistoryStats.matchMode.total }}场
              </view>
            </view>
            <view class="flex-1 ml-2">
              <view class="text-xs text-gray-400 mb-1">
                前三 {{ tftHistoryStats.matchMode.top3 }}次 / 前三率 {{ tftHistoryStats.matchMode.topThreeRate }}%
              </view>
              <uv-line-progress
                :percentage="Number(tftHistoryStats.matchMode.topThreeRate)"
                activeColor="#3b82f6"
              ></uv-line-progress>
            </view>
          </view>
          <!-- 总第一名 -->
          <view class="flex items-center">
            <view class="w-20 text-xs text-gray-500 shrink-0">
              <view>总第一名</view>
              <view class="text-blue-500 font-semibold">
                {{ tftHistoryStats.totalTop1 }}次
              </view>
            </view>
            <view class="flex-1 ml-2">
              <view class="text-xs text-gray-400 mb-1">
                第一名率 {{ tftHistoryStats.top1RateTotal }}%
              </view>
              <uv-line-progress
                :percentage="Number(tftHistoryStats.top1RateTotal)"
                activeColor="#d4a017"
              ></uv-line-progress>
            </view>
          </view>
          <!-- 总前三 -->
          <view class="flex items-center">
            <view class="w-20 text-xs text-gray-500 shrink-0">
              <view>总前三</view>
              <view class="text-blue-500 font-semibold">
                {{ tftHistoryStats.totalTop3 }}次
              </view>
            </view>
            <view class="flex-1 ml-2">
              <view class="text-xs text-gray-400 mb-1">
                前三率 {{ tftHistoryStats.top3RateTotal }}%
              </view>
              <uv-line-progress
                :percentage="Number(tftHistoryStats.top3RateTotal)"
                activeColor="#8b5cf6"
              ></uv-line-progress>
            </view>
          </view>
        </view>
      </view>

      <!-- 没有任何排位/模式数据时整块隐藏，避免只剩一条空标题 -->
      <view
        v-if="queueRows.length"
        class="w-full bg-gray-400 text-center text-white text-sm p-1"
      >
        排位
      </view>

      <!-- 排位队列与对局模式共用一个网格，避免模式卡片单独换行 -->
      <view
        v-if="queueRows.length"
        class="grid py-3 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
      >
        <view
          v-for="item in queueRows"
          :key="item.key"
          class="flex items-center p-2 mx-3 flex-wrap bg-gray-50 text-sm"
        >
          <template v-if="item.kind === 'rank'">
          <view class="flex items-center w-full">
            <img class="w-6 h-6 rounded-lg" :src="getDanImg(item)" alt="" />
            <text class="ml-2">{{ item.label }}</text>
            <text
              class="ml-2 text-white px-1 rounded"
              :style="{ background: getRanks(item.tier) }"
            >
              {{ item.tier }}
            </text>
          </view>

          <view class="mt-1">
            <!-- 地址4~9 的排位队列 losses 恒为 0，此时不展示场次/胜率，胜负只显示胜场 -->
            <text
              class="mr-3"
              v-if="item.total !== undefined && item.losses > 0"
            >
              场次
              <text class="text-blue-500">{{ item.total }}</text>
            </text>
            <text class="mr-3" v-if="item.tier !== '未定级'">
              胜点
              <text class="text-blue-500">{{ item.leaguePoints }}</text>
            </text>
            <text class="mr-3" v-if="item.losses > 0">
              胜/负
              <text class="text-blue-500">{{ item.wins }}/{{ item.losses }}</text>
            </text>
            <text class="mr-3" v-else>
              胜场
              <text class="text-blue-500">{{ item.wins }}</text>
            </text>
            <text v-if="item.rate && item.losses > 0">
              胜率
              <text class="text-blue-500">{{ item.rate }}</text>
              %
            </text>
          </view>

          <!-- 地址5/6 额外字段：连胜/距下一段/定位赛进度/累计胜点/历史最高段位 -->
          <view class="mt-1" v-if="item.winStreak !== undefined">
            <text class="mr-3" v-if="item.winStreak">
              连胜
              <text class="text-blue-500">{{ item.winStreak }}</text>
            </text>
            <text class="mr-3" v-if="item.tier !== '未定级' && item.nextPoints">
              距下一段
              <text class="text-blue-500">{{ item.nextPoints }}</text>
            </text>
            <text class="mr-3" v-else-if="item.provisionalThreshold">
              定位赛
              <text class="text-blue-500"
                >{{ item.provisionalRemaining }}/{{
                  item.provisionalThreshold
                }}</text
              >
            </text>
            <text class="mr-3" v-if="item.cumulativeLp">
              累计胜点
              <text class="text-blue-500">{{ item.cumulativeLp }}</text>
            </text>
            <text class="mr-3" v-if="item.highestTier">
              最高
              <text class="text-blue-500"
                >{{ item.highestTier }}{{ item.highestRank }}</text
              >
            </text>
          </view>
          </template>

          <!-- 对局模式行（匹配赛/恭喜发财等）：来自本次对局统计 -->
          <template v-else>
            <view class="flex items-center w-full">
              <img class="w-6 h-6 rounded-lg" :src="getDanImg(item)" alt="" />
              <text class="ml-2">{{ item.type }}</text>
              <text
                v-if="item.tier && item.tier !== '-'"
                class="ml-2 text-white px-1 rounded"
                :style="{ background: getRanks(item.tier) }"
              >
                {{ item.tier }}
              </text>
            </view>

            <view class="mt-1">
              <text>
                总场次
                <text class="text-blue-500">{{ item.total }}</text>
                场
              </text>

              <text class="mr-3" v-if="item.winPoint !== undefined">
                胜点
                <text class="text-blue-500">{{ item.winPoint }}</text>
              </text>
              <text>
                第一名率
                <text class="text-blue-500">{{ item.top1Rate }}</text>
                %
              </text>
            </view>
          </template>
        </view>
      </view>

      <!-- 历史最高段位 & 当前赛季段位 -->
      <view
        v-if="tftSeasonHighlights"
        class="flex flex-wrap items-center gap-3 px-3 sm:px-6 py-3 text-sm"
      >
        <!-- 历史最高段位 + 胜点 -->
        <view
          v-if="tftSeasonHighlights.maxTier"
          class="flex items-center bg-amber-50 rounded px-3 py-1"
        >
          <img
            class="w-5 h-5 rounded mr-1"
            :src="getRankImage(tftSeasonHighlights.maxTier)"
            alt=""
          />
          <text class="text-gray-500">历史最高</text>
          <text
            class="ml-2 text-white px-1 rounded"
            :style="{ background: getRanks(tftSeasonHighlights.maxTier) }"
          >
            {{ tftSeasonHighlights.maxTier }}{{ tftSeasonHighlights.maxQueue }}
          </text>
          <text
            v-if="tftSeasonHighlights.maxPoint"
            class="ml-2 text-blue-500"
          >
            {{ tftSeasonHighlights.maxPoint }}
          </text>
        </view>
        <!-- 当前赛季段位 -->
        <view
          v-if="tftSeasonHighlights.nowSeasonTier"
          class="flex items-center bg-indigo-50 rounded px-3 py-1"
        >
          <img
            class="w-5 h-5 rounded mr-1"
            :src="getRankImage(tftSeasonHighlights.nowSeasonTier)"
            alt=""
          />
          <text class="text-gray-500">{{ tftSeasonHighlights.nowSeasonType }}</text>
          <text
            class="ml-2 text-white px-1 rounded"
            :style="{ background: getRanks(tftSeasonHighlights.nowSeasonTier) }"
          >
            {{ tftSeasonHighlights.nowSeasonTier }}{{ tftSeasonHighlights.nowSeasonQueue }}
          </text>
          <text class="ml-2 text-blue-500">
            胜点{{ tftSeasonHighlights.nowSeasonWinPoint }}
          </text>
        </view>
      </view>

      <!-- 颜色展示 -->
      <!-- <view class="flex p-2">
        <view class="flex items-center mr-2" v-for="(item, index) in ranks" :key="index">
          <view class="w-4 h-4 mr-2" :style="{ background: item.color }"></view>
          {{ item.name }}
        </view>
      </view> -->

      <!-- 近十场排名走势（地址6：基于本次拉取的场次，旧 → 新） -->
      <view v-if="tftSummary.recentTrend?.length" class="px-3 pb-3">
        <view class="flex items-center justify-between text-sm mb-2">
          <text class="font-semibold">
            近{{ tftSummary.recentTrend.length }}场走势
          </text>
          <text class="text-xs text-gray-500">
            平均排名 {{ tftSummary.avgPlacement }}
          </text>
        </view>
        <view class="flex items-end">
          <view
            v-for="(item, index) in tftSummary.recentTrend"
            :key="index"
            class="flex-1 flex flex-col items-center mx-0.5"
          >
            <text class="text-xs mb-1" :style="{ color: trendColor(item.placement) }">
              {{ item.placement }}
            </text>
            <view
              class="w-full rounded-t"
              :style="{
                height: trendHeight(item.placement),
                background: trendColor(item.placement),
              }"
            ></view>
          </view>
        </view>
      </view>

      <!-- 赛季分布（地址6：只能统计本次已拉取的场次） -->
      <view v-if="tftSummary.setStats?.length" class="px-3 pb-3">
        <view class="flex items-center justify-between text-sm mb-2">
          <text class="font-semibold">赛季分布</text>
          <text class="text-xs text-gray-500">
            最近 {{ recordData.totalGames }} 场
          </text>
        </view>
        <view
          v-for="item in tftSummary.setStats"
          :key="item.key"
          class="mb-2"
        >
          <view class="flex items-center justify-between text-xs">
            <text class="truncate mr-2">{{ item.label }}</text>
            <text class="text-blue-500 shrink-0">{{ item.total }}场</text>
          </view>
          <view class="flex items-center justify-between text-xs text-gray-500 mt-1">
            <text>第一名率 {{ item.top1Rate }}%</text>
            <text>前三率 {{ item.top3Rate }}%</text>
          </view>
          <uv-line-progress
            class="mt-1"
            :percentage="Number(item.top3Rate)"
            activeColor="#8b5cf6"
          ></uv-line-progress>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, toRefs, watch } from "vue";
import { useRouter } from "vue-router";
import LolAvartar from "@/components/LolAvartar.vue";
import { getRankEloInfo } from "@/axios/api.js";
import { levelConfig, areaMap } from "@/utils/area.js";
import { getRankImage } from "@/utils/rankImage.js";
import {
  getSign,
  parseTime,
  timePassed,
  navigateToWithLimit,
  replaceStrings,
} from "@/utils/auth";
import { userHistoryStore } from "@/stores/userHistory";
import { slimYundingList } from "@/utils/yundingCache";
import HeroAvatar from "@/components/HeroAvatar.vue";
// import useRewardedVideoAd from "@/useHooks/use_rewarded_video_ad";
// const { initVideoAd, showVideoAd } = useRewardedVideoAd();


const showTips = ref(uni.getStorageSync("showTips"));
const props = defineProps({
  recordData: Object,
});
const { recordData } = toRefs(props);

// watch(
//   props,
//   () => {
//     initVideoAd();
//   },
//   { immediate: true, deep: true }
// );

const dataRankEloNum = ref("");
const loading = ref(false);

function getDanImg(item) {
  return getRankImage(item.tier);
}

const ranks = [
  { name: "黑铁", color: "#6A4F4B" },
  { name: "青铜", color: "#CD7F32" },
  { name: "白银", color: "#c3d4c9" },
  { name: "黄金", color: "#FFD700" },
  { name: "铂金", color: "#40E0D0" },
  { name: "翡翠", color: "#00916E" },
  { name: "钻石", color: "#338055" },
  { name: "大师", color: "#A250F5" },
  { name: "宗师", color: "#800080" },
  { name: "王者", color: "#FF0000" },
];

const getRanks = tier => {
  // 未知段位（如新赛季 WOOD）回落灰色，避免白字透明底看不清
  return ranks.find(item => item.name === tier?.slice(0, 2))?.color || "#9ca3af";
};

// 排位队列与对局模式合并成一个网格数据源：
// 队列在前（单双排/灵活组排/云顶排位…），对局模式在后（匹配赛/恭喜发财…），
// 避免模式卡片另起一个网格而单独换行
// JADE_RANKED_SOLO_5X5 是旧单双排队列，排位区块统一不展示
const HIDDEN_RANK_QUEUE_RE = /jade_ranked_solo/i;
const queueRows = computed(() => {
  const rankRows = (recordData.value?.rankedQueues || [])
    .filter(
      item =>
        !HIDDEN_RANK_QUEUE_RE.test(
          String(item?.queueType || item?.label || "")
        )
    )
    .map(item => ({
      ...item,
      kind: "rank",
      key: `rank-${item.queueType}`,
    }));
  const mapOneInfoList = recordData.value?.battleInfo?.mapOneInfoList;
  const modeRows = (Array.isArray(mapOneInfoList) ? mapOneInfoList : [])
    .filter(item => item.total > 0)
    .map((item, index) => ({
      ...item,
      kind: "mode",
      key: `mode-${item.type || index}`,
    }));
  return [...rankRows, ...modeRows];
});

// 云顶历史总览数据（地址1 seasonInfoMap）
// yundingDataProcessing 会把 battleInfo 展开到顶层，所以 seasonInfoMap 可能
// 在 recordData.seasonInfoMap 或 recordData.battleInfo.seasonInfoMap，两个路径都兼容
const tftHistoryStats = computed(() => {
  const s =
    recordData.value?.seasonInfoMap ||
    recordData.value?.battleInfo?.seasonInfoMap;
  if (!s) return null;
  const totalTop1 = Number(s.totalTop1) || 0;
  const totalTop3 = Number(s.totalTop3) || 0;
  const totalNum = Number(s.totalNum) || 0;
  if (!totalTop1 && !totalTop3 && !totalNum) return null;
  // 从 mapOneInfoList 中取匹配模式统计
  const mapOneInfoList =
    recordData.value?.mapOneInfoList ||
    recordData.value?.battleInfo?.mapOneInfoList;
  const matchModeItem = Array.isArray(mapOneInfoList)
    ? mapOneInfoList.find(
        v => v.type === "匹配模式" || v.type === "经典对局"
      )
    : undefined;
  return {
    totalTop1,
    totalTop3,
    top1RateTotal: s.top1RateTotal ?? 0,
    top3RateTotal: s.top3RateTotal ?? 0,
    totalNum,
    matchMode: matchModeItem
      ? {
          total: matchModeItem.total ?? 0,
          top1: matchModeItem.top1 ?? 0,
          top3: matchModeItem.top3 ?? 0,
          topThreeRate: matchModeItem.topThreeRate ?? 0,
        }
      : null,
  };
});

// 排位亮点：历史最高段位/胜点 + 当前赛季段位
const tftSeasonHighlights = computed(() => {
  const s =
    recordData.value?.seasonInfoMap ||
    recordData.value?.battleInfo?.seasonInfoMap;
  if (!s) return null;
  const maxTier = String(s.maxTier || "").trim();
  const nowSeason = s.nowSeason || {};
  // tierId 255 = 未定级，不展示段位
  const nowSeasonTierRaw = String(nowSeason.tier || "").trim();
  const nowSeasonTier =
    nowSeason.tierId === 255 || !nowSeasonTierRaw ? "" : nowSeasonTierRaw;
  if (!maxTier && !nowSeasonTier) return null;
  return {
    maxTier,
    maxQueue: s.maxQueue || "",
    maxPoint: s.maxPoint || "",
    nowSeasonTier,
    nowSeasonQueue: nowSeason.queue || "",
    nowSeasonType: nowSeason.type || "",
    nowSeasonWinPoint: nowSeason.winPoint ?? 0,
  };
});

// 近十场走势与赛季分布（目前仅地址6 提供）
const tftSummary = computed(() => recordData.value?.tftSummary || {});

// 名次 → 走势柱颜色（1金 2银 3铜 4蓝 5名后灰）
function trendColor(placement) {
  const index = Number(placement);
  if (index === 1) return "#d4a017";
  if (index === 2) return "#8a9bb5";
  if (index === 3) return "#b87333";
  if (index === 4) return "#1f71b7";
  return "#9ca3af";
}

// 名次 → 走势柱高度（第1名最高，第8名最矮）
function trendHeight(placement) {
  const index = Math.min(Math.max(Number(placement) || 8, 1), 8);
  return `${(9 - index) * 8 + 8}px`;
}

// 性别统一转成中文（部分接口原始返回 ♂/♀，其他链路可能是 1/2、M/F）
function genderText(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "♂" || ["1", "m", "male", "男"].includes(text)) return "男";
  if (text === "♀" || ["2", "f", "female", "女"].includes(text)) return "女";
  return "";
}

const descriptionItems = computed(() => [
  { label: "等级", value: recordData.value.level },
  {
    label: "大区",
    value:
      recordData.value.areaName ||
      recordData.value.battleInfo?.areaName ||
      areaMap[recordData.value?.areaId || recordData.value?.battleInfo?.areaId]
        ?.name,
  },
  { label: "在线", value: recordData.value.onlineText },
  { label: "性别", value: genderText(recordData.value.gender) },
  {
    label: "最近IP",
    value: recordData.value.latestLocation
      ? `${recordData.value.latestLocation}${
          recordData.value.ipUpdateTime
            ? ` ${recordData.value.ipUpdateTime}`
            : ""
        }`
      : "",
  },
  { label: "云顶段位", value: recordData.value.tftCareer?.rankInfo },
  { label: "云顶场次", value: recordData.value.tftCareer?.totalGames },
  {
    label: "云顶前四",
    value: recordData.value.tftCareer?.top4Count
      ? `${recordData.value.tftCareer.top4Count} 次`
      : "",
  },
  {
    label: "云顶平均排名",
    value: recordData.value.tftCareer?.recentRank,
  },
  {
    label: "最高段位",
    value: recordData.value.battleInfo?.seasonInfoMap?.maxTier
      ? `${recordData.value.battleInfo?.seasonInfoMap?.maxTier}${recordData.value.battleInfo?.seasonInfoMap?.maxQueue}`
      : "",
  },
  { label: "综合评价", value: recordData.value.message },
  { label: "总局数", value: recordData.value.totalGames },
  { label: "赢", value: recordData.value.wins },
  { label: "输", value: recordData.value.losses },
  {
    label: "胜率",
    // 没有场次数据时 rate 为空，不能拼成孤零零的「%」
    value: recordData.value.rate ? `${recordData.value.rate}%` : "",
  },
  { label: "MVP", value: recordData.value.mvp },
  { label: "SVP", value: recordData.value.svp },
  { label: "开黑次数", value: recordData.value.blackoutTimes },
  { label: "首场时间", value: recordData.value.startTime },
  { label: "末场时间", value: recordData.value.endTime },
  {
    label: "开黑胜率",
    value: recordData.value.blackoutTimes
      ? `${(
          (recordData.value.blackoutWins / recordData.value.blackoutTimes) *
          100
        ).toFixed(2)}%`
      : "",
  },
  {
    label: "二黑",
    value: recordData.value.twoBlack
      ? `${recordData.value.twoBlackWins}/${recordData.value.twoBlack} (${(
          (recordData.value.twoBlackWins / recordData.value.twoBlack) *
          100
        ).toFixed(0)}%)`
      : "",
  },
  {
    label: "三黑",
    value: recordData.value.threeBlack
      ? `${recordData.value.threeBlackWins}/${recordData.value.threeBlack} (${(
          (recordData.value.threeBlackWins / recordData.value.threeBlack) *
          100
        ).toFixed(0)}%)`
      : "",
  },
  {
    label: "四黑",
    value: recordData.value.fourBlack
      ? `${recordData.value.fourBlackWins}/${recordData.value.fourBlack} (${(
          (recordData.value.fourBlackWins / recordData.value.fourBlack) *
          100
        ).toFixed(0)}%)`
      : "",
  },
  {
    label: "五黑",
    value: recordData.value.fiveBlack
      ? `${recordData.value.fiveBlackWins}/${recordData.value.fiveBlack} (${(
          (recordData.value.fiveBlackWins / recordData.value.fiveBlack) *
          100
        ).toFixed(0)}%)`
      : "",
  },
  // {
  //   label: '全部大乱斗',
  //   value: recordData.value.allChaotic
  //     ? `${recordData.value.allChaotic.wins - recordData.value.allChaotic.losses}净胜场 / ${recordData.value.allChaotic.wins} 胜 / ${recordData.value.allChaotic.losses} 负 / ${recordData.value.allChaotic.rate} 胜率`
  //     : 'N/A'
  // }
  {
    label: "战绩隐藏",
    value: recordData.value.publicInfo
      ? recordData.value.publicInfo === "未知"
        ? "隐藏"
        : recordData.value.publicInfo
      : recordData.value.privacy
        ? recordData.value.privacy === "PUBLIC"
          ? "公开"
          : "隐藏"
        : "",
  },
]);

const router = useRouter();

const historyStore = userHistoryStore();
function handleOpenHistory() {
  uni.setStorageSync("showTips", 1);
  showTips.value = 1;
  historyStore.setHistoryList(recordData.value);
  // 持久化列表数据到 localStorage（精简后只保留页面用到的字段）
  uni.setStorageSync("yundingListCache", JSON.stringify(slimYundingList(recordData.value)));
  navigateToWithLimit({
    url: "/pages/history/yundingIndex?source=card",
  });
}
// function handleOpenHistory() {
//   /* #ifdef MP-WEIXIN */
//   showVideoAd(() => {
//     console.log("用户完整观看了广告，给予奖励2");
//     uni.setStorageSync("showTips", 1);
//     showTips.value = 1;
//     historyStore.setHistoryList(recordData.value);
//     navigateToWithLimit({
//       url: "/pages/history/yundingIndex",
//     });
//   });
//   /* #endif */
//   /* #ifdef H5 */
//   uni.setStorageSync("showTips", 1);
//   showTips.value = 1;
//   historyStore.setHistoryList(recordData.value);
//   navigateToWithLimit({
//     url: "/pages/history/yundingIndex",
//   });
//   /* #endif */
// }

// 跳转到实时战绩
function handleOpenCurrentDetail() {
  console.log("运行22");
  historyStore.setHistoryList(recordData.value);
  historyStore.setHistoryDetail(recordData.value?.currentGame);
  navigateToWithLimit({
    url: "/pages/history/currentDetail",
  });
}
// 跳转到实时战绩玉米
function handleOpenCurrentDetailCorn() {
  historyStore.setHistoryList(recordData.value);
  historyStore.setHistoryDetail(recordData.value?.curryMap);
  navigateToWithLimit({
    url: "/pages/history/currentDetailCorn",
  });
}
</script>
<style lang="scss" scoped>
:deep(.uv-line-progress-bar__innerText) {
  font-weight: 600;
}
:deep(.uv-line-progress-bar__outer) {
  border-radius: 0 !important;
  background: #8ed3de;
}
:deep(.uv-line-progress-bar__inner) {
  border-radius: 0 !important;
  background: linear-gradient(
    to right,
    rgba(0, 141, 173, 1),
    rgba(0, 225, 162, 1)
  );
}

.greenRound {
  position: relative;

  &::before {
    content: "";
    position: absolute;
    top: 12rpx;
    left: -26rpx;
    width: 16rpx;
    height: 16rpx;
    background-color: #18a058;
    border-radius: 50%;
    animation: indicatorpulse 4s infinite;
  }
}

@keyframes indicatorpulse {
  0% {
    box-shadow: 0 0 #5fbc21;
  }

  20% {
    box-shadow: 0 0 0 10px #0f00;
  }

  to {
    box-shadow: 0 0 #0f00;
  }
}

.tooltips {
  opacity: 1;
  position: absolute;
  top: 0px;
  z-index: 10071;
  left: -50px;
  margin-top: -44px;
  transition: opacity 0.3s ease-out, -webkit-transform ease-out,
    transform ease-out;
  transform-origin: 50% 50%;
  display: flex;
  justify-content: center;

  .tooltipsText {
    background-color: #060607;
    border-radius: 5px;
    padding: 11px 13px;
    font-size: 13px;
    color: #fff;
    width: max-content;
  }

  .tooltipsArrow {
    position: absolute;
    background-color: #060607;
    width: 14px;
    height: 14px;
    bottom: -4px;
    transform: rotate(45deg);
    border-radius: 2px;
    z-index: -1;
  }
}
</style>
