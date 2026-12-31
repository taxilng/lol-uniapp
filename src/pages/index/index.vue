<template>
  <view
    class="max-w-screen-xl mx-auto flex justify-between items-center"
  >
    <uv-tabs :list="tabList" @click="changtab" :current="activeTab"></uv-tabs>
    <view class="mr-2" @click="setParams">
      <uv-icon name="setting-fill" size="24"></uv-icon>
    </view>
  </view>
  <view v-if="activeTab === 2" class="ml-2 lg:ml-auto max-w-screen-xl mx-auto">
    <uv-form
      v-if="collapseVisible"
      labelPosition="left"
      :model="userInfo"
      ref="formRef"
      labelWidth="100"
    >
      <uv-form-item
        label="召唤师"
        prop="userInfo.role"
        borderBottom
        @click="openRolePick"
      >
        <uv-input
          v-model="userInfo.names"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择召唤师"
          border="none"
        ></uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
      <uv-form-item label="日期" prop="userInfo.dateRange" borderBottom>
        <view @click="showDatePicker">
          <uv-input
            v-model="userInfo.dateRange"
            disabled
            disabledColor="#ffffff"
            placeholder="请选择日期范围"
            border="none"
            style="width: 180px"
          ></uv-input>
        </view>
        <template v-slot:right>
          <text class="pr-2" @click="clearDate">清空</text>
        </template>
      </uv-form-item>
      <uv-form-item label="总局数" prop="userInfo.num" borderBottom>
        <uv-number-box
          inputWidth="100"
          :showMinus="false"
          :showPlus="false"
          :step="1"
          :min="1"
          :max="1000"
          integer
          v-model="userInfo.num"
        ></uv-number-box>
      </uv-form-item>
      <uv-form-item
        label="游戏模式"
        prop="userInfo.competitionType"
        borderBottom
        @click="openType"
      >
        <uv-input
          v-model="userInfo.competitionTypeName"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择游戏模式"
          border="none"
        ></uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
      <view class="flex flex-wrap items-center mt-2">
        <view class="mr-4 ml-2">
          <uv-button
            :loading="loading"
            size="small"
            type="primary"
            text="批量查询"
            @click="submit"
          ></uv-button>
        </view>
        <view class="mr-4" v-if="failHistoryRetryList.length">
          <uv-button
            :loading="loading"
            size="small"
            type="primary"
            :text="`再次批量(${failHistoryRetryList.length})`"
            @click="getAllFailHistorys"
          ></uv-button>
        </view>
        <view class="mr-4">
          <uv-button
            :loading="loading"
            size="small"
            type="success"
            text="在线查询"
            @click="onLineSubmit"
          ></uv-button>
        </view>
        <view class="mr-4" v-if="failOnlineData.length">
          <uv-button
            :loading="loading"
            size="small"
            type="success"
            :text="`再次在线(${failOnlineData.length})`"
            @click="getAllFailOnline"
          ></uv-button>
        </view>
        <view class="mr-4" v-if="queryProgressText">
          <text style="font-size: 24rpx; color: #6b7280;">{{ queryProgressText }}</text>
        </view>
        <!-- 截图按钮暂时注释，用不着了
        <view>
          <uv-button
            :loading="loading"
            size="small"
            type="error"
            text="截图"
            @click="handleShare"
          ></uv-button>
        </view>
        -->
      </view>
      <view class="mt-2 ml-2" v-if="isThrottledBatch">
        <text style="font-size: 24rpx; color: #d97706;">{{ throttleIntervalHint }}</text>
      </view>
    </uv-form>
    <view class="flex flex-wrap items-center mt-2">
      <view class="mr-4 ml-2">
        <uv-button
          size="small"
          type="success"
          :plain="true"
          :text="modeName"
          @click="openMode"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          type="warning"
          :plain="true"
          size="small"
          text="缓存数据"
          @click="save"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          type="primary"
          :plain="true"
          size="small"
          :text="editStatus ? '完成编辑' : '编辑'"
          @click="edit"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          type="error"
          :plain="true"
          size="small"
          text="清空"
          @click="clear"
        ></uv-button>
      </view>
    </view>
    <view class="shot">
      <view class="mt-2">{{ userInfo.dateRange }}</view>
      <RecordList
        :class="{ share: shareLoading }"
        :mode="mode"
        :list="tableData1"
        :dataRange="dataRange"
        :listOnline="tableDataOnline"
        :editStatus="editStatus"
        @activeTabChange="onRecordTabChange"
      />
    </view>
    <uv-calendars
      ref="calendarsRef"
      :date="defaultDate"
      mode="range"
      @confirm="dateConfirm"
    />
    <uv-picker
      ref="pickerRef"
      :columns="[DisplayMode]"
      keyName="label"
      @confirm="modeconfirm"
    ></uv-picker>
    <uv-picker
      ref="typePickerRef"
      :columns="[CompetitionTypeOption]"
      keyName="label"
      @confirm="typeConfirm"
    ></uv-picker>
    <!-- 批量查询结果提示：uv-toast 的 message 是真实 text 节点，支持换行/自动折行，
         安卓 APP 上 uni.showToast 文本放不下会截断，统一走这里 -->
    <uv-toast ref="batchToastRef"></uv-toast>
  </view>
  <userQuery v-if="activeTab === 0" @updataTableData="updataTableData" />
  <yundingQuery v-if="activeTab === 1" @updataTableData="updataTableData" />
  <multiple-select
    v-model="show"
    :data="options1"
    :default-selected="roles"
    @confirm="confirmRole"
  ></multiple-select>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from "vue";
import { onShow, onLoad } from "@dcloudio/uni-app";
import { searchPlayerAll } from "@/axios/api.js";
import {
  areaMap,
  defaultUser,
  tabList,
  DisplayMode,
} from "@/utils/area.js";
import { EventBus } from "@/utils/event-bus.js";
import { useRouter } from "vue-router";
import RecordList from "./components/RecordList.vue";
import userQuery from "./components/userQuery.vue";
import yundingQuery from "./components/yundingQuery.vue";
import {
  getSign,
  getBatchBaseUrlName,
  isNewChainBase,
  handlerso1Data,
  handlerMerge,
  handlerMergeOld,
  navigateToWithLimit,
  dataProcessing,
  trimLolRecordCache,
  formatQueryElapsed,
} from "@/utils/auth";
import { lesoFetchPlayerFull } from "@/api/leso";
import { czjFetchPlayerFull, czjFetchOnlinePlayers } from "@/api/czj";
import { wuwanFetchPlayerFull } from "@/api/wuwanAdapter";
import { jccFetchPlayerFull } from "@/api/jcc";
import multipleSelect from "@/components/multiple-select";
import screenshot from "@/utils/screenshot";

