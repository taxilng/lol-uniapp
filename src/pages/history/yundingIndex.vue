<template>
  <view class="max-w-screen-sm mx-auto h-full overflow-y-auto bg-slate-50">
    <template v-if="!recordData.data?.length">
      <uv-button
        size="small"
        type="success"
        text="返回首页"
        @click="goHome"
      ></uv-button>
    </template>
    <view class="history">
      <view
        @click="updateRecord"
        class="flex items-center relative p-2 bg-slate-100"
      >
        <view>
          <LolAvartar
            :size="40"
            :iconId="recordData.iconId"
            :loading="loading || pageLoading"
          />
        </view>

        <view class="ml-2 min-w-0 flex-1">
          <view class="font-medium flex flex-wrap items-center">
            <uv-tooltip
              class="text-base"
              color="#000"
              size="1rem"
              :text="recordData.nameInfoNew"
              overlay
              direction="bottom"
            ></uv-tooltip>
            <text class="text-xs ml-2 text-gray-800"
              >V{{ recordData.level }}</text
            >
            <text
              v-if="recordData.regionName"
              class="text-xs ml-2 px-1 rounded bg-slate-200 text-gray-600"
              >{{ recordData.regionName }}</text
            >
          </view>
          <view
            class="message-detail text-xs"
            v-html="renderImg(recordData.messageDetail)"
          ></view>
        </view>
        <view
          class="ml-2 p-2 shrink-0"
          v-if="recordData.name || recordData.data?.length"
          @click.stop="refreshTft"
        >
          <uv-icon name="moments" color="#2979ff" size="28"></uv-icon>
        </view>
      </view>

      <!-- 分页控制：每页条数 + 上一页/下一页 -->
      <view
        v-if="recordData.data?.length"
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
            :disabled="(currentPage >= totalPages && !hasMore) || pageLoading"
            @click="nextPage"
          ></uv-button>
        </view>
      </view>

      <view
        v-if="recordData?.curryMap?.gameId"
        class="flex justify-center bg-violet-200 w-full p-2 items-center"
        @click="handleOpenCurrentDetailCorn()"
      >
        <view class="mr-4">
          <GameScoreLevel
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
      <template v-if="recordData.data?.length">
        <view
          class="p-2 m-2 shadow-md rounded-lg overflow-hidden"
          v-for="(item, index) in pagedData"
          :key="index"
          @click="handleOpenHistoryDetail(item)"
        >
          <view class="flex items-center cursor-pointer">
            <view class="flex flex-col items-center shrink-0">
              <TftPlacementBadge :placement="item.ranking" :size="80" />
            </view>
            <view class="text-sm ml-2">
              <view class="text-xs">{{
                levelConfig.yunding_mod[item.game_match_type]
              }}</view>
              <view class="mt-1">
               结束时间 {{ parseTime(`${item.end_time}000`) }}
              </view>
            </view>
          </view>
        </view>
      </template>
      <view v-else class="py-10">
        <uv-empty text="暂无数据" iconSize="100"></uv-empty>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, watch, onActivated } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import LolAvartar from "@/components/LolAvartar.vue";
import GameScoreLevel from "@/components/GameScoreLevel.vue";
import TftPlacementBadge from "@/components/TftPlacementBadge.vue";
import { useRouter } from "vue-router";
import {
  getSign,
  parseTime,
  secondsToHms,
  timePassed,
  navigateToWithLimit,
  yundingDataProcessing,
  handlerso1Data,
  replaceStrings,
} from "@/utils/auth";
import { searchPlayerAll } from "@/axios/api";
import {
  getWuwanTftMatch,
  wuwanFetchYundingRecord,
} from "@/api/wuwanAdapter";
import { getCzjTftMatch, czjFetchYundingRecord } from "@/api/czj";
import { getLesoTftMatch, lesoFetchYundingRecord } from "@/api/leso";
import { getJccTftMatch, jccFetchYundingRecord } from "@/api/jcc";
import { getHaitunTftMatch, haitunFetchYundingRecord } from "@/api/haitunAdapter";
import { areaMap, levelConfig, platformMap } from "@/utils/area.js";
import screenshot from "@/utils/screenshot";
import { userHistoryStore } from "@/stores/userHistory";
import {
  slimYundingList,
  slimYundingDetail,
  saveAllTftMatches,
  restoreAllTftMatches,
} from "@/utils/yundingCache";
const historyStore = userHistoryStore();

