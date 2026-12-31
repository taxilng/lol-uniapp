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
          <PlayerAssets
            v-if="recordData.assets"
            class="mb-2"
            :assets="recordData.assets"
            :openId="recordData.openId || recordData.battleInfo?.openId"
            :areaId="recordData.areaId || recordData.battleInfo?.areaId"
            :praise="recordData.praise ?? recordData.battleInfo?.praise"
          />
          <view class="flex flex-wrap gap-4">
            <view
              v-for="(item, index) in descriptionItems"
              :key="index"
              class="flex flex-wrap mb-2 text-sm"
              :class="
                item.label === '详细评价' ? 'items-start' : 'items-center'
              "
            >
              <template v-if="item.value">
                <view class="font-medium text-gray-600 whitespace-nowrap">
                  {{ item.label }}:
                </view>
                <view
                  :class="
                    item.label === '详细评价'
                      ? 'message-detail mt-1 w-full'
                      : 'text-blue-500 ml-2 break-words'
                  "
                  v-html="
                    typeof item.value == 'number'
                      ? String(item.value)
                      : item.value
                  "
                ></view>
              </template>
            </view>
          </view>
        </view>
        <!-- 时间段统计分析 -->
        <view
          v-if="timeSlotStats.length"
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
          @click="timeSlotPopupRef?.open()"
        >
          <view class="text-sm font-medium text-gray-600 mb-2">
            时间段分析
            <text class="text-xs text-gray-400 ml-1">点击查看详情</text>
          </view>
          <view class="flex gap-2">
            <view
              v-for="(slot, idx) in timeSlotStats"
              :key="idx"
              class="flex-1 flex flex-col items-center p-2 bg-white rounded-md"
            >
              <text class="text-xs text-gray-500">{{ slot.label }}</text>
              <text
                class="text-lg font-bold mt-1"
                :class="slot.count > 0 ? 'text-blue-500' : 'text-gray-300'"
              >
                {{ slot.count }}场
              </text>
              <text class="text-xs text-gray-400 mt-0.5"
                >{{ slot.percent }}%</text
              >
            </view>
          </view>
        </view>
        <!-- 地址4: 近期英雄 -->
        <view
          v-if="recentChampions.length"
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
        >
          <view class="text-sm font-medium text-gray-800 mb-2">近期英雄</view>
          <view
            v-for="item in recentChampions"
            :key="item.championId || item.championName"
            class="flex items-center py-1.5 border-b border-gray-100 last:border-b-0"
          >
            <img
              v-if="item.iconUrl"
              class="w-7 h-7 rounded-full flex-shrink-0"
              :src="item.iconUrl"
              alt=""
            />
            <view
              v-else
              class="w-7 h-7 rounded-full overflow-hidden flex-shrink-0"
            >
              <HeroAvatar :championId="item.championId" :size="28" />
            </view>
            <text class="ml-2 text-sm text-gray-700 flex-1 truncate">{{
              item.championName
            }}</text>
            <view class="flex items-center w-40 flex-shrink-0 overflow-hidden rounded">
              <view
                v-if="item.wins > 0"
                class="h-5 bg-blue-500 flex items-center justify-center text-white text-xs"
                :style="{ width: item.winPct + '%' }"
              >
                {{ item.wins }}胜
              </view>
              <view
                v-if="item.losses > 0"
                class="h-5 bg-red-500 flex items-center justify-center text-white text-xs"
                :style="{ width: item.lossPct + '%' }"
              >
                {{ item.losses }}败
              </view>
            </view>
            <text
              class="ml-2 text-sm font-semibold w-12 text-right flex-shrink-0"
              :class="item.winRate < 50 ? 'text-red-500' : 'text-amber-700'"
            >
              {{ formatRate(item.winRate) }}%
            </text>
          </view>
        </view>
        <!-- 地址4: 近期队友 -->
        <view
          v-if="recentTeammates.length"
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
        >
          <view class="text-sm font-medium text-gray-800 mb-2">近期队友</view>
          <view
            v-for="mate in recentTeammates"
            :key="mate.puuid || mate.riotId"
            class="flex items-center py-2 border-b border-gray-100 last:border-b-0 cursor-pointer hover:bg-gray-100"
            @click="handleTeammateClick(mate)"
          >
            <img
              v-if="mate.profileIconUrl"
              class="w-9 h-9 rounded-full flex-shrink-0"
              :src="mate.profileIconUrl"
              alt=""
            />
            <LolAvartar v-else :size="36" :iconId="mate.profileIconId" />
            <view class="ml-2 flex-1 min-w-0">
              <view class="text-sm text-gray-800 truncate">{{
                mate.riotId
              }}</view>
              <view v-if="mate.level" class="text-xs text-gray-400"
                >LV. {{ mate.level }}</view
              >
            </view>
            <view class="text-right flex-shrink-0 ml-2">
              <view class="text-sm text-gray-700"
                >{{ mate.wins }}胜 / {{ mate.losses }}负</view
              >
              <view class="text-xs text-gray-400"
                >{{ mate.games }}场共同</view
              >
            </view>
            <text
              class="ml-2 text-sm font-semibold w-12 text-right flex-shrink-0"
              :class="mate.winRate < 50 ? 'text-red-500' : 'text-amber-700'"
            >
              {{ formatRate(mate.winRate) }}%
            </text>
          </view>
        </view>
        <!-- 时间段详情弹窗 -->
        <uv-popup
          ref="timeSlotPopupRef"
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
                @click="timeSlotPopupRef?.close()"
              />
            </view>
          </view>
        </uv-popup>
        <CareerSummary
          v-if="recordData.career"
          class="mt-2"
          :career="recordData.career"
        />
        <!-- 地址4: 雷达图 -->
        <view
          v-if="recordData.radar"
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
        >
          <view class="text-sm font-medium text-gray-600 mb-2">能力雷达</view>
          <view class="flex flex-wrap gap-3">
            <view
              v-for="(val, key) in recordData.radar"
              :key="key"
              class="flex flex-col items-center flex-1 min-w-16"
            >
              <view class="relative w-12 h-12 flex items-center justify-center">
                <view class="absolute inset-0 rounded-full bg-gray-200"></view>
                <view
                  class="absolute bottom-0 left-0 right-0 rounded-b-full overflow-hidden"
                  :style="{
                    height: (val || 0) + '%',
                    background: radarColor(key),
                  }"
                ></view>
                <text class="relative z-10 text-xs font-bold">{{
                  val || 0
                }}</text>
              </view>
              <text class="text-xs text-gray-500 mt-1">{{
                radarLabel(key)
              }}</text>
            </view>
          </view>
        </view>
        <!-- 地址4: 玩法标签 -->
        <view
          v-if="recordData.analytics?.performance?.playstyleTags?.length"
          class="w-full mt-2 flex flex-wrap gap-2"
        >
          <text
            v-for="tag in recordData.analytics.performance.playstyleTags"
            :key="tag.code"
            class="px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-600"
          >
            {{ tag.label }}{{ tag.reason ? " · " + tag.reason : "" }}
          </text>
        </view>
        <!-- 地址4: 伤害构成 -->
        <view
          v-if="recordData.analytics?.performance?.damageComposition"
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
        >
          <view class="text-sm font-medium text-gray-600 mb-2">伤害构成</view>
          <view class="flex h-6 rounded overflow-hidden">
            <view
              class="flex items-center justify-center text-xs text-white"
              :style="{
                width:
                  (recordData.analytics.performance.damageComposition
                    .physicalPct || 0) + '%',
                background: '#ef4444',
              }"
              v-if="
                recordData.analytics.performance.damageComposition.physicalPct
              "
            >
              物理{{
                recordData.analytics.performance.damageComposition.physicalPct
              }}%
            </view>
            <view
              class="flex items-center justify-center text-xs text-white"
              :style="{
                width:
                  (recordData.analytics.performance.damageComposition
                    .magicPct || 0) + '%',
                background: '#8b5cf6',
              }"
              v-if="recordData.analytics.performance.damageComposition.magicPct"
            >
              魔法{{
                recordData.analytics.performance.damageComposition.magicPct
              }}%
            </view>
            <view
              class="flex items-center justify-center text-xs text-white"
              :style="{
                width:
                  (recordData.analytics.performance.damageComposition.truePct ||
                    0) + '%',
                background: '#f59e0b',
              }"
              v-if="recordData.analytics.performance.damageComposition.truePct"
            >
              真实{{
                recordData.analytics.performance.damageComposition.truePct
              }}%
            </view>
          </view>
        </view>
        <!-- 地址4: 时长分布 + 蓝/红方统计 -->
        <view
          v-if="
            recordData.analytics?.performance?.durationBuckets?.some(
              b => b.games > 0,
            ) || recordData.analytics?.performance?.sideStats
          "
          class="w-full mt-3 p-3 bg-gray-50 rounded-lg"
        >
          <view class="text-sm font-medium text-gray-600 mb-2">对局统计</view>
          <view class="flex flex-wrap gap-3">
            <view
              v-for="bucket in (
                recordData.analytics?.performance?.durationBuckets || []
              ).filter(b => b.games > 0)"
              :key="bucket.key"
              class="flex flex-col items-center px-2 py-1 bg-white rounded"
            >
              <text class="text-xs text-gray-500">{{ bucket.label }}</text>
              <text class="text-sm font-bold text-blue-500"
                >{{ bucket.games }}场</text
              >
              <text class="text-xs text-gray-400"
                >胜率{{ bucket.winRate }}%</text
              >
            </view>
            <view
              v-if="recordData.analytics?.performance?.sideStats?.blue"
              class="flex flex-col items-center px-2 py-1 bg-white rounded"
            >
              <text class="text-xs text-gray-500">蓝色方</text>
              <text class="text-sm font-bold text-blue-500"
                >{{
                  recordData.analytics.performance.sideStats.blue.games
                }}场</text
              >
              <text class="text-xs text-gray-400"
                >胜率{{
                  recordData.analytics.performance.sideStats.blue.winRate
                }}%</text
              >
            </view>
            <view
              v-if="recordData.analytics?.performance?.sideStats?.red"
              class="flex flex-col items-center px-2 py-1 bg-white rounded"
            >
              <text class="text-xs text-gray-500">红色方</text>
              <text class="text-sm font-bold text-red-400"
                >{{
                  recordData.analytics.performance.sideStats.red.games
                }}场</text
              >
              <text class="text-xs text-gray-400"
                >胜率{{
                  recordData.analytics.performance.sideStats.red.winRate
                }}%</text
              >
            </view>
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
                  "{m}月{d}日 {h}:{i}",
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
                    recordData?.currentGame?.playerCredentials?.gameCreateDate,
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
                <view
                  v-html="
                    normalizeRecordHtml(
                      replaceStrings(recordData?.curryMap?.title),
                    )
                  "
                ></view>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="max-w-7xl mx-auto mt-4 bg-white shadow-md rounded-lg">
      <view
        v-if="hasBattleData"
        class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 p-3 sm:p-6"
      >
        <view class="flex" v-for="(item, index) in battleTypes" :key="index">
          <template v-if="item.rate">
            <view class="w-20 text-sm">
              <view>{{ item.title }}</view>
              <view class="text-blue-500 mt-1">{{ item.totalText }}</view>
            </view>
            <view class="flex-1 ml-1">
              <view class="mb-2">
                <text
                  v-for="(text, textIndex) in item.additionalText"
                  :key="textIndex"
                  class="ml-2 text-xs"
                >
                  {{ text }}
                </text>
              </view>
              <uv-line-progress
                :percentage="item.rate"
                :activeColor="colorRender(item.rate)"
              ></uv-line-progress>
            </view>
          </template>
        </view>
      </view>

      <!-- 没有任何排位/模式数据时整块隐藏，避免只剩一条空标题 -->
      <view
        v-if="queueRows.length"
        class="w-full bg-gray-400 text-center text-white text-sm p-1"
      >
        排位
      </view>
      <!-- 地址4 report.ranked 整体汇总：历史最高/上赛季段位 -->
      <view
        v-if="rankedSummary.highestTier || rankedSummary.previousSeasonTier"
        class="flex flex-wrap gap-3 px-3 py-2 text-xs text-gray-600 bg-gray-50"
      >
        <text v-if="rankedSummary.highestTier">
          历史最高：<text class="text-blue-500">{{
            rankedSummary.highestTier
          }}</text>
        </text>
        <text v-if="rankedSummary.previousSeasonTier">
          上赛季：<text class="text-blue-500">{{
            rankedSummary.previousSeasonTier
          }}</text>
        </text>
      </view>
      <!-- 颜色展示 -->
      <!-- <view class="flex p-2">
        <view class="flex items-center mr-2" v-for="(item, index) in ranks" :key="index">
          <view class="w-4 h-4 mr-2" :style="{ background: item.color }"></view>
          {{ item.name }}
        </view>
      </view> -->

      <view
        class="grid py-3 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
        v-if="queueRows.length"
      >
        <view
          v-for="item in queueRows"
          :key="item.key"
          class="flex items-center p-2 mx-3 flex-wrap bg-gray-50 text-sm"
        >
          <view class="flex items-center w-full">
            <img class="w-6 h-6 rounded-lg" :src="getDanImg(item)" alt="" />
            <text class="ml-2">{{
              item.kind === "rank" ? item.label : item.type
            }}</text>
            <text
              v-if="item.tier && item.tier !== '-'"
              class="ml-2 text-white px-1 rounded"
              :style="{ background: getRanks(item.tier) }"
            >
              {{ item.tier }}
            </text>
          </view>

          <view class="mt-1">
            <!-- 地址4 完整排位行展示场次/胜点/胜负/胜率；其余数据源 losses 为 0 时仍只显示胜场 -->
            <text
              class="mr-3"
              v-if="
                item.kind !== 'rank' || item.showFullRank || item.losses > 0
              "
            >
              场次
              <text class="text-blue-500">{{ item.total }}</text>
            </text>
            <text class="mr-3" v-if="item.kind === 'rank' && !item.isUnranked">
              胜点
              <text class="text-blue-500">{{ item.leaguePoints }}</text>
            </text>
            <text
              class="mr-3"
              v-else-if="item.kind === 'mode' && item.winPoint !== undefined"
            >
              胜点
              <text class="text-blue-500">{{ item.winPoint }}</text>
            </text>
            <text
              class="mr-3"
              v-if="
                item.kind === 'rank' && (item.showFullRank || item.losses > 0)
              "
            >
              胜/负
              <text class="text-blue-500"
                >{{ item.wins }}/{{ item.losses }}</text
              >
            </text>
            <text class="mr-3" v-else-if="item.kind === 'rank'">
              胜场
              <text class="text-blue-500">{{ item.wins }}</text>
            </text>
            <text
              v-if="
                item.rate &&
                (item.kind !== 'rank' ||
                  item.showFullRank ||
                  item.losses > 0)
              "
            >
              胜率
              <text class="text-blue-500">{{ item.rate }}</text>
              %
            </text>
          </view>

          <!-- 段位队列补充信息：定位赛进度 / 段位分 / 累计胜点 / 连胜 / 历史最高 / 上赛季 -->
          <view class="mt-1" v-if="item.kind === 'rank'">
            <text
              class="mr-3"
              v-if="
                (item.isUnranked || item.isProvisional) &&
                item.provisionalThreshold
              "
            >
              定位赛
              <text class="text-blue-500"
                >{{ item.provisionalRemaining }}/{{
                  item.provisionalThreshold
                }}</text
              >
            </text>
            <text class="mr-3" v-else-if="item.isProvisional">
              定位赛中
            </text>
            <text class="mr-3" v-else-if="item.nextPoints">
              距下一段
              <text class="text-blue-500">{{ item.nextPoints }}</text>
            </text>
            <text class="mr-3" v-if="item.winStreak">
              连胜
              <text class="text-blue-500">{{ item.winStreak }}</text>
            </text>
            <text class="mr-3" v-if="item.tierScore">
              段位分
              <text class="text-blue-500">{{ item.tierScore }}</text>
            </text>
            <text class="mr-3" v-if="item.cumulativeLp">
              累计胜点
              <text class="text-blue-500">{{ item.cumulativeLp }}</text>
            </text>
            <text class="mr-3" v-if="item.highestTier">
              历史最高
              <text class="text-blue-500"
                >{{ item.highestTier }}{{ item.highestRank }}</text
              >
            </text>
            <text class="mr-3" v-if="item.previousTier">
              上赛季
              <text class="text-blue-500">{{ item.previousTier }}</text>
            </text>
          </view>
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
import { levelConfig } from "@/utils/area.js";
import { getRankImage } from "@/utils/rankImage.js";
import {
  getSign,
  parseTime,
  timePassed,
  replaceStrings,
  normalizeRecordHtml,
  navigateToWithLimit,
} from "@/utils/auth";
import { userHistoryStore } from "@/stores/userHistory";
import HeroAvatar from "@/components/HeroAvatar.vue";
import PlayerAssets from "@/components/PlayerAssets.vue";
import CareerSummary from "./CareerSummary.vue";
import useRewardedVideoAd from "@/useHooks/use_rewarded_video_ad";
const { initVideoAd, showVideoAd } = useRewardedVideoAd();

