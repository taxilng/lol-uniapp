<template>
  <view
    class="record-item p-1 relative bg-white shadow-md rounded-lg"
    :class="{
      'border-solid border-x border-y border-rose-400':
        activeTab?.name === '总胜场' && item.totalGames === 0,
      'border-solid border-x border-y border-green-400': isCurrentMonth(
        item.startTime
      ),
    }"
  >
    <!-- <el-icon
      class="record-close !absolute -top-1 -left-1 text-black !w-5 !h-5 z-10 bg-slate-300 rounded hover:opacity-80 cursor-pointer"
      @click="delItem"
    >
    </el-icon> -->
    <view
      class="record-close !absolute -top-1 -left-1 text-black !w-5 !h-5 z-10 rounded hover:opacity-80 cursor-pointer"
      v-if="editStatus"
    >
      <uv-icon name="close-circle-fill" size="24" @click="delItem"></uv-icon>
    </view>

    <view class="absolute top-0 right-0 flex items-center">
      <!-- <text class="text-sm">{{ activeTab.name }}排名</text> -->
      <text
        class="ml-2 bg-red-500 text-white w-8 h-8 flex items-center justify-center rounded-tr-lg"
      >
        {{ getRanking(item, index) }}
      </text>
    </view>

    <view class="flex items-center" @click="handleOpenHistory">
      <view class="cursor-pointer avartarBox">
        <view
          v-if="item.currentGame?.gameName || item.curryMap?.gameId"
          class="greenRound"
        ></view>
        <LolAvartar :size="40" :iconId="item.iconId" />
      </view>

      <view class="ml-2 flex-1 min-w-0">
        <view class="font-medium">
          <text class="text-base text-gray-900 cursor-pointer">
            {{ item.name }}
          </text>
          <text class="text-xs ml-2 text-gray-400">
            <template v-if="mode === 'mini'">
              {{
                item.onlineInfo === null
                  ? item.effectiveCompetition?.[0]?.titleTime?.slice(0, 11)
                  : item.onlineInfo?.length < 10
                  ? item.onlineInfo
                  : item.onlineInfo?.length === 19
                  ? item.onlineInfo?.slice(5, 16)
                  : item.onlineInfo?.split("(")?.[1]?.slice(5, 16)
              }}
            </template>
            <!-- level 无数据（接口未返回等级）时整段隐藏，避免只显示孤零零的 V -->
            <template v-else-if="item.level">V{{ item.level }}</template>
          </text>
        </view>
        <view v-if="mode === 'mini' && activeTab?.name?.includes('黑')">
          <text class="mt-1 text-xs mr-2">
            黑胜: {{ item.blackoutWins * 2 - item.blackoutTimes }}
          </text>
          <text class="mt-1 text-xs mr-2">
            胜率:
            {{
              `${((item.blackoutWins / item.blackoutTimes) * 100).toFixed(2)}%`
            }}
          </text>
          <text class="mt-1 text-xs">
            开黑C:
            {{
              `${item.blackMvp + item.blackSvp}/${item.blackoutTimes} (${(
                ((item.blackMvp + item.blackSvp) / item.blackoutTimes) *
                100
              ).toFixed(2)}%)`
            }}
          </text>
        </view>
        <view
          class="mt-1 text-xs"
          v-if="mode === 'mini' && !activeTab?.name?.includes('黑')"
        >
          <text
            class="mt-1 text-xs mr-2"
            v-if="item.wins !== undefined && item.losses !== undefined"
          >
            胜: {{ item.wins - item.losses }}
          </text>
          <text v-if="!isNewChain" class="mt-1 text-xs mr-2">
            胜率: {{ `${item.rate}%` }}
          </text>
          <text v-if="isNewChain && item.totalGames !== undefined" class="mt-1 text-xs mr-2">
            总场次: {{ item.totalGames }}
          </text>
          <text
            v-if="item.totalGames && (item.mvp !== undefined || item.svp !== undefined)"
            class="mt-1 text-xs mr-2"
          >
            总CARRY:
            {{
              `${(item.mvp || 0) + (item.svp || 0)}/${item.totalGames} (${(
                (((item.mvp || 0) + (item.svp || 0)) / item.totalGames) *
                100
              ).toFixed(2)}%)`
            }}
          </text>
          <text
            v-if="isNewChain && item.avgDamageShareOfTeam"
            class="mt-1 text-xs mx-1"
          >
            输: {{ (item.avgDamageShareOfTeam * 100).toFixed(0) }}%
          </text>
          <view
            v-if="isNewChain"
            class="inline"
          >
            <view v-if="item.damageMax" class="inline-block">
              <i class="mr-1 honor16 honor16-hurt2"></i>
              {{ percentageConversion(item.damageMax) }}
            </view>
            <view v-if="item.defenseMax" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-hurt"></i>
              {{ percentageConversion(item.defenseMax) }}
            </view>
            <view v-if="item.killsMax" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-kill"></i>
              {{ percentageConversion(item.killsMax) }}
            </view>
            <view v-if="item.assistsMax" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-attack"></i>
              {{ percentageConversion(item.assistsMax) }}
            </view>
            <view v-if="item.pentaKills" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-kill5"></i>
              {{ item.pentaKills }}
            </view>
            <view v-if="item.quadraKills" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-kill4"></i>
              {{ item.quadraKills }}
            </view>
            <view v-if="item.tripleKills" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-kill3"></i>
              {{ item.tripleKills }}
            </view>
            <view v-if="item.godLike" class="inline-block">
              <i class="mr-1 ml-2 honor16 honor16-god"></i>
              {{ item.godLike }}
            </view>
            <view v-if="item.healMax" class="inline-block">
              <text class="mr-1 ml-2 text-green-500 font-bold">奶</text>
              {{ percentageConversion(item.healMax) }}
            </view>
            <view v-if="item.mvp" class="inline-block">
              <i class="mr-1 ml-2 icon-mvp"></i>
              {{ item.mvp }}
            </view>
            <view v-if="item.svp" class="inline-block">
              <i class="mr-1 ml-2 icon-svp"></i>
              {{ item.svp }}
            </view>
          </view>
        </view>
        <view v-if="mode !== 'mini'" class="mt-1 text-xs">
          在线时间:
          {{
            item.onlineInfo === null
              ? item.effectiveCompetition?.[0]?.titleTime?.slice(0, 11)
              : item.onlineInfo
          }}
        </view>
      </view>
    </view>

    <view
      class="mt-2 text-sm text-gray-500"
      v-show="['normal', 'detailed'].includes(mode)"
    >
      <view class="mt-2" v-if="!isNewChain && mode === 'detailed'">
        <view
          class="message-detail text-black"
          v-html="normalizeRecordHtml(item.message)"
        ></view>
        <view
          class="message-detail text-black mt-4"
          v-html="normalizeRecordHtml(item.messageDetail)"
        ></view>
      </view>
      <PlayerAssets
        v-if="mode === 'detailed' && item.assets"
        class="mt-2"
        :assets="item.assets"
        :openId="item.openId || item.battleInfo?.openId"
        :areaId="item.areaId || item.battleInfo?.areaId"
        :praise="item.praise ?? item.battleInfo?.praise"
      />
      <view class="flex flex-wrap text-sm text-gray-500 gap-2 mt-2">
        <view
          v-for="(info, key) in userInfos"
          :key="key"
          class="flex items-center"
        >
          <text class="whitespace-nowrap">{{ info.label }}:</text>
          <text class="ml-2 text-blue-400">{{ info.value }}</text>
        </view>
      </view>
      <CareerSummary
        v-if="mode === 'detailed' && item.career"
        class="mt-3"
        :career="item.career"
      />
      <!-- 时间段统计分析（地址1-7 全链路） -->
      <view
        v-if="mode === 'detailed' && timeSlotStats.length"
        class="mt-3 p-2 bg-gray-50 rounded-lg"
        @click="timeSlotPopupRef?.open()"
      >
        <view class="text-xs font-medium text-gray-600 mb-1">
          时间段分析
          <text class="text-xs text-gray-400 ml-1">点击查看详情</text>
        </view>
        <view class="flex gap-1">
          <view
            v-for="(slot, idx) in timeSlotStats"
            :key="idx"
            class="flex-1 flex flex-col items-center p-1 bg-white rounded"
          >
            <text class="text-xs text-gray-500">{{ slot.label }}</text>
            <text
              class="text-sm font-bold"
              style="margin-top: 2px;"
              :class="slot.count > 0 ? 'text-blue-500' : 'text-gray-300'"
            >
              {{ slot.count }}场
            </text>
            <text class="text-xs text-gray-400">{{ slot.percent }}%</text>
          </view>
        </view>
      </view>
      <!-- 时间段详情弹窗 -->
      <uv-popup ref="timeSlotPopupRef" mode="center" :customStyle="{ width: '100vw', maxWidth: '500px' }">
        <view class="w-full px-2 py-4">
          <view class="text-base font-bold text-gray-800 mb-3 text-center">对局时间段分布（0-23点）</view>
          <view class="relative w-full" style="height: 220px;">
            <view class="absolute left-0 top-5 bottom-6 flex flex-col justify-between text-xs text-blue-500" style="width: 24px;">
              <text>{{ hourlyMaxCount }}</text>
              <text>{{ hourlyMaxCount / 2 }}</text>
              <text>0</text>
            </view>
            <view class="absolute top-5 bottom-6 flex flex-col justify-between text-xs text-green-500 text-right" style="right: 8px; width: 44px; padding-right: 4px;">
              <text>{{ hourlyMaxPercent }}%</text>
              <text>{{ (hourlyMaxPercent / 2).toFixed(1) }}%</text>
              <text>0%</text>
            </view>
            <view class="absolute left-7 right-14 top-5 bottom-6 flex items-end justify-between" style="gap: 4px;">
              <view
                v-for="b in 12"
                :key="b"
                class="relative flex-1 flex items-end justify-center"
                style="min-width: 0; height: 100%;"
              >
                <text
                  v-if="hourlyPairStats[b-1].count > 0"
                  class="absolute text-xs text-blue-600 whitespace-nowrap"
                  :style="{ bottom: 'calc(' + (hourlyPairStats[b-1].count / hourlyMaxCount * 100).toFixed(2) + '% + 2px)' }"
                >{{ hourlyPairStats[b-1].count }}</text>
                <view
                  class="bg-blue-400 rounded-t transition-all"
                  style="width: 70%;"
                  :style="{ height: hourlyPairStats[b-1].count > 0 ? (hourlyPairStats[b-1].count / hourlyMaxCount * 100) + '%' : '0px', minHeight: hourlyPairStats[b-1].count > 0 ? '4px' : '0px' }"
                ></view>
              </view>
            </view>
            <view class="absolute left-7 right-14 bottom-0 flex justify-between text-xs text-gray-400">
              <text v-for="b in 12" :key="b" class="flex-1 text-center">{{ (b-1)*2 }}</text>
            </view>
          </view>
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
            <uv-button text="关闭" type="primary" size="small" @click="timeSlotPopupRef?.close()" />
          </view>
        </view>
      </uv-popup>
      <template v-if="isNewChain && mode === 'detailed'">
        <view class="flex flex-wrap mt-1 text-sm">
          <view v-if="item.damageMax">
            <i class="mr-1 ml-2 honor16 honor16-hurt2"></i>
            {{ percentageConversion(item.damageMax) }}
          </view>
          <view v-if="item.defenseMax">
            <i class="mr-1 ml-2 honor16 honor16-hurt"></i>
            {{ percentageConversion(item.defenseMax) }}
          </view>
          <view v-if="item.killsMax">
            <i class="mr-1 ml-2 honor16 honor16-kill"></i>
            {{ percentageConversion(item.killsMax) }}
          </view>
          <view v-if="item.assistsMax">
            <i class="mr-1 ml-2 honor16 honor16-attack"></i>
            {{ percentageConversion(item.assistsMax) }}
          </view>
          <view v-if="item.pentaKills">
            <i class="mr-1 ml-2 honor16 honor16-kill5"></i>
            {{ item.pentaKills }}
          </view>
          <view v-if="item.quadraKills">
            <i class="mr-1 ml-2 honor16 honor16-kill4"></i>
            {{ item.quadraKills }}
          </view>
          <view v-if="item.tripleKills">
            <i class="mr-1 ml-2 honor16 honor16-kill3"></i>
            {{ item.tripleKills }}
          </view>
          <view v-if="item.godLike">
            <i class="mr-1 ml-2 honor16 honor16-god"></i>
            {{ item.godLike }}
          </view>
          <view v-if="item.healMax">
            <text class="mr-1 ml-2 text-green-500 font-bold">奶</text>
            {{ percentageConversion(item.healMax) }}
          </view>
          <view v-if="item.mvp">
            <i class="mr-1 ml-2 icon-mvp"></i>
            {{ item.mvp }}
          </view>
          <view v-if="item.svp">
            <i class="mr-1 ml-2 icon-svp"></i>
            {{ item.svp }}
          </view>
        </view>
        <view
          v-for="(match2, key) in item.yourMatchPlayersList"
          :key="key"
          class="mt-2 flex items-center"
        >
          <uv-tooltip
            customClass="text-base whitespace-nowrap inline-block min-w-44"
            color="#6b7280"
            size="0.875rem"
            :text="`${match2.riotIdGameName}#${match2.riotIdTagline}`"
            overlay
          ></uv-tooltip>
          <!-- <text class="whitespace-nowrap inline-block min-w-44">
            {{ match2.riotIdGameName }}#{{ match2.riotIdTagline }}
          </text> -->
          <text class="ml-2" v-if="match2.teamSession">
            <text class="text-teal-500">友方</text>

            <text class="text-violet-500 ml-1 min-w-9 inline-block">
              {{ `${match2.teamWins}/${match2.teamSession}` }}
            </text>
          </text>
          <text class="ml-2" v-if="match2.opponentSession">
            <text class="text-red-500">敌方</text>
            <text class="text-violet-500 ml-1">
              {{ `${match2.opponentWins}/${match2.opponentSession}` }}
            </text>
          </text>
          <text class="ml-2" v-if="match2.totalGames">
            <text class="text-blue-400">胜</text>
            <text class="text-fuchsia-400 ml-1">
              {{ match2.totalWins * 2 - match2.totalGames }}
            </text>
          </text>
        </view>
      </template>

      <!-- <view v-if="mode === 'detailed'" class="message-detail" v-html="item.messageDetail"></view> -->
    </view>
  </view>
