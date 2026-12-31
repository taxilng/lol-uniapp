<template>
  <view
    class="max-w-screen-md mx-auto overflow-y-auto bg-slate-50 h-full flex flex-col"
  >
    <template v-if="!userHistoryDetails1.championId">
      <uv-button
        size="small"
        type="success"
        text="返回首页"
        @click="goHome"
      ></uv-button>
    </template>
    <view class="history-details">
      <view class="flex justify-between items-center p-1 bg-blue-100">
        <view class="flex items-center">
          <LolAvartar
            @click="getHistoryDetails"
            :size="40"
            :loading="loading"
            :iconId="
              userHistoryDetails1.ownerIcon ??
              userHistoryDetails1.profileIcon ??
              userHistory.iconId ??
              userHistory.profileIcon
            "
          />
          <view>
            <uv-tooltip
              class="ml-2 text-base"
              color="#000"
              size="1rem"
              :text="
                userHistoryDetails1.ownerName ??
                userHistory.nameInfoNew ??
                userHistory.riotIdGameName
              "
              overlay
              direction="bottom"
            ></uv-tooltip>
            <!-- <text class="ml-2 text-base">
              {{ userHistory.nameInfoNew ?? userHistory.riotIdGameName }}
            </text> -->
            <view>
              <text class="ml-2 text-sm">
                {{
                  userHistoryDetails1.fullDate ??
                  parseTime(userHistoryDetails1.gameStartTimestamp)
                }}
              </text>
              <text class="ml-2 text-sm">
                {{
                  userHistoryDetails1.competitionType ??
                  levelConfig.game_mod[userHistoryDetails1.queueId]
                }}
              </text>
              <text
                class="ml-2 text-sm"
                v-if="!userHistoryDetails1.competitionType && userHistoryDetails1.gameDuration"
              >
                {{
                  secondsToHms(userHistoryDetails1.gameDuration)
                }}
              </text>
            </view>
          </view>
        </view>
      </view>

      <view
        class="p-2 m-1 rounded-md"
        v-for="(item, index) in gameData.teamDetails"
        :key="index"
        :class="{
          'bg-green-100': item.win === 'Win',
          'bg-red-100': item.win === 'Fail',
        }"
      >
        <view class="flex items-center">
          <view
            class="flex items-center team-info text-sm"
            v-for="(game, gameIndex) in getGameInfo(item)"
            :key="gameIndex"
          >
            <text :class="game.icon"></text>
            <text>{{ game.value }}</text>
          </view>
        </view>

        <view class="flex items-center mt-2 text-sm">
          <text>团队ELO：{{ item.teamElo }}</text>
          <text
            class="ml-2 text-white text-xs p-1 shadow-sm shadow-blue-100"
            :style="{ background: getGameLevel(item.teamElo).backgroundColor }"
          >
            {{ getGameLevel(item.teamElo).level }}
          </text>
        </view>

        <view class="mt-2">
          <view
            class="mt-2"
            v-for="(player, playerIndex) in getGamePlayers(item)"
            :key="playerIndex"
          >
            <view
              class="text-sm mb-2 myborder"
              v-if="
                Number(player.playerSubteamPlacement) > 0 &&
                playerIndex % 2 === 0
              "
            >
              名次：{{ player.playerSubteamPlacement }}
            </view>
            <view class="flex">
              <view class="shrink-0">
                <HeroAvatar
                  :championId="player.detailChampionId"
                  :wasMvp="player.wasMvp"
                  :wasSvp="player.wasSvp"
                  :size="32"
                />
                <view class="mt-0.5 text-sm text-center">
                  {{ player.scoreInfoNum }}
                </view>
              </view>

              <view class="ml-1">
                <LolAbility :iconId="player.detailRune1" />
                <LolAbility class="mt-1" :iconId="player.detailRune2" />
              </view>

              <view class="">
                <LolRunesperk
                  v-if="player.detailSperk1"
                  :iconId="player.detailSperk1"
                />
                <LolRunesperk
                  v-if="player.detailSperk2"
                  class=""
                  :iconId="player.detailSperk2"
                />
                <LolRunesperk
                  v-if="player.detailSperk3"
                  class=""
                  :iconId="player.detailSperk3"
                />
              </view>
              <view class="">
                <LolRunesperk
                  v-if="player.detailSperk4"
                  class=""
                  :iconId="player.detailSperk4"
                />
                <LolRunesperk
                  v-if="player.detailSperk5"
                  class=""
                  :iconId="player.detailSperk5"
                />
                <LolRunesperk
                  v-if="player.detailSperk6"
                  class=""
                  :iconId="player.detailSperk6"
                />
              </view>

              <view class="ml-1 w-full">
                <view class="flex">
                  <view v-for="equipIndex in 7" :key="equipIndex">
                    <LolEquip :iconId="player[`zhuangbei${equipIndex}`]" />
                  </view>
                </view>

                <view class="mt-1 text-sm flex justify-between">
                  <text
                    @click="goHistoryList(player)"
                    class="cursor-pointer"
                    :class="{
                      'text-fuchsia-500': player.nickName?.includes(
                        userHistory.name,
                      ),
                    }"
                  >
                    {{ player.nickName }}
                  </text>
                  <text class="ml-1 text-blue-400">
                    {{ areaMap[player.translateAreaId]?.name }}
                  </text>
                </view>
              </view>
            </view>
            <view class="text-sm">
              <text class="ml-1 text-blue-400">{{ player.scoreInfo }}</text>
              <text class="ml-1">
                <text class="text-sm">攻</text>
                <text>{{ player.totalDamageDealt }}k</text>
                <text class="text-red-400 ml-1">
                  {{ getDamagePer(player.totalDamageDealt, item) }}
                </text>
              </text>
              <text class="ml-1">
                <text class="text-sm">承</text>
                <text>
                  {{
                    (player?.echartsMap?.totalDamageTaken / 1000).toFixed(1)
                  }}k
                </text>
              </text>
              <text
                class="ml-1"
                v-if="player.timeCCingOthers !== undefined && player.timeCCingOthers !== null"
              >
                <text class="text-sm">控</text>
                <text>{{ player.timeCCingOthers }}</text>
              </text>
              <i
                v-for="item in player.biaoxianInfo"
                :key="item"
                :class="`honor16-${item}`"
                class="ml-2 common-icon honor16"
              ></i>
              <text
                class="ml-1"
                :style="{ color: getRankColor(player.duanweiInfo) }"
              >
                {{ player.duanweiInfo }}
              </text>
            </view>
          </view>
        </view>
      </view>

      <template v-if="userHistoryDetails1.participants">
        <view class="mt-2">
          <view
            v-for="(group, groupIndex) in participantTeams"
            :key="group.teamKey"
            :class="{ 'mt-2': groupIndex > 0 }"
          >
            <!-- 队伍统计（掌盟详情自带：金币/推塔/大小龙/先锋/巢虫/水晶） -->
            <view
              v-if="group.summary"
              class="team-summary"
              :class="group.win ? 'bg-green-100' : 'bg-red-100'"
            >
              <text class="team-summary__result">
                {{ group.win ? "胜利方" : "失败方" }}
              </text>
              <text v-if="group.summary.kills !== undefined">
                击杀 {{ group.summary.kills }}
              </text>
              <text v-if="group.summary.gold !== undefined">
                金币 {{ formatK(group.summary.gold) }}
              </text>
              <text v-if="group.summary.turrets !== undefined">
                推塔 {{ group.summary.turrets }}
              </text>
              <text v-if="group.summary.dragons !== undefined">
                小龙 {{ group.summary.dragons }}
              </text>
              <text v-if="group.summary.barons !== undefined">
                大龙 {{ group.summary.barons }}
              </text>
              <text v-if="group.summary.heralds !== undefined">
                先锋 {{ group.summary.heralds }}
              </text>
              <text v-if="group.summary.horde !== undefined">
                巢虫 {{ group.summary.horde }}
              </text>
              <text v-if="group.summary.inhibitors !== undefined">
                水晶 {{ group.summary.inhibitors }}
              </text>
            </view>

            <view
              class="flex pt-2"
              :class="{
                'bg-green-100': player.win,
                'bg-red-100': !player.win,
              }"
              v-for="(player, playerIndex) in group.players"
              :key="playerIndex"
            >
              <view>
                <HeroAvatar
                  :championId="player.championId"
                  :wasMvp="player.wasMvp"
                  :wasSvp="player.wasSvp"
                  :damageMax="player.damageMax"
                  :defenseMax="player.defenseMax"
                  :killsMax="player.killsMax"
                  :assistsMax="player.assistsMax"
                  :pentaKills="player.pentaKills > 0"
                  :size="32"
                />
                <view
                  v-if="isNewChainBaseForDetail && player.score"
                  class="text-sm text-center text-cyan-600"
                >
                  {{ player.score }}
                </view>
              </view>

              <view class="ml-1">
                <LolAbility :iconId="player.spell1Id" />
                <LolAbility class="mt-1" :iconId="player.spell2Id" />
              </view>

              <view class="ml-1" v-if="player.perks1 || player.perks2">
                <LolRunesperk v-if="player.perks1" :iconId="player.perks1" />
                <LolRunesperk
                  v-if="player.perks2"
                  class="mt-1"
                  :iconId="player.perks2"
                />
              </view>

              <view class="ml-1">
                <view class="flex">
                  <view v-for="equipIndex in 7" :key="equipIndex">
                    <LolEquip :iconId="player[`item${equipIndex - 1}`]" />
                  </view>
                </view>

                <view v-if="isNewChainBaseForDetail" class="mt-1 wuwan-player-info">
                  <view class="wuwan-player-name">
                    <text
                      @click="goSO1HistoryList(player)"
                      class="cursor-pointer"
                      :class="{
                        'text-fuchsia-500': isDetailSelf(player),
                        'text-orange-400 font-bold':
                          isPremadeTeammate(player) && !isDetailSelf(player),
                      }"
                    >
                      {{ formatSO1PlayerName(player) }}
                    </text>
                  </view>
                  <view class="wuwan-player-stats">
                    <text class="text-blue-400">
                      {{ `${player.kills}/${player.deaths}/${player.assists}` }}
                    </text>
                    <text
                      class="stat-item"
                      v-if="!userHistoryDetails1.summaryOnly || player.damageAll"
                    >
                      <text class="stat-label">攻</text>
                      <text class="stat-value" :class="{ 'text-red-500': player.damageMax }">
                        {{ ((player.damageAll || 0) / 1000).toFixed(1) }}k
                      </text>
                      <text class="stat-percent" v-if="getSO1DamagePer(player)">
                        {{ getSO1DamagePer(player) }}
                      </text>
                    </text>
                    <text
                      class="stat-item"
                      v-if="!userHistoryDetails1.summaryOnly || player.bearingInjuries"
                    >
                      <text class="stat-label">承</text>
                      <text class="stat-value" :class="{ 'text-cyan-500': player.defenseMax }">
                        {{ ((player.bearingInjuries || 0) / 1000).toFixed(1) }}k
                      </text>
                      <text class="stat-percent" v-if="getSO1TakenPer(player)">
                        {{ getSO1TakenPer(player) }}
                      </text>
                    </text>
                    <text
                      class="stat-item"
                      v-if="player.timeCCingOthers !== undefined && player.timeCCingOthers !== null"
                    >
                      <text class="stat-label">控</text>
                      <text class="stat-value" :class="{ 'text-yellow-400': isSO1ControlMax(player) }">
                        {{ player.timeCCingOthers }}
                      </text>
                    </text>
                  </view>
                  <!-- 补充展示：等级/金币/治疗/参团率（有数据才显示） -->
                  <view v-if="hasSO1ExtraStats(player)" class="wuwan-player-extra">
                    <text v-if="player.champLevel">Lv{{ player.champLevel }}</text>
                    <text v-if="player.goldEarned">
                      金 {{ formatK(player.goldEarned) }}
                    </text>
                    <text v-if="player.heal">治 {{ formatK(player.heal) }}</text>
                    <text v-if="player.joinGroupPercent">
                      参团 {{ player.joinGroupPercent }}
                    </text>
                  </view>
                </view>

                <view
                  v-if="augmentList(player).length"
                  class="augment-list"
                >
                  <view
                    v-for="aug in augmentList(player)"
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
import { computed, onMounted, ref, watch, nextTick } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import LolEquip from "@/components/LolEquip.vue";
import LolAvartar from "@/components/LolAvartar.vue";
import HeroAvatar from "@/components/HeroAvatar.vue";
import LolAbility from "@/components/LolAbility.vue";
import LolRunesperk from "@/components/LolRunesperk.vue";
import {
  searchPlayerHistory,
  searchPlayerAll,
} from "@/axios/api";
import { lesoFetchPlayerFull, lesoMatchDetail, lesoMatchDetailToParticipants, lesoMatchDetailTeams } from "@/api/leso";
import { czjFetchPlayerFull } from "@/api/czj";
import { wuwanFetchPlayerFull } from "@/api/wuwanAdapter";
import { jccFetchPlayerFull } from "@/api/jcc";
import {
  getSign,
  dataProcessing,
  parseTime,
  secondsToHms,
  handlerso1Data,
  getBatchBaseUrlName,
  isNewChainBase,
  navigateToWithLimit,
} from "@/utils/auth";
import screenshot from "@/utils/screenshot";
import { areaMap, levelConfig } from "@/utils/area.js";
import { getAugment } from "@/pages/history/utils/augment";
import { userHistoryStore } from "@/stores/userHistory";
import { restoreLolRecord } from "@/utils/auth";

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
  { deep: true, immediate: true },
);

