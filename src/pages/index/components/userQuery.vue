<template>
  <view class="ml-2 max-w-screen-xl mx-auto lg:ml-auto">
    <uv-form
      v-if="collapseVisible"
      labelPosition="left"
      :model="userInfo"
      ref="formRef"
      labelWidth="100"
    >
      <uv-form-item label="召唤师名称" prop="userInfo.nickname" borderBottom>
        <uv-input
          class="nickname-input"
          v-model="userInfo.nickname"
          placeholder="请输入名称"
          border="none"
          clearable
        ></uv-input>
      </uv-form-item>
      <uv-form-item
        label="大区"
        prop="userInfo.areaName"
        borderBottom
        @click="openArea"
      >
        <uv-input
          v-model="userInfo.areaName"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择大区"
          border="none"
        >
        </uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
      <!-- <uv-form-item label="日期" prop="userInfo.dateRange" borderBottom>
        <view @click="showDatePicker">
          <uv-input
            v-model="userInfo.dateRange"
            disabled
            disabledColor="#ffffff"
            placeholder="请选择日期范围"
            border="none"
          >
          </uv-input>
        </view>
        <template v-slot:right>
          <text class="pr-2" @click="clearDate">清空</text>
        </template>
      </uv-form-item> -->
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
        >
        </uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
    </uv-form>
    <view class="flex flex-wrap items-center mt-2">
      <view class="mr-4 ml-2">
        <uv-button
          :loading="loading"
          size="small"
          type="primary"
          text="查询"
          @click="submit"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          :loading="loading"
          size="small"
          type="primary"
          text="添加到批量查询"
          @click="insert"
        ></uv-button>
      </view>
      <!-- <view>
        <text @click="toggleCollapse">{{
          collapseVisible ? "收起" : "展开"
        }}</text>
      </view> -->
    </view>
    <view class="flex gap-2 flex-wrap shadow-md rounded-lg mb-4 p-3">
      <uv-tags
        type="warning"
        plain
        plainFill
        v-for="tag in searchHistory"
        :key="tag"
        closable
        @click="selectHistory(tag)"
        @close="handleClose(tag)"
        :text="tag?.nickname"
      />
    </view>
    <view class="shot">
      <RecordCard :recordData="recordData" @query-teammate="queryTeammate" />
    </view>
    <uv-calendars ref="calendarsRef" mode="range" @confirm="dateConfirm" />
    <uv-picker
      ref="pickerRef"
      :columns="[areaList]"
      keyName="name"
      @confirm="areaConfirm"
    ></uv-picker>
    <uv-picker
      ref="typePickerRef"
      :columns="[CompetitionTypeOption]"
      keyName="label"
      @confirm="typeConfirm"
    ></uv-picker>
  </view>
  <PasswordVerifiers
    ref="passwordVerifiersRef"
    @passwordConfirmed="getHistoryOne"
  />
  <!-- 安卓 APP 上 uni.showToast 文本只放得下约 7 个字，成功/失败提示统一走 uv-toast -->
  <uv-toast ref="queryToastRef"></uv-toast>
</template>

<script setup>
import { ref, computed, onMounted, onActivated, nextTick, watch } from "vue";
import { searchPlayerAll } from "@/axios/api.js";
import { lesoFetchPlayerFull } from "@/api/leso";
import {
  czjFetchPlayerFull,
  czjFetchSummonerPreview,
  isCzjQuotaError,
} from "@/api/czj";
import { wuwanFetchPlayerFull } from "@/api/wuwanAdapter";
import { jccFetchPlayerFull } from "@/api/jcc";
import { EventBus } from "@/utils/event-bus.js";
import { areaMap, defaultUser } from "@/utils/area.js";
import {
  getSign,
  addUserList,
  addSelectedUserList,
  parseTime,
  handlerso1Data,
  dataProcessing,
  getVisibleBaseUrlIndex,
  formatQueryElapsed,
} from "@/utils/auth";
import RecordCard from "./RecordCard.vue";
import PasswordVerifiers from "./PasswordVerifiers.vue";
import { userHistoryStore } from "@/stores/userHistory";
const historyStore = userHistoryStore();