</template>

<script setup>
import { ref, toRefs, computed } from "vue";

import LolAvartar from "@/components/LolAvartar.vue";
import PlayerAssets from "@/components/PlayerAssets.vue";
import CareerSummary from "./CareerSummary.vue";
import { EventBus } from "@/utils/event-bus.js";
import { areaMap } from "@/utils/area.js";
import {
  navigateToWithLimit,
  getBatchBaseUrlName,
  isNewChainBase,
  normalizeRecordHtml,
} from "@/utils/auth";
import { userHistoryStore } from "@/stores/userHistory";

const props = defineProps({
  item: Object,
  index: Number,
  oldIndex: Number,
  mode: String,
  activeTab: Object,
  list: Array,
  editStatus: Boolean,
  dataRange: {
    type: [Object, String],
    default: () => ({}),
  },
});
const emits = defineEmits(["delItem"]);

const { item, mode, activeTab, list, editStatus, dataRange } = toRefs(props);

function parseDateValue(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  const currentYear = new Date().getFullYear();
  const dateText = /^\d{2}-\d{2}$/.test(raw) ? `${currentYear}-${raw}` : raw;
  const date = new Date(dateText.replace(/-/g, "/"));
  return Number.isNaN(date.getTime()) ? null : date;
}

function isCurrentMonth(dateStr) {
  if (activeTab.value?.name !== "总胜场") {
    return false;
  }

  const currentDate = new Date();
  const inputDate = parseDateValue(dateStr);
  if (!inputDate) return false;

  const range = dataRange.value;
  const rangeStart = parseDateValue(
    range && typeof range === "object" ? range.before : range
  );
  if (rangeStart) {
    return inputDate.getTime() >= rangeStart.getTime();
  }

  return (
    inputDate.getFullYear() === currentDate.getFullYear() &&
    inputDate.getMonth() === currentDate.getMonth()
  );
}

