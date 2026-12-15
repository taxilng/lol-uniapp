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
    <template v-if="!userHistoryDetails.game_id">
      <uv-button
        size="small"
        type="success"
        text="返回首页"
        @click="goHome"
      ></uv-button>
    </template>
    <view class="history-details">
      <view
        class="flex justify-between items-center p-1 bg-blue-100"
        @click="getHistoryDetails"
      >
        <view class="flex items-center">
          <LolAvartar
            :size="40"
            :loading="loading"
            :iconId="
              userHistoryDetails.profileIcon ??
              userHistory.iconId ??
              userHistory.profileIcon
            "
          />
          <view>
            <text class="ml-2 text-base">{{
              userHistoryDetails.riotIdGameName ??
              userHistory.name ??
              userHistory.riotIdGameName
            }}</text>
            <text class="ml-2 text-base">{{ gameData.set_name }}</text>
            <view>
              <text class="ml-2 text-sm">{{
                parseTime(`${gameData.end_time}000`)
              }}</text>
              <text class="ml-2 text-sm">{{
                secondsToHms(gameData.duration)
              }}</text>
            </view>
          </view>
        </view>
      </view>
      <view class="mt-2">
        <view
          class="flex pt-2 mb-2"
          v-for="(player, playerIndex) in gameData.member_exploit_list"
          :key="playerIndex"
        >
          <view class="px-2">
            <view>
              <ChessHeroAvatar :iconId="player.head_icon_id" :size="60" />
            </view>
            <view class="mt-1 text-sm">第{{ getRanking(player.ranking) }}</view>
          </view>

          <view class="ml-1 flex-1">
            <view class="flex flex-wrap">
              <view
                class="mb-3"
                v-for="(equipIndex, idx) in player.piece_list"
                :key="idx"
              >
                <ChessImages
                  v-if="equipIndex.id"
                  :iconId="idConvert(gameData.set_name, equipIndex.id)"
                  :basePrice="equipIndex.base_price"
                  :starNum="equipIndex.star_num"
                  :size="60"
                />
                <ChessImages
                  v-if="equipIndex.piece_id"
                  :picture="equipIndex.picture"
                  :starNum="equipIndex.star_num"
                  :size="60"
                />
              </view>
            </view>

            <view class="flex justify-between mt-1 text-sm pr-2">
              <text
                @click="goHistoryList(player)"
                class="cursor-pointer"
                :class="{
                  'text-fuchsia-500': player.nickname?.includes(
                    userHistory.nameInfoNew
                  ),
                }"
                >{{ player.nickname }}</text
              >
              <text class="ml-1 text-blue-400">{{
                areaMap[player.areaId]?.name
              }}</text>
              <view>
                <img
                  v-if="player.game_rank_list?.[0]?.tier"
                  class="w-5 h-5 inline-block"
                  :src="`https://wegame.gtimg.com/g.26-r.c2d3c/helper/lol/v2/tier/tier-${player.game_rank_list?.[0]?.tier}.png`"
                />
                <text>
                  {{ levelConfig.tier?.[player.game_rank_list?.[0]?.tier] }}
                </text>
                <text>
                  {{ levelConfig.level?.[player.game_rank_list?.[0]?.rank] }}
                </text>
                <text>
                  {{ player.game_rank_list?.[0]?.league_points }}
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
    </template>
  </view>
</template>

<script setup>
import { ref, watch } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import LolAvartar from "@/components/LolAvartar.vue";
import ChessHeroAvatar from "@/components/ChessHeroAvatar.vue";
import ChessImages from "@/components/ChessImages.vue";
import WuwanTftDetail from "@/components/WuwanTftDetail.vue";
import {
  getYunDingDetailOneInfo,
  getYunDingDetailInfo,
  searchPlayerAll,
} from "@/axios/api";
import {
  getSign,
  yundingDataProcessing,
  parseTime,
  secondsToHms,
  handlerso1Data,
  navigateToWithLimit,
  getRanking,
} from "@/utils/auth";
import screenshot from "@/utils/screenshot";
import {
  areaMap,
  levelConfig,
  platformMap,
  S5ChessList,
  getYundingYxInfo,
  getYundingYxInfoBack,
} from "@/utils/area.js";
import { userHistoryStore } from "@/stores/userHistory";
import {
  haitunEnsureTftMatchDetail,
  restoreHaitunTftMatchCache,
} from "@/api/haitunAdapter";

const historyStore = userHistoryStore();
const userHistory = ref({});
const loading = ref(true);
const gameData = ref({
  teamDetails: [],
});

function goHome() {
  navigateToWithLimit({
    url: "/pages/index/index",
  });
}

watch(
  gameData,
  val => {
    console.log("gameData", val);
  },
  { deep: true, immediate: true }
);

watch(
  loading,
  val => {
    console.log("我的加载值", val);
  },
  { deep: true, immediate: true }
);

// 段位颜色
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

const getRankColor = tier => {
  return ranks.find(item => item.name === tier.slice(0, 2))?.color;
};

function idConvert(set_name, id) {
  // console.log("哇哈哈哈", set_name, id);

  if (set_name === "s5") {
    return S5ChessList.find(v => v.chessId === String(id))?.name;
  } else {
    const imgUrl = getYundingYxInfo(id);
    if (imgUrl) {
      return imgUrl;
    } else {
      return getYundingYxInfoBack(id);
    }
  }
}

