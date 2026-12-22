<template>
  <view class="max-w-screen-sm mx-auto min-h-screen bg-slate-50">
    <view class="history bg-white">
      <view>
        <view class="flex items-center relative p-2 bg-slate-100">
          <view class="flex flex-col items-center">
            <LolAvartar
              @click="goHistoryList"
              :size="40"
              :iconId="recordData.iconId"
              :loading="loading"
            />
          </view>
          

          <view class="ml-2 min-w-0 flex-1">
            <view class="font-medium flex flex-wrap items-center leading-none">
              <uv-tooltip
                class="text-base"
                color="#000"
                size="1rem"
                :text="recordData.nameInfoNew"
                overlay
                direction="bottom"
              ></uv-tooltip>
              <!-- <text class="text-base">{{ recordData.nameInfoNew }}</text> -->
              <text class="text-xs ml-2 text-gray-800">
                V{{ recordData.level }}
              </text>
            </view>
            <!-- 大区名单独一行（名字下方），避免和超长昵称、等级挤在一行被压成竖排 -->
            <view v-if="recordData.regionName" class="-mt-1">
              <text
                class="text-xs px-1 rounded bg-slate-200 text-gray-600 whitespace-nowrap"
                >{{ recordData.regionName }}</text
              >
            </view>
            <view class="text-purple-600 text-xs mt-1">
              {{ rankEloLoading ? "隐藏分" : dataRankEloNum }}
            </view>
            <view class="mt-1 text-xs">
              在线时间: {{ displayOnlineInfo }}
            </view>
            <PlayerAssets
              v-if="recordData.assets"
              class="mt-1"
              :assets="recordData.assets"
              :openId="recordData.openId || recordData.battleInfo?.openId"
              :areaId="recordData.areaId || recordData.battleInfo?.areaId"
            />
            <view
              class="message-detail text-xs"
              v-html="normalizeRecordHtml(recordData.messageDetail)"
            ></view>
          </view>
          <view
            class="ml-2 p-2 shrink-0"
            v-if="recordData.list || recordData.effectiveCompetition || recordData.data"
            @click="refreshRecords"
          >
            <uv-icon name="moments" color="#2979ff" size="28"></uv-icon>
          </view>
        </view>

        <!-- 分页控制：每页条数 + 上一页/下一页 -->
        <view
          v-if="activeList.length"
          class="flex items-center justify-between px-2 py-2 bg-white border-b border-slate-100"
        >
          <picker
            mode="selector"
            :range="pageSizeLabels"
            :value="pageSizeIndex"
            @change="onPageSizeChange"
          >
            <view
              class="flex items-center px-2 py-1 text-xs text-gray-700 border border-gray-300 rounded"
            >
              <text>每页 {{ pageSize }} 条</text>
              <uv-icon name="arrow-down" size="10" class="ml-1"></uv-icon>
            </view>
          </picker>
          <view class="flex items-center">
            <uv-button
              size="small"
              type="primary"
              :plain="true"
              text="上一页"
              :disabled="currentPage <= 1 || pageLoading"
              @click="prevPage"
            ></uv-button>
            <text class="mx-2 text-xs text-gray-500">{{ pageText }}</text>
            <uv-button
              size="small"
              type="primary"
              :plain="true"
              text="下一页"
              :disabled="(currentPage >= totalPages && noMoreData) || pageLoading"
              @click="nextPage"
            ></uv-button>
          </view>
        </view>

        <template v-if="recordData.list">
          <view>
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
                      recordData?.currentGame?.playerCredentials
                        ?.gameCreateDate,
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
                        recordData?.currentGame?.playerCredentials
                          ?.gameCreateDate
                      )
                    }}分钟
                  </text>
                </view>
              </view>
            </view>
            <view
              class="p-2 m-2 shadow-md rounded-lg overflow-hidden"
              :class="{
                'bg-yellow-100': item.wasEarlySurrender || isShortGame(item),
                'bg-green-100': !item.wasEarlySurrender && !isShortGame(item) && item.win === true,
                'bg-red-100': !item.wasEarlySurrender && !isShortGame(item) && item.win === false,
              }"
              v-for="(item, index) in pagedList"
              :key="index"
              @click="handleOpenHistoryDetail(item, pageStart + index)"
            >
              <view class="flex items-center cursor-pointer">
                <HeroAvatar
                  :championId="item.championId"
                  :size="40"
                  :wasMvp="item.wasMvp"
                  :wasSvp="item.wasSvp"
                  :damageMax="item.damageMax"
                  :defenseMax="item.defenseMax"
                  :killsMax="item.killsMax"
                  :assistsMax="item.assistsMax"
                  :pentaKills="item.pentaKills > 0"
                />
                <view class="text-sm ml-2 flex-1">
                  <view class="flex flex-wrap items-center gap-y-1">
                    <text>
                      {{ item.win ? "胜利" : "失败" }}
                      {{ `${item.kills}/${item.deaths}/${item.assists}` }}
                    </text>
                    <text
                      v-if="item.score"
                      class="ml-2 px-2 py-0.5 rounded-full inline-block text-cyan-600 bg-cyan-100 text-xs"
                    >
                      {{ item.score }}
                    </text>
                    <text class="ml-auto shrink-0 whitespace-nowrap">
                      {{ parseTime(item.gameStartTimestamp) }}
                    </text>
                  </view>
                  <view class="text-xs mt-1 flex flex-wrap items-center gap-y-1">
                    <view class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <text class="text-slate-500">
                        {{ gameModeName(item) }}
                      </text>
                      <text
                        v-if="item.premadeSize"
                        class="text-orange-400 font-bold"
                      >
                        {{ item.premadeSize > 1 ? item.premadeSize + "黑" : "单排" }}
                      </text>
                      <i
                        v-if="item.damageMax"
                        class="honor16 honor16-hurt2"
                      ></i>
                      <i
                        v-if="item.defenseMax"
                        class="honor16 honor16-hurt"
                      ></i>
                      <i
                        v-if="item.killsMax"
                        class="honor16 honor16-kill"
                      ></i>
                      <i
                        v-if="item.assistsMax"
                        class="honor16 honor16-attack"
                      ></i>
                      <i
                        v-if="item.pentaKills"
                        class="honor16 honor16-kill5"
                      ></i>
                      <i
                        v-if="item.quadraKills"
                        class="honor16 honor16-kill4"
                      ></i>
                      <i
                        v-if="item.tripleKills"
                        class="honor16 honor16-kill3"
                      ></i>
                      <i
                        v-if="item.godLike"
                        class="honor16 honor16-god"
                      ></i>
                      <text
                        v-if="item.healMax"
                        class="text-green-500 font-bold"
                      >
                        奶
                      </text>
                      <text v-if="item.damageAllPer">
                        <text class="text-sm">攻</text>
                        <!-- <text :class="{ 'text-red-500': item.damageMax }">
                          {{ ((item.damageAll || 0) / 1000).toFixed(1) }}k
                        </text> -->
                        <text class="text-red-400 ml-1">
                          {{ item.damageAllPer }}
                        </text>
                      </text>
                      <text v-if="item.bearingInjuriesPer">
                        <text class="text-sm">承</text>
                        <!-- <text :class="{ 'text-cyan-500': item.defenseMax }">
                          {{ ((item.bearingInjuries || 0) / 1000).toFixed(1) }}k
                        </text> -->
                        <text class="text-cyan-400 ml-1">
                          {{ item.bearingInjuriesPer }}
                        </text>
                      </text>
                    </view>
                    <text
                      class="ml-auto shrink-0 whitespace-nowrap"
                      v-if="item.gameDuration"
                    >
                      用时{{ secondsToHms(item.gameDuration) }}
                    </text>
                  </view>
                  <view
                    v-if="item.augmentIds?.length"
                    class="augment-list"
                  >
                    <view
                      v-for="aug in augmentList(item.augmentIds)"
                      :key="aug.id"
                      class="augment-chip"
                      @mouseenter.stop="showAugmentTip($event, aug.id)"
                      @mouseleave="hideAugmentTip"
                      @click.stop="showAugmentTip($event, aug.id)"
                    >
                      <img
                        class="augment-icon"
                        :src="aug.icon"
                        :alt="aug.name"
                        @error="hideBrokenIcon"
                      />
                      <text class="augment-name">{{ aug.name }}</text>
                    </view>
                  </view>
                </view>
              </view>
            </view>
          </view>
        </template>
        <template v-if="!recordData.data && !recordData.effectiveCompetition && !recordData.list">
          <uv-button
            size="small"
            type="success"
            text="返回首页"
            @click="goHome"
          ></uv-button>
        </template>
        <!-- 旧链路：历史列表渲染 effectiveCompetition；data 是其未过滤全集，缓存恢复后可能不存在 -->
        <template v-if="recordData.data || recordData.effectiveCompetition">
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
          <view
            class="p-2 m-2 shadow-md rounded-lg overflow-hidden"
            :class="{
              'bg-yellow-100': isShortGame(item),
              'bg-green-100': !isShortGame(item) && item.isWin === 1,
              'bg-red-100': !isShortGame(item) && item.isWin === 2,
            }"
            v-for="(item, index) in pagedList"
            :key="index"
            @click="handleOpenHistoryDetail(item, pageStart + index)"
          >
            <view class="flex items-center cursor-pointer">
              <HeroAvatar
                :championId="item.championId"
                :size="40"
                :wasMvp="item.wasMvp"
                :wasSvp="item.wasSvp"
              />
              <view class="text-sm ml-2">
                <view>{{ item.titleTime }}</view>
                <view class="mt-1">
                  <rich-text
                    :nodes="`${replaceStrings(item.title)}${
                      item.battleTypeStr
                    }`"
                  ></rich-text>
                </view>
              </view>
            </view>
          </view>
        </template>
      </view>
    </view>
    <view
      v-if="augmentTip.visible"
      class="augment-tip"
      :style="{ left: augmentTip.x + 'px', top: augmentTip.y + 'px' }"
    >
      <view class="augment-tip__name">
        {{ augmentTip.name }}
        <text v-if="augmentTip.rarity" class="augment-tip__rarity">
          {{ augmentTip.rarity }}
        </text>
      </view>
      <view class="augment-tip__desc">
        {{ augmentTip.desc || "暂无说明" }}
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, onActivated, onMounted, watch } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import LolAvartar from "@/components/LolAvartar.vue";
import HeroAvatar from "@/components/HeroAvatar.vue";
import { useRouter } from "vue-router";
import {
  getSign,
  parseTime,
  secondsToHms,
  timePassed,
  navigateToWithLimit,
  replaceStrings,
  normalizeRecordHtml,
  getBatchBaseUrlName,
  isNewChainBase,
  restoreLolRecord,
  safeDecodeName,
  trimLolRecordCache,
} from "@/utils/auth";
import {
  searchPlayerAll,
  getRankEloInfo,
} from "@/axios/api";
import {
  lesoFetchPlayerFull,
  lesoMatchAnalysis,
  lesoOverview,
} from "@/api/leso";
import { czjFetchPlayerFull, czjMatchPage } from "@/api/czj";
import {
  wuwanFetchPlayerFull,
  wuwanMatchPage,
  wuwanMatchPageWithMeta,
  wuwanPreviewLastOnline,
} from "@/api/wuwanAdapter";
import {
  haitunFetchPlayerFull,
  haitunHistoryFetchPlayerFull,
  haitunHistoryMatchPageWithMeta,
  haitunMatchPageWithMeta,
  haitunResolveCloudSummoner,
} from "@/api/haitunAdapter";
import { jccFetchPlayerFull, jccMatchPage } from "@/api/jcc";
import {
  wegameFetchPlayerFull,
  wegameHistoryPage,
} from "@/api/wegameAdapter";
import { getAugment } from "@/pages/history/utils/augment";
import { areaMap, levelConfig } from "@/utils/area.js";
import { dataProcessing, handlerso1Data } from "@/utils/auth.js";
import screenshot from "@/utils/screenshot";
import { EventBus } from "@/utils/event-bus.js";
import { userHistoryStore } from "@/stores/userHistory";
import PlayerAssets from "@/components/PlayerAssets.vue";
const historyStore = userHistoryStore();

const dataRankEloNum = ref("");

const recordData = ref({});
// onlineInfo 为空时，用最后一场战绩的结束时间兜底展示在线时间
const displayOnlineInfo = computed(() => {
  const data = recordData.value || {};
  if (data.onlineInfo) return data.onlineInfo;
  const list = Array.isArray(data.list)
    ? data.list
    : Array.isArray(data.effectiveCompetition)
    ? data.effectiveCompetition
    : Array.isArray(data.data)
    ? data.data
    : [];
  let latestEndTime = 0;
  list.forEach(item => {
    if (!item) return;
    let end = 0;
    const start = Number(item.gameStartTimestamp ?? item.gameCreation ?? 0);
    if (start) {
      end = item.gameEndTimestamp
        ? Number(item.gameEndTimestamp)
        : start + (Number(item.gameDuration) || 0) * 1000;
    }
    // 地址1-3 旧链路：没有时间戳，只有 titleTime（开赛时间，缺年份）和 title 里的用时
    if (!end && item.titleTime) {
      const match = String(item.titleTime).match(
        /(?:(\d{4})-)?(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})/
      );
      if (match) {
        const now = new Date();
        const year = match[1] ? Number(match[1]) : now.getFullYear();
        const startDate = new Date(
          year,
          Number(match[2]) - 1,
          Number(match[3]),
          Number(match[4]),
          Number(match[5]),
          Number(match[6])
        );
        // 没带年份且算出来晚于当前时间，说明是跨年的上一年战绩
        if (!match[1] && startDate.getTime() > now.getTime() + 86400000) {
          startDate.setFullYear(year - 1);
        }
        let duration = Number(item.gameDuration) || 0;
        if (!duration) {
          const durationMatch = String(item.title || "").match(
            /用时(?:(\d+)分)?(\d+)秒/
          );
          if (durationMatch) {
            duration =
              (Number(durationMatch[1]) || 0) * 60 +
              Number(durationMatch[2] || 0);
          }
        }
        end = startDate.getTime() + duration * 1000;
      }
    }
    if (!end && item.end_time) {
      const raw = Number(item.end_time);
      end = raw > 1e12 ? raw : raw * 1000;
    }
    if (end > latestEndTime) latestEndTime = end;
  });
  return latestEndTime ? parseTime(latestEndTime) : "";
});
const router = useRouter();
const shareLoading = ref(false);
// console.log(recordData.value);
watch(
  recordData.value,
  val => {
    console.log("幼稚吗", val);
  },
  {
    immediate: true,
    deep: true,
  }
);


function goHistoryList() {
  const userHistory = historyStore.historyList ?? {};
  const areaName = areaMap[userHistory.areaId]?.name || userHistory.regionName || "";
  loading.value = true;
  searchPlayerAll({
    nickname: userHistory.nameInfoNew?.replace("#", "*~*~*"),
    allCount: 10,
    areaId: userHistory.areaId,
    areaName,
    openId: userHistory.openId,
    seleMe: 1,
    filter: 1,
    openId: "",
    ...getSign(),
  })
    .then(resp => {
      let res = resp.data;
      // 有时候会包裹了2层JSON，需要再次解析下
      if (typeof res === "string") {
        try {
          res = JSON.parse(res);
        } catch (error) {
          uni.showToast({
            title: "解析JSON失败，数据有问题",
            icon: "error",
          });
        }
      }
      if (!res.data) {
        uni.showToast({
          title: "查询数据失败，请重试",
          icon: "error",
        });
        return;
      }
      if (res.code === 2) {
        uni.showToast({
          title: res?.data?.[0]?.titleTime,
          icon: "error",
        });
        return;
      }
      const newData = dataProcessing(res);
      historyStore.setSingleData(newData);
      console.log("新格式", newData);
      navigateToWithLimit({
        url: "/pages/index/index?activeTab=0",
      });
    })
    .finally(() => {
      loading.value = false;
    });
}

function goHome() {
  navigateToWithLimit({
    url: "/pages/index/index",
  });
}

// 滚动到底部
const beginIdx = ref(0);
const haitunNextStartIdx = ref(0);
const haitunHasMore = ref(true);

function setHaitunPagination(nextStartIdx, hasMore) {
  const startIdx = Math.max(0, Number(nextStartIdx) || 0);
  haitunNextStartIdx.value = startIdx;
  haitunHasMore.value = hasMore !== false;
  if (recordData.value) {
    recordData.value.haitunNextStartIdx = startIdx;
    recordData.value.haitunHasMore = haitunHasMore.value;
  }
}

function restoreHaitunPagination(record) {
  const savedStartIdx = Number(record?.haitunNextStartIdx);
  if (Number.isFinite(savedStartIdx) && savedStartIdx >= 0) {
    setHaitunPagination(savedStartIdx, record?.haitunHasMore);
    return;
  }
  // 兼容旧缓存：旧数据没有 startIdx 时，用已加载条数作为下一次游标。
  const loadedCount = Array.isArray(record?.list) ? record.list.length : 0;
  setHaitunPagination(loadedCount, record?.haitunHasMore);
}

function getHaitunAreaId(record) {
  return (
    record?.haitunAreaId ||
    record?.list?.find(item => item?.haitunAreaId)?.haitunAreaId
  );
}

async function ensureHaitunIdentity(gameName, tagLine) {
  // 地址8 只需 haitunAreaId（云函数按 scene 取数，不需要 lolId）
  const haitunAreaId = getHaitunAreaId(recordData.value);
  if (haitunAreaId && recordData.value.puuid) {
    return {
      haitunAreaId,
      lolId: recordData.value.lolId || "",
    };
  }
  const summoner = await haitunResolveCloudSummoner({
    gameName,
    tagLine,
    areaId: recordData.value.areaId,
  });
  recordData.value.haitunAreaId = summoner.haitunAreaId;
  recordData.value.lolId = recordData.value.lolId || summoner.lolId;
  return {
    haitunAreaId: summoner.haitunAreaId,
    lolId: recordData.value.lolId,
  };
}

function isLesoOrCzjBase() {
  return isNewChainBase(getBatchBaseUrlName());
}

function refreshRecords() {
  beginIdx.value = 0;
  haitunNextStartIdx.value = 0;
  haitunHasMore.value = true;
  lesoHasMore.value = true;
  lesoRealFetched.value = false;
  allCount.value = 10;
  noMoreData.value = false;
  currentPage.value = 1;
  // 刷新后重新按「首屏全量展开」展示第一页
  firstPageExpanded.value = false;
  // 只有从在线时间 tab 进入的列表，刷新才同步在线时间数据
  const syncOnline = isOnlineEntry.value;
  if (isRealPaging.value) {
    fetchLesoRealPage(1, pageSize.value, true, syncOnline);
    return;
  }
  if (isLesoOrCzjBase()) {
    update3(true, syncOnline);
    return;
  }
  updateRecord(false, syncOnline);
}

const allCount = ref(10);

// 点击单局进详情：URL 带 nameInfoNew + gameIndex，刷新后可从本地缓存定位回这局
function handleOpenHistoryDetail(item, index) {
  historyStore.setHistoryDetail(item);
  const name = recordData.value?.nameInfoNew ?? historyStore.historyList?.nameInfoNew ?? "";
  navigateToWithLimit({
    url: `/pages/history/details?nameInfoNew=${encodeURIComponent(name)}&gameIndex=${index ?? 0}`,
  });
}

function handleOpenCurrentDetail() {
  // console.log("运行22");

  historyStore.setHistoryDetail(recordData.value?.currentGame);
  navigateToWithLimit({
    url: "/pages/history/currentDetail",
  });
}
// 跳转到实时战绩玉米
function handleOpenCurrentDetailCorn() {
  historyStore.setHistoryDetail(recordData.value?.curryMap);
  navigateToWithLimit({
    url: "/pages/history/currentDetailCorn",
  });
}

const augmentTip = ref({
  visible: false,
  x: 0,
  y: 0,
  name: "",
  rarity: "",
  desc: "",
});

function augmentList(ids) {
  return (ids || []).map(id => getAugment(id)).filter(aug => aug.icon);
}

function showAugmentTip(e, id) {
  const meta = getAugment(id);
  const point = e?.touches?.[0] ?? e?.changedTouches?.[0] ?? e ?? {};
  const { windowWidth = 375, windowHeight = 667 } = uni.getSystemInfoSync();
  const tipWidth = 260;
  const tipHeight = 120;
  const x = Number(
    point.clientX ?? point.pageX ?? e?.detail?.x ?? windowWidth / 2
  );
  const y = Number(
    point.clientY ?? point.pageY ?? e?.detail?.y ?? windowHeight / 2
  );
  const top =
    y + tipHeight + 16 > windowHeight
      ? Math.max(8, y - tipHeight - 8)
      : y + 16;
  augmentTip.value = {
    visible: true,
    x: Math.max(8, Math.min(x + 12, windowWidth - tipWidth - 8)),
    y: top,
    name: meta.name,
    rarity: meta.rarityText,
    desc: meta.desc,
  };
}

function hideAugmentTip() {
  augmentTip.value.visible = false;
}

// 战绩列表的模式文案：地址8直接用接口返回的 gameMode（如「重开局模式」），
// 其他地址仍按 queueId 映射 game_mod
function gameModeName(item) {
  if (getBatchBaseUrlName() === "地址8" && item?.gameMode) {
    return item.gameMode;
  }
  return levelConfig.game_mod[item.queueId];
}

// 重开局 / 极短对局：时长不足 180 秒视为重开局，列表背景标黄。
// 地址4~9 直接读 gameDuration；地址1~3 没有 gameDuration，
// 从 title 的「用时X分Y秒」解析，或 title 包含「重开局」直接判定。
function isShortGame(item) {
  const duration = Number(item?.gameDuration);
  if (duration > 0) return duration < 180;
  const title = String(item?.title ?? "");
  if (title.includes("重开局")) return true;
  const match = title.match(/用时(?:(\d+)分)?(\d+)秒/);
  if (match) {
    const seconds = Number(match[1] || 0) * 60 + Number(match[2]);
    return seconds > 0 && seconds < 180;
  }
  return false;
}

function hideBrokenIcon(e) {
  if (e?.target) e.target.style.display = "none";
}

// 接口3 列表更新
async function update3(init, syncOnline = true) {
  const baseName = getBatchBaseUrlName();
  if (!isNewChainBase(baseName)) return;
  // 首次刷新可以没有 puuid，由地址4/5根据玩家名和标签解析；
  // 后续分页必须已有 puuid，才能继续查询同一玩家。
  if (!init && !recordData.value?.puuid) {
    return;
  }
  try {
    loading.value = true;
    // 地址4/5/6/7/8：nameInfoNew（名字#tag）→ resolve → 拉取战绩
    const isCzj = baseName === "地址5";
    const isWuwan = baseName === "地址6";
    const isHaitunPublic = baseName === "地址7";
    const isHaitunHistory = baseName === "地址8";
    const isJcc = baseName === "地址9";
    const isWegame = baseName === "地址10";
    const isHaitun = isHaitunPublic || isHaitunHistory;
    const [gameName, tagLine] = (recordData.value.nameInfoNew ?? "").split("#");
    if (init) {
      const full = isCzj
        ? await czjFetchPlayerFull({ gameName, tagLine, count: 20 })
        : isWuwan
        ? await wuwanFetchPlayerFull({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
            count: 20,
          })
        : isHaitunPublic
        ? await haitunFetchPlayerFull({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
            count: 20,
          })
        : isHaitunHistory
        ? await haitunHistoryFetchPlayerFull({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
            count: 20,
          })
        : isJcc
        ? await jccFetchPlayerFull({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
            count: 20,
          })
        : isWegame
        ? await wegameFetchPlayerFull({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
            count: 20,
          })
        : await lesoFetchPlayerFull({ gameName, tagLine, count: 20 });
      const detailCtx = isHaitun || isWegame
        ? {
            puuid: full.puuid,
            lolId: full.lolId,
            serverId: full.serverId,
            areaId: recordData.value.areaId,
            haitunAreaId: full.haitunAreaId,
            gameName,
            tagLine,
          }
        : null;
      recordData.value = {
        ...handlerso1Data({
          baseInfo: full.base,
          allrequestParams: [{ label: gameName, tagLine }],
          list: full.matchHistory,
          assets: full.assets,
        }),
        puuid: full.puuid,
        serverId: full.serverId,
        ...(detailCtx || {}),
      };
      if (isHaitunPublic || isHaitunHistory || isWegame) {
        setHaitunPagination(
          full.nextStartIdx ?? full.matchHistory.length,
          full.hasMore
        );
      }
      // 接口3/4 的在线查询与接口1/2/5 共用 lolOnline 缓存，按 nameInfoNew 替换/追加
      // 仅在线时间入口的刷新需要同步在线时间，其他 tab 进入保持原在线时间数据
      if (syncOnline) saveLolOnlineCache(recordData.value);
      persistLolRecord();
    } else {
      // 滚动加载：按页增量拉取（每页 20 场）
      const page = beginIdx.value / 20 + 1;
      let matchList = [];
      if (isCzj) {
        matchList = await czjMatchPage({
          region: recordData.value.serverId,
          puuid: recordData.value.puuid,
          page,
          size: 20,
        });
      } else if (isWuwan) {
        matchList = await wuwanMatchPage({
          serverId: recordData.value.serverId,
          puuid: recordData.value.puuid,
          // 小程序接口页码从 0 开始
          page: page - 1,
          size: 20,
        });
      } else if (isHaitunHistory) {
        // 游标必须接在已加载数据之后：进入页面时若没恢复分页状态，
        // 用已加载条数兜底，避免又从 startIdx=0 拉一遍重复数据
        const loadedCount = Array.isArray(recordData.value?.list)
          ? recordData.value.list.length
          : 0;
        const startIdx = Math.max(haitunNextStartIdx.value, loadedCount);
        const identity = await ensureHaitunIdentity(gameName, tagLine);
        const pageResult = await haitunHistoryMatchPageWithMeta({
          puuid: recordData.value.puuid,
          serverId: recordData.value.serverId,
          lolId: identity.lolId,
          haitunAreaId: identity.haitunAreaId,
          displayAreaId: recordData.value.areaId,
          gameName,
          tagLine,
          startIdx,
        });
        matchList = pageResult.matches;
        setHaitunPagination(pageResult.nextStartIdx, pageResult.hasMore);
      } else if (isHaitunPublic) {
        // 地址7 走 mylol 云函数分页（能查隐藏战绩）
        // mylol 的 puuid 和 serverId(re) 在初始查询时已由 haitunFetchPlayerFull 存入 recordData
        const loadedCount = Array.isArray(recordData.value?.list)
          ? recordData.value.list.length
          : 0;
        const startIdx = Math.max(haitunNextStartIdx.value, loadedCount);
        const page = Math.floor(startIdx / 20) + 1;
        const pageResult = await haitunMatchPageWithMeta({
          puuid: recordData.value.puuid,
          serverId: recordData.value.serverId,
          lolId: recordData.value.lolId || "",
          areaId: recordData.value.areaId,
          haitunAreaId: recordData.value.haitunAreaId || recordData.value.serverId,
          displayAreaId: recordData.value.areaId,
          gameName,
          tagLine,
          page,
          size: 20,
        });
        matchList = pageResult.matches;
        setHaitunPagination(pageResult.nextStartIdx, pageResult.hasMore);
      } else if (isJcc) {
        matchList = await jccMatchPage({
          puuid: recordData.value.puuid,
          areaId: recordData.value.areaId,
          page,
          size: 20,
        });
      } else if (isWegame) {
        // 地址10：WeGame API 分页
        const loadedCount = Array.isArray(recordData.value?.list)
          ? recordData.value.list.length
          : 0;
        const startIdx = Math.max(haitunNextStartIdx.value, loadedCount);
        const pageResult = await wegameHistoryPage({
          id: recordData.value.puuid,
          area: Number(recordData.value.serverId) || 1,
          start: startIdx,
          ctx: {
            puuid: recordData.value.puuid,
            serverId: recordData.value.serverId,
            areaId: recordData.value.areaId,
            requestAreaId: recordData.value.haitunAreaId || recordData.value.serverId,
          },
        });
        matchList = pageResult.matches;
        setHaitunPagination(pageResult.nextStartIdx, pageResult.hasMore);
      } else {
        matchList =
          (
            await lesoMatchAnalysis({
              serverId: recordData.value.serverId,
              puuid: recordData.value.puuid,
              page,
              size: 20,
              tag: -1,
            })
          )?.matchHistory ?? [];
      }
      const newData = handlerso1Data({
        baseInfo: recordData.value,
        allrequestParams: [{ label: gameName, tagLine }],
        list: matchList,
      });
      recordData.value.list = [...recordData.value.list, ...newData?.list];
      persistLolRecord();
      if (isHaitun) {
        saveLolOnlineCache(recordData.value);
        if (
          historyStore.historyList?.nameInfoNew === recordData.value.nameInfoNew
        ) {
          historyStore.setHistoryList(recordData.value);
        }
      }
    }
  } catch (error) {
    console.log("错误2", error);
  } finally {
    loading.value = false;
  }
}

// 从首页哪个 tab 进入（onlineTimeOld/onlineTime 即在线时间）：
// 只有在线时间入口刷新时才同步更新在线时间数据，其他 tab 进入刷新不动原在线时间
const entryTab = ref("");
const isOnlineEntry = computed(() =>
  ["onlineTimeOld", "onlineTime"].includes(entryTab.value)
);
// F5 刷新兜底：URL 带 nameInfoNew 且 pinia 数据为空时，从「lol」本地缓存恢复记录；
// 缓存也没有（换设备/清缓存/名字被多次编码）就直接按 URL 里的名字回源查一次
const pendingUrlName = ref("");
onLoad(query => {
  entryTab.value = safeDecodeName(query?.fromTab ?? "");
  if (historyStore.historyList?.nameInfoNew || !query?.nameInfoNew) return;
  const name = safeDecodeName(query.nameInfoNew);
  const restored =
    restoreLolRecord(name) || restoreLolRecord(query.nameInfoNew);
  if (restored) {
    historyStore.setHistoryList(restored);
    return;
  }
  pendingUrlName.value = name;
});

onMounted(() => {
  const userHistory = historyStore.historyList ?? {};
  recordData.value = { ...userHistory };
  const baseName = getBatchBaseUrlName();
  if (baseName === "地址8" || baseName === "地址10") {
    restoreHaitunPagination(userHistory);
  }
  console.log("列表能触发吗？", userHistory);
  if (userHistory.openId) {
    getRankElo(userHistory);
  }
  // 从 store 拿到数据后持久化到 lol 缓存，确保刷新时能从缓存恢复
  persistLolRecord();
  // 本地缓存全丢时，用 URL 里的名字重新查一遍，避免刷新后空白
  if (!recordData.value.nameInfoNew && pendingUrlName.value) {
    const pendingName = pendingUrlName.value;
    recordData.value = { nameInfoNew: pendingName };
    historyStore.setHistoryList(recordData.value);
    if (isLesoOrCzjBase()) {
      update3(true);
    } else {
      // 地址1/2/3：areaId 未知时用默认值，接口会自动匹配大区
      if (!recordData.value.areaId) {
        recordData.value.areaId = "4";
      }
      updateRecord();
    }
  }
});

const loading = ref(false);

// 分页控制：每页条数 + 上一页/当前页/下一页
const pageSizeOptions = [10, 15, 20];
const pageSizeLabels = computed(() => pageSizeOptions.map(n => `${n} 条`));
const pageSize = ref(10);
const currentPage = ref(1);
const pageLoading = ref(false);
const noMoreData = ref(false);
const pageSizeIndex = computed(() => pageSizeOptions.indexOf(pageSize.value));
// 地址4（搜联盟）/ 地址6（吾玩）/ 地址9（绩查查）真实分页：接口本身支持 page+size，
// 直接请求指定页并替换列表，不再「多页拉取后本地拼接」。
// 其余链路沿用「已加载列表内本地切片 + 触底补拉」。
const isRealPaging = computed(() => {
  const baseName = getBatchBaseUrlName();
  return baseName === "地址4" || baseName === "地址6" || baseName === "地址9";
});
const lesoHasMore = ref(true);
// 首次进入时列表是查询流程按 size=20 预拉的，先本地裁剪到 pageSize 作为第 1 页；
// 一旦翻页/换条数走过接口，列表本身就是「恰好一页」，直接整段渲染。
const lesoRealFetched = ref(false);
// 地址1~3（本地切片分页）首屏全量展开：进入列表时把已加载的全部战绩（如 25 条）
// 一次展示在第 1 页，上下滑动查看；点「下一页」或换每页条数后回到原有分页逻辑。
const firstPageExpanded = ref(false);

// 真实分页页缓存：page → { matchList, hasMore }，避免翻页时重复调接口消耗查询次数
// key 格式：`${page}:${size}`，换每页条数后自动失效
const lesoPageCache = new Map();
function lesoPageCacheKey(page, size) {
  return `${page}:${size}`;
}
function clearLesoPageCache() {
  lesoPageCache.clear();
}
// 合并数据第一页：当前是合并数据且还未翻过页（lessoRealFetched=false）时，
// 一次性展示全部合并战绩，不分页切片。翻到第二页后走正常远程分页。
function isMergedFirstPage() {
  if (lesoRealFetched.value) return false;
  try {
    const mergeListStr = uni.getStorageSync("mergeList");
    if (!mergeListStr) return false;
    const mergeList = JSON.parse(mergeListStr);
    if (!Array.isArray(mergeList)) return false;
    const currentValue = recordData.value?.value || recordData.value?.nameInfoNew;
    // 仅有开启开关的合并行才算合并数据（旧数据无 enabled 字段视为开启）
    return mergeList.some(
      x => x.enabled !== false && x.target === currentValue
    );
  } catch {
    return false;
  }
}
// 当前渲染的列表：新链路用 recordData.list，旧链路用 effectiveCompetition
const activeList = computed(
  () => recordData.value?.list || recordData.value?.effectiveCompetition || []
);
const totalPages = computed(() =>
  isRealPaging.value
    ? currentPage.value + (lesoHasMore.value ? 1 : 0)
    : Math.max(1, Math.ceil(activeList.value.length / pageSize.value))
);
const pageStart = computed(() =>
  isRealPaging.value ? 0 : (currentPage.value - 1) * pageSize.value
);
const pagedList = computed(() => {
  if (isRealPaging.value) {
    // 合并数据第一页：一次性全部展示（上下滚动看完所有合并战绩）
    // 翻到第二页后 lesoRealFetched=true，走接口返回的单页数据
    if (isMergedFirstPage()) {
      return activeList.value;
    }
    // 首屏全量展开：批量查询预拉了 20 条，进入列表时一次性全部展示，
    // 翻到第二页后 lesoRealFetched=true，走接口返回的单页数据
    if (!lesoRealFetched.value && currentPage.value === 1) {
      return activeList.value;
    }
    return lesoRealFetched.value
      ? activeList.value
      : activeList.value.slice(0, pageSize.value);
  }
  // 地址1~3 首屏：已加载的战绩（含合并后的数据，如 25 条）一次性全展示，不分页切片
  if (!firstPageExpanded.value && currentPage.value === 1) {
    return activeList.value;
  }
  return activeList.value.slice(pageStart.value, pageStart.value + pageSize.value);
});
const pageText = computed(() => `第${currentPage.value}页`);

watch(pageSize, () => {
  currentPage.value = 1;
});
watch(totalPages, value => {
  if (currentPage.value > value) currentPage.value = value;
});

/**
 * 地址4/6/9 真实分页：按 page/pageSize 直接向接口请求该页数据并替换列表。
 * 只替换 list（保留头像/段位/统计等 base 信息），详情索引按当前页从 0 开始。
 * 注意：地址6（吾玩）的页码是 0 基，故传 target - 1。
 */
async function fetchLesoRealPage(target, size, isRefresh = false, syncOnline = true) {
  if (pageLoading.value) return;
  const baseName = getBatchBaseUrlName();
  const isJcc = baseName === "地址9";
  const isWuwan = baseName === "地址6";
  const [gameName, tagLine] = (recordData.value.nameInfoNew ?? "").split("#");
  const needServerId = !isJcc && !recordData.value.serverId;
  // 旧缓存记录可能没带 puuid / serverId：不能直接 return，否则点刷新不会发出任何请求。
  // 回退到完整解析链路（update3 init）补齐身份并重新拉取数据。
  if (!recordData.value.puuid || !gameName || needServerId) {
    if (!gameName) return;
    await update3(true, syncOnline);
    const stillMissingIdentity =
      !recordData.value.puuid ||
      (needServerId && !recordData.value.serverId);
    // 翻页场景：补齐身份后继续请求目标页；刷新场景第一页已由 update3 拉完，直接返回
    if (!isRefresh && target > 1 && !stillMissingIdentity) {
      return fetchLesoRealPage(target, size, false, syncOnline);
    }
    return;
  }

  // 刷新时清空页缓存，确保拿到最新数据
  if (isRefresh) clearLesoPageCache();

  // 页缓存命中：直接用缓存的 matchList 构建 UI，不再调接口（节约查询次数）
  const cacheKey = lesoPageCacheKey(target, size);
  const cached = lesoPageCache.get(cacheKey);
  if (cached) {
    const freshBaseInfo = recordData.value;
    const transformed = handlerso1Data({
      baseInfo: freshBaseInfo,
      allrequestParams: [{ label: gameName, tagLine }],
      list: cached.matchList,
      assets: recordData.value.assets,
    });
    recordData.value = { ...recordData.value, ...transformed };
    lesoHasMore.value = cached.hasMore;
    noMoreData.value = !lesoHasMore.value;
    currentPage.value = target;
    lesoRealFetched.value = true;
    historyStore.setHistoryList(recordData.value);
    return;
  }

  pageLoading.value = true;
  try {
    let matchList = [];
    let hasMore;
    // 仅刷新时（非翻页）才并行请求 overview 接口获取最新 lastGameDate（最后在线时间）
    // 翻页只需要 match_analysis，多调 overview 浪费性能
    let freshOverview = null;
    if (isJcc) {
      matchList = await jccMatchPage({
        puuid: recordData.value.puuid,
        areaId: recordData.value.areaId,
        page: target,
        size,
      });
    } else if (isWuwan) {
      // 刷新时并行调 preview 获取最新在线时间；翻页时只调 matches
      let lastOnlineMs = null;
      if (isRefresh) {
        const [pageResult, onlineMs] = await Promise.all([
          wuwanMatchPageWithMeta({
            serverId: recordData.value.serverId,
            puuid: recordData.value.puuid,
            page: target - 1,
            size,
          }),
          wuwanPreviewLastOnline({
            gameName,
            tagLine,
            areaId: recordData.value.areaId,
          }).catch(() => null),
        ]);
        matchList = pageResult.matches;
        hasMore = pageResult.hasMore;
        lastOnlineMs = onlineMs;
      } else {
        const pageResult = await wuwanMatchPageWithMeta({
          serverId: recordData.value.serverId,
          puuid: recordData.value.puuid,
          page: target - 1,
          size,
        });
        matchList = pageResult.matches;
        hasMore = pageResult.hasMore;
      }
      // 刷新时用 preview 返回的 lastOnline 更新在线时间
      if (lastOnlineMs) {
        recordData.value = { ...recordData.value, lastGameDate: lastOnlineMs };
      }
    } else {
      // 刷新时同时请求 overview 获取最新在线时间；翻页时只请求 match_analysis
      if (isRefresh) {
        const [matchRes, overviewRes] = await Promise.all([
          lesoMatchAnalysis({
            serverId: recordData.value.serverId,
            puuid: recordData.value.puuid,
            page: target,
            size,
            tag: -1,
          }).catch(() => ({ matchHistory: [] })),
          lesoOverview({
            serverId: recordData.value.serverId,
            puuid: recordData.value.puuid,
          }).catch(() => null),
        ]);
        matchList = matchRes?.matchHistory ?? [];
        freshOverview = overviewRes;
      } else {
        matchList =
          (
            await lesoMatchAnalysis({
              serverId: recordData.value.serverId,
              puuid: recordData.value.puuid,
              page: target,
              size,
              tag: -1,
            })
          )?.matchHistory ?? [];
      }
    }
    // 存入页缓存，下次翻回这页时直接用
    lesoPageCache.set(cacheKey, {
      matchList,
      hasMore: hasMore ?? matchList.length >= size,
    });
    // 用 overview 返回的最新基础信息（lastGameDate/level/privacy 等）覆盖旧值
    // rankedQueues 在 lesoFetchPlayerFull里由 lesoRankedQueueList 单独构建，
    // overview?.base 不含该字段，展开后不会覆盖；显式保留原值确保安全
    const freshBaseInfo = freshOverview
      ? {
          ...recordData.value,
          ...(freshOverview?.base ?? {}),
          rankedQueues: recordData.value.rankedQueues,
        }
      : recordData.value;
    const transformed = handlerso1Data({
      baseInfo: freshBaseInfo,
      allrequestParams: [{ label: gameName, tagLine }],
      list: matchList,
      assets: recordData.value.assets,
    });
    recordData.value = { ...recordData.value, ...transformed };
    lesoHasMore.value = hasMore ?? matchList.length >= size;
    noMoreData.value = !lesoHasMore.value;
    currentPage.value = target;
    lesoRealFetched.value = true;
    // 刷新后把新数据写回 lolOnline 缓存（在线时间 tab），保证返回首页后
    // 在线时间 tab 能看到刷新后的最新在线状态；非在线时间入口的刷新不写，保持原数据
    if (syncOnline) saveLolOnlineCache(recordData.value);
    persistLolRecord();
    historyStore.setHistoryList(recordData.value);
  } catch (error) {
    console.log("战绩分页加载失败", error);
    uni.showToast({ title: error?.message || "加载战绩失败", icon: "none" });
  } finally {
    pageLoading.value = false;
  }
}

// 再拉一页（地址5-8 增量追加 20 场；地址1/2/3 扩大 allCount 后整页替换），返回新增条数
async function loadMore() {
  if (pageLoading.value) return 0;
  const baseName = getBatchBaseUrlName();
  if ((baseName === "地址7" || baseName === "地址8") && !haitunHasMore.value) {
    return;
  }
  const before = activeList.value.length;
  pageLoading.value = true;
  let success = true;
  try {
    if (isLesoOrCzjBase()) {
      beginIdx.value += 20;
      await update3();
    } else {
      allCount.value += 10;
      success = (await updateRecord(true)) !== false;
    }
  } finally {
    pageLoading.value = false;
  }
  const added = activeList.value.length - before;
  // 只有接口成功返回但确实没有新数据时，才标记没有更多
  // 接口报错时不设 noMoreData，避免卡住翻页
  if (success && added <= 0) noMoreData.value = true;
  return added;
}

// 保证已加载条数足够渲染到目标页
async function ensureLoaded(need) {
  let guard = 0;
  while (activeList.value.length < need && guard < 10) {
    guard += 1;
    const added = await loadMore();
    if (!added) return;
  }
}

async function goPage(target) {
  if (pageLoading.value || target < 1) return;
  if (isRealPaging.value) {
    if (target > currentPage.value && !lesoHasMore.value) {
      uni.showToast({ title: "没有更多战绩了", icon: "none" });
      return;
    }
    await fetchLesoRealPage(target, pageSize.value);
    return;
  }
  const need = target * pageSize.value;
  if (activeList.value.length < need) {
    if (noMoreData.value) {
      uni.showToast({ title: "没有更多战绩了", icon: "none" });
      return;
    }
    await ensureLoaded(need);
    const pages = Math.max(
      1,
      Math.ceil(activeList.value.length / pageSize.value)
    );
    if (target > pages) {
      if (noMoreData.value) {
        uni.showToast({ title: "没有更多战绩了", icon: "none" });
      } else {
        uni.showToast({ title: "加载失败，请重试", icon: "none" });
      }
      return;
    }
  }
  // 首屏是「全量展开」状态，翻页成功后回到原有本地分页逻辑
  firstPageExpanded.value = true;
  currentPage.value = target;
}

async function onPageSizeChange(event) {
  const size = pageSizeOptions[Number(event.detail.value)];
  if (!size || size === pageSize.value || pageLoading.value) return;
  if (isRealPaging.value) {
    // 换每页条数 = 清空页缓存（key 含 size，旧缓存自动失效）后用新 size 重新请求第一页
    clearLesoPageCache();
    pageSize.value = size;
    lesoHasMore.value = true;
    await fetchLesoRealPage(1, size);
    return;
  }
  // 每页条数超过已加载条数时，先补拉数据
  if (activeList.value.length < size) {
    await ensureLoaded(size);
  }
  pageSize.value = size;
  // 换每页条数后不再全量展开，按新的每页条数正常分页
  firstPageExpanded.value = true;
  currentPage.value = 1;
}

function prevPage() {
  goPage(currentPage.value - 1);
}

function nextPage() {
  goPage(currentPage.value + 1);
}

// 把战绩记录 upsert 进 lolOnline 缓存（接口1/2/5 与接口3/4 的在线查询共用一个存储）
// 按 nameInfoNew 匹配：同一玩家无论用哪个接口查，都替换同一条记录
function saveLolOnlineCache(record, fallbackKey) {
  const matchKey = record?.nameInfoNew || fallbackKey;
  if (!matchKey) return;
  try {
    const lolOnlineRaw = uni.getStorageSync("lolOnline");
    const lolOnlineArr = lolOnlineRaw ? JSON.parse(lolOnlineRaw) : [];
    if (!Array.isArray(lolOnlineArr)) return;
    const idx = lolOnlineArr.findIndex(v => v.nameInfoNew === matchKey);
    if (idx !== -1) {
      lolOnlineArr[idx] = record;
    } else {
      lolOnlineArr.push(record);
    }
    uni.setStorageSync("lolOnline", JSON.stringify(lolOnlineArr));
  } catch (error) {
    console.log("更新 lolOnline 缓存失败", error);
  }
}

// 把当前战绩记录写回「lol」缓存：H5 直接刷新详情页/列表页时用它恢复，
// 不依赖首页批量查询是否写过缓存
function persistLolRecord() {
  const record = recordData.value;
  if (!record?.nameInfoNew) return;
  // 新链路（地址4-9）用 list，旧链路（地址1-3）用 effectiveCompetition
  const hasList = Array.isArray(record?.list);
  const hasEffective = Array.isArray(record?.effectiveCompetition);
  if (!hasList && !hasEffective) return;
  try {
    const raw = uni.getStorageSync("lol");
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    const trimmed = trimLolRecordCache(record);
    const idx = list.findIndex(
      v => v?.nameInfoNew === trimmed.nameInfoNew
    );
    if (idx >= 0) list[idx] = trimmed;
    else list.unshift(trimmed);
    uni.setStorageSync("lol", JSON.stringify(list.slice(0, 30)));
  } catch (error) {
    console.log("持久化战绩列表失败", error);
  }
}

function updateRecord(skipAssets = false, syncOnline = true) {
  const userHistory = historyStore.historyList ?? {};
  const areaName = areaMap[userHistory.areaId]?.name || userHistory.regionName || "";
  loading.value = true;
  return searchPlayerAll({
    nickname: userHistory.nameInfoNew?.replace("#", "*~*~*"),
    allCount: allCount.value,
    areaId: userHistory.areaId,
    areaName,
    seleMe: 1,
    filter: 1,
    openId: "",
    ...getSign(),
  }, undefined, { skipAssets })
    .then(resp => {
      const res = resp.data;
      // 有时候会包裹了2层JSON，需要再次解析下
      if (typeof res === "string") {
        try {
          res = JSON.parse(res);
        } catch (error) {
          uni.showToast({
            title: "解析JSON失败，数据有问题",
            icon: "error",
          });
        }
      }
      if (!res.data) {
        uni.showToast({
          title: "查询数据失败，请重试",
          icon: "error",
        });
        return false;
      }
      if (res.code === 2) {
        uni.showToast({
          title: res?.data?.[0]?.titleTime,
          icon: "error",
        });
        return false;
      }
      const newData = dataProcessing(res, null, "unfilteredRestart");
      historyStore.setHistoryList(newData);
      recordData.value = newData;

      // 先取出已缓存的 lolOnline，再按 nameInfoNew 更新对应项后保存
      // 不能用 openId 匹配：同一账号不同大区的 openId 相同，会互相覆盖
      // 只有从在线时间 tab 进入的列表刷新，才需要更新在线时间数据
      if (syncOnline) saveLolOnlineCache(newData, userHistory.nameInfoNew);
      persistLolRecord();

      uni.showToast({
        title: "更新战绩成功",
        icon: "success",
      });
      return true;
    })
    .finally(() => {
      loading.value = false;
    });
}

const rankEloLoading = ref(false);
async function getRankElo(userHistory) {
  try {
    rankEloLoading.value = true;
    const res = await getRankEloInfo({
      openId: userHistory.openId,
      areaId: userHistory.areaId,
      ...getSign(),
    });
    // console.log("我隐藏分呢", res);
    if (!res?.data) {
      uni.showToast({
        title: "查询数据失败，请重试",
        icon: "error",
      });
      return;
    }
    dataRankEloNum.value = Object.values(res.data?.data).join(" ");
  } catch (error) {
    console.log("错误", error);
  } finally {
    rankEloLoading.value = false;
  }
}

function handleShare() {
  shareLoading.value = true;
  screenshot(".history", "战绩列表").finally(
    () => (shareLoading.value = false)
  );
}
</script>

<style lang="scss" scoped>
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

.message-detail {
  min-width: 0;
  line-height: 24px;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: normal;
}

.share {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 10;
}

.augment-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: 100%;
  margin-top: 4px;
}

.augment-chip {
  display: inline-flex;
  flex: 0 0 auto;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 2px;
  padding: 1px 5px 1px 2px;
  overflow: hidden;
  color: #526078;
  background: rgba(255, 255, 255, 0.76);
  border: 1px solid rgba(100, 116, 139, 0.22);
  border-radius: 999px;
  box-sizing: border-box;
}

.augment-icon {
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  object-fit: cover;
  border-radius: 50%;
  background-color: #424245;
}

.augment-name {
  min-width: 0;
  overflow: hidden;
  font-size: 10px;
  font-weight: 500;
  line-height: 14px;
  letter-spacing: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.augment-tip {
  position: fixed;
  z-index: 9999;
  width: 260px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(17, 24, 39, 0.95);
  color: #fff;
  font-size: 12px;
  line-height: 1.5;
  pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);

  &__name {
    font-size: 13px;
    font-weight: 600;
  }

  &__rarity {
    margin-left: 6px;
    font-size: 11px;
    font-weight: 400;
    color: #fbbf24;
  }

  &__desc {
    margin-top: 4px;
    color: #e5e7eb;
    white-space: pre-wrap;
  }
}
</style>