const batchBaseUrl = ref(getBatchBaseUrlName());
const isNewChain = computed(() => isNewChainBase(batchBaseUrl.value));

EventBus.on("updateBaseUrl", () => {
  console.log("baseurl地址触发更新哦");
  batchBaseUrl.value = getBatchBaseUrlName();
});

function percentageConversion(val, decimal = 0) {
  if (!item.value.totalGames || item.value.totalGames < 10) {
    return val;
  }
  const pct = ((val / item.value.totalGames) * 100).toFixed(decimal);
  return `${pct}%`;
}

// 兼容旧缓存：缓存瘦身曾遗漏场均 KDA 字段，可按累计数据补算。
function averageStat(average, total, sum) {
  if (average !== undefined && average !== null && average !== "") {
    return average;
  }
  const totalGames = Number(total) || 0;
  if (!totalGames) return 0;
  return +(Number(sum || 0) / totalGames).toFixed(0);
}

function getRanking(item, index) {
  if (isNewChainBase(batchBaseUrl.value)) {
    if (activeTab.value?.name?.includes("总胜场")) {
      return (
        list.value?.findIndex(v => v.netVictoryField === item.netVictoryField) +
        1
      );
    } else if (activeTab.value?.name?.includes("在线时间")) {
      return index + 1;
    }
  } else {
    if (activeTab?.value?.name?.includes("黑胜场")) {
      return (
        list.value?.findIndex(
          v =>
            v.blackoutWins * 2 - v.blackoutTimes ===
            item.blackoutWins * 2 - item.blackoutTimes
        ) + 1
      );
    } else if (activeTab?.value?.name?.includes("总胜场")) {
      return (
        list.value?.findIndex(
          v => v.wins - v.losses === item.wins - item.losses
        ) + 1
      );
    } else if (activeTab?.value?.name?.includes("黑胜率")) {
      const idx = list.value?.findIndex(v => {
        if (v.blackoutTimes && item.blackoutTimes) {
          return (
            v.blackoutWins / v.blackoutTimes ===
            item.blackoutWins / item.blackoutTimes
          );
        } else {
          return false;
        }
      });
      if (idx === -1) {
        return "无";
      } else {
        return idx + 1;
      }
    } else if (activeTab?.value?.name?.includes("黑CARRY")) {
      const idx = list.value?.findIndex(v => {
        if (v.blackoutTimes && item.blackoutTimes) {
          return (
            (v.blackMvp + v.blackSvp) / v.blackoutTimes ===
            (item.blackMvp + item.blackSvp) / item.blackoutTimes
          );
        } else {
          return false;
        }
      });
      if (idx === -1) {
        return "无";
      } else {
        return idx + 1;
      }
    } else {
      return index + 1;
    }
  }
}