const collapseVisible = ref(true);

const loading = ref(false);
const shareLoading = ref(false);

// 召唤师多选
const show = ref(false);
function openRolePick() {
  show.value = true;
}

function confirmRole(data) {
  userInfo.value.role = data.map(el => el.value);
  uni.setStorageSync("selectedUserList", JSON.stringify(userInfo.value.role));
  addSelectedUser();
  if (data.length > 2) {
    userInfo.value.names = `${data
      .map(el => el.label)
      .filter((v, index) => index < 2)
      .join(", ")} + ${data.length - 2}`;
  } else {
    userInfo.value.names = data.map(el => el.label).join(", ");
  }
}

const activeTab = ref(0);
function changtab(item) {
  console.log("item", item);
  activeTab.value = item.index;
  addUserOptions();
}

const calendarsRef = ref();
// 批量查询结果提示（支持多行，替代 uni.showToast）
const batchToastRef = ref();
function showDatePicker() {
  calendarsRef.value.open();
}
const dataRange = ref({});
function dateConfirm(e) {
  console.log("日期范围", e);
  dataRange.value = e.range;
  defaultDate.value = [e.range.before, e.range.after];
  userInfo.value.dateRange = `${e.range.before}-${e.range.after}`;
  // userInfo.value.num = calculationSessions();
}
// 清空日期
function clearDate() {
  dataRange.value = {};
  defaultDate.value = "";
  userInfo.value.dateRange = ``;
}

const mode = ref("mini");
const modeName = ref("极简");
function initDisplayMode() {
  mode.value = uni.getStorageSync("displayMode") || "mini";
  modeName.value =
    DisplayMode?.find(v => v.value === mode.value)?.label ?? "极简";
}
// 大区选择
const pickerRef = ref();
function openMode() {
  pickerRef.value.open();
}
function modeconfirm(e) {
  console.log("模式选择", e);
  mode.value = e.value?.[0]?.value;
  modeName.value = e.value?.[0]?.label;
  uni.setStorageSync("displayMode", e.value?.[0]?.value);
}

// 模式选择
const typePickerRef = ref();
function openType() {
  typePickerRef.value.open();
}
function typeConfirm(e) {
  console.log("模式选择", e);
  uni.setStorageSync("batchGameMode", e.value?.[0]?.value);
  userInfo.value.competitionType = e.value?.[0]?.value;
  userInfo.value.competitionTypeName = e.value?.[0]?.label;
  userInfo.value.queueId = e.value?.[0]?.queueId;
}

// 接口地址统一走设置页，batchBaseUrl 仅用于本页展示与监听
const userInfo = ref({
  names: "",
  role: [1, 2, 3, 4, 5],
  num: 10,
  competitionType: "1",
  competitionTypeName: "全部比赛",
  queueId: 0,
  dateRange: "",
  batchBaseUrl: "地址1",
});

// 地址5（峡谷查个分）/ 地址6（吾玩战绩）在底层请求做了 2 秒防封间隔；
// 批量查询会明显变慢，界面上提示一下（批量页数越多越慢，属于正常现象）
const isThrottledBatch = computed(() =>
  ["地址5", "地址6"].includes(userInfo.value.batchBaseUrl),
);
const throttleIntervalHint = computed(() => {
  const baseUrl = userInfo.value.batchBaseUrl;
  if (baseUrl === "地址6") {
    return `${baseUrl}：每个玩家间隔2秒防封（仅查解析+战绩）`;
  }
  return `${baseUrl}：每账号/每页间隔2秒防封`;
});

// 单个查询添加到批量查询的数据
function updataTableData(data) {
  console.log("添加的数据哦", data);
  const findIdx = tableData1.value.findIndex(v => data.value === v.value);
  if (findIdx !== -1) {
    tableData1.value[findIdx] = data;
  } else {
    tableData1.value.push(data);
  }
}

// 提交
const formRef = ref();
function submit() {
  // 如果有错误，会在catch中返回报错信息数组，校验通过则在then中返回true
  formRef.value
    .validate()
    .then(res => {
      // console.log("输出form", userInfo.value);
      const batchBaseUrl = getBatchBaseUrlName();
      // console.log("当前地址", batchBaseUrl);
      if (isNewChainBase(batchBaseUrl)) {
        getNewHistorys();
      } else {
        getHistorys();
      }
    })
    .catch(errors => {
      console.log("校验失败", errors);
      uni.showToast({
        icon: "error",
        title: "校验失败",
      });
    });
}

function onLineSubmit() {
  // 如果有错误，会在catch中返回报错信息数组，校验通过则在then中返回true
  formRef.value
    .validate()
    .then(res => {
      // console.log("输出form", userInfo.value);
      const batchBaseUrl = getBatchBaseUrlName();
      // console.log("当前地址", batchBaseUrl);
      if (isNewChainBase(batchBaseUrl)) {
        getNewOnline();
      } else {
        getHistorys("online");
      }
    })
    .catch(errors => {
      console.log("校验失败", errors);
      uni.showToast({
        icon: "error",
        title: "校验失败",
      });
    });
}

const failOnlineData = ref([]);
// 同一玩家判定：只能按 nameInfoNew（游戏名#tag，改版后全局唯一，兼容各地址）去重
// 不能用 openId：同一账号登录不同大区时 openId 相同，会把不同大区的玩家错误合并
function isSamePlayer(a, b) {
  return !!a?.nameInfoNew && a.nameInfoNew === b?.nameInfoNew;
}

// 批量查询进度文案：已返回的召唤师数 / 总数
const queryProgressText = ref("");
function updateQueryProgress(done, total) {
  queryProgressText.value = done < total ? `查询中 ${done}/${total}…` : "";
}

// 账号级失败（与具体玩家无关，换账号才能解决）：优先级最高，必须先告诉用户
const ACCOUNT_FAIL_RE =
  /封禁|被封|封号|封停|禁用|冻结|停用|账号异常|账号或密码|密码错误|账号密码错误/i;