const recordData = ref({});
const router = useRouter();

// 列表分页
const pageSizeOptions = [10, 15, 20];
const pageSizeLabels = computed(() => pageSizeOptions.map(n => `${n} 条`));
const pageSize = ref(10);
const currentPage = ref(1);
const pageSizeIndex = computed(() => pageSizeOptions.indexOf(pageSize.value));
// 地址4（搜联盟）/ 地址5（峡谷查个分）/ 地址6（吾玩）/ 地址9（绩查查）云顶：接口支持 page+size，
// 按页真实请求并替换列表；其余来源继续用「已加载列表本地切片 + 按条数补拉」。
const isLesoRealPaging = computed(
  () => !!recordData.value.__lesoTft || !!recordData.value.__jccTft || !!recordData.value.__wuwanTft || !!recordData.value.__czjTft
);
// 地址1/2/3（lzyumi 系）云顶：通过加大 allCount 补拉更多战绩
const isLzyumiTft = computed(
  () => !isLesoRealPaging.value &&
    !recordData.value.__haitunTft &&
    !!recordData.value.data?.length &&
    !!recordData.value.name
);
const lesoHasMore = ref(true);
// 首次进入的列表按 count 预拉，先本地裁剪到 pageSize；翻页后列表本身就是一页
const lesoRealFetched = ref(false);
// 真实分页页缓存：page → 该页的 recordData 快照，避免翻页时重复调接口消耗查询次数
// key 格式：`${page}:${pageSize}`，换每页条数后自动失效
const tftPageCache = new Map();
function pageCacheKey(page) {
  return `${page}:${pageSize.value}`;
}
function clearPageCache() {
  tftPageCache.clear();
}
const totalPages = computed(() =>
  isLesoRealPaging.value
    ? currentPage.value + (lesoHasMore.value ? 1 : 0)
    : Math.max(1, Math.ceil((recordData.value.data?.length || 0) / pageSize.value))
);
const pagedData = computed(() => {
  const list = recordData.value.data || [];
  if (isLesoRealPaging.value) {
    return lesoRealFetched.value ? list : list.slice(0, pageSize.value);
  }
  const start = (currentPage.value - 1) * pageSize.value;
  return list.slice(start, start + pageSize.value);
});

watch(pageSize, () => {
  currentPage.value = 1;
});
watch(totalPages, value => {
  if (currentPage.value > value) currentPage.value = value;
});

/* ---------------- 分页联动查询接口（地址4 搜联盟 / 地址6 吾玩） ---------------- */

// 支持按条数重新拉取的来源：传入 count 即可拿到最近 count 场
// （地址7/8 云顶接口只回最近 10 场，nextBaton/startIdx 上游都不认，所以不参与翻页）
const PAGE_FETCHERS = {
  __lesoTft: lesoFetchYundingRecord,
  __jccTft: jccFetchYundingRecord,
  __wuwanTft: wuwanFetchYundingRecord,
  __czjTft: czjFetchYundingRecord,
};
const PAGE_MATCH_GETTERS = {
  __lesoTft: getLesoTftMatch,
  __jccTft: getJccTftMatch,
  __wuwanTft: getWuwanTftMatch,
  __czjTft: getCzjTftMatch,
};

const pageLoading = ref(false);
// 接口是否还可能有更早的战绩（地址4/5/6/9 支持翻页拉取，其他来源只在已加载数据内分页）
const hasMore = ref(false);
const pageText = computed(() => `第${currentPage.value}页`);

function currentSourceKey() {
  if (recordData.value.__lesoTft) return "__lesoTft";
  if (recordData.value.__jccTft) return "__jccTft";
  if (recordData.value.__wuwanTft) return "__wuwanTft";
  if (recordData.value.__czjTft) return "__czjTft";
  return "";
}