// 字段存在且非空（undefined / null / 空字符串视为无数据）
const hasValue = (...vals) =>
  vals.every(v => v !== undefined && v !== null && v !== "");

const userInfos = computed(() =>
  [
    {
      label: "净胜场",
      value: item.value.wins - item.value.losses,
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.wins, item.value.losses),
    },
    {
      label: "开黑净胜场",
      value: item.value.blackoutWins * 2 - item.value.blackoutTimes,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.blackoutWins, item.value.blackoutTimes),
    },
    {
      label: "胜率",
      value: item.value.rate + "%",
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.rate),
    },
    {
      label: "开黑胜率",
      value:
        ((item.value.blackoutWins / item.value.blackoutTimes) * 100).toFixed(
          2
        ) + "%",
      visible:
        mode.value === "detailed" &&
        hasValue(item.value.blackoutWins, item.value.blackoutTimes),
    },
    {
      label: "单排胜率",
      value: (() => {
        const soloGames = item.value.totalGames - item.value.blackoutTimes;
        if (!soloGames) return "0%";
        return (
          ((item.value.wins - item.value.blackoutWins) / soloGames) *
          100
        ).toFixed(2) + "%";
      })(),
      visible:
        mode.value === "detailed" &&
        hasValue(
          item.value.wins,
          item.value.blackoutWins,
          item.value.totalGames,
          item.value.blackoutTimes
        ),
    },
    {
      label: "开黑CARRY",
      value:
        item.value.blackMvp +
        item.value.blackSvp +
        " (" +
        (
          ((item.value.blackMvp + item.value.blackSvp) /
            item.value.blackoutTimes) *
          100
        ).toFixed(2) +
        "%)",
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(
          item.value.blackMvp,
          item.value.blackSvp,
          item.value.blackoutTimes
        ),
    },
    {
      label: "总CARRY",
      value:
        item.value.mvp +
        item.value.svp +
        " (" +
        (
          ((item.value.mvp + item.value.svp) / item.value.totalGames) *
          100
        ).toFixed(2) +
        "%)",
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.mvp, item.value.svp, item.value.totalGames),
    },
    {
      label: "KDA",
      value: `${averageStat(
        item.value.avgkills,
        item.value.totalGames,
        item.value.kills
      )} / ${averageStat(
        item.value.avgDeaths,
        item.value.totalGames,
        item.value.deaths
      )} / ${averageStat(
        item.value.avgAssists,
        item.value.totalGames,
        item.value.assists
      )}`,
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.totalGames),
    },
    {
      label: "伤害占比",
      value: hasValue(item.value.avgDamageShareOfTeam)
        ? (item.value.avgDamageShareOfTeam * 100).toFixed(0) + "%"
        : "",
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.avgDamageShareOfTeam),
    },
    {
      label: "承伤占比",
      value: hasValue(item.value.avgDamageTakenShareOfTeam)
        ? (item.value.avgDamageTakenShareOfTeam * 100).toFixed(0) + "%"
        : "",
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.avgDamageTakenShareOfTeam),
    },
    {
      label: "场均参团率",
      value: hasValue(item.value.avgKillParticipation)
        ? item.value.avgKillParticipation + "%"
        : "",
      visible:
        ["normal", "detailed"].includes(mode.value) &&
        hasValue(item.value.avgKillParticipation),
    },
    {
      label: "连胜/连败",
      value: item.value.currentStreak
        ? (item.value.currentStreak.type === "win" ? "连胜" : "连败") +
          item.value.currentStreak.count
        : "",
      visible:
        ["normal", "detailed"].includes(mode.value) &&
        hasValue(item.value.currentStreak),
    },
    // {
    //   label: '击杀',
    //   value: item.value.avgkills,
    //   visible: mode.value === 'detailed'
    // },
    // {
    //   label: '死亡',
    //   value: item.value.avgDeaths,
    //   visible: mode.value === 'detailed'
    // },
    // {
    //   label: '助攻',
    //   value: item.value.avgAssists,
    //   visible: mode.value === 'detailed'
    // },
    {
      label: "评分",
      value: item.value.avgGame_score,
      visible:
        (mode.value === "detailed" || !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.avgGame_score),
    },
    {
      label: "二黑",
      value: item.value.twoBlackWins + "/" + item.value.twoBlack,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.twoBlackWins, item.value.twoBlack),
    },
    {
      label: "三黑",
      value: item.value.threeBlackWins + "/" + item.value.threeBlack,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.threeBlackWins, item.value.threeBlack),
    },
    {
      label: "四黑",
      value: item.value.fourBlackWins + "/" + item.value.fourBlack,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.fourBlackWins, item.value.fourBlack),
    },
    {
      label: "五黑",
      value: item.value.fiveBlackWins + "/" + item.value.fiveBlack,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.fiveBlackWins, item.value.fiveBlack),
    },
    {
      label: "开黑场次",
      value: item.value.blackoutTimes,
      visible:
        (mode.value === "detailed" || activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.blackoutTimes),
    },
    {
      label: "胜负",
      value: `${item.value.wins ?? 0}/${item.value.losses ?? 0}`,
      visible:
        (["detailed"].includes(mode.value) ||
          !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.wins, item.value.losses),
    },
    {
      label: "有效场次",
      value: item.value.totalGames,
      visible:
        (["detailed"].includes(mode.value) ||
          !activeTab.value.name?.includes("黑")) &&
        hasValue(item.value.totalGames),
    },
    {
      label: "神队友",
      value: (() => {
        if (item.value.yourMatchPlayersList?.length) {
          const firend = item.value.yourMatchPlayersList?.[0];
          if (firend.totalWins * 2 - firend.totalGames > 0) {
            return `${firend.riotIdGameName} 胜${
              firend.totalWins * 2 - firend.totalGames
            }`;
          } else {
            return "无";
          }
        } else {
          return "无";
        }
      })(),
      visible:
        ["normal", "detailed"].includes(mode.value) &&
        !!item.value.yourMatchPlayersList?.length,
    },
    {
      label: "损友",
      value: (() => {
        if (item.value.yourMatchPlayersList?.length) {
          const firend =
            item.value.yourMatchPlayersList?.[
              item.value.yourMatchPlayersList.length - 1
            ];
          if (firend.totalWins * 2 - firend.totalGames < 0) {
            return `${firend.riotIdGameName} 胜${
              firend.totalWins * 2 - firend.totalGames
            }`;
          } else {
            return "无";
          }
        } else {
          return "无";
        }
      })(),
      visible:
        ["normal", "detailed"].includes(mode.value) &&
        !!item.value.yourMatchPlayersList?.length,
    },
    {
      label: "首场时间",
      value: item.value.startTime,
      visible:
        ["normal", "detailed"].includes(mode.value) &&
        hasValue(item.value.startTime),
    },
    {
      label: "所属大区",
      // 优先用接口返回的 regionName（合并大区名如「联盟二区」），
      // 没有时才回退到 areaMap（areaMap 对 GZ100 这类合并大区会映射到旧大区如「诺克萨斯」，不正确）
      value: item.value.regionName || areaMap[item.value.areaId]?.name,
      visible:
        mode.value === "detailed" &&
        hasValue(item.value.regionName || areaMap[item.value.areaId]?.name),
    },
    {
      label: "战绩隐藏",
      value:
        item.value.publicInfo === "未知"
          ? "隐藏"
          : item.value.publicInfo,
      visible: mode.value === "detailed" && hasValue(item.value.publicInfo),
    },
    {
      label: "性别",
      value:
        item.value.mlolgender === "♂"
          ? "男"
          : item.value.mlolgender === "♀"
          ? "女"
          : "未知",
      visible: mode.value === "detailed" && hasValue(item.value.mlolgender),
    },
    {
      label: "IP",
      value: item.value.mlollatestLocation,
      visible:
        mode.value === "detailed" && hasValue(item.value.mlollatestLocation),
    },
    {
      label: "全部大乱斗",
      value: `${
        item.value.allChaotic?.wins - item.value.allChaotic?.losses
      }净胜场 / ${item.value.allChaotic?.wins}胜 / ${
        item.value.allChaotic?.losses
      }负 / ${item.value.allChaotic?.rate}胜率`,
      visible: mode.value === "detailed" && !!item.value.allChaotic,
    },
  ].filter(item => item.visible)
);