// 安卓 App 端 uni.showToast 带图标时标题宽度固定、约 7 个汉字就会折行/截断；
// uv-toast 的 message 是真实 text 节点，支持自动换行，长提示统一走这里
const queryToastRef = ref();
function showQueryToast(message, type = "default", duration = 2500) {
  const text = message == null ? "" : String(message);
  if (!text) return;
  if (queryToastRef.value?.show) {
    // 关闭透明遮罩，避免 toast 显示期间拦截触摸、无法上下滑动页面
    queryToastRef.value.show({ message: text, type, duration, overlay: false });
  } else {
    uni.showToast({
      title: text,
      icon:
        type === "success" ? "success" : type === "error" ? "error" : "none",
      duration,
    });
  }
}

const areaList = Object.values(areaMap);
const collapseVisible = ref(true);
const activeName = ref("batch");
const loading = ref(false);
// 单次查询开始时间：查询完成后在成功提示里展示耗时
let queryStartTime = 0;
const shareLoading = ref(false);

const calendarsRef = ref();
function showDatePicker() {
  calendarsRef.value.open();
}
const dataRange = ref({});
function dateConfirm(e) {
  console.log("日期范围", e);
  dataRange.value = e.range;
  userInfo.value.dateRange = `${e.range.before}-${e.range.after}`;
  userInfo.value.num = calculationSessions();
}
// 清空日期
function clearDate() {
  dataRange.value = {};
  userInfo.value.dateRange = ``;
}

const mode = ref("normal");
const modeName = ref("普通");
// 大区选择
const pickerRef = ref();
function openArea() {
  pickerRef.value.open();
}

function areaConfirm(e) {
  console.log("大区选择", e);
  userInfo.value.areaId = e.value?.[0]?.id;
  userInfo.value.areaName = e.value?.[0]?.name;
  // dataRange.value = e.range;
  // userInfo.value.dateRange = `${e.range.before}-${e.range.after}`;
}

// 模式选择
const typePickerRef = ref();
function openType() {
  typePickerRef.value.open();
}
function typeConfirm(e) {
  console.log("模式选择", e);
  userInfo.value.competitionType = e.value?.[0]?.value;
  userInfo.value.competitionTypeName = e.value?.[0]?.label;
  userInfo.value.queueId = e.value?.[0]?.queueId;
}

const userInfo = ref({
  role: [1, 2, 3, 4, 5, 13, 14],
  num: 10,
  competitionType: "1",
  competitionTypeName: "全部比赛",
  dateRange: "",
  nickname: "",
  areaId: "4",
  areaName: "诺克萨斯",
});

// 提交
const formRef = ref();
function submit() {
  // 如果有错误，会在catch中返回报错信息数组，校验通过则在then中返回true
  formRef.value
    .validate()
    .then(res => {
      // console.log("输出form", userInfo.value);
      getHistoryOne();
    })
    .catch(errors => {
      console.log("校验失败", errors);
      showQueryToast("校验失败", "error");
    });
}

const recordData = ref({
  totalGames: 0,
  wins: 0,
  losses: 0,
  rate: undefined,
  mvp: 0,
  svp: 0,
  svpRate: 0,
  mvpRate: 0,
  matchNum: 0,
  aramNum: 0,
  rankNum: 0,
  teamNum: 0,
  blackoutTimes: 0,
  twoBlack: 0,
  threeBlack: 0,
  fourBlack: 0,
  fiveBlack: 0,
  blackoutWins: 0,
  twoBlackWins: 0,
  threeBlackWins: 0,
  fourBlackWins: 0,
  fiveBlackWins: 0,
});

const CompetitionTypeOption = ref([
  { value: "1", label: "全部比赛" },
  { value: "2", label: "排位赛", queueId: 420 },
  { value: "3", label: "灵活排位", queueId: 440 },
  { value: "4", label: "匹配赛", queueId: 430 },
  { value: "5", label: "大乱斗", queueId: 450 },
  // { value: "7", label: "无限火力", queueId: 900 },
  // { value: "8", label: "斗魂竞技场", queueId: 1700 },
]);

const defaultSelectedUser = [1, 2, 3, 4, 5];
const roles = ref([...defaultSelectedUser]);

const searchHistory = ref([]);
const handleClose = tag => {
  searchHistory.value.splice(searchHistory.value.indexOf(tag), 1);
  uni.setStorageSync("searchHistoryLocal", JSON.stringify(searchHistory.value));
};

// 选择历史用户tag
const selectHistory = tag => {
  if (loading.value) return;
  console.log("选择", tag);
  userInfo.value.nickname = tag.nickname;
  userInfo.value.areaId = tag.areaId;
  userInfo.value.areaName = tag.areaName;
  getHistoryOne();
};