/** 把重新拉取的列表写回页面 / store / localStorage，并同步 TFT 详情缓存 */
function applyFetchedRecord(next) {
  const prev = recordData.value || {};
  // 真实分页时带 puuid 跳过了解析召唤师，适配器拿不到头像/等级/大区，
  // 翻页精简模式还会跳过 ranks/profile，段位队列等也为空——
  // 用上一页已渲染的值兜底，避免翻页后头像/段位等信息丢失
  recordData.value = {
    ...next,
    iconId: next.iconId || prev.iconId,
    level: next.level || prev.level,
    regionName: next.regionName || prev.regionName,
    areaName: next.areaName || prev.areaName,
    serverId: next.serverId || prev.serverId,
    rankedQueues:
      Array.isArray(next.rankedQueues) && next.rankedQueues.length
        ? next.rankedQueues
        : prev.rankedQueues,
    privacy: next.privacy ?? prev.privacy,
  };
  historyStore.setHistoryList(recordData.value);
  uni.setStorageSync("YundingRecord", JSON.stringify(recordData.value));
  uni.setStorageSync(
    "yundingListCache",
    JSON.stringify(slimYundingList(recordData.value))
  );
  const getter = PAGE_MATCH_GETTERS[currentSourceKey()];
  if (getter) {
    const allMatches = (recordData.value.data || [])
      .map(item => getter(item.game_id))
      .filter(Boolean);
    saveAllTftMatches(allMatches);
  }
}

/**
 * 保证列表已加载到 count 条
 * @returns {Promise<boolean>} 是否已加载够 count 条
 */
async function ensureLoaded(count) {
  if ((recordData.value.data?.length || 0) >= count) return true;
  const key = currentSourceKey();
  const fetcher = key ? PAGE_FETCHERS[key] : null;
  if (!fetcher) {
    hasMore.value = false;
    return false;
  }
  const { name, tagLine, areaId } = recordData.value;
  if (!name || !tagLine) {
    hasMore.value = false;
    return false;
  }
  pageLoading.value = true;
  try {
    const next = await fetcher({
      gameName: name,
      tagLine,
      areaId,
      // 地址9：大区用服务端自动匹配的结果，冷启动翻页也能对上
      area: recordData.value.areaName,
      count,
      // 已解析过 puuid，补拉时不再重复解析召唤师
      puuid: recordData.value.puuid,
      // 地址6翻页精简模式：传 serverId 后只调 matches 一条接口
      serverId: recordData.value.serverId,
    });
    const loaded = next?.data?.length || 0;
    if (!loaded) {
      hasMore.value = false;
      return false;
    }
    applyFetchedRecord(next);
    hasMore.value = loaded >= count;
    return loaded >= count;
  } catch (error) {
    uni.showToast({ title: error?.message || "加载更多战绩失败", icon: "none" });
    return false;
  } finally {
    pageLoading.value = false;
  }
}

/**
 * 地址4 / 地址5 / 地址6 / 地址9 云顶真实分页：按 page/pageSize 请求单页数据并整体替换列表。
 * 适配器会重建 recordData 的所有派生字段与详情缓存。
 */
async function fetchLesoTftRealPage(target) {
  if (pageLoading.value) return;
  const { name, tagLine, areaId, puuid } = recordData.value;
  if (!name || !tagLine) return;

  // 页缓存命中：直接用缓存数据，不再调接口（节约查询次数）
  const cached = tftPageCache.get(pageCacheKey(target));
  if (cached) {
    applyFetchedRecord(cached);
    lesoHasMore.value = cached.hasMore !== false;
    hasMore.value = lesoHasMore.value;
    currentPage.value = target;
    lesoRealFetched.value = true;
    return;
  }

  const fetcher = recordData.value.__jccTft
    ? jccFetchYundingRecord
    : recordData.value.__wuwanTft
    ? wuwanFetchYundingRecord
    : recordData.value.__czjTft
    ? czjFetchYundingRecord
    : lesoFetchYundingRecord;
  pageLoading.value = true;
  try {
    const next = await fetcher({
      gameName: name,
      tagLine,
      areaId,
      area: recordData.value.areaName,
      count: pageSize.value,
      page: target,
      puuid,
      // 地址6翻页精简模式：传 serverId 后只调 matches 一条接口，不再调 preview/profile/ranks
      serverId: recordData.value.serverId,
    });
    // 存入页缓存，下次翻回这页时直接用
    tftPageCache.set(pageCacheKey(target), next);
    applyFetchedRecord(next);
    lesoHasMore.value = next.hasMore !== false;
    hasMore.value = lesoHasMore.value;
    currentPage.value = target;
    lesoRealFetched.value = true;
  } catch (error) {
    console.log("搜联盟云顶分页加载失败", error);
    uni.showToast({ title: error?.message || "加载战绩失败", icon: "none" });
  } finally {
    pageLoading.value = false;
  }
}