const historyStore = userHistoryStore();

const timeSlotPopupRef = ref();

/**
 * 时间段统计分析（地址1-7 全链路覆盖）
 * - 新链路（地址4-7）：item.list，每条含 gameStartTimestamp（毫秒）
 * - 旧链路（地址1-3）：item.effectiveCompetition，每条含 titleTime（"12-20 15:30" 或 "2026-12-20 15:30"）
 * 时段划分：早晨 8-12点 / 下午 12-18点 / 晚上 18-24点 / 凌晨 0-8点
 */
const timeSlotStats = computed(() => {
  const slots = [
    { label: "早晨", start: 8, end: 12, count: 0 },
    { label: "下午", start: 12, end: 18, count: 0 },
    { label: "晚上", start: 18, end: 24, count: 0 },
    { label: "凌晨", start: 0, end: 8, count: 0 },
  ];
  const newList = item.value?.list;
  const oldList = item.value?.effectiveCompetition;
  let total = 0;
  if (Array.isArray(newList) && newList.length) {
    newList.forEach(v => {
      const ts = Number(v?.gameStartTimestamp);
      if (!Number.isFinite(ts) || ts <= 0) return;
      const hour = new Date(ts).getHours();
      total++;
      const slot = slots.find(s => hour >= s.start && hour < s.end);
      if (slot) slot.count++;
    });
  } else if (Array.isArray(oldList) && oldList.length) {
    oldList.forEach(v => {
      const titleTime = String(v?.titleTime ?? "");
      const hourMatch = titleTime.match(/(\d{1,2}):(\d{2})/);
      if (!hourMatch) return;
      const hour = Number(hourMatch[1]);
      if (!Number.isFinite(hour)) return;
      total++;
      const slot = slots.find(s => hour >= s.start && hour < s.end);
      if (slot) slot.count++;
    });
  }
  if (total === 0) return [];
  return slots.map(s => ({
    ...s,
    total,
    percent: ((s.count / total) * 100).toFixed(1),
  }));
});