// 查询次数用尽（地址5 今日免费次数、地址7 已到期等）：与玩家无关，优先级比账号异常还高，
// 峡谷单查会直接把「次数已用完」抛给用户，批量这里要给同样的优先提示
// 注意：不能包含「赞助」等过于宽泛的关键词——绩查查封禁消息里带"可通过赞助的方式自助解封"，
// 会被误匹配成次数用尽，导致用户看到"免费查询次数已用完"而不是"账号已被封禁"。
const QUOTA_FAIL_RE =
  /次数已用完|没有查询次数|查询次数不足|次数不足|免费次数|剩余次数|额度|配额|quota|已到期|签到/i;

function isQuotaFailReason(reason) {
  const message = String(reason?.message || reason?.errMsg || reason || "");
  // 封禁/密码错误等账号级问题不算次数用尽，即使消息里碰巧含"签到/赞助"等词也不能误判
  if (ACCOUNT_FAIL_RE.test(message)) return false;
  // 地址9（绩查查）账号到期返回 code 1002，与查询次数用尽同属账号级额度问题
  // 但 code 1003 是账号封禁，不能归到次数用尽
  const code = Number(reason?.code);
  if (code === 1003) return false;
  return (
    reason?.errCode === "ERR_QUOTA_EXHAUSTED" ||
    code === 1002 ||
    QUOTA_FAIL_RE.test(message)
  );
}

// 批量失败原因分类：查询次数用尽 / 账号异常（封禁/密码错） / 未授权（权限/到期/登录态） / 未找到玩家 / 其他查询失败
function classifyBatchFailReason(reason) {
  const message = String(reason?.message || reason?.errMsg || reason || "");
  const code = reason?.errCode ?? reason?.code;
  // 查询次数用尽与玩家无关，命中即单独归组并最优先展示
  if (isQuotaFailReason(reason)) {
    return "quota";
  }
  // 账号被封禁 / 密码错误这类问题跟玩家无关，命中即单独归组并优先展示
  if (
    reason?.errCode === "ERR_ACCOUNT_BANNED" ||
    reason?.errCode === "ERR_ACCOUNT_DISABLED" ||
    ACCOUNT_FAIL_RE.test(message)
  ) {
    return "account";
  }
  if (
    reason?.errCode === "ERR_UNAUTHORIZED" ||
    reason?.errCode === "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED" ||
    code === 401 ||
    code === 403 ||
    /未授权|无权限|权限不足|已到期|订阅|会员|登录态|登录失效|请登录|token/i.test(
      message
    )
  ) {
    return "unauthorized";
  }
  if (/未找到|不存在|没有找到|查不到/.test(message)) {
    return "notFound";
  }
  return "failed";
}

// 去掉「登录失败：」这类前缀，弹窗里只留真正的失败原因
function cleanFailMessage(message) {
  return String(message || "")
    .replace(/^[^：:]{0,8}(失败|错误)[：:]\s*/, "")
    .trim();
}

function batchPlayerName(row) {
  const tag = row?.tagLine ? `#${row.tagLine}` : "";
  return `${row?.label ?? row?.gameName ?? "未知召唤师"}${tag}`;
}

// 查询结束统计弹窗：成功/失败/耗时 + 失败玩家按「没有查询次数 / 账号异常 / 未找到玩家 / 未授权 / 查询失败」分组列出
// 查询次数用尽、账号被封禁这类账号级问题优先展示（放最前，并带上服务端原始原因），
// 否则用户只会看到一句模糊的「查询失败」，根本不知道是次数用完还是账号挂了。
function showBatchStatsModal({
  title,
  successCount,
  failRows,
  elapsedMs,
}) {
  const groups = { quota: [], account: [], unauthorized: [], notFound: [], failed: [] };
  let expiredMessage = "";
  let accountMessage = "";
  let quotaMessage = "";
  let failedMessage = "";
  (failRows || []).forEach(row => {
    const reason = row?.reason;
    if (
    (reason?.errCode === "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED" ||
      reason?.errCode === "membership_expired" ||
      reason?.errCode === "ERR_MEMBERSHIP_EXPIRED") &&
    !expiredMessage
    ) {
      expiredMessage = String(reason.message || "");
    }
    const group = classifyBatchFailReason(reason);
    if (group === "quota" && !quotaMessage) {
      quotaMessage = cleanFailMessage(reason?.message || reason?.errMsg || reason);
    }
    if (group === "account" && !accountMessage) {
      accountMessage = cleanFailMessage(reason?.message || reason?.errMsg || reason);
    }
    if (group === "failed" && !failedMessage) {
      failedMessage = cleanFailMessage(reason?.message || reason?.errMsg || reason);
    }
    groups[group].push(batchPlayerName(row));
  });
  const groupLabels = {
    quota: "没有查询次数",
    account: "账号异常",
    notFound: "未找到玩家",
    unauthorized: "未授权",
    failed: "查询失败",
  };
  const namesOf = names =>
    names.slice(0, 8).join("、") + (names.length > 8 ? ` 等 ${names.length} 个` : "");
  const failTotal = (failRows || []).length;
  const lines = [
    `成功 ${successCount} 个，失败 ${failTotal} 个，耗时 ${formatQueryElapsed(elapsedMs)}`,
  ];
  // 查询次数用尽最优先：与玩家无关，全部失败时直接提示换账号
  if (groups.quota.length) {
    const allQuotaFail = groups.quota.length === failTotal;
    // 只保留核心原因，别把「可签到/赞助会员」那串长文案全弹出来
    const shortQuota =
      String(quotaMessage || "").match(
        /今日免费查询次数已用完|没有查询次数|查询次数不足|次数已用完|已到期.*时长/
      )?.[0] || "今日免费查询次数已用完";
    lines.push("");
    lines.push(
      allQuotaFail
        ? `失败原因：${shortQuota}`
        : `${groupLabels.quota} ${groups.quota.length} 个：${shortQuota}`
    );
    if (!allQuotaFail) {
      lines.push(namesOf(groups.quota));
    }
  }
  // 账号级失败排第二：全部失败都是账号问题时，突出原因，玩家名单反而次要
  if (groups.account.length) {
    const allAccountFail = groups.account.length === failTotal;
    const shownMessage =
      accountMessage.length > 60 ? `${accountMessage.slice(0, 60)}…` : accountMessage;
    lines.push("");
    lines.push(
      allAccountFail
        ? `失败原因：${shownMessage || "账号异常"}`
        : `${groupLabels.account} ${groups.account.length} 个${shownMessage ? `：${shownMessage}` : ""}`
    );
    if (allAccountFail) {
      // 全部失败都是账号问题时，只展示服务端原文原因即可
    } else {
      lines.push(namesOf(groups.account));
    }
  }
  ["notFound", "unauthorized", "failed"].forEach(key => {
    const names = groups[key];
    if (!names.length) return;
    lines.push("");
    lines.push(`${groupLabels[key]} ${names.length} 个：`);
    lines.push(namesOf(names));
    if (key === "failed" && failedMessage) {
      lines.push(
        `原因：${failedMessage.length > 60 ? `${failedMessage.slice(0, 60)}…` : failedMessage}`
      );
    }
  });
  if (expiredMessage) {
    lines.push("");
    lines.push(
      expiredMessage.length > 60 ? `${expiredMessage.slice(0, 60)}…` : expiredMessage
    );
  }
  uni.showModal({
    title,
    content: lines.join("\n"),
    showCancel: false,
    confirmText: "知道了",
  });
}