/**
 * 地址1/2/3（lzyumi 系）云顶补拉：用更大的 allCount 重新请求接口，
 * 合并去重后替换列表。接口返回的是「最近 N 场」，包含已有数据，
 * 按 gameId 去重即可。
 */
async function ensureLzyumiLoaded(count) {
  const userHistory = recordData.value;
  const areaName = areaMap[userHistory.areaId]?.name;
  if (!userHistory.name || !areaName) {
    hasMore.value = false;
    return false;
  }
  pageLoading.value = true;
  try {
    const resp = await searchPlayerAll({
      nickname: userHistory.nameInfoNew?.replace("#", "*~*~*"),
      allCount: count,
      areaId: userHistory.areaId,
      areaName,
      seleMe: 1,
      filter: 1,
      modelId: "2",
      openId: "",
      ...getSign(),
    }, undefined, { skipAssets: true });
    let res = resp.data;
    if (typeof res === "string") {
      try { res = JSON.parse(res); } catch { /* ignore */ }
    }
    if (!res?.data) {
      hasMore.value = false;
      return false;
    }
    const newData = yundingDataProcessing(res);
    const loaded = newData.data?.length || 0;
    if (!loaded) {
      hasMore.value = false;
      return false;
    }
    // 合并去重：新数据可能包含已有数据，按 gameId 去重
    const existingIds = new Set(
      (recordData.value.data || []).map(d => d.game_id)
    );
    const merged = [
      ...(recordData.value.data || []),
      ...(newData.data || []).filter(d => !existingIds.has(d.game_id)),
    ];
    recordData.value = {
      ...newData,
      data: merged,
      totalGames: merged.length,
    };
    historyStore.setHistoryList(recordData.value);
    uni.setStorageSync("YundingRecord", JSON.stringify(recordData.value));
    uni.setStorageSync(
      "yundingListCache",
      JSON.stringify(slimYundingList(recordData.value))
    );
    // 返回的数据量 < 请求量 → 没有更多了
    hasMore.value = loaded >= count;
    return loaded >= count;
  } catch (error) {
    console.log("地址1/2/3云顶补拉失败", error);
    uni.showToast({ title: error?.errMsg || "加载更多战绩失败", icon: "none" });
    return false;
  } finally {
    pageLoading.value = false;
  }
}

/** 跳到指定页，数据不足时先调接口补拉 */
async function goPage(target) {
  if (pageLoading.value || target < 1) return;
  if (isLesoRealPaging.value) {
    if (target > currentPage.value && !lesoHasMore.value) {
      uni.showToast({ title: "没有更多战绩了", icon: "none" });
      return;
    }
    await fetchLesoTftRealPage(target);
    return;
  }
  const need = target * pageSize.value;
  if ((recordData.value.data?.length || 0) < need) {
    if (!hasMore.value) {
      uni.showToast({ title: "没有更多战绩了", icon: "none" });
      return;
    }
    if (isLzyumiTft.value) {
      await ensureLzyumiLoaded(need);
    } else {
      await ensureLoaded(need);
    }
    const after = recordData.value.data?.length || 0;
    const pages = Math.max(1, Math.ceil(after / pageSize.value));
    if (target > pages) {
      // 只有确认接口没有更多数据时才提示（网络失败时 hasMore 仍为 true）
      if (!hasMore.value) {
        uni.showToast({ title: "没有更多战绩了", icon: "none" });
      }
      return;
    }
  }
  currentPage.value = target;
}