/**
 * 逐小时场次统计（0-23小时），用于弹窗柱状图
 */
const hourlyStats = computed(() => {
  const hours = Array.from({ length: 24 }, (_, i) => ({ hour: i, count: 0 }));
  const newList = item.value?.list;
  const oldList = item.value?.effectiveCompetition;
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

/**
 * 2小时一段的合并统计（12段），用于弹窗柱状图
 */
const hourlyPairStats = computed(() => {
  const pairs = [];
  for (let i = 0; i < 12; i++) {
    const h1 = hourlyStats.value[i * 2];
    const h2 = hourlyStats.value[i * 2 + 1];
    const count = (h1?.count || 0) + (h2?.count || 0);
    const total = h1?.total || 0;
    pairs.push({
      startHour: i * 2,
      count,
      percent: total > 0 ? ((count / total) * 100).toFixed(1) : "0.0",
    });
  }
  return pairs;
});

// 柱高按「2小时合并场次」计算，Y轴上限也必须用同一口径，否则高柱会溢出容器被压平
const hourlyMaxCount = computed(() => {
  const max = Math.max(...hourlyPairStats.value.map(p => p.count), 0);
  return max > 0 ? Math.ceil(max / 5) * 5 : 5;
});
// 右轴百分比与左轴场次严格对应（同一分母：总场次）
const hourlyMaxPercent = computed(() => {
  const total = hourlyStats.value[0]?.total || 0;
  return total > 0 ? +((hourlyMaxCount.value / total) * 100).toFixed(1) : 5;
});

function handleOpenHistory() {
  if (!editStatus.value) {
    historyStore.setHistoryList(item.value);
    // fromTab：记录从首页哪个 tab 进入，列表页刷新时据此决定是否同步在线时间数据
    navigateToWithLimit({
      url: `/pages/history/index?nameInfoNew=${encodeURIComponent(item.value?.nameInfoNew ?? "")}&fromTab=${encodeURIComponent(activeTab.value?.value ?? "")}`,
    });
  }
}

function delItem() {
  emits("delItem", props.oldIndex);
}
</script>

<style lang="scss" scoped>
.share {
  .record-item {
    box-shadow: none;
    border: 1px solid #e5e7eb;
  }
}
.message-detail {
  min-width: 0;
  line-height: 1.7;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: normal;
}
.avartarBox {
  position: relative;

  .greenRound {
    position: absolute;
    top: 0rpx;
    right: -1rpx;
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
</style>