// 并发请求按“谁先返回谁先处理”回调，避免个别慢请求把已完成的数据一起卡住
// handler 返回 true 时立即结束等待（如「今日查询次数用尽」，剩余玩家不再逐个跑完）
async function forEachSettledAsCompleted(promises, handler) {
  if (!promises.length) return;
  await new Promise(resolve => {
    let left = promises.length;
    let stopped = false;
    promises.forEach((p, idx) => {
      Promise.resolve(p)
        .then(
          value =>
            stopped ? null : handler({ status: "fulfilled", value }, idx),
          reason =>
            stopped ? null : handler({ status: "rejected", reason }, idx)
        )
        .then(stop => {
          if (stop === true && !stopped) {
            stopped = true;
            resolve();
          }
        })
        .catch(error => console.log("处理查询结果失败", error))
        .finally(() => {
          left -= 1;
          if (left === 0) resolve();
        });
    });
  });
}

// 地址4~9 链路：按当前接口地址拉取单个召唤师的完整战绩
function fetchBatchPlayerFull(v, options = {}) {
  const baseName = getBatchBaseUrlName();
  if (baseName === "地址5") {
    return czjFetchPlayerFull({
      gameName: v.label,
      tagLine: v.tagLine,
      ...options,
    });
  }
  if (baseName === "地址6") {
    return wuwanFetchPlayerFull({
      gameName: v.label,
      tagLine: v.tagLine,
      areaId: v.areaId,
      ...options,
      // 批量/在线查询只查解析 + 战绩两个接口，配合「每个玩家间隔 2 秒」防封
      lite: true,
    });
  }
  if (baseName === "地址7") {
    return jccFetchPlayerFull({
      gameName: v.label,
      tagLine: v.tagLine,
      areaId: v.areaId,
      ...options,
    });
  }
  return lesoFetchPlayerFull({
    gameName: v.label,
    tagLine: v.tagLine,
    ...options,
  });
}

// 统一整理地址4~7 返回的玩家数据
function buildBatchRawResult(full) {
  const baseInfo = full.base;
  baseInfo.puuid = full.puuid;
  baseInfo.serverId = full.serverId;
  return {
    baseInfo,
    lolId: full.lolId,
    list: full.matchHistory,
    currentGame: {},
    statistics: full.statistics,
    // 资产异步获取，先不传（undefined），卡片自动隐藏资产区块
    assets: undefined,
    // 透传异步资产 Promise，供调用方异步更新
    assetsPromise: full.assetsPromise,
  };
}

// 异步资产到达后，更新 tableData 中对应玩家的 assets
function applyAsyncAssets(nameInfoNew, assetsPromise) {
  if (!assetsPromise || !nameInfoNew) return;
  assetsPromise.then(assets => {
    if (!assets) return;
    const updateRow = table => {
      const row = table.find(item => item.nameInfoNew === nameInfoNew);
      if (row) {
        row.assets = assets;
      }
    };
    updateRow(tableData1.value);
    updateRow(tableDataOnline.value);
  });
}

// 增量写入/替换列表行：同一玩家只保留一条
function upsertBatchRow(table, row) {
  const findIdx = table.findIndex(v => isSamePlayer(row, v));
  if (findIdx !== -1) {
    table[findIdx] = row;
    for (let i = table.length - 1; i > findIdx; i--) {
      if (isSamePlayer(row, table[i])) table.splice(i, 1);
    }
  } else {
    table.push(row);
  }
}

// 地址5 在线查询：先登录 → 按昵称解析全部玩家（不耗查询次数）→ 逐个按 puuid 授权（耗次数）
// 授权第一个提示「次数用尽」就中断；玩家依旧用解析到的昵称/等级/最后游戏时间展示，缺的字段自动隐藏
async function runCzjOnlineQuery(allrequestParams, queryStartTime) {
  const successRows = [];
  const failRows = [];
  // 每解析完一个玩家就刷新进度，避免整段解析期间一直卡在 0/10
  queryProgressText.value = `查询中 0/${allrequestParams.length}…`;
  const { results, quotaError } = await czjFetchOnlinePlayers({
    players: allrequestParams.map(v => ({
      gameName: v.label,
      tagLine: v.tagLine,
    })),
    onProgress: (done, total) => {
      queryProgressText.value = `查询中 ${done}/${total}…`;
    },
    onAuthorizeProgress: (done, total) => {
      queryProgressText.value = `授权中 ${done}/${total}…`;
    },
  });
  results.forEach((item, idx) => {
    const params = allrequestParams[idx];
    const base = item.base;
    if (!base?.puuid || !base?.serverId) {
      failRows.push({
        ...params,
        status: "rejected",
        reason: item.error || new Error("未找到该玩家"),
      });
      return;
    }
    const overview = item.overview || {};
    successRows.push({
      currentGame: {},
      ...params,
      ...handlerso1Data({
        baseInfo: {
          puuid: base.puuid,
          profileIconId: base.profileIconId ?? overview.profileIconId,
          level: base.level ?? overview.level,
          privacy: base.privacy ?? overview.privacy,
          lastGameDate: base.lastGameDate ?? overview.lastGameDate,
        },
        allrequestParams,
        list: [],
        statistics: undefined,
        ...params,
        dataRange: dataRange.value,
        competitionType: userInfo.value.competitionType,
      }),
      serverId: base.serverId,
      status: "fulfilled",
      // 在线查询不拉战绩：没有场次数据，胜场/总场次/胜率等直接隐藏
      wins: undefined,
      losses: undefined,
      totalGames: undefined,
      rate: undefined,
    });
  });
  if (successRows.length) {
    // 在线查询不合并账号：合并配置只用于总胜场统计，在线时间要展示每个玩家的数据
    successRows.forEach(y => upsertBatchRow(tableDataOnline.value, y));
    // 在线查询成功后静默缓存，避免刷新页面后丢失
    try {
      saveData();
    } catch (saveError) {
      console.log("自动缓存失败", saveError);
    }
  }
  failOnlineData.value = [...failRows];
  updateQueryProgress(allrequestParams.length, allrequestParams.length);
  if (quotaError) {
    // 次数用尽：列表已经展示了解析到的玩家，这里优先把原因弹出来
    const lines = [
      `已展示 ${successRows.length} 个玩家（仅在线时间，无战绩数据）${
        failRows.length ? `，失败 ${failRows.length} 个` : ""
      }`,
      "",
      "失败原因：今日免费查询次数已用完",
    ];
    uni.showModal({
      title: "在线查询结果",
      content: lines.join("\n"),
      showCancel: false,
      confirmText: "知道了",
    });
    return;
  }
  showBatchStatsModal({
    title: "在线查询结果",
    successCount: successRows.length,
    failRows,
    elapsedMs: Date.now() - queryStartTime,
  });
}

