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
            <uv-icon @click="refreshRecords" class="mt-2" name="moments" color="#2979ff" size="28"></uv-icon>
          </view>
          

          <view class="ml-2 flex-1">
            <view class="font-medium flex items-center">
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
            <view class="text-purple-600 text-xs mt-1">
              {{ rankEloLoading ? "隐藏分" : dataRankEloNum }}
            </view>
            <view class="mt-1 text-xs">
              在线时间: {{ recordData.onlineInfo }}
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
          <view class="ml-2 p-2" v-if="recordData.list" @click="refreshRecords">
            <uv-icon name="reload" size="20"></uv-icon>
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
                'bg-green-100': item.win === true,
                'bg-red-100': item.win === false,
              }"
              v-for="(item, index) in recordData.list"
              :key="index"
              @click="handleOpenHistoryDetail(item, index)"
            >
              <view class="flex items-center cursor-pointer">
                <HeroAvatar
                  :championId="item.championId"
                  :size="40"
                  :wasMvp="item.wasMvp"
                  :wasSvp="item.wasSvp"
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
              'bg-green-100': item.isWin === 1,
              'bg-red-100': item.isWin === 2,
            }"
            v-for="(item, index) in recordData.effectiveCompetition"
            :key="index"
            @click="handleOpenHistoryDetail(item, index)"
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
import { ref, onActivated, onMounted, watch } from "vue";
import { onReachBottom, onLoad } from "@dcloudio/uni-app";
import throttle from "lodash/throttle";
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
  restoreLolRecord,
} from "@/utils/auth";
import {
  searchPlayerAll,
  getRankEloInfo,
} from "@/axios/api";
import {
  lesoFetchPlayerFull,
  lesoMatchAnalysis,
} from "@/api/leso";
import { czjFetchPlayerFull, czjMatchPage } from "@/api/czj";
import { wuwanFetchPlayerFull, wuwanMatchPage } from "@/api/wuwanAdapter";
import {
  haitunFetchPlayerFull,
  haitunHistoryFetchPlayerFull,
  haitunMatchPage,
  haitunHistoryMatchPageWithMeta,
  haitunResolveSummoner,
} from "@/api/haitunAdapter";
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
  const { name: areaName } = areaMap[userHistory.areaId];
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
  let haitunAreaId = getHaitunAreaId(recordData.value);
  if (haitunAreaId && recordData.value.lolId) {
    return {
      haitunAreaId,
      lolId: recordData.value.lolId,
    };
  }
  const summoner = await haitunResolveSummoner({
    gameName,
    tagLine,
    areaId: recordData.value.areaId,
  });
  haitunAreaId = summoner.haitunAreaId;
  recordData.value.haitunAreaId = haitunAreaId;
  recordData.value.lolId = recordData.value.lolId || summoner.lolId;
  return {
    haitunAreaId,
    lolId: recordData.value.lolId,
  };
}

const handleScrollToBottom3 = throttle(
  () => {
    console.log("滚动到底部");
    if (getBatchBaseUrlName() === "地址8" && !haitunHasMore.value) {
      return;
    }
    beginIdx.value += 20;
    update3();
  },
  1000,
  { leading: true, trailing: false }
);

function isLesoOrCzjBase() {
  const baseName = getBatchBaseUrlName();
  return (
    baseName === "地址4" ||
    baseName === "地址5" ||
    baseName === "地址6" ||
    baseName === "地址7" ||
    baseName === "地址8"
  );
}

function refreshRecords() {
  beginIdx.value = 0;
  haitunNextStartIdx.value = 0;
  haitunHasMore.value = true;
  allCount.value = 10;
  if (isLesoOrCzjBase()) {
    update3(true);
    return;
  }
  updateRecord();
}

const allCount = ref(10);
const handleScrollToBottom1 = throttle(
  () => {
    console.log("滚动到底部");
    // 地址1、地址2、地址3（lzyumi 系）走 updateRecord；地址4至地址8走 update3
    if (isLesoOrCzjBase()) {
      beginIdx.value += 20;
      update3();
      return;
    }
    allCount.value += 10;
    updateRecord();
  },
  2000,
  { leading: true, trailing: false }
);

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