async function onPageSizeChange(event) {
  const size = pageSizeOptions[Number(event.detail.value)];
  if (!size || size === pageSize.value || pageLoading.value) return;
  if (isLesoRealPaging.value) {
    // 换每页条数 = 清空页缓存（key 含 pageSize，旧缓存自动失效）
    clearPageCache();
    pageSize.value = size;
    lesoHasMore.value = true;
    await fetchLesoTftRealPage(1);
    return;
  }
  // 每页条数超过已加载条数时，先按新条数重新拉取
  if ((recordData.value.data?.length || 0) < size) {
    if (isLzyumiTft.value) {
      await ensureLzyumiLoaded(size);
    } else {
      await ensureLoaded(size);
    }
  }
  pageSize.value = size;
  currentPage.value = 1;
}
function prevPage() {
  goPage(currentPage.value - 1);
}
function nextPage() {
  goPage(currentPage.value + 1);
}
const shareLoading = ref(false);
// console.log(recordData.value);

function handleOpenHistoryDetail(item) {
  if (
    recordData.value.__wuwanTft ||
    recordData.value.__czjTft ||
    recordData.value.__lesoTft ||
    recordData.value.__jccTft ||
    recordData.value.__haitunTft
  ) {
    const tftSource = recordData.value.__lesoTft
      ? { flag: "__lesoTft", get: getLesoTftMatch }
      : recordData.value.__jccTft
      ? { flag: "__jccTft", get: getJccTftMatch }
      : recordData.value.__czjTft
      ? { flag: "__czjTft", get: getCzjTftMatch }
      : recordData.value.__haitunTft
      ? { flag: "__haitunTft", get: getHaitunTftMatch }
      : { flag: "__wuwanTft", get: getWuwanTftMatch };
    const match = tftSource.get(item.game_id);
    if (!match) {
      uni.showToast({ title: "详情已释放，请回首页重新查询", icon: "none" });
      return;
    }
    const detailPayload = { [tftSource.flag]: true, match };
    historyStore.setHistoryList(recordData.value);
    historyStore.setHistoryDetail(detailPayload);
    // 持久化列表和详情到 localStorage（精简后只保留页面用到的字段）
    uni.setStorageSync("yundingListCache", JSON.stringify(slimYundingList(recordData.value)));
    uni.setStorageSync("yundingDetailCache", JSON.stringify(slimYundingDetail(detailPayload)));
    // 把所有 TFT match 存到 localStorage，刷新后可恢复到适配器内存 Cache
    const allMatches = recordData.value.data
      .map(d => tftSource.get(d.game_id))
      .filter(Boolean);
    saveAllTftMatches(allMatches);
    navigateToWithLimit({
      url: `/pages/history/yundingDetails?matchId=${encodeURIComponent(item.game_id)}`,
    });
    return;
  }
  historyStore.setHistoryDetail(item);
  historyStore.setHistoryList(recordData.value);
  // 普通云顶详情也持久化（精简后只保留页面用到的字段）
  uni.setStorageSync("yundingListCache", JSON.stringify(slimYundingList(recordData.value)));
  uni.setStorageSync("yundingDetailCache", JSON.stringify(slimYundingDetail(item)));
  navigateToWithLimit({
    url: `/pages/history/yundingDetails?matchId=${encodeURIComponent(item.game_id)}`,
  });
}

function goHome() {
  navigateToWithLimit({
    url: "/pages/index/index",
  });
}

