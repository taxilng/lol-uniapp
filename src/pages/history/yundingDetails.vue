<template>
  <view
    class="max-w-screen-md mx-auto overflow-y-auto bg-slate-50 h-full flex flex-col"
  >
    <WuwanTftDetail
      v-if="isTftDetail"
      :match="wuwanMatch"
      @select-player="handleSelectPlayer"
    />
    <template v-else>
      <view v-if="loading" class="py-10 text-center text-sm text-gray-500">
        加载中...
      </view>
      <view v-else class="p-2">
        <uv-button
          size="small"
          type="success"
          text="返回首页"
          @click="goHome"
        ></uv-button>
      </view>
    </template>
  </view>
</template>

<script setup>
import { ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import WuwanTftDetail from "@/components/WuwanTftDetail.vue";
import {
  getYunDingDetailOneInfo,
  getYunDingDetailInfo,
} from "@/axios/api";
import { getSign, navigateToWithLimit } from "@/utils/auth";
import { areaMap } from "@/utils/area.js";
import { userHistoryStore } from "@/stores/userHistory";
import {
  haitunEnsureTftMatchDetail,
  restoreHaitunTftMatchCache,
} from "@/api/haitunAdapter";
import {
  normalizeLzyumiTftDetail,
  enrichLzyumiTftMatch,
} from "@/pages/history/lzyumiTftDetail";

const historyStore = userHistoryStore();
const userHistory = ref({});
const userHistoryDetails = ref({});
const loading = ref(true);
const isTftDetail = ref(false);
const wuwanMatch = ref(null);
// 防止快速返回/重复进入时旧请求回写
let detailRequestToken = 0;

function goHome() {
  navigateToWithLimit({
    url: "/pages/index/index",
  });
}

/**
 * 点击对局内其他玩家：带上「昵称#尾标」回首页云顶 Tab，自动查询该玩家的云顶战绩
 */
function handleSelectPlayer(player) {
  if (!player?.name) return;
  if (!player.tagLine) {
    uni.showToast({
      title: "该玩家缺少尾标，无法查询",
      icon: "none",
    });
    return;
  }
  const historyList = historyStore.historyList ?? {};
  uni.setStorageSync(
    "pendingYundingQuery",
    JSON.stringify({
      nickname: `${player.name}#${player.tagLine}`,
      areaId: historyList.areaId,
    })
  );
  navigateToWithLimit({
    url: "/pages/index/index?activeTab=1",
  });
}

function applyPartialDetail(oneData, context) {
  const match = normalizeLzyumiTftDetail(oneData, context);
  if (!match) return null;
  wuwanMatch.value = match;
  isTftDetail.value = true;
  loading.value = false;
  return match;
}

function applyComplexDetail(match, infoData) {
  const merged = enrichLzyumiTftMatch(match, infoData);
  if (merged) wuwanMatch.value = merged;
  return merged;
}

/**
 * 地址1/2/3 云顶详情渐进式加载：
 * 1. 先请求体量小的 getYunDingDetailOneInfo，立即用基础数据渲染地址4 同款详情
 * 2. 再请求体量大的 getYunDingDetailInfo，把图标/存活回合等细节增量补全
 */
async function loadLzyumiTftDetail() {
  const detail = userHistoryDetails.value;
  const gameId = detail?.game_id;
  if (!gameId) {
    loading.value = false;
    return;
  }
  const token = ++detailRequestToken;
  const context = {
    nameInfoNew:
      userHistory.value?.nameInfoNew ||
      (userHistory.value?.name
        ? `${userHistory.value.name}#${userHistory.value.tagLine || ""}`
        : ""),
    ranking: detail?.ranking,
  };

  // 内存缓存：正常跳转同场对局不重复请求；兼容旧缓存直接存接口响应
  const cached = historyStore.historyDetailObj?.[gameId];
  let oneData =
    cached?.oneData || (cached?.data && !cached?.infoData ? cached.data : null);
  let infoData = cached?.infoData || null;

  if (oneData) {
    applyPartialDetail(oneData, context);
  } else {
    loading.value = true;
    try {
      const resp = await getYunDingDetailOneInfo({
        id: userHistory.value.openId,
        gameId,
        area: userHistory.value.areaId,
        ...getSign(),
      });
      if (token !== detailRequestToken) return;
      const res = resp.data;
      if (!res?.data) {
        uni.showToast({
          title: "查询数据失败，请重试",
          icon: "error",
        });
        loading.value = false;
        return;
      }
      oneData = res.data;
      historyStore.setHistoryDetailObj({
        gameId,
        value: { oneData, infoData: null },
      });
      applyPartialDetail(oneData, context);
    } catch (error) {
      console.log("云顶详情基础数据加载失败", error);
      loading.value = false;
      return;
    }
  }

  // 调试：暂时注释掉第二个接口，只看第一段 OneInfo 的页面效果
  // if (infoData) {
  //   applyComplexDetail(wuwanMatch.value, infoData);
  //   return;
  // }
  //
  // try {
  //   const resp1 = await getYunDingDetailInfo({
  //     id: userHistory.value.openId,
  //     gameId,
  //     area: userHistory.value.areaId,
  //     areaName: areaMap[userHistory.value.areaId]?.name,
  //     ...getSign(),
  //   });
  //   if (token !== detailRequestToken) return;
  //   const res = resp1.data;
  //   if (!res?.data) return;
  //   infoData = res.data;
  //   historyStore.setHistoryDetailObj({
  //     gameId,
  //     value: { oneData, infoData },
  //   });
  //   applyComplexDetail(wuwanMatch.value, infoData);
  // } catch (error) {
  //   console.log("云顶详情完整数据加载失败", error);
  // }
}

onLoad(async options => {
  // 优先从 Pinia store 取数据（正常跳转场景）
  let detail = historyStore.historyDetail ?? {};
  // store 为空时从 localStorage 恢复（刷新场景）
  if (!detail || Object.keys(detail).length === 0) {
    try {
      const cached = uni.getStorageSync("yundingDetailCache");
      if (cached) {
        detail = JSON.parse(cached);
        // 同步回 store
        historyStore.setHistoryDetail(detail);
      }
    } catch (e) {
      console.log("恢复详情缓存失败", e);
    }
  }
  // 同样恢复列表数据到 store，便于列表页返回时使用
  if (
    !historyStore.historyList ||
    Object.keys(historyStore.historyList).length === 0
  ) {
    try {
      const listCached = uni.getStorageSync("yundingListCache");
      if (listCached) {
        historyStore.setHistoryList(JSON.parse(listCached));
      }
    } catch (e) {
      console.log("恢复列表缓存失败", e);
    }
  }
  // 地址4/地址5/地址6/地址9/地址7/地址8：列表数据已包含完整对局详情，直接渲染
  if (
    (detail.__wuwanTft ||
      detail.__czjTft ||
      detail.__lesoTft ||
      detail.__jccTft ||
      detail.__haitunTft) &&
    detail.match
  ) {
    isTftDetail.value = true;
    wuwanMatch.value = detail.match;
    loading.value = false;
    if (detail.__haitunTft && !detail.match.detailLoaded) {
      loading.value = true;
      // 刷新场景：适配器内存缓存已被清空（列表页没挂载不会 restore），
      // 先把本地缓存的概要 match 回填，否则 haitunEnsureTftMatchDetail 取不到概要会直接返回，
      // 导致 /haitun-tft-detail 不再请求
      restoreHaitunTftMatchCache([detail.match]);
      try {
        const full = await haitunEnsureTftMatchDetail(detail.match.id);
        if (full) wuwanMatch.value = full;
      } catch (error) {
        console.log("云顶详情补全失败", error);
      } finally {
        loading.value = false;
      }
    }
    return;
  }
  // 地址1/2/3：两个接口组合渐进加载，展示地址4 同款云顶详情
  userHistory.value = historyStore.historyList ?? {};
  loading.value = true;
  userHistoryDetails.value = { ...detail };
  loadLzyumiTftDetail();
});
</script>

<style lang="scss" scoped></style>