const options1 = ref([...defaultUser]);

onMounted(() => {
  const singleData = historyStore.singleData ?? {};
  // console.log("singleData", singleData);
  if (singleData.name) {
    recordData.value = singleData;
  } else {
    const singlePlayerRecord = uni.getStorageSync("singlePlayerRecord");
    try {
      if (singlePlayerRecord && JSON.parse(singlePlayerRecord)) {
        recordData.value = JSON.parse(singlePlayerRecord);
        // console.log("哇哈哈", recordData.value);
      }
    } catch (error) {
      console.log("缓存的单人战绩错误", error);
    }
  }
  const searchHistoryLocal = uni.getStorageSync("searchHistoryLocal");
  try {
    if (searchHistoryLocal && Array.isArray(JSON.parse(searchHistoryLocal))) {
      searchHistory.value = JSON.parse(searchHistoryLocal);
    }
  } catch (error) {
    console.log("缓存的历史搜索", error);
  }
});

function addUserOptions() {
  // 批量查询增加额外的召唤师
  const userList = uni.getStorageSync("userList");
  try {
    if (userList && Array.isArray(JSON.parse(userList))) {
      options1.value = [...defaultUser, ...JSON.parse(userList)];
    }
  } catch (error) {
    console.log("添加召唤师报错", error);
  }
}

function addSelectedUser() {
  // 批量查询增加额外的召唤师
  const selectedUserList = uni.getStorageSync("selectedUserList");
  try {
    if (selectedUserList && Array.isArray(JSON.parse(selectedUserList))) {
      roles.value = [...defaultSelectedUser, ...JSON.parse(selectedUserList)];
    }
  } catch (error) {
    console.log("添加默认选中召唤师报错", error);
  }
}

// 是否是批量查询
const isBatch = computed(() => activeName.value === "batch");

function toggleCollapse() {
  collapseVisible.value = !collapseVisible.value;
}

function addZero(num) {
  return parseInt(num) < 10 ? "0" + num : num;
}