function goHistoryList(player) {
  console.log("玩家", player);
  const { name: areaName } = areaMap[player.areaId];
  loading.value = true;
  searchPlayerAll({
    nickname: player.nickname?.replace("#", "*~*~*"),
    allCount: 10,
    areaId: player.areaId,
    areaName,
    openId: player.openid,
    seleMe: 1,
    filter: 1,
    modelId: "2",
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
      const newData = yundingDataProcessing(res);
      historyStore.setSingleYundingData(newData);
      console.log("新格式", newData);
      navigateToWithLimit({
        url: "/pages/index/index?activeTab=1",
      });
    })
    .finally(() => {
      loading.value = false;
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

function getGameInfo(item) {
  return [
    {
      label: "战绩",
      icon: "icon-data1",
      value: `击杀${item.totalKills}/死亡${item.totalDeaths}/助攻${item.totalAssists}`,
    },
    {
      label: "金币",
      icon: "icon-data2",
      value: item.totalGoldEarned,
    },
    {
      label: "防御塔",
      icon: "icon-data3",
      value: item.totalTurretsKilled,
    },
    {
      label: "兵营",
      icon: "icon-data4",
      value: item.totalDampenKilled,
    },
    {
      label: "大龙",
      icon: "icon-data5",
      value: item.totalDragonKills,
    },
    {
      label: "基地",
      icon: "icon-data6",
      value: item.totalDampenKilled,
    },
  ];
}
const shareLoading = ref(false);

function getGamePlayers(item) {
  return gameData.value.wgBattleDetailInfo.filter(
    v => v.teamId === item.teamId
  );
}

function getGameLevel(eloScore) {
  let backgroundColor;
  let level;
  if (eloScore < 400) {
    level = "黑铁混战记";
    backgroundColor = "#444444";
  } else if (eloScore < 800) {
    level = "青铜争锋录";
    backgroundColor = "#cd7f32";
  } else if (eloScore < 1200) {
    level = "白银对决篇";
    backgroundColor = "#c0c0c0";
  } else if (eloScore < 1600) {
    level = "黄金策略战";
    backgroundColor = "#ffd700";
  } else if (eloScore < 2000) {
    level = "铂金技艺赛";
    backgroundColor = "#e5e4e2";
  } else if (eloScore < 2400) {
    level = "翡翠博弈局";
    backgroundColor = "#50c878";
  } else if (eloScore < 2800) {
    level = "钻石巅峰战";
    backgroundColor = "#0090b1";
  } else {
    level = "大师传奇赛";
    backgroundColor = "#800080";
  }

  return {
    level,
    backgroundColor,
  };
}

const userHistoryDetails = ref({});
const isTftDetail = ref(false);
const wuwanMatch = ref(null);

function getHistoryDetails() {
  getSimpleDetails();
  getComplexDetails();
}

async function getSimpleDetails() {
  console.log("打印下", userHistoryDetails.value);
  if (!userHistoryDetails.value.game_id) {
    return;
  }
  loading.value = true;

  try {
    const resp = await getYunDingDetailOneInfo({
      id: userHistory.value.openId,
      gameId: userHistoryDetails.value.game_id,
      area: userHistory.value.areaId,
      ...getSign(),
    });
    const res = resp.data;
    console.log("这个是res2", res);

    if (!res?.data) {
      uni.showToast({
        title: "查询数据失败，请重试",
        icon: "error",
      });
      return;
    }

    historyStore.setHistoryDetailObj({
      gameId: userHistoryDetails.value.game_id,
      value: res,
    });
    gameData.value = res.data;
  } catch (error) {
    console.log("错误", error);
  } finally {
    loading.value = false;
  }
}
async function getComplexDetails() {
  console.log("打印下", userHistoryDetails.value);
  if (!userHistoryDetails.value.game_id) {
    return;
  }

  try {
    const resp1 = await getYunDingDetailInfo({
      id: userHistory.value.openId,
      gameId: userHistoryDetails.value.game_id,
      area: userHistory.value.areaId,
      areaName: areaMap[userHistory.value.areaId]?.name,
      ...getSign(),
    });
    const res = resp1.data;
    console.log("这个是res1", res);

    if (!res?.data) {
      uni.showToast({
        title: "查询数据失败，请重试",
        icon: "error",
      });
      return;
    }

    historyStore.setHistoryDetailObj({
      gameId: userHistoryDetails.value.game_id,
      value: res,
    });
    gameData.value = res.data;
  } catch (error) {
    console.log("错误", error);
  }
}

function handleShare() {
  shareLoading.value = true;
  screenshot(".history-details", "战绩详情").finally(
    () => (shareLoading.value = false)
  );
}

onLoad(async options => {
  // 优先从 Pinia store 取数据（正常跳转场景）
  const gameDetails = historyStore.historyDetailObj ?? {};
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
  if (!historyStore.historyList || Object.keys(historyStore.historyList).length === 0) {
    try {
      const listCached = uni.getStorageSync("yundingListCache");
      if (listCached) {
        historyStore.setHistoryList(JSON.parse(listCached));
      }
    } catch (e) {
      console.log("恢复列表缓存失败", e);
    }
  }
  // 地址4/地址5/地址6：列表数据已包含完整对局详情，直接渲染
  // 地址7/地址8：列表只存概要，进入详情页后再补 8 人详情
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
  userHistory.value = historyStore.historyList ?? {};
  console.log("出发了吗", detail, userHistory.value);
  loading.value = false;
  userHistoryDetails.value = { ...detail };
  // 相同gameId不请求
  if (!Reflect.has(gameDetails, detail.game_id)) {
    getHistoryDetails();
  } else {
    gameData.value = gameDetails[detail.game_id]?.data;
    loading.value = false;
  }
});
</script>

<style lang="scss" scoped>
.team-info + .team-info {
  margin-left: 6px;
}
</style>