async function getNewOnline(requestScope = "all") {
  if (loading.value) return;
  loading.value = true;
  const queryStartTime = Date.now();
  let allrequestParams = [];
  if (requestScope === "all") {
    allrequestParams = options1.value.filter(v =>
      userInfo.value.role.includes(v.value)
    );
  } else {
    allrequestParams = failOnlineData.value;
  }
  console.log("allrequestParams", allrequestParams);
  // 地址5 在线查询走两段式流程（解析全部玩家 → 逐个授权），次数用尽时仍展示玩家基础信息
  if (getBatchBaseUrlName() === "地址5") {
    try {
      await runCzjOnlineQuery(allrequestParams, queryStartTime);
    } catch (error) {
      console.log("错误2", error);
    } finally {
      loading.value = false;
      queryProgressText.value = "";
    }
    return;
  }
  // 地址4~9 链路：无实时对局接口，currentGame 为空；在线查询也带上战绩列表
  const allrequest = allrequestParams.map(v => fetchBatchPlayerFull(v));
  const successRows = [];
  const failRows = [];
  let settled = 0;
  updateQueryProgress(0, allrequestParams.length);
  try {
    // 谁先返回就先渲染谁，不再等所有召唤师都查完
    let abortedReason = null;
    const handledIdx = new Set();
    await forEachSettledAsCompleted(allrequest, (result, idx) => {
      if (abortedReason) return true; // 已终止：剩余玩家的结果不再处理
      handledIdx.add(idx);
      const params = allrequestParams[idx];
      settled += 1;
      if (result.status === "fulfilled") {
        const raw = buildBatchRawResult(result.value);
        successRows.push({
          currentGame: raw.currentGame,
          ...params,
          ...handlerso1Data({
            ...raw,
            allrequestParams: allrequestParams,
            ...params,
            dataRange: dataRange.value,
            competitionType: userInfo.value.competitionType,
          }),
          // 搜联盟链路记录 serverId，历史页刷新/滚动加载需要
          serverId: raw?.baseInfo?.serverId,
          status: result.status,
        });
        // 与接口1/2/5 的在线查询一致：结果写入在线时间 tab（tableDataOnline/lolOnline），
        // 不再混入总胜场 tab（tableData1/lol），两个 tab 数据分开存储
        // 在线查询不合并账号（合并配置只用于总胜场统计），每个玩家各占一行
        successRows.forEach(y => upsertBatchRow(tableDataOnline.value, y));
        // 皮肤资产异步到达后，更新 tableData 中对应玩家的 assets
        applyAsyncAssets(
          params.value || `${params.label}#${params.tagLine}`,
          raw.assetsPromise,
        );
      } else {
        console.log("错误2", result.reason);
        failRows.push({
          ...params,
          status: result.status,
          reason: result.reason,
        });
        // 今日查询次数用尽与玩家无关：立即终止剩余查询，别再让 10 个玩家各等 2 秒
        if (isQuotaFailReason(result.reason)) {
          abortedReason = result.reason;
        }
      }
      failOnlineData.value = [...failRows];
      updateQueryProgress(settled, allrequestParams.length);
      return Boolean(abortedReason);
    });
    if (abortedReason) {
      // 未轮到的玩家直接按同一原因记失败，马上弹窗，不再等它们跑完
      allrequestParams.forEach((params, idx) => {
        if (handledIdx.has(idx)) return;
        failRows.push({ ...params, status: "rejected", reason: abortedReason });
      });
      settled = allrequestParams.length;
      failOnlineData.value = [...failRows];
      updateQueryProgress(settled, allrequestParams.length);
    }
    console.log("失败数据", failOnlineData.value);
    if (successRows.length) {
      // 在线查询成功后同步静默缓存，避免刷新页面后丢失最新在线状态
      try {
        saveData();
      } catch (saveError) {
        console.log("自动缓存失败", saveError);
      }
    }
    // 统计弹窗：成功几个 / 失败几个 / 耗时，失败玩家按 未找到玩家/未授权/查询失败 分组
    showBatchStatsModal({
      title: "在线查询结果",
      successCount: successRows.length,
      failRows,
      elapsedMs: Date.now() - queryStartTime,
    });
  } catch (error) {
    console.log("错误2", error);
  } finally {
    loading.value = false;
    queryProgressText.value = "";
  }
}