function handleShare() {
  shareLoading.value = true;

  nextTick(() => {
    // screenshot(".shot", "战绩列表").finally(() => (shareLoading.value = false));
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

const emit = defineEmits(["updataTableData"]);
function insert() {
  console.log("插入数据", recordData.value);
  if (recordData.value?.name) {
    const flag = options1.value.some(
      item =>
        item.label === recordData.value.name &&
        item.tagLine === recordData.value.tagLine
    );
    if (!flag) {
      addUserList({
        label: recordData.value?.name,
        tagLine: recordData.value?.tagLine,
        areaId: recordData.value?.areaId,
        value: recordData.value?.nameInfoNew,
      });
      addSelectedUserList(recordData.value?.nameInfoNew);
      addUserOptions();
      addSelectedUser();
      EventBus.emit("updateOption");
      showQueryToast("添加成功", "success");
    }
  }
  const newData = Object.assign({}, recordData.value);
  emit("updataTableData", newData);
}

function divideBy200(num) {
  const base = 200;
  const result = [];

  // 计算有多少个完整的200
  const fullParts = Math.floor(num / base);

  // 将完整的200添加到结果数组中
  for (let i = 0; i < fullParts; i++) {
    result.push(base);
  }

  // 计算剩余的部分
  const remainder = num % base;

  // 如果剩余部分不为0，则将其添加到结果数组中
  if (remainder > 0) {
    result.push(remainder);
  }

  return result;
}

const passwordVerifiersRef = ref();

// 地址5 次数用尽时的兜底：只展示解析接口拿到的基础信息（无战绩）
async function showCzjBaseOnly(gameName, tagLine) {
  try {
    const base = await czjFetchSummonerPreview({ gameName, tagLine });
    if (!base?.puuid) throw new Error("未找到该玩家");
    recordData.value = {
      ...handlerso1Data({
        // label 必须传：handlerso1Data 用 source.label 生成 recordData.name，
        // 没有 name 时卡片顶部的头像/昵称/大区整块都会被隐藏
        label: gameName,
        tagLine,
        baseInfo: {
          puuid: base.puuid,
          profileIconId: base.profileIconId,
          level: base.level,
          privacy: base.privacy,
          lastGameDate: base.lastGameDate,
          regionName: base.serverId,
        },
        allrequestParams: [],
        list: [],
        dataRange: dataRange.value,
      }),
      label: gameName,
      tagLine,
      nameInfoNew: `${gameName}#${tagLine}`,
      value: userInfo.value.nickname,
      areaId: userInfo.value.areaId,
      puuid: base.puuid,
      serverId: base.serverId,
      // 没有场次数据：胜场/总场次/胜率等不展示
      wins: undefined,
      losses: undefined,
      totalGames: undefined,
      rate: undefined,
    };
    uni.showModal({
      title: "提示",
      content:
        "今日查询次数已用完",
      showCancel: false,
      confirmText: "知道了",
    });
  } catch (previewError) {
    console.log("地址5基础信息查询失败", previewError);
    showQueryToast(
      previewError?.message || "查询数据失败，请重试",
      "error",
      3000
    );
  }
}

async function getHistoryOne() {
  if (loading.value) return;
  console.log("大区", userInfo.value.areaId);
  const { name: areaName } = areaMap[userInfo.value.areaId];
  if (!userInfo.value.nickname) {
    showQueryToast("请输入召唤师名称", "error");
    return;
  }
  if (!userInfo.value.num) {
    showQueryToast("请输入总局数", "error");
    return;
  }

  // if (!passwordVerifiersRef.value.checkPassword()) {
  //   console.log("密码错误22");
  //   return;
  // }

  queryStartTime = Date.now();
  // 取「当前环境实际生效」的地址下标：部分地址按平台/环境被隐藏，
  // 存储里可能还留着旧下标，getVisibleBaseUrlIndex() 会回退并修正 storage
  const baseUrl = String(getVisibleBaseUrlIndex());
  // 下标 3/4/5/6 = 地址4/5/6/7
  if (
    baseUrl === "3" ||
    baseUrl === "4" ||
    baseUrl === "5" ||
    baseUrl === "6"
  ) {
    const nicknameArr = userInfo.value.nickname?.split("#");
    if (nicknameArr.length < 2) {
      showQueryToast("加上尾标(#12345)", "error");
      return;
    }
    loading.value = true;
    try {
      // 地址4~7：解析召唤师后拉取战绩
      const full =
        baseUrl === "4"
          ? await czjFetchPlayerFull({
              gameName: nicknameArr[0],
              tagLine: nicknameArr[1],
              count: userInfo.value.num,
            })
          : baseUrl === "5"
          ? await wuwanFetchPlayerFull({
              gameName: nicknameArr[0],
              tagLine: nicknameArr[1],
              areaId: userInfo.value.areaId,
              count: userInfo.value.num,
            })
          : baseUrl === "6"
          ? await jccFetchPlayerFull({
              gameName: nicknameArr[0],
              tagLine: nicknameArr[1],
              areaId: userInfo.value.areaId,
              count: userInfo.value.num,
            })
          : await lesoFetchPlayerFull({
              gameName: nicknameArr[0],
              tagLine: nicknameArr[1],
              count: userInfo.value.num,
            });
      recordData.value = {
        ...handlerso1Data({
          // label 必须传：handlerso1Data 用 source.label 生成 recordData.name，
          // 没有 name 时卡片顶部的头像/昵称/大区整块都会被隐藏
          label: nicknameArr[0],
          tagLine: nicknameArr[1],
          baseInfo: full.base,
          allrequestParams: [],
          list: full.matchHistory,
          // 资产异步获取，先不传（undefined），卡片自动隐藏资产区块
          assets: undefined,
          dataRange: dataRange.value,
        }),
        label: nicknameArr[0],
        tagLine: nicknameArr[1],
        nameInfoNew: userInfo.value.nickname,
        value: userInfo.value.nickname,
        areaId: userInfo.value.areaId,
        puuid: full.puuid,
        lolId: full.lolId,
        serverId: full.serverId,
      };

      // 皮肤资产异步到达后，更新已渲染的 recordData
      if (full.assetsPromise) {
        full.assetsPromise.then(assets => {
          if (assets && recordData.value) {
            recordData.value = { ...recordData.value, assets };
          }
        });
      }

      handleAfterSuccess();
    } catch (error) {
      console.log("错误2", error);
      // 地址5（下标 "4"）今日查询次数用尽：退化成只展示解析到的基础信息，
      // 头像/昵称/等级/最后在线时间照样能看到
      if (baseUrl === "4" && isCzjQuotaError(error)) {
        await showCzjBaseOnly(nicknameArr[0], nicknameArr[1]);
        return;
      }
      if (
        error?.errCode === "ERR_SUBSCRIPTION_MEMBERSHIP_EXPIRED" ||
        error?.errCode === "membership_expired" ||
        error?.errCode === "ERR_MEMBERSHIP_EXPIRED"
      ) {
        uni.showModal({
          title: "查询失败",
          content: error.message,
          showCancel: false,
          confirmText: "知道了",
        });
        return;
      }
      showQueryToast(error?.message || "查询数据失败，请重试", "error", 3000);
    } finally {
      loading.value = false;
    }
  } else {
    const sign = getSign();
    loading.value = true;
    searchPlayerAll({
      nickname: userInfo.value.nickname,
      allCount: userInfo.value.num,
      areaId: userInfo.value.areaId,
      areaName: userInfo.value.areaName,
      filter: userInfo.value.competitionType,
      seleMe: 1,
      openId: "",
      ...sign,
    }, undefined, {
      onAssets: (assets) => {
        // 皮肤接口异步返回后，更新已渲染的 recordData
        if (recordData.value) {
          recordData.value = { ...recordData.value, assets };
        }
      },
    })
      .then(resp => {
        loading.value = false;
        const res = resp.data;
        // 有时候会包裹了2层JSON，需要再次解析下
        if (typeof res === "string") {
          try {
            res = JSON.parse(res);
          } catch (error) {
            showQueryToast("解析JSON失败，数据有问题", "error");
          }
        }
        if (!res.data) {
          console.log("失败2", res);
          showQueryToast("查询数据失败，请重试", "error");
          return;
        }
        if (res.code === 2) {
          showQueryToast(res?.data?.[0]?.titleTime, "error", 3000);
          return;
        }
        recordData.value = dataProcessing(res, null, "unfilteredRestart");
        handleAfterSuccess();
      })
      .catch(error => {
        console.log("错误", error);
        showQueryToast(
          error?.data?.message || error?.errMsg || "查询数据失败，请重试",
          "error",
          3000
        );
        loading.value = false;
      });
  }
}

// 点击战绩卡「近期队友」：把队友信息带入当前峡谷 tab 的查询，与详情页点击队友/对手名字一致
function queryTeammate(mate) {
  if (loading.value) return;
  const baseUrl = String(getVisibleBaseUrlIndex());
  const isNewAddress =
    baseUrl === "3" || baseUrl === "4" || baseUrl === "5" || baseUrl === "6";
  userInfo.value.nickname = isNewAddress
    ? mate.nickname
    : mate.nickname.replace("#", "*~*~*");
  getHistoryOne();
}

function handleAfterSuccess() {
  showQueryToast(
    `查询成功 耗时${formatQueryElapsed(Date.now() - queryStartTime)}`,
    "success"
  );
  const flag = searchHistory.value.some(
    v =>
      v.nickname == userInfo.value.nickname &&
      v.areaId === userInfo.value.areaId
  );
  if (!flag) {
    searchHistory.value.push({
      nickname: userInfo.value.nickname,
      areaId: userInfo.value.areaId,
      areaName: userInfo.value.areaName,
    });
    uni.setStorageSync(
      "searchHistoryLocal",
      JSON.stringify(searchHistory.value)
    );
  }
  console.log(recordData, "recordData");
  uni.setStorageSync("singlePlayerRecord", JSON.stringify(recordData.value));
  historyStore.setSingleData(recordData.value);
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
  console.log("打印days", days);
  if (days === 1) {
    return 20;
  } else if (days < 4) {
    return days * 15;
  } else if (days < 6) {
    return days * 10;
  } else if (days < 20) {
    return days * 7;
  } else if (days < 30) {
    return days * 5;
  } else {
    return 200;
  }
}
</script>

<style lang="scss" scoped>
/* 峡谷 tab 召唤师名称输入框：清除按钮往左挪，并扩大手机点击热区 */
.nickname-input {
  :deep(.uv-input__content__clear) {
    position: relative;
    margin-right: 16px; // 与右侧边缘拉开距离，整体往左挪
    transform: none; // 去掉缩放，灰点保持原来的 20x20 圆形
  }
  // 用绝对定位的伪元素向外扩展点击热区（约 44x44），不占布局空间，输入框不会被撑高
  :deep(.uv-input__content__clear::after) {
    content: "";
    position: absolute;
    top: -12px;
    right: -12px;
    bottom: -12px;
    left: -12px;
  }
}
</style>