function handleOpenCurrentDetail() {
  console.log("运行22");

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

onLoad(() => {
  // 优先从 Pinia store 取数据（正常跳转场景），store 为空时从 localStorage 恢复（刷新场景）
  let userHistory = historyStore.historyList ?? {};
  if (!userHistory || !Reflect.has(userHistory, "data")) {
    try {
      const cached = uni.getStorageSync("yundingListCache");
      if (cached) {
        userHistory = JSON.parse(cached);
      }
    } catch (e) {
      console.log("恢复列表缓存失败", e);
    }
  }
  recordData.value = { ...userHistory };
  // 地址4/5/6/9 支持按条数重新调接口补拉；地址1/2/3 通过加大 allCount 补拉
  hasMore.value = Boolean(
    recordData.value.__lesoTft ||
      recordData.value.__jccTft ||
      recordData.value.__wuwanTft ||
      recordData.value.__czjTft ||
      isLzyumiTft.value
  );
  // 同步回 store，确保后续详情页也能从 store 取到
  if (recordData.value?.data?.length) {
    historyStore.setHistoryList(recordData.value);
    // TFT 来源：从 localStorage 恢复所有 match 到适配器内存 Cache
    if (
      userHistory.__lesoTft ||
      userHistory.__jccTft ||
      userHistory.__czjTft ||
      userHistory.__wuwanTft ||
      userHistory.__haitunTft
    ) {
      restoreAllTftMatches(userHistory);
    }
  }
  console.log("能触发吗？", userHistory);
});

function renderImg(messageDetail) {
  return (messageDetail || "").split(
    '<img style="margin-left:0.3rem;width: 0.36rem;" src="./image/zd.png">'
  ).join("");
}

const loading = ref(false);

// 刷新列表：回到第一页，调用「查询第一页」的接口重新拉取
async function refreshTft() {
  if (pageLoading.value || loading.value) return;
  currentPage.value = 1;
  hasMore.value = true;
  lesoHasMore.value = true;
  lesoRealFetched.value = false;
  clearPageCache();
  // 地址4/5/6/9：接口支持分页，直接重新请求第一页
  if (isLesoRealPaging.value) {
    await fetchLesoTftRealPage(1);
    return;
  }
  // 地址7/8：云顶历史接口只回最近 10 场，重新拉这一页即可
  if (recordData.value.__haitunTft) {
    const { name, tagLine, areaId } = recordData.value;
    if (!name) return;
    pageLoading.value = true;
    try {
      const next = await haitunFetchYundingRecord({
        gameName: name,
        tagLine,
        areaId,
        count: pageSize.value,
      });
      applyFetchedRecord(next);
      hasMore.value = false;
      lesoHasMore.value = false;
    } catch (error) {
      uni.showToast({ title: error?.message || "刷新失败", icon: "none" });
    } finally {
      pageLoading.value = false;
    }
    return;
  }
  // 地址1/2/3：用查询第一页的接口重新拉取
  updateRecord();
}

function updateRecord() {
  if (
    recordData.value.__wuwanTft ||
    recordData.value.__czjTft ||
    recordData.value.__lesoTft ||
    recordData.value.__jccTft ||
    recordData.value.__haitunTft
  ) {
    // 云顶战绩不支持在原页面重新拉取，名称处已提供点击复制昵称
    return;
  }
  // 刷新场景下 store 可能为空（数据从 localStorage 恢复），回退到当前页面数据
  const stored = historyStore.historyList;
  const userHistory = stored?.nameInfoNew ? stored : recordData.value || {};
  const { name: areaName } = areaMap[userHistory.areaId] ?? {};
  loading.value = true;
  searchPlayerAll({
    nickname: userHistory.nameInfoNew?.replace("#", "*~*~*"),
    allCount: 30,
    areaId: userHistory.areaId,
    areaName,
    seleMe: 1,
    filter: 1,
    modelId: "2",
    openId: "",
    ...getSign(),
  }, undefined, { skipAssets: true })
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
      const newData = yundingDataProcessing(res);
      historyStore.setHistoryList(newData);
      recordData.value = newData;
      // 同步存 localStorage（精简后只保留页面用到的字段）
      uni.setStorageSync("yundingListCache", JSON.stringify(slimYundingList(newData)));
      console.log("新格式", newData);
      uni.showToast({
        title: "更新战绩成功",
        icon: "success",
      });
    })
    .finally(() => {
      loading.value = false;
    });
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
  line-height: 24px;

  :deep(img) {
    width: 1rem !important;
  }
}

.share {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 10;
}
</style>