const failHistoryData = ref([]);
async function getNewHistorys(requestScope = "all") {
  if (loading.value) return;
  loading.value = true;
  const queryStartTime = Date.now();
  let allrequestParams = [];
  if (requestScope === "all") {
    allrequestParams = options1.value.filter(v =>
      userInfo.value.role.includes(v.value)
    );
  } else {
    allrequestParams = failHistoryData.value;
  }
  console.log("allrequestParams", allrequestParams);
  // 地址4~9 链路：解析召唤师后分页拉战绩
  const allrequest = allrequestParams.map(v =>
    fetchBatchPlayerFull(v, {
      count: userInfo.value.num,
      pageSize: userInfo.value.num,
      // 模式筛选：后端按 queueId 过滤（全部比赛为 0）
      queueId: userInfo.value.queueId || 0,
    })
  );
  const successRows = [];
  const failRows = [];
  let settled = 0;
  updateQueryProgress(0, allrequestParams.length);
  try {
    // 谁先返回就先渲染谁，不再等所有召唤师都查完
    let abortedReason = null;
    const handledIdx = new Set();
    await forEachSettledAsCompleted(allrequest, (result, idx) => {
      if (abortedReason) return true; // 已终止：剩余玩家的结果不再处理
      handledIdx.add(idx);
      const params = allrequestParams[idx];
      settled += 1;
      if (result.status === "fulfilled") {
        const raw = buildBatchRawResult(result.value);
        successRows.push({
          currentGame: raw.currentGame,
          ...params,
          ...handlerso1Data({
            ...raw,
            allrequestParams: allrequestParams,
            ...params,
            dataRange: dataRange.value,
            competitionType: userInfo.value.competitionType,
          }),
          // 搜联盟链路记录 serverId，历史页刷新/滚动加载需要
          serverId: raw?.baseInfo?.serverId,
          status: result.status,
        });
        handlerMerge(successRows).forEach(y =>
          upsertBatchRow(tableData1.value, y)
        );
        // 皮肤资产异步到达后，更新 tableData 中对应玩家的 assets
        applyAsyncAssets(
          params.value || `${params.label}#${params.tagLine}`,
          raw.assetsPromise,
        );
      } else {
        console.log("错误2", result.reason);
        failRows.push({
          ...params,
          status: result.status,
          reason: result.reason,
        });
        // 今日查询次数用尽与玩家无关：立即终止剩余查询，别再让 10 个玩家各等 2 秒
        if (isQuotaFailReason(result.reason)) {
          abortedReason = result.reason;
        }
      }
      failHistoryData.value = [...failRows];
      updateQueryProgress(settled, allrequestParams.length);
      return Boolean(abortedReason);
    });
    if (abortedReason) {
      // 未轮到的玩家直接按同一原因记失败，马上弹窗，不再等它们跑完
      allrequestParams.forEach((params, idx) => {
        if (handledIdx.has(idx)) return;
        failRows.push({ ...params, status: "rejected", reason: abortedReason });
      });
      settled = allrequestParams.length;
      failHistoryData.value = [...failRows];
      updateQueryProgress(settled, allrequestParams.length);
    }
    console.log("失败数据2", failHistoryData.value);
    if (successRows.length) {
      // 查询有成功返回数据时，自动静默缓存一次
      try {
        saveData();
      } catch (saveError) {
        console.log("自动缓存失败", saveError);
      }
    }
    // 统计弹窗：成功几个 / 失败几个 / 耗时，失败玩家按 未找到玩家/未授权/查询失败 分组
    showBatchStatsModal({
      title: "批量查询结果",
      successCount: successRows.length,
      failRows,
      elapsedMs: Date.now() - queryStartTime,
    });
  } catch (error) {
    console.log("有错误", error);
  } finally {
    loading.value = false;
    queryProgressText.value = "";
  }
}

const tableData1 = ref([]);
const tableDataOnline = ref([]);
const failRequest = ref([]);

// 「再次批量」按钮的数据源：新链路（地址4~9）看 failHistoryData，老链路看 failRequest
const failHistoryRetryList = computed(() =>
  isNewChainBase(userInfo.value.batchBaseUrl)
    ? failHistoryData.value
    : failRequest.value
);

// 基础选项：地址4~9 支持海克斯大乱斗，地址1/2/3（lzyumi 系）不支持需隐藏
const baseCompetitionOptions = [
  { value: "1", label: "全部比赛", queueId: 0 },
  { value: "2", label: "单双排", queueId: 420 },
  { value: "3", label: "灵活排位", queueId: 440 },
  { value: "4", label: "匹配赛", queueId: 430 },
  { value: "5", label: "大乱斗", queueId: 450 },
  { value: "6", label: "海克斯大乱斗", queueId: 2400 },
];

const CompetitionTypeOption = ref([...baseCompetitionOptions]);

watch(
  () => userInfo.value?.batchBaseUrl,
  val => {
    const supportHextechAram = isNewChainBase(val);
    CompetitionTypeOption.value = baseCompetitionOptions.filter(
      v => supportHextechAram || v.value !== "6"
    );
  },
  { immediate: true }
);

const roles = ref([]);

watch(
  tableData1,
  val => {
    // console.log("总数居啊", val);
  },
  { deep: true, immediate: true }
);

const options1 = ref([...defaultUser]);

// 从缓存读取战绩列表（首次加载时读取总胜场 + 在线时间两份数据）
function refreshCacheData() {
  const lol = uni.getStorageSync("lol");
  const lolOnline = uni.getStorageSync("lolOnline");
  try {
    if (lol && Array.isArray(JSON.parse(lol))) {
      tableData1.value = JSON.parse(lol);
    }
    if (lolOnline && Array.isArray(JSON.parse(lolOnline))) {
      tableDataOnline.value = JSON.parse(lolOnline);
    }
  } catch (error) {
    console.log("缓存的默认批量战绩错误", error);
  }
}

// 仅刷新在线时间缓存（onShow 时调用）
// 历史列表页刷新会通过 persistLolRecord 把单个玩家的新数据（默认10条）写回 lol 缓存，
// 如果 onShow 时也重新读 lol，总胜场 tab 会从批量查询的20条被覆盖成10条。
// 在线时间 tab 需要取最新在线状态，所以只刷新 lolOnline，不动 lol。
function refreshOnlineCacheData() {
  const lolOnline = uni.getStorageSync("lolOnline");
  try {
    if (lolOnline && Array.isArray(JSON.parse(lolOnline))) {
      tableDataOnline.value = JSON.parse(lolOnline);
    }
  } catch (error) {
    console.log("缓存在线战绩错误", error);
  }
}

onMounted(() => {
  const defaultPage = uni.getStorageSync("defaultPage");
  try {
    if (
      defaultPage !== undefined &&
      defaultPage !== null &&
      defaultPage !== ""
    ) {
      activeTab.value = Number(defaultPage);
    }
  } catch (error) {
    console.log("默认页面", error);
  }
  refreshCacheData();
  addSelectedUser();
  initDisplayMode();
  initBatchBaseUrl();
  initBatchGameMode();
});