watch(
  loading,
  val => {
    console.log("我的加载值", val);
  },
  { deep: true, immediate: true },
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

function goHistoryList(player) {
  console.log("玩家", player);
  const { name: areaName } = areaMap[player.translateAreaId];
  loading.value = true;
  searchPlayerAll({
    nickname: player.nickName?.replace("#", "*~*~*"),
    allCount: 10,
    areaId: player.translateAreaId,
    areaName,
    openId: player.openIdNow,
    seleMe: 1,
    filter: 1,
    openId: "",
    ...getSign(),
  }, undefined, {
    // 皮肤接口异步返回后，更新 store 中的 singleData，首页渲染后能响应式更新
    onAssets: (assets) => {
      const current = historyStore.singleData;
      if (current && current.name) {
        historyStore.setSingleData({ ...current, assets });
      }
    },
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

async function goSO1HistoryList(player) {
  if (!(player.riotIdGameName && player.riotIdTagline)) {
    return;
  }
  try {
    loading.value = true;
    // 地址4/5/6/7：解析召唤师后拉战绩，无实时对局接口
    const baseName = getBatchBaseUrlName();
    const full =
      baseName === "地址5"
        ? await czjFetchPlayerFull({
            gameName: player.riotIdGameName,
            tagLine: player.riotIdTagline,
            count: 20,
          })
        : baseName === "地址6"
        ? await wuwanFetchPlayerFull({
            gameName: player.riotIdGameName,
            tagLine: player.riotIdTagline,
            areaId: player.areaId,
            count: 20,
          })
        : baseName === "地址7"
        ? await jccFetchPlayerFull({
            gameName: player.riotIdGameName,
            tagLine: player.riotIdTagline,
            areaId: player.areaId,
            count: 20,
          })
        : await lesoFetchPlayerFull({
            gameName: player.riotIdGameName,
            tagLine: player.riotIdTagline,
            count: 20,
          });
    const recordData = {
      ...handlerso1Data({
        baseInfo: {
          ...full.base,
          puuid: full.puuid,
          serverId: full.serverId,
        },
        label: player.riotIdGameName,
        tagLine: player.riotIdTagline,
        allrequestParams: [],
        list: full.matchHistory,
        statistics: full.statistics,
        // 资产异步获取，先不传（undefined），卡片自动隐藏资产区块
        assets: undefined,
      }),
      serverId: full.serverId,
      areaId: player.translateAreaId ?? player.areaId,
      lolId: full.lolId,
      currentGame: {},
    };
    // 皮肤资产异步到达后，更新 store 中的 singleData
    if (full.assetsPromise) {
      full.assetsPromise.then(assets => {
        if (assets) {
          const current = historyStore.singleData;
          if (current && current.name) {
            historyStore.setSingleData({ ...current, assets });
          }
        }
      });
    }
    historyStore.setSingleData(recordData);
    navigateToWithLimit({
      url: "/pages/index/index?activeTab=0",
    });
  } catch (error) {
    console.log("错误2", error);
  } finally {
    loading.value = false;
  }
}

// 海克斯强化图标与悬浮提示（参考战绩列表页）
const augmentTip = ref({
  visible: false,
  x: 0,
  y: 0,
  name: "",
  rarity: "",
  desc: "",
});

function augmentList(player) {
  const ids = [
    player.playerAugment1,
    player.playerAugment2,
    player.playerAugment3,
    player.playerAugment4,
    player.playerAugment5,
    player.playerAugment6,
  ].filter(id => id);
  return ids.map(id => getAugment(id)).filter(aug => aug.icon);
}

function showAugmentTip(e, id) {
  const meta = getAugment(id);
  const point = e?.touches?.[0] ?? e?.changedTouches?.[0] ?? e ?? {};
  const { windowWidth = 375, windowHeight = 667 } = uni.getSystemInfoSync();
  const tipWidth = 260;
  const tipHeight = 120;
  const x = Number(
    point.clientX ?? point.pageX ?? e?.detail?.x ?? windowWidth / 2,
  );
  const y = Number(
    point.clientY ?? point.pageY ?? e?.detail?.y ?? windowHeight / 2,
  );
  const top =
    y + tipHeight + 16 > windowHeight ? Math.max(8, y - tipHeight - 8) : y + 16;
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

function hideBrokenIcon(e) {
  if (e?.target) e.target.style.display = "none";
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
  const grouping = gameData.value.wgBattleDetailInfo.filter(
    v => v.teamId === item.teamId,
  );
  console.log("分组", grouping);
  const sortGrouping = [...grouping].sort(
    (a, b) => a.playerSubteamPlacement - b.playerSubteamPlacement,
  );
  return sortGrouping;
}

// 该玩家的伤害占比
function getDamagePer(curDamage, item) {
  const totalDamageDealt = gameData.value.wgBattleDetailInfo
    .filter(v => v.teamId === item.teamId)
    .reduce((acc, current) => acc + current.totalDamageDealt, 0);
  console.log("总商会", totalDamageDealt);
  return `${((curDamage / totalDamageDealt) * 100).toFixed(0)}%`;
}

// 地址4（搜联盟）该玩家的伤害占比（只按所在队伍 5 人 damageAll 求和）
function getSO1DamagePer(player) {
  const participants = userHistoryDetails1.value?.participants || [];
  const idx = participants.indexOf(player);
  if (idx < 0) return "";
  // participants 按队伍顺序排列，5 人一组（0-4 / 5-9）
  const teamStart = Math.floor(idx / 5) * 5;
  const teamPlayers = participants.slice(teamStart, teamStart + 5);
  const total = teamPlayers.reduce(
    (acc, v) => acc + (Number(v.damageAll) || 0),
    0,
  );
  if (!total) return "";
  return `${(((Number(player.damageAll) || 0) / total) * 100).toFixed(0)}%`;
}

// 该玩家的承伤占比（口径同上，只统计所在队伍 5 人）
function getSO1TakenPer(player) {
  const participants = userHistoryDetails1.value?.participants || [];
  const idx = participants.indexOf(player);
  if (idx < 0) return "";
  const teamStart = Math.floor(idx / 5) * 5;
  const teamPlayers = participants.slice(teamStart, teamStart + 5);
  const total = teamPlayers.reduce(
    (acc, v) => acc + (Number(v.bearingInjuries) || 0),
    0,
  );
  if (!total) return "";
  return `${(((Number(player.bearingInjuries) || 0) / total) * 100).toFixed(0)}%`;
}

// 金币/治疗量等大数值统一缩写为 xx.xk
function formatK(value) {
  return `${((Number(value) || 0) / 1000).toFixed(1)}k`;
}

// 是否有可展示的补充数据（等级/金币/治疗/参团率）
function hasSO1ExtraStats(player) {
  return Boolean(
    player?.champLevel ||
      player?.goldEarned ||
      player?.heal ||
      player?.joinGroupPercent,
  );
}

// 新链路详情按队伍分组：用于队伍统计展示与队伍之间的间距
const participantTeams = computed(() => {
  const participants = userHistoryDetails1.value?.participants || [];
  const teams = userHistoryDetails1.value?.teams || [];
  const teamMap = {};
  teams.forEach(team => {
    teamMap[team.teamId] = team;
  });
  const groups = [];
  participants.forEach((player, index) => {
    // 旧链路 participants 不带 teamId，按 5 人一组兜底分组
    const teamKey = player.teamId ?? Math.floor(index / 5);
    let group = groups[groups.length - 1];
    if (!group || group.teamKey !== teamKey) {
      group = {
        teamKey,
        teamId: player.teamId,
        win: player.win,
        players: [],
        summary: null,
      };
      groups.push(group);
    }
    group.players.push(player);
  });
  groups.forEach(group => {
    const team = group.teamId === undefined ? null : teamMap[group.teamId];
    if (
      team &&
      ["gold", "turrets", "dragons", "barons", "heralds", "horde", "inhibitors"].some(
        key => team[key] !== undefined,
      )
    ) {
      group.summary = team;
    }
  });
  return groups;
});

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

const userHistoryDetails1 = ref({});
// 新链路（地址4~9）详情页统一用两行布局：第一行昵称+#尾标，第二行 KDA + 攻/承/控
const isNewChainBaseForDetail = computed(() =>
  isNewChainBase(getBatchBaseUrlName())
);

function formatSO1PlayerName(player) {
  const name = player?.riotIdGameName || "";
  const tagline = player?.riotIdTagline;
  if (!tagline || name.includes("#")) return name;
  return `${name}#${tagline}`;
}

// 本场开黑队友：直接用列表「N黑」推算时落下的 puuid 结果，保证两处口径一致。
// 颜色沿用列表的开黑橙（text-orange-400），自己仍是品红，二者不叠加。
function isPremadeTeammate(player) {
  const puuids = userHistoryDetails1.value?.premadeTeammatePuuids;
  return Boolean(
    player?.puuid && Array.isArray(puuids) && puuids.includes(player.puuid)
  );
}

function isDetailSelf(player) {
  const selfName = userHistoryDetails1.value?.riotIdGameName;
  return Boolean(selfName && player?.riotIdGameName?.includes(selfName));
}

function isSO1ControlMax(player) {
  const participants = userHistoryDetails1.value?.participants || [];
  const max = participants.reduce(
    (result, item) => Math.max(result, Number(item?.timeCCingOthers) || 0),
    0,
  );
  return max > 0 && Number(player?.timeCCingOthers) === max;
}

async function getHistoryDetails() {
  // 新链路（地址4/5/6/7/8）不走 lzyumi 的对局详情接口
  if (isNewChainBaseForDetail.value) {
    return;
  }
  console.log("打印下", userHistoryDetails1.value);
  if (!userHistoryDetails1.value.gameId) {
    return;
  }
  loading.value = true;

  try {
    const resp = await searchPlayerHistory({
      openId: userHistoryDetails1.value.openId,
      gameId: userHistoryDetails1.value.gameId,
      areaId: userHistoryDetails1.value.areaId,
      ...getSign(),
    });
    const res = resp.data;

    if (!res?.data) {
      uni.showToast({
        title: "查询数据失败，请重试",
        icon: "error",
      });
      return;
    }

    historyStore.setHistoryDetailObj({
      gameId: userHistoryDetails1.value.gameId,
      value: res,
    });
    gameData.value = res.data;
  } catch (error) {
    console.log("错误", error);
  } finally {
    loading.value = false;
  }
}

function handleShare() {
  shareLoading.value = true;
  screenshot(".history-details", "战绩详情").finally(
    () => (shareLoading.value = false),
  );
}

// F5 刷新兜底：URL 带 nameInfoNew + gameIndex 且 pinia 数据为空时，从「lol」本地缓存定位回这局
onLoad(query => {
  const hasDetail = Object.keys(historyStore.historyDetail ?? {}).length > 0;
  if (hasDetail || !query?.nameInfoNew) return;
  let name = query.nameInfoNew;
  try {
    name = decodeURIComponent(name);
  } catch (error) {
    // 已是解码后的原值，直接使用
  }
  const restored = restoreLolRecord(name);
  if (!restored) return;
  historyStore.setHistoryList(restored);
  const gameIndex = Number(query.gameIndex) || 0;
  const game =
    restored.list?.[gameIndex] ?? restored.effectiveCompetition?.[gameIndex];
  if (game) {
    historyStore.setHistoryDetail(game);
  }
});

onMounted(() => {
  const gameDetails = historyStore.historyDetailObj ?? {};
  const userHistoryDetails = historyStore.historyDetail ?? {};
  userHistory.value = historyStore.historyList ?? {};
  console.log("[详情页] onMounted, isNewChainBaseForDetail:", isNewChainBaseForDetail.value, "gameId:", userHistoryDetails.gameId, "userHistoryDetails keys:", Object.keys(userHistoryDetails), "userHistory puuid:", userHistory.value?.puuid, "serverId:", userHistory.value?.serverId);
  loading.value = false;
  // 比赛时间
  if (userHistoryDetails.gameId && !isNewChainBaseForDetail.value) {
    const reg = /^\d{2}-\d{2}/;
    const fullDate = reg.test(userHistoryDetails.titleTime)
      ? `${userHistoryDetails.titleTime.slice(0, 11)}`
      : userHistoryDetails.titleTime.slice(4, 16);
    // 比赛类型+用时：title 格式为 "海斗-用时18分31秒 <spsmark>...</spsmark><br>kda:..."
    // 截取第一个 < 左箭头前面的内容即可，如 "海斗-用时18分31秒"
    const competitionType = (userHistoryDetails?.title ?? "").split("<")[0].trim();
    userHistoryDetails1.value = {
      ...userHistoryDetails,
      fullDate,
      competitionType,
    };
    // 相同gameId不请求
    if (!Reflect.has(gameDetails, userHistoryDetails.gameId)) {
      getHistoryDetails();
    } else {
      gameData.value = gameDetails[userHistoryDetails.gameId]?.data;
      loading.value = false;
    }
  } else if (userHistoryDetails.gameId && isNewChainBaseForDetail.value) {
    // 地址4/5/6/7：列表数据只含精简 participants，需调用详情接口补全
    userHistoryDetails1.value = { ...userHistoryDetails };
    console.log("[地址4详情] 初始 participants count:", userHistoryDetails1.value.participants?.length);
    nextTick(() => {
      console.log("[地址4详情] nextTick: participants count:", userHistoryDetails1.value.participants?.length);
    });
    // 地址4（搜联盟）：调用 lesoMatchDetail 获取完整 self 数据
    const baseName = getBatchBaseUrlName();
    if (baseName === "地址4" && userHistoryDetails.gameId) {
      const serverId = userHistory.value?.serverId || userHistoryDetails.platformId;
      const puuid = userHistory.value?.puuid;
      console.log("[地址4详情] serverId:", serverId, "puuid:", puuid, "gameId:", userHistoryDetails.gameId);
      if (serverId && puuid) {
        loading.value = true;
        lesoMatchDetail({
          serverId,
          gameId: userHistoryDetails.gameId,
          puuid,
          includeTimeline: false,
        })
          .then(res => {
            console.log("[地址4详情] 接口返回顶层 keys:", Object.keys(res || {}), "participants count:", res?.participants?.length);
            const card = res?.card;
            if (!card && !res?.participants) {
              console.log("[地址4详情] 无数据，使用列表 participants 兜底");
              return;
            }
            // 用详情接口返回的完整 participants（10 人完整数据）替换列表中的精简数据
            const detailParticipants = lesoMatchDetailToParticipants(res);
            const detailTeams = lesoMatchDetailTeams(res);
            console.log("[地址4详情] 转换后 participants:", detailParticipants.length, "teams:", detailTeams.length);
            if (detailParticipants.length) {
              const oldData = userHistoryDetails1.value;
              userHistoryDetails1.value = {
                ...oldData,
                participants: detailParticipants,
                teams: detailTeams,
                queueName: card?.queueName || oldData?.queueName,
                gameDuration: card?.gameDuration || oldData?.gameDuration,
              };
              console.log("[地址4详情] 已更新 participants + teams");
            }
          })
          .catch(err => {
            console.log("[地址4详情] 加载失败:", err);
          })
          .finally(() => {
            loading.value = false;
          });
      } else {
        console.log("[地址4详情] serverId 或 puuid 为空，跳过详情接口调用");
      }
    }
  } else {
    userHistoryDetails1.value = { ...userHistoryDetails };
  }
});
</script>

<style lang="scss" scoped>
.team-info + .team-info {
  margin-left: 6px;
}

/* 详情页头像下方还有评分文字：MVP/SVP 徽章上移，贴合头像底部，避免压住评分 */
:deep(.mvp-icon.mvp-icon) {
  top: 30px;
  bottom: auto;
}

.myborder {
  border-top: 1px solid #ccc;
}

.wuwan-player-info {
  width: 100%;
  min-width: 0;
  line-height: 1.35;
}

.wuwan-player-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wuwan-player-stats {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  white-space: nowrap;
  font-size: 13px;

  > text {
    flex-shrink: 0;
  }

  .stat-item {
    margin-left: 8px;
  }

  .stat-label {
    margin-right: 2px;
    font-size: 10px;
  }

  .stat-value {
    font-size: 13px;
  }

  .stat-percent {
    margin-left: 6px;
    font-size: 12px;
  }
}

/* 补充数据行：等级/金币/治疗/参团率 */
.wuwan-player-extra {
  display: flex;
  flex-wrap: wrap;
  gap: 0 10px;
  margin-top: 1px;
  font-size: 12px;
  line-height: 16px;
  color: #64748b;
}

/* 队伍统计条（胜利方/失败方 + 击杀/金币/推塔/大小龙等） */
.team-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  padding: 3px 8px;
  font-size: 12px;
  line-height: 18px;
  color: #334155;
  border-radius: 4px;

  &__result {
    font-weight: 600;
  }
}

.augment-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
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