function hideBrokenIcon(e) {
  if (e?.target) e.target.style.display = "none";
}

// 接口3 列表更新
async function update3(init) {
  const baseName = getBatchBaseUrlName();
  if (
    baseName !== "地址4" &&
    baseName !== "地址5" &&
    baseName !== "地址6" &&
    baseName !== "地址7" &&
    baseName !== "地址8"
  ) {
    return;
  }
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
        : await lesoFetchPlayerFull({ gameName, tagLine, count: 20 });
      const detailCtx = isHaitun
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
      if (isHaitunHistory) {
        setHaitunPagination(
          full.nextStartIdx ?? full.matchHistory.length,
          full.hasMore
        );
      }
      // 接口3/4 的在线查询与接口1/2/5 共用 lolOnline 缓存，按 nameInfoNew 替换/追加
      saveLolOnlineCache(recordData.value);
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
        const identity = await ensureHaitunIdentity(gameName, tagLine);
        const pageResult = await haitunHistoryMatchPageWithMeta({
          puuid: recordData.value.puuid,
          serverId: recordData.value.serverId,
          lolId: identity.lolId,
          haitunAreaId: identity.haitunAreaId,
          displayAreaId: recordData.value.areaId,
          gameName,
          tagLine,
          startIdx: haitunNextStartIdx.value,
        });
        matchList = pageResult.matches;
        setHaitunPagination(pageResult.nextStartIdx, pageResult.hasMore);
      } else if (isHaitunPublic) {
        matchList = await haitunMatchPage({
          puuid: recordData.value.puuid,
          serverId: recordData.value.serverId,
          page,
          size: 20,
          lolId: recordData.value.lolId,
          areaId: recordData.value.haitunAreaId || recordData.value.areaId,
          haitunAreaId: recordData.value.haitunAreaId,
          displayAreaId: recordData.value.areaId,
          gameName,
          tagLine,
        });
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

// F5 刷新兜底：URL 带 nameInfoNew 且 pinia 数据为空时，从「lol」本地缓存恢复记录
onLoad(query => {
  if (historyStore.historyList?.nameInfoNew || !query?.nameInfoNew) return;
  let name = query.nameInfoNew;
  try {
    name = decodeURIComponent(name);
  } catch (error) {
    // 已是解码后的原值，直接使用
  }
  const restored = restoreLolRecord(name);
  if (restored) {
    historyStore.setHistoryList(restored);
  }
});

onMounted(() => {
  const userHistory = historyStore.historyList ?? {};
  recordData.value = { ...userHistory };
  if (getBatchBaseUrlName() === "地址8") {
    restoreHaitunPagination(userHistory);
  }
  console.log("列表能触发吗？", userHistory);
  if (userHistory.openId) {
    getRankElo(userHistory);
  }
});

const loading = ref(false);

// 页面滚动到底部：按当前接口地址决定分页查询方式，避免切换地址后沿用旧数据结构
onReachBottom(() => {
  if (loading.value) return;
  if (isLesoOrCzjBase()) {
    handleScrollToBottom3();
    return;
  }
  handleScrollToBottom1();
});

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

function updateRecord() {
  const userHistory = historyStore.historyList ?? {};
  const { name: areaName } = areaMap[userHistory.areaId];
  loading.value = true;
  searchPlayerAll({
    nickname: userHistory.nameInfoNew?.replace("#", "*~*~*"),
    allCount: allCount.value,
    areaId: userHistory.areaId,
    areaName,
    seleMe: 1,
    filter: 1,
    openId: "",
    ...getSign(),
  })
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
        return;
      }
      if (res.code === 2) {
        uni.showToast({
          title: res?.data?.[0]?.titleTime,
          icon: "error",
        });
        return;
      }
      const newData = dataProcessing(res, null, "unfilteredRestart");
      historyStore.setHistoryList(newData);
      recordData.value = newData;

      // 先取出已缓存的 lolOnline，再按 nameInfoNew 更新对应项后保存
      // 不能用 openId 匹配：同一账号不同大区的 openId 相同，会互相覆盖
      saveLolOnlineCache(newData, userHistory.nameInfoNew);

      uni.showToast({
        title: "更新战绩成功",
        icon: "success",
      });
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