// 接口地址统一走设置页，batchBaseUrl 实时取设置页的 baseUrl 下标
function initBatchBaseUrl() {
  userInfo.value.batchBaseUrl = getBatchBaseUrlName();
}

// 设置页切换接口地址后同步（RecordList/RecordItem 监听 updateBatchBaseUrl 刷新）
EventBus.on("updateBaseUrl", () => {
  initBatchBaseUrl();
  EventBus.emit("updateBatchBaseUrl");
});

// 从缓存获取 游戏模式
function initBatchGameMode() {
  const GameMode = uni.getStorageSync("batchGameMode");
  // console.log("GameMode", GameMode, typeof GameMode);
  if (GameMode) {
    userInfo.value.competitionType = GameMode;
    const cur = CompetitionTypeOption.value.find(v => v.value === GameMode);
    if (cur) {
      userInfo.value.competitionTypeName = cur.label;
      userInfo.value.queueId = cur.queueId;
    }
  }
}

onShow(() => {
  // 只刷新在线时间缓存（lolOnline），不刷新总胜场缓存（lol）
  // 历史列表页刷新后 persistLolRecord 会把当前玩家数据（默认10条）写回 lol 缓存，
  // 如果这里也读 lol，总胜场 tab 的20条会被覆盖成10条。
  // 在线时间 tab 需要最新在线状态，所以只刷新 lolOnline。
  refreshOnlineCacheData();
  addUserOptions();
  // 页面重新可见后让 RecordList 重挂载 tabs，重新测量滑块位置（避免在后台时量出 0 宽度导致滑块停在最左边）
  EventBus.emit("resizeTabs");
});
onLoad(options => {
  // console.log("接收到的参数:", options);
  const activeTabStr = options.activeTab;
  if (activeTabStr) {
    setTimeout(() => {
      activeTab.value = Number(activeTabStr);
    }, 500);
  }
});

EventBus.on("updateOption", () => {
  // console.log("触发更新哦");
  addUserOptions();
  addSelectedUser();
  initDisplayMode();
});

const router = useRouter();
function setParams() {
  navigateToWithLimit({
    url: "/pages/settings/index",
  });
}

const defaultDate = ref("");

/**
 * 读取本地 JSON 缓存。
 * H5 端 uni.getStorageSync 对不存在的 key 返回空字符串，
 * 直接 JSON.parse("") 会抛 "Unexpected end of JSON input"，这里统一兜底。
 */
function readJsonStorage(key, fallback) {
  const raw = uni.getStorageSync(key);
  if (!raw) return fallback;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.log(`解析缓存 ${key} 失败`, error);
    return fallback;
  }
}

function addUserOptions() {
  // 批量查询下拉 options 只展示设置页“显示”开关打开的召唤师（与勾选状态无关）
  const pool = readJsonStorage("userList", []);
  if (!Array.isArray(pool)) return;
  const savedVisible = readJsonStorage("batchVisibleUserList", null);
  // 没配置过可见名单时默认全部显示
  const visibleList = Array.isArray(savedVisible)
    ? savedVisible
    : pool.map(v => v.value);
  options1.value = [
    ...defaultUser,
    ...pool.filter(v => visibleList.includes(v.value)),
  ];
}

function addSelectedUser() {
  // 批量查询增加额外的召唤师
  const selectedUserList = uni.getStorageSync("selectedUserList");
  try {
    if (selectedUserList && Array.isArray(JSON.parse(selectedUserList))) {
      roles.value = [...JSON.parse(selectedUserList)];
      userInfo.value.role = [...JSON.parse(selectedUserList)];

      // 召唤师默认选中的中文名
      const data = options1.value?.filter(v => roles.value?.includes(v.value));
      // console.log("默认选中那些之啊", data);

      if (data.length > 2) {
        userInfo.value.names = `${data
          .map(el => el.label)
          .filter((v, index) => index < 2)
          .join(", ")} + ${data.length - 2}`;
      } else {
        userInfo.value.names = data.map(el => el.label).join(", ");
      }
    }
  } catch (error) {
    console.log("添加默认选中召唤师报错", error);
  }
}

function toggleCollapse() {
  collapseVisible.value = !collapseVisible.value;
}

function addZero(num) {
  return parseInt(num) < 10 ? "0" + num : num;
}

function handleShare() {
  shareLoading.value = true;

  nextTick(() => {
    screenshot(".shot", "战绩列表").finally(() => (shareLoading.value = false));
  });
}

function formatMsToDate(ms) {
  if (ms) {
    const oDate = new Date(ms);
    const oYear = oDate.getFullYear();
    const oMonth = oDate.getMonth() + 1;
    const oDay = oDate.getDate();
    return `${oYear}-${addZero(oMonth)}-${addZero(oDay)}`;
  } else {
    return "";
  }
}

// 静默写入本地缓存（查询成功后自动调用，无提示）
// 缓存前用 trimLolRecordCache 瘦身，只留列表/历史/详情页需要的字段
function saveData() {
  const tableDataLocal = tableData1.value?.map(trimLolRecordCache);
  uni.setStorageSync("lol", JSON.stringify(tableDataLocal));
  uni.setStorageSync("lolOnline", JSON.stringify(tableDataOnline.value));
}

function save() {
  try {
    saveData();
    uni.showToast({
      title: "缓存成功",
      icon: "success",
    });
  } catch (error) {
    console.log("失败原因", error);

    uni.showToast({
      title: "缓存失败",
      icon: "error",
    });
  }
}

function clear() {
  // 根据 RecordList 当前排序 tab 清空：在线时间清 lolOnline，其他清 lol
  // 在线时间 tab 有两个值：接口1/2/5 为 onlineTimeOld，接口3/4 为 onlineTime
  const isOnlineTab = ["onlineTimeOld", "onlineTime"].includes(
    recordSortTab.value
  );
  if (isOnlineTab) {
    tableDataOnline.value = [];
    uni.removeStorageSync("lolOnline");
  } else {
    tableData1.value = [];
    uni.removeStorageSync("lol");
  }
}

// RecordList 内部排序 tab（总胜场/在线时间等），决定当前展示的是哪份数据
const recordSortTab = ref("TotalVictoryField");
function onRecordTabChange(tabValue) {
  recordSortTab.value = tabValue;
}

// 编辑
const editStatus = ref(false);
function edit() {
  if (editStatus.value) {
    editStatus.value = false;
  } else {
    editStatus.value = true;
  }
}