const showTips = ref(uni.getStorageSync("showTips"));
const timeSlotPopupRef = ref();
const props = defineProps({
  recordData: Object,
});
const emit = defineEmits(["queryTeammate"]);
const { recordData } = toRefs(props);

const dataRankEloNum = ref("");
const loading = ref(false);
async function getRankElo(data) {
  try {
    loading.value = true;
    const res = await getRankEloInfo({
      openId: data.openId,
      areaId: data.areaId,
      ...getSign(),
    });
    // console.log("我隐藏分呢", res);
    if (!res?.data?.data) {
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
    loading.value = false;
  }
}

watch(
  props,
  () => {
    console.log("recordData.value", recordData.value);
    initVideoAd();
    if (recordData.value.battleInfo) {
      getRankElo(recordData.value.battleInfo);
    }
  },
  { immediate: true, deep: true },
);

function getDanImg(item) {
  // 优先用接口返回的段位图标 URL（如 mylol 返回的 tier_image）
  if (item?.tierIcon) return item.tierIcon;
  return getRankImage(item?.tier);
}

// 段位队列（地址6 吾玩提供 rankedQueues，含未定级/0 场队列）在前，
// 旧链路的对局模式统计（battleInfo.mapOneInfoList）在后，合并成一个网格。
// JADE_RANKED_SOLO_5X5 是旧单双排队列（部分数据源仍会返回），排位区块统一不展示
const HIDDEN_RANK_QUEUE_RE = /jade_ranked_solo/i;
const queueRows = computed(() => {
  const rankRows = (recordData.value?.rankedQueues || [])
    .filter(
      item =>
        !HIDDEN_RANK_QUEUE_RE.test(
          String(item?.queueType || item?.label || ""),
        ),
    )
    .map(item => ({
      ...item,
      total: item.played ?? (item.wins || 0) + (item.losses || 0),
      kind: "rank",
      key: `rank-${item.queueType || item.label}`,
    }));
  const mapOneInfoList = recordData.value?.battleInfo?.mapOneInfoList;
  const modeRows = (Array.isArray(mapOneInfoList) ? mapOneInfoList : [])
    .filter(
      item =>
        item.total > 0 && item.type !== "经典对局" && item.type !== "大乱斗",
    )
    .map((item, index) => ({
      ...item,
      kind: "mode",
      key: `mode-${item.type || index}`,
    }));
  // 地址1 等场景 mapOneInfoList 为空对象时，用 seasonInfoMap.nowSeason 兜底展示排位
  const seasonRows = [];
  if (!modeRows.length) {
    const nowSeason = recordData.value?.battleInfo?.seasonInfoMap?.nowSeason;
    const tier = String(nowSeason?.tier ?? "").trim();
    const total = Number(nowSeason?.total) || 0;
    const winPoint = Number(nowSeason?.winPoint) || 0;
    const hasTier = Boolean(tier && tier !== "-");
    if (nowSeason && (hasTier || total > 0 || winPoint > 0)) {
      seasonRows.push({
        type: "当前赛季排位",
        tier: hasTier ? tier : "未定位",
        total,
        winPoint,
        rate: nowSeason.rate,
        kind: "mode",
        key: "mode-now-season",
      });
    }
  }
  return [...rankRows, ...modeRows, ...seasonRows];
});

// 地址4 report.ranked 汇总 / report.analytics 派生的近期英雄与近期队友
const rankedSummary = computed(() => recordData.value?.rankedSummary || {});
const recentChampions = computed(() =>
  Array.isArray(recordData.value?.recentChampions)
    ? recordData.value.recentChampions
    : [],
);
const recentTeammates = computed(() =>
  Array.isArray(recordData.value?.recentTeammates)
    ? recordData.value.recentTeammates
    : [],
);
// 点击近期队友：把该玩家信息带入峡谷 tab 的查询流程（与详情页点击队友/对手名字一致）
function handleTeammateClick(mate) {
  if (!mate) return;
  const gameName = mate.gameName || String(mate.riotId || "").split("#")[0];
  const tagLine = mate.tagLine || String(mate.riotId || "").split("#")[1] || "";
  if (!gameName) return;
  emit("queryTeammate", {
    nickname: `${gameName}#${tagLine}`,
    gameName,
    tagLine,
    puuid: mate.puuid || "",
  });
}
function formatRate(value) {
  if (value == null || value === "") return "-";
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  return Number(num.toFixed(1)).toString();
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

// 进度条颜色
function colorRender(rate) {
  if (rate < 48) {
    return "red";
  } else if (rate < 50) {
    return "orange";
  } else if (rate < 52) {
    return "#1f71b7";
  } else {
    return "green";
  }
}

const getRanks = tier => {
  const text = String(tier || "");
  // 段位名固定是前两个字（黄金/白银/青铜…），后缀可能是罗马数字（Ⅰ/Ⅱ/Ⅲ/Ⅳ）
  // 或"不屈白银"等全称，统一取前两个字匹配，再回退取最后两个字
  const shortTier = text.slice(0, 2);
  return (
    ranks.find(item => item.name === shortTier)?.color ||
    ranks.find(item => item.name === text.slice(-2))?.color ||
    "#9ca3af"
  );
};

const descriptionItems = computed(() =>
  [
    { label: "等级", value: recordData.value.level },
    {
      label: "最高段位",
      value: recordData.value.battleInfo?.seasonInfoMap?.maxTier
        ? `${recordData.value.battleInfo?.seasonInfoMap?.maxTier}${recordData.value.battleInfo?.seasonInfoMap?.maxQueue}`
        : "",
    },
    {
      label: "综合评价",
      value: normalizeRecordHtml(recordData.value.message),
    },
    {
      label: "详细评价",
      value: normalizeRecordHtml(recordData.value.messageDetail),
    },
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
    {
      label: "CARRY率",
      value:
        recordData.value.totalGames && recordData.value.mvp !== undefined
          ? `${(recordData.value.mvp || 0) + (recordData.value.svp || 0)}/${
              recordData.value.totalGames
            } (${(
              (((recordData.value.mvp || 0) + (recordData.value.svp || 0)) /
                recordData.value.totalGames) *
              100
            ).toFixed(2)}%)`
          : "",
    },
    { label: "最大伤害", value: recordData.value.damageMax },
    { label: "最大承伤", value: recordData.value.defenseMax },
    { label: "最多人头", value: recordData.value.killsMax },
    { label: "最多助攻", value: recordData.value.assistsMax },
    { label: "治疗最多", value: recordData.value.healMax },
    { label: "三杀", value: recordData.value.tripleKills },
    { label: "四杀", value: recordData.value.quadraKills },
    { label: "五杀", value: recordData.value.pentaKills },
    { label: "超神", value: recordData.value.godLike },
    // 地址4 analytics 新增
    {
      label: "场均参团率",
      value:
        recordData.value.avgKillParticipation != null
          ? `${recordData.value.avgKillParticipation}%`
          : "",
    },
    {
      label: "连胜/连败",
      value: recordData.value.currentStreak
        ? `${recordData.value.currentStreak.type === "win" ? "连胜" : "连败"}${recordData.value.currentStreak.count}`
        : "",
    },
    {
      label: "状态趋势",
      value:
        recordData.value.formMomentum === "hot"
          ? "火热"
          : recordData.value.formMomentum === "cold"
            ? "低迷"
            : "",
    },
    { label: "开黑次数", value: recordData.value.blackoutTimes },
    { label: "有效场次", value: recordData.value.totalGames },
    { label: "首场时间", value: recordData.value.startTime },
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
    { label: "在线时间", value: recordData.value.onlineInfo },
    {
      label: "战绩隐藏",
      value:
        recordData.value.publicInfo === "未知"
          ? "隐藏"
          : recordData.value.publicInfo,
    },
    {
      label: "性别",
      value:
        recordData.value.mlolgender === "♂"
          ? "男"
          : recordData.value.mlolgender === "♀"
            ? "女"
            : "",
    },
    { label: "IP", value: recordData.value.mlollatestLocation },
    { label: "大区", value: recordData.value.career?.areaName },
    { label: "在线状态", value: recordData.value.career?.onlineText },
    // 地址4 report.ranked 透传
    {
      label: "当前段位",
      value: recordData.value.rankedQueues?.find(q => !q.isUnranked)?.tier
        ? `${recordData.value.rankedQueues.find(q => !q.isUnranked).tier} ${recordData.value.rankedQueues.find(q => !q.isUnranked).leaguePoints}LP`
        : "",
    },
    {
      label: "历史最高段位",
      value:
        recordData.value.rankedQueues?.find(q => q.highestTier)?.highestTier ||
        rankedSummary.value.highestTier ||
        "",
    },
    {
      label: "上赛季段位",
      value: rankedSummary.value.previousSeasonTier || "",
    },
    // 地址4 report.analytics.performance 透传
    {
      label: "KDA",
      value: recordData.value.analytics?.performance?.kda
        ? Number(recordData.value.analytics.performance.kda).toFixed(2)
        : "",
    },
    {
      label: "输出占比",
      value:
        recordData.value.analytics?.performance?.avgDamageShare != null
          ? `${Number(recordData.value.analytics.performance.avgDamageShare).toFixed(1)}%`
          : "",
    },
    {
      label: "承伤占比",
      value:
        recordData.value.analytics?.performance?.avgDamageTakenShare != null
          ? `${Number(recordData.value.analytics.performance.avgDamageTakenShare).toFixed(1)}%`
          : "",
    },
    {
      label: "参团率",
      value:
        recordData.value.analytics?.performance?.avgKillParticipation != null
          ? `${Number(recordData.value.analytics.performance.avgKillParticipation).toFixed(1)}%`
          : "",
    },
    {
      label: "金币占比",
      value:
        recordData.value.analytics?.performance?.avgGoldShare != null
          ? `${recordData.value.analytics.performance.avgGoldShare}%`
          : "",
    },
    {
      label: "补刀/分",
      value:
        recordData.value.analytics?.performance?.avgCsPerMin != null
          ? Number(recordData.value.analytics.performance.avgCsPerMin).toFixed(
              1,
            )
          : "",
    },
    {
      label: "评分",
      value:
        recordData.value.analytics?.performance?.avgPerformanceScore != null
          ? Number(
              recordData.value.analytics.performance.avgPerformanceScore,
            ).toFixed(1)
          : "",
    },
    // {
    //   label: '全部大乱斗',
    //   value: recordData.value.allChaotic
    //     ? `${recordData.value.allChaotic.wins - recordData.value.allChaotic.losses}净胜场 / ${recordData.value.allChaotic.wins} 胜 / ${recordData.value.allChaotic.losses} 负 / ${recordData.value.allChaotic.rate} 胜率`
    //     : 'N/A'
    // }
    // 没有数据的项直接剔除，避免空元素还占 flex gap 导致前后出现大片缝隙
  ].filter(item => item.value),
);

// 雷达图辅助
const RADAR_LABELS = {
  damage: "伤害",
  survival: "生存",
  participation: "参团",
  economy: "经济",
  vision: "视野",
  objectives: "目标",
};
const RADAR_COLORS = [
  "#ef4444",
  "#f59e0b",
  "#8b5cf6",
  "#3b82f6",
  "#10b981",
  "#ec4899",
];
function radarLabel(key) {
  return RADAR_LABELS[key] || key;
}
function radarColor(key) {
  const keys = Object.keys(RADAR_LABELS);
  const idx = keys.indexOf(key);
  return RADAR_COLORS[idx] || "#6b7280";
}

/**
 * 时间段统计分析（地址1-7 全链路覆盖）
 * - 新链路（地址4-7）：recordData.list，每条含 gameStartTimestamp（毫秒）
 * - 旧链路（地址1-3）：recordData.effectiveCompetition，每条含 titleTime（"12-20 15:30" 或 "2026-12-20 15:30"）
 * 时段划分：早晨 8-12点 / 下午 12-18点 / 晚上 18-24点 / 凌晨 0-8点
 */
const timeSlotStats = computed(() => {
  const slots = [
    { label: "早晨", range: "8-12点", start: 8, end: 12, count: 0 },
    { label: "下午", range: "12-18点", start: 12, end: 18, count: 0 },
    { label: "晚上", range: "18-24点", start: 18, end: 24, count: 0 },
    { label: "凌晨", range: "0-8点", start: 0, end: 8, count: 0 },
  ];
  // 新链路：list + gameStartTimestamp
  const newList = recordData.value?.list;
  // 旧链路：effectiveCompetition + titleTime
  const oldList = recordData.value?.effectiveCompetition;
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
      // titleTime 格式："12-20 15:30" 或 "2026-12-20 15:30"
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
 * 逐小时场次统计（1-24小时），用于弹窗柱状图
 */
const hourlyStats = computed(() => {
  const hours = Array.from({ length: 24 }, (_, i) => ({ hour: i, count: 0 }));
  const newList = recordData.value?.list;
  const oldList = recordData.value?.effectiveCompetition;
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

// 柱高按「1小时场次」计算，Y轴上限也必须用同一口径，否则高柱会溢出容器被压平
const hourlyMaxCount = computed(() => {
  const max = Math.max(...hourlyStats.value.map(h => h.count), 0);
  return max > 0 ? Math.ceil(max / 5) * 5 : 5;
});
// 右轴百分比与左轴场次严格对应（同一分母：总场次）
const hourlyMaxPercent = computed(() => {
  const total = hourlyStats.value[0]?.total || 0;
  return total > 0 ? +((hourlyMaxCount.value / total) * 100).toFixed(1) : 5;
});

const battleTypes = computed(() => [
  {
    title: "总局数",
    totalText: `${recordData.value?.battleInfo?.seasonInfoMap?.totalGames}场`,
    rate: Number(
      recordData.value?.battleInfo?.seasonInfoMap?.totalRate?.replace("%", ""),
    ),
    additionalText: [
      `胜${recordData.value.battleInfo?.seasonInfoMap?.totalRate}`,
    ],
  },
  {
    title: "匹配赛",
    totalText: `${recordData.value.allMatching?.total}场`,
    rate: recordData.value.allMatching?.rate,
    status: "exception",
    additionalText: [
      `净胜场${
        recordData.value.allMatching?.wins -
        recordData.value.allMatching?.losses
      }`,
      `胜率${recordData.value.allMatching?.rate}%`,
    ],
  },
  {
    title: "大乱斗",
    totalText: `${recordData.value.allChaotic?.total}场`,
    rate: recordData.value.allChaotic?.rate,
    status: "warning",
    additionalText: [
      `净胜场${
        recordData.value.allChaotic?.wins - recordData.value.allChaotic?.losses
      }`,
      `胜率${recordData.value.allChaotic?.rate}%`,
    ],
  },
  {
    title: "排位",
    totalText: `${recordData.value.rankingData?.total}场`,
    rate: recordData.value.rankingData?.rate,
    status: "warning",
    additionalText: [
      `净胜场${recordData.value.rankingData?.netWin}`,
      `胜率${recordData.value.rankingData?.rate}%`,
    ],
  },
]);

// 地址1-3 峡谷tab：mapOneInfoList 为空对象 {} 或无数据时，
// allMatching / allChaotic / rankingData 均为 undefined，seasonInfoMap 也可能为空，
// 此时 battleTypes 所有项 rate 都为 falsy、queueRows 也为空，
// 整个排位/对局统计卡片直接隐藏 DOM，避免渲染空白卡片
const hasBattleData = computed(() => {
  return battleTypes.value.some(item => item.rate);
});

const router = useRouter();

const historyStore = userHistoryStore();

// function handleOpenHistory() {
//   uni.setStorageSync("showTips", 1);
//   showTips.value = 1;
//   historyStore.setHistoryList(recordData.value);
//   navigateToWithLimit({
//     url: "/pages/history/index",
//   });
// }
// 免费查看战绩次数，用完才需要看广告
const FREE_VIEW_COUNT_KEY = "freeViewCount";
const FREE_VIEW_COUNT_DEFAULT = 10;

function getFreeViewCount() {
  let count = uni.getStorageSync(FREE_VIEW_COUNT_KEY);
  if (count === "" || count === null || count === undefined) {
    uni.setStorageSync(FREE_VIEW_COUNT_KEY, FREE_VIEW_COUNT_DEFAULT);
    count = FREE_VIEW_COUNT_DEFAULT;
  }
  return Number(count);
}

function consumeFreeViewCount() {
  const count = getFreeViewCount();
  if (count > 0) {
    uni.setStorageSync(FREE_VIEW_COUNT_KEY, count - 1);
    return true;
  }
  return false;
}

// 看完一次广告奖励 10 次免费查看次数
function rewardFreeViewCount() {
  uni.setStorageSync(
    FREE_VIEW_COUNT_KEY,
    getFreeViewCount() + FREE_VIEW_COUNT_DEFAULT,
  );
}

function openHistory() {
  uni.setStorageSync("showTips", 1);
  showTips.value = 1;
  historyStore.setHistoryList(recordData.value);
  navigateToWithLimit({
    url: `/pages/history/index?nameInfoNew=${encodeURIComponent(recordData.value?.nameInfoNew ?? "")}`,
  });
}

function handleOpenHistory() {
  /* #ifdef MP-WEIXIN */
  // 还有免费次数时直接跳转，次数用完才显示激励视频广告
  if (consumeFreeViewCount()) {
    openHistory();
    return;
  }
  showVideoAd(() => {
    console.log("用户完整观看了广告，给予奖励1");
    rewardFreeViewCount();
    openHistory();
  });
  /* #endif */
  /* #ifdef APP-PLUS */
  openHistory();
  /* #endif */
  /* #ifdef H5 */
  openHistory();
  /* #endif */
}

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

.message-detail {
  min-width: 0;
  line-height: 1.7;
  color: #2563eb;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: normal;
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
  transition:
    opacity 0.3s ease-out,
    -webkit-transform ease-out,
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