function calculationSessions() {
  if (!dataRange.value || !dataRange.value.before) {
    return 1;
  }
  const timeDifference =
    new Date(dataRange.value?.after).getTime() -
    new Date(dataRange.value?.before).getTime() +
    1000 * 3600 * 24;
  const days = Math.ceil(timeDifference / (1000 * 3600 * 24));
  // console.log("打印days", days);
  if (days === 1) {
    return 20;
  } else if (days < 4) {
    return days * 15;
  } else if (days < 6) {
    return days * 13;
  } else if (days < 20) {
    return days * 10;
  } else if (days < 30) {
    return days * 8;
  } else {
    return 250;
  }
}
/**
 *
 * @param searchType history 搜索10次 还是搜索online 1次查在线
 * @param searchRange = 搜索下拉框all 还是 失败的记录fail
 */
async function getHistorys(searchType = "history", searchRange = "all") {
  const queryStartTime = Date.now();
  const allCount = searchType === "history" ? userInfo.value.num : 10;
  const filter =
    searchType === "history" ? userInfo.value.competitionType : "1";
  const dataRangeFilter = searchType === "history" ? dataRange.value : {};
  // console.log(323, userInfo.value.num, options1.value);
  const sign = getSign();
  loading.value = true;
  let allrequestParams = [];

  // 默认情况搜索下拉框的值，其他情况搜索失败的记录
  if (searchRange === "all") {
    allrequestParams = options1.value.filter(v =>
      userInfo.value.role.includes(v.value)
    );
  } else if (searchType === "history") {
    allrequestParams = failRequest.value;
  } else if (searchType === "online") {
    allrequestParams = failOnlineData.value;
  }
  const allrequest = allrequestParams.map(v =>
    searchPlayerAll({
      nickname: `${v.label}*~*~*${v.tagLine}`,
      allCount,
      areaId: v.areaId,
      areaName: areaMap[v.areaId]?.name || v.regionName || "",
      seleMe: 1,
      filter,
      openId: "",
      ...sign,
    }, undefined, {
      // 皮肤接口异步返回后，更新列表中对应玩家的 assets
      onAssets: (assets, openId) => {
        const updateRow = table => {
          const row = table.find(
            item => item.openId === openId || item.battleInfo?.openId === openId,
          );
          if (row) {
            row.assets = assets;
          }
        };
        updateRow(tableData1.value);
        updateRow(tableDataOnline.value);
      },
    })
      .then(res => ({ ...res.data }))
      .catch(requestError => ({ requestError }))
  );
  let resp = [];
  const failResp = [];
  updateQueryProgress(0, allrequestParams.length);
  try {
    // 按完成顺序处理：谁先返回先渲染，避免排在前面的慢请求阻塞后面的数据
    await forEachSettledAsCompleted(allrequest, (settledResult, idx) => {
      const result = settledResult.value || {};
      // console.log("打印接口result", result);
      const requestParam = allrequestParams[idx];
      if (settledResult.status === "rejected" || result.requestError) {
        failResp.push(requestParam);
        console.log(
          "单项请求失败",
          settledResult.reason || result.requestError
        );
      } else if (result.battleInfo) {
        resp.push({ ...result, idx });
        let newData = resp.map(x => {
          return {
            ...dataProcessing(x, dataRangeFilter),
            ...allrequestParams[x.idx],
          };
        });
        // console.log("我来试试", newData);
        // 批量查询（总胜场/总胜率/总Carry/黑胜场/黑Carry）按「数据合并」配置合并账号；
        // 在线查询写入在线时间 tab，不合并，每个查询到的账号各占一行
        if (searchType === "history") {
          newData = handlerMergeOld(newData);
        }
        const myTableData =
          searchType === "history" ? tableData1.value : tableDataOnline.value;
        newData.forEach(y => {
          const findIdx = myTableData.findIndex(v => isSamePlayer(y, v));
          if (findIdx !== -1) {
            myTableData[findIdx] = y;
            // 清理历史遗留的重复记录（旧链路按不同键写入导致的同名多条）
            for (let i = myTableData.length - 1; i > findIdx; i--) {
              if (isSamePlayer(y, myTableData[i])) {
                myTableData.splice(i, 1);
              }
            }
          } else {
            myTableData.push(y);
          }
        });
      } else {
        failResp.push(requestParam);
      }

      if (searchType === "history") {
        failRequest.value = [...failResp];
        console.log("失败1", failRequest.value);
      } else if (searchType === "online") {
        // 搜索失败的记录
        failOnlineData.value = [...failResp];
        console.log("失败2", failOnlineData.value);
      }
      updateQueryProgress(resp.length + failResp.length, allrequestParams.length);
    });
    const failNumber = failResp.length;
    const successNumber = allrequestParams?.length - failNumber;
    // 查询有成功返回数据时，自动静默缓存一次
    if (successNumber > 0) {
      try {
        saveData();
      } catch (saveError) {
        console.log("自动缓存失败", saveError);
      }
    }
    batchToastRef.value?.show({
      message: `成功 ${successNumber} 条\n失败 ${failNumber} 条\n耗时 ${formatQueryElapsed(Date.now() - queryStartTime)}`,
      type: failNumber > 0 ? "warning" : "success",
      duration: failNumber > 0 ? 4000 : 2500,
    });
  } catch (error) {
    if (searchType === "history") {
      failRequest.value = [...failResp];
      console.log("失败3", failRequest.value);
    } else if (searchType === "online") {
      // 搜索失败的记录
      failOnlineData.value = [...failResp];
      console.log("失败4", failOnlineData.value);
    }
    console.log("错误", error);
    uni.showToast({
      title: "查询数据失败，请重试",
      icon: "error",
    });
  } finally {
    loading.value = false;
    queryProgressText.value = "";
    console.log("最终结果", resp);
  }
}

function getAllFailHistorys() {
  const batchBaseUrl = getBatchBaseUrlName();
  console.log("当前地址", batchBaseUrl);
  if (isNewChainBase(batchBaseUrl)) {
    getNewHistorys("fail");
  } else {
    getHistorys("history", "fail");
  }
}

function getAllFailOnline() {
  const batchBaseUrl = getBatchBaseUrlName();
  if (isNewChainBase(batchBaseUrl)) {
    getNewOnline("fail");
  } else {
    getHistorys("online", "fail");
  }
}
</script>
