<template>
  <view class="max-w-screen-xl mx-auto h-full overflow-y-auto p-4">
    <view
      class="mb-2 flex items-center justify-between"
      @click="tableVisible = !tableVisible"
    >
      <text>批量查询的召唤师</text>
      <uv-icon
        :name="tableVisible ? 'arrow-down' : 'arrow-right'"
        size="16"
      ></uv-icon>
    </view>
    <template v-if="tableVisible">
      <view class="text-sm flex items-center">
        <text class="flex-1">昵称</text>
        <text class="w-20 text-center">显示</text>
        <text class="w-20 text-center">删除</text>
      </view>
      <view
        class="mt-2 flex items-center"
        v-for="(row, index) in tableUsers"
        :key="row.value"
      >
        <text class="flex-1">{{ row.label }}</text>
        <view class="w-20 flex justify-center">
          <uv-switch
            v-model="row.visible"
            size="20"
            @change="onVisibleChange(row)"
          ></uv-switch>
        </view>
        <view class="w-20 flex justify-center">
          <uv-button
            size="small"
            type="error"
            :plain="true"
            text="删除"
            @click="deleteUser(index)"
          ></uv-button>
        </view>
      </view>
    </template>
    <view class="mt-4"></view>
    <uv-form labelPosition="top" labelWidth="200">
      <uv-form-item label="默认页面" borderBottom @click="openRolePick3">
        <uv-input
          v-model="defaultPage"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择"
          border="none"
        >
        </uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
      <uv-form-item label="接口地址" borderBottom @click="openRolePick4">
        <uv-input
          v-model="baseUrl"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择"
          border="none"
        >
        </uv-input>
        <template v-slot:right>
          <uv-icon name="arrow-right"></uv-icon>
        </template>
      </uv-form-item>
      <uv-form-item label="vConsole调试" borderBottom>
        <uv-radio-group
          v-model="vconsoleEnabled"
          placement="row"
          @change="onVconsoleChange"
        >
          <uv-radio
            :customStyle="{ marginRight: '16px' }"
            label="关闭"
            :name="false"
          ></uv-radio>
          <uv-radio label="开启" :name="true"></uv-radio>
        </uv-radio-group>
      </uv-form-item>
    </uv-form>
    <!-- #ifdef H5 -->
    <view class="mb-4 mt-4">
      <text class="font-bold">吾玩战绩网页账号池</text>
      <text class="block text-xs text-gray-400 mt-1">
        登录走官网的无感安全验证，一般无需手动操作；只有风控判定环境异常时才会要求滑块。
      </text>
      <view class="mt-2 text-sm">
        <view class="flex border-b border-gray-300 py-1">
          <text class="flex-1">账号</text>
          <text class="flex-1">状态</text>
          <text class="w-20 text-center">操作</text>
        </view>
        <view
          v-for="acc in wuwanWebAccountRows"
          :key="acc.name"
          class="flex py-1"
          :class="acc.current ? 'bg-blue-100 font-bold' : ''"
          @click="onWuwanWebAccountClick(acc)"
        >
          <text class="flex-1">{{ acc.name }}</text>
          <text class="flex-1">{{ acc.status }}</text>
          <view class="w-20 flex justify-center" @click.stop>
            <uv-button size="small" :plain="true" type="error" text="删除" @click="deleteWuwanWebAccount(acc)"></uv-button>
          </view>
        </view>
        <view v-if="!wuwanWebAccountRows.length" class="py-1 text-gray-400">暂无账号，请在下方添加</view>
      </view>
      <view class="mt-3">
        <uv-input v-model="wuwanWebAccountInput" placeholder="请输入账号" border="bottom" clearable></uv-input>
        <uv-input v-model="wuwanWebPasswordInput" type="password" placeholder="请输入密码" border="bottom" clearable></uv-input>
      </view>
      <view class="mt-2 flex">
        <uv-button size="small" type="primary" text="保存" @click="saveWuwanWebAccount"></uv-button>
        <uv-button size="small" type="success" class="ml-2" text="测试登录" :loading="wuwanWebTesting" @click="testWuwanWebLogin"></uv-button>
      </view>
    </view>
    <!-- #endif -->
    <!-- #ifdef MP-WEIXIN -->
    <view class="mt-4">
      <text class="text-sm">吾玩战绩（地址6）授权</text>
      <uv-input
        v-model="wuwanTokenInput"
        placeholder="可粘贴小程序 token（可选）"
        border="bottom"
        clearable
      ></uv-input>
      <text class="text-xs text-gray-400 block mt-1">
        自动登录需要吾玩战绩服务端授权本小程序 appid；若提示渠道校验失败，请手动粘贴 token。
      </text>
      <view class="flex flex-wrap items-center mt-2">
        <view class="mr-4">
          <uv-button
            size="small"
            type="primary"
            text="保存令牌"
            @click="saveWuwanToken"
          ></uv-button>
        </view>
        <view class="mr-4">
          <uv-button
            size="small"
            type="success"
            text="微信登录"
            :loading="wuwanLogging"
            @click="doWuwanLogin"
          ></uv-button>
        </view>
        <view class="mr-4">
          <uv-button
            size="small"
            type="error"
            :plain="true"
            text="清除"
            @click="clearWuwanToken"
          ></uv-button>
        </view>
      </view>
    </view>
    <!-- #endif -->
    <view class="mb-2">
      <text class="mr-2">数据合并</text>
    </view>
    <view class="text-sm">
      <text class="inline-block w-36">源数据</text>
      <text>合并到</text>
    </view>
    <view class="mt-2 flex" v-for="(single, index) in mergeList" :key="index">
      <view @click="openMergePick('source', index)">
        <uv-input
          v-model="single.sourceName"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择"
          border="none"
        >
        </uv-input>
      </view>
      <view @click="openMergePick('target', index)">
        <uv-input
          v-model="single.targetName"
          disabled
          disabledColor="#ffffff"
          placeholder="请选择"
          border="none"
        >
        </uv-input>
      </view>
      <uv-button
        size="small"
        :plain="true"
        type="error"
        @click="deleteLine(index)"
        >删除</uv-button
      >
    </view>
    <view class="mt-2">
      <uv-button size="small" type="success" @click="addLine"
        >添加一行</uv-button
      >
    </view>
    <view class="flex flex-wrap items-center mt-2">
      <view class="mr-4">
        <uv-button
          size="small"
          type="primary"
          text="确认"
          @click="saveLine"
        ></uv-button>
      </view>
    </view>
    <!-- <view class="mb-4 mt-4">
      <uv-link href="http://www.jddld.com/" text="大乱斗buff查询"></uv-link>
    </view>
    <uv-link
      href="https://lol.qq.com/gicp/news/423/2/1334/1.html"
      text="LOL版本公告"
    ></uv-link> -->
    <uv-tabs
      :list="tabAccountList"
      @click="changtab"
      :current="activeTab"
    ></uv-tabs>
    <view v-if="activeTab === 0">
      <view class="mt-4 flex items-center">
        <uv-input
          v-model="userInfo.username"
          @input="usernameChange"
          placeholder="请输入账号"
          border="bottom"
          clearable
        ></uv-input>
      </view>
      <view class="mt-4 flex items-center" v-if="registerFlag">
        <uv-input
          v-model="userInfo.phone"
          placeholder="请输入手机号"
          border="bottom"
          clearable
        ></uv-input>
      </view>
      <view class="mt-4 flex items-center" v-if="registerFlag">
        <uv-input
          v-model="userInfo.email"
          placeholder="请输入邮箱"
          border="bottom"
          clearable
        ></uv-input>
      </view>

      <view class="mt-4">剩余次数 {{ quotaRemaining }} </view>
      <view class="flex flex-wrap items-center mt-2">
        <view class="mr-4"  v-if="!registerFlag">
          <uv-button
            size="small"
            type="primary"
            text="去注册"
            @click="registerFlag = true"
          ></uv-button>
        </view>
        <view class="mr-4" v-if="registerFlag">
          <uv-button
            size="small"
            type="primary"
            text="注册"
            @click="register"
          ></uv-button>
        </view>
        <view class="mr-4">
          <uv-button
            size="small"
            type="primary"
            text="登录"
            @click="loginIN"
          ></uv-button>
        </view>
      </view>
    </view>
    <view v-if="activeTab === 1">
      <template v-if="syncUsernameLogged">
        <view class="flex items-center">
          <text class="mr-4">欢迎登陆，{{ syncUsernameLogged }}</text>
          <uv-button
            type="error"
            size="small"
            :loading="loading"
            @click="logout"
            >退出</uv-button
          >
        </view>
        <view class="flex flex-wrap items-center mt-2">
          <view class="mr-4">
            <uv-button
              size="small"
              type="primary"
              icon="arrow-downward"
              plain
              text="同步"
              :loading="loading"
              @click="synchronous"
            ></uv-button>
          </view>
          <view class="mr-4">
            <uv-button
              size="small"
              type="success"
              icon="arrow-upward"
              plain
              text="备份"
              :loading="loading"
              @click="backups"
            ></uv-button>
          </view>
        </view>
      </template>
      <template v-else>
        <view class="mt-4 flex items-center">
          <uv-input
            v-model="syncUsername"
            placeholder="请输入账号"
            border="bottom"
            clearable
          ></uv-input>
        </view>

        <view class="mt-4 flex items-center" v-if="captchaBase64">
          <uv-input
            v-model="captcha"
            placeholder="请输入验证码"
            border="bottom"
            clearable
          ></uv-input>
          <img
            class="w-20 h-6"
            :src="captchaBase64"
            @click="queryCaptcha('refreshCaptcha')"
          />
        </view>
        <view class="flex flex-wrap items-center mt-2">
          <view class="mr-4" v-if="!captchaBase64">
            <uv-button
              size="small"
              type="primary"
              text="去注册"
              :loading="loading"
              @click="queryCaptcha('createCaptcha')"
            ></uv-button>
          </view>
          <view class="mr-4" v-if="captchaBase64">
            <uv-button
              size="small"
              type="primary"
              text="注册"
              :loading="loading"
              @click="syncRegister"
            ></uv-button>
          </view>
          <view class="mr-4">
            <uv-button
              size="small"
              type="primary"
              text="登录"
              :loading="loading"
              @click="syncLoginIN"
            ></uv-button>
          </view>
        </view>
      </template>
    </view>
    <view v-if="activeTab === 2">
      <view class="mt-4 flex items-center">
        <uv-input
          v-model="checkinCode"
          placeholder="请输入公众号获取的签到口令"
          border="bottom"
          clearable
        ></uv-input>
      </view>
      <view class="flex flex-wrap items-center mt-2">
        <view class="mr-4">
          <uv-button
            size="small"
            type="primary"
            text="签到"
            :loading="checkinLoading"
            @click="checkinIN"
          ></uv-button>
        </view>
      </view>
    </view>
    <view
      class="flex flex-wrap items-center pt-2 mt-2 mb-2 border-t-2 border-gray-300"
    >
      <view class="mr-4">
        <uv-button
          size="small"
          type="primary"
          text="部分清除缓存"
          @click="clearpart"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          size="small"
          type="primary"
          text="全部清除缓存"
          @click="clearAll"
        ></uv-button>
      </view>
    </view>
    <view clss="mt-4">
      <uv-textarea
        v-model="storageStr"
        :maxlength="-1"
        placeholder="本地缓存的数据"
      ></uv-textarea>
    </view>
    <view class="flex flex-wrap items-center mt-2">
      <view class="mr-4">
        <uv-button
          size="small"
          type="primary"
          text="导入"
          @click="importStorage"
        ></uv-button>
      </view>
      <view class="mr-4">
        <uv-button
          size="small"
          type="primary"
          text="导出"
          @click="exportStorage"
        ></uv-button>
      </view>
    </view>
    <!-- 搜联盟账号池使用情况 -->
    <view class="mb-4 mt-4">
      <view
        class="flex items-center justify-between"
        @click="lesoPoolVisible = !lesoPoolVisible"
      >
        <text class="font-bold" @click.stop="onPoolTitleClick"
          >搜联盟账号池</text
        >
        <uv-icon
          :name="lesoPoolVisible ? 'arrow-down' : 'arrow-right'"
          size="16"
        ></uv-icon>
      </view>
      <view v-if="lesoPoolVisible" class="mt-2 text-sm">
        <view class="flex border-b border-gray-300 py-1">
          <text class="flex-1">账号</text>
          <text class="flex-1">状态</text>
          <text class="flex-1">剩余次数</text>
        </view>
        <view
          v-for="acc in lesoAccountRows"
          :key="acc.name"
          class="flex py-1"
          :class="acc.current ? 'bg-blue-100 font-bold' : ''"
          @click="onAccountClick(acc)"
        >
          <text class="flex-1">{{ acc.name }}</text>
          <text class="flex-1">{{ acc.status }}</text>
          <text class="flex-1">{{ acc.quotaText }}</text>
        </view>
      </view>
    </view>
    <!-- 查战绩账号池（峡谷查个分） -->
    <view class="mb-4 mt-4">
      <text class="font-bold" @click="onCzjPoolTitleClick">查战绩账号池</text>
      <view class="mt-2 text-sm">
        <view class="flex border-b border-gray-300 py-1">
          <text class="flex-1">账号</text>
          <text class="flex-1">状态</text>
          <text class="flex-1">剩余次数</text>
          <text class="w-20 text-center">操作</text>
        </view>
        <view
          v-for="acc in czjAccountRows"
          :key="acc.name"
          class="flex py-1"
          :class="acc.current ? 'bg-blue-100 font-bold' : ''"
          @click="onCzjAccountClick(acc)"
        >
          <text class="flex-1">{{ acc.name }}</text>
          <text class="flex-1">{{ acc.status }}</text>
          <text class="flex-1">{{ acc.quotaText }}</text>
          <view class="w-20 flex justify-center" @click.stop>
            <uv-button
              size="small"
              :plain="true"
              type="error"
              text="删除"
              @click="deleteCzjAccount(acc)"
            ></uv-button>
          </view>
        </view>
        <view v-if="!czjAccountRows.length" class="py-1 text-gray-400">
          暂无账号，请在下方添加
        </view>
      </view>
      <view class="mt-3">
        <uv-input
          v-model="czjAccountInput"
          placeholder="请输入账号"
          border="bottom"
          clearable
        ></uv-input>
        <uv-input
          v-model="czjPasswordInput"
          type="password"
          placeholder="请输入密码"
          border="bottom"
          clearable
        ></uv-input>
      </view>
      <view class="mt-2">
        <uv-button
          size="small"
          type="primary"
          text="保存"
          @click="saveCzjAccount"
        ></uv-button>
      </view>
    </view>
    <uv-picker
      ref="pickerRef"
      :columns="[tabList]"
      keyName="name"
      @confirm="modeconfirm"
    ></uv-picker>
    <uv-picker
      ref="pickerRef4"
      :columns="[baseUrlList]"
      keyName="name"
      @confirm="modeconfirm4"
    ></uv-picker>
    <uv-picker
      ref="pickerMergeRef"
      :columns="[allUserOptions]"
      keyName="label"
      @confirm="mergeConfirm"
    ></uv-picker>
  </view>
</template>
<script setup>
import { ref, onMounted } from "vue";
import { onShow, onLoad } from "@dcloudio/uni-app";
import {
  defaultUser,
  tabList,
  baseUrlList,
  DisplayMode,
} from "@/utils/area.js";
import { getGuid } from "@/utils/auth.js";
import { EventBus } from "@/utils/event-bus.js";
import { getBspapp } from "@/axios/api.js";
import {
  getWuwanToken,
  setWuwanToken,
  clearWuwanSession,
  wuwanLogin,
} from "@/api/wuwan";
import {
  lesoLogin,
  lesoMe,
  lesoMySubscription,
  lesoRegister,
  lesoSelectPoolAccount,
  LESO_ACCOUNT_POOL,
  getLesoAccountIndex,
  getLesoAccountStatus,
} from "@/api/leso";
import {
  czjMe,
  czjLoginAndMe,
  czjCheckin,
  getCzjAccountPool,
  addCzjAccount,
  removeCzjAccount,
  isCzjAccountBanned,
  getCzjCurrentAccount,
  setCzjCurrentAccount,
} from "@/api/czj";
// #ifdef H5
import {
  getWuwanWebAccountPool,
  getWuwanWebCurrentAccount,
  setWuwanWebCurrentAccount,
  addWuwanWebAccount,
  removeWuwanWebAccount,
  wuwanWebLogin,
} from "@/api/wuwanWeb";
// #endif

onMounted(() => {
  init();
  buildCzjRows(getCzjCurrentAccount(), false);
  // #ifdef H5
  buildWuwanWebRows();
  // #endif
});

function init() {
  initUserOptions();
  initUserTable();
  initBaseUrl();
  initDefaultPage();
  initAuth();
  initWuwanToken();
  // initDisplayMode();
  initMergeList();
  initSyncAccount();
  initVconsole();
}

const allUserOptions = ref([...defaultUser]);

// 清除缓存
function clearpart() {
  uni.removeStorageSync("singlePlayerRecord");
  uni.removeStorageSync("lol");
  uni.removeStorageSync("userHistory");
  uni.removeStorageSync("userHistoryDetails");
}

function clearAll() {
  uni.clearStorage();
}

// 注册账号
const userInfo = ref({
  username: "",
  phone: "",
  email: "",
});
function usernameChange(val) {
  console.log("账号变化", val, userInfo.value);
  const str = val.slice(2);
  userInfo.value.phone = `135718625${str}`;
  userInfo.value.email = `${val}@qq.com`;
}

// 注册按钮控制
const registerFlag = ref(false)
function register() {
  lesoRegister({
    username: userInfo.value.username,
    phone: userInfo.value.phone,
    email: userInfo.value.email,
    password: "123456",
  })
    .then(res => {
      console.log("注册成功", res);
      uni.showToast({
        title: "注册成功",
        icon: "success",
      });
      loginIN();
    })
    .catch(err => {
      console.log("注册失败", err);
      uni.showToast({
        title: err.message || "注册失败",
        icon: "error",
      });
    });
}

// 登录（搜联盟 lolso1，account 即用户名）
function loginIN() {
  lesoLogin({
    account: userInfo.value.username,
    password: "123456",
  })
    .then(res => {
      console.log("登陆后", res);
      uni.showToast({
        title: "登陆成功",
        icon: "success",
      });
      getProfile();
    })
    .catch(err => {
      console.log("登陆失败", err);
      uni.showToast({
        title: err.message || "登陆失败",
        icon: "error",
      });
    });
}

const quotaRemaining = ref("--");
// 获取用户信息（搜联盟 /user/me，cookie 会话）
function getProfile() {
  lesoMe()
    .then(res => {
      console.log("用户信息", res);
      uni.setStorageSync("authorization", JSON.stringify(res));
      getStorageStr();
      // 查询剩余次数（联盟每日免费额度）
      lesoMySubscription()
        .then(sub => {
          const quota = sub?.[0]?.freeQuota;
          if (quota) {
            quotaRemaining.value = `${quota.remainingQuantity}/${quota.totalQuantity}`;
          } else {
            quotaRemaining.value = "--";
          }
        })
        .catch(err => {
          console.log("查询剩余次数失败", err);
          quotaRemaining.value = "--";
        });
    })
    .catch(err => {
      console.log("查询用户信息失败", err);
      uni.showToast({
        title: err.message || "查询用户信息失败",
        icon: "error",
      });
    });
}

const authObj = ref({});
function initAuth() {
  try {
    const auth = JSON.parse(uni.getStorageSync("authorization"));
    if (auth && typeof auth === "object") {
      authObj.value = auth;
      userInfo.value.username = auth.username;
    }
  } catch (error) {
    console.log("查询登录账号报错", error);
  }
}

// 搜联盟账号池使用情况表格（登录过/已用完，高亮当前账号）
const lesoPoolVisible = ref(false);
const lesoAccountRows = ref([]);
function refreshLesoAccounts() {
  const status = getLesoAccountStatus();
  const curIdx = getLesoAccountIndex();
  lesoAccountRows.value = LESO_ACCOUNT_POOL.map((name, idx) => {
    const quota = status[name]?.quota;
    const current = idx === curIdx;
    // 同一时间只有一个账号真正处于登录态，其余登录过的账号标记为「待切换」
    let statusText = "未登录";
    if (status[name]?.exhausted) {
      statusText = "已用完";
    } else if (status[name]?.logged) {
      statusText = current ? "已登录" : "待切换";
    }
    return {
      name,
      current,
      status: statusText,
      quotaText: quota ? `${quota.remaining}/${quota.total}` : "--",
    };
  });
}

// 点击账号行：切到该账号自动登录并查询剩余额度
async function onAccountClick(acc) {
  uni.showLoading({ title: "登录查询中..." });
  try {
    const quota = await lesoSelectPoolAccount(acc.name);
    refreshLesoAccounts();
    uni.showToast({
      title: quota
        ? `${acc.name} 剩余 ${quota.remaining}/${quota.total}`
        : `${acc.name} 未查询到额度`,
      icon: "none",
    });
  } catch (err) {
    console.log("查询账号额度失败", err);
    uni.showToast({
      title: err.message || "登录或查询失败",
      icon: "error",
    });
  } finally {
    uni.hideLoading();
  }
}

// 点击标题：遍历账号池，逐个登录并查询剩余额度（每查完一个立即刷新表格）
async function onPoolTitleClick() {
  let failCount = 0;
  for (const name of LESO_ACCOUNT_POOL) {
    uni.showLoading({ title: `查询 ${name}...` });
    try {
      await lesoSelectPoolAccount(name);
    } catch (err) {
      failCount++;
      console.log("查询账号额度失败", name, err);
    }
    refreshLesoAccounts();
  }
  uni.hideLoading();
  uni.showToast({
    title: failCount ? `查询完成，${failCount} 个失败` : "全部账号查询完成",
    icon: "none",
  });
}

onShow(() => {
  refreshLesoAccounts();
});

// 查战绩（峡谷查个分）账号池：当前登录账号与每日查询额度
const czjAccountRows = ref([]);
// 已查询到的账号额度，切换账号时不清空
const czjAccountCache = ref({});

const czjAccountInput = ref("");
const czjPasswordInput = ref("");

function saveCzjAccount() {
  const account = czjAccountInput.value.trim();
  const password = czjPasswordInput.value;
  if (!account) {
    uni.showToast({ title: "请输入账号", icon: "none" });
    return;
  }
  if (!password.trim()) {
    uni.showToast({ title: "请输入密码", icon: "none" });
    return;
  }
  addCzjAccount(account, password);
  delete czjAccountCache.value[account];
  czjAccountInput.value = "";
  czjPasswordInput.value = "";
  buildCzjRows(getCzjCurrentAccount(), false);
  getStorageStr();
  uni.showToast({ title: "保存成功", icon: "success" });
}

function deleteCzjAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除账号 ${acc.name} 吗？`,
    success: ({ confirm }) => {
      if (!confirm) return;
      removeCzjAccount(acc.name);
      delete czjAccountCache.value[acc.name];
      buildCzjRows(getCzjCurrentAccount(), false);
      getStorageStr();
      uni.showToast({ title: "删除成功", icon: "success" });
    },
  });
}

function buildCzjRows(currentName, currentOk = true) {
  czjAccountRows.value = getCzjAccountPool().map(name => {
    const cache = czjAccountCache.value[name];
    if (isCzjAccountBanned(name)) {
      return {
        name,
        current: name === currentName,
        status: "已封禁",
        quotaText: cache?.quotaText || "--",
      };
    }
    if (name === currentName) {
      return {
        name,
        current: true,
        status: !currentOk ? "未登录" : cache?.exhausted ? "已用完" : "已登录",
        quotaText: cache?.quotaText || "--",
      };
    }
    return {
      name,
      current: false,
      status: cache ? (cache.exhausted ? "已用完" : "待切换") : "未查询",
      quotaText: cache?.quotaText || "--",
    };
  });
}

function showCzjAccountError(name, error) {
  const message = error?.message || "登录或查询失败，请稍后重试";
  uni.showModal({
    title: error?.banned ? "账号已封禁" : "账号查询失败",
    content: error?.banned ? message : `${name}：${message}`,
    showCancel: false,
  });
}

async function refreshCzjAccount(forceLogin = false, onError = null) {
  const currentName = getCzjCurrentAccount();
  if (!currentName) {
    buildCzjRows("", false);
    return false;
  }
  try {
    const res = await (forceLogin ? czjLoginAndMe() : czjMe());
    const user = res?.user ?? {};
    const permission = user.queryPermission ?? user.checkin?.permission;
    const limit = permission?.limit;
    const remaining = permission?.remaining;
    czjAccountCache.value = {
      ...czjAccountCache.value,
      [currentName]: {
        quotaText: limit !== undefined ? `${remaining ?? "--"}/${limit}` : "--",
        exhausted: Number(remaining) === 0,
      },
    };
    buildCzjRows(currentName);
    return true;
  } catch (error) {
    if (onError) onError(error);
    else showCzjAccountError(currentName, error);
    buildCzjRows(currentName, false);
    return false;
  }
}

// 点击账号行：切换为当前账号并重新登录查询
async function onCzjAccountClick(acc) {
  if (!setCzjCurrentAccount(acc.name)) return;
  uni.showLoading({ title: `登录 ${acc.name}...` });
  try {
    const refreshed = await refreshCzjAccount(true);
    if (refreshed) {
      uni.showToast({ title: `${acc.name} 已切换`, icon: "none" });
    }
  } finally {
    uni.hideLoading();
  }
}

// 点击标题：遍历账号池逐个查询额度，最后切回原账号
async function onCzjPoolTitleClick() {
  const accountPool = getCzjAccountPool();
  if (!accountPool.length) {
    buildCzjRows("", false);
    uni.showToast({ title: "请先添加查战绩账号", icon: "none" });
    return;
  }
  const original = getCzjCurrentAccount();
  let failCount = 0;
  const failures = [];
  for (const name of accountPool) {
    uni.showLoading({ title: `查询 ${name}...` });
    if (!setCzjCurrentAccount(name)) continue;
    const collectedError = error => failures.push({ name, error });
    if (!(await refreshCzjAccount(true, collectedError))) {
      failCount++;
      console.log("查询账号额度失败", name);
    }
  }
  setCzjCurrentAccount(original);
  const collectedError = error => failures.push({ name: original, error });
  if (!(await refreshCzjAccount(true, collectedError))) failCount++;
  uni.hideLoading();
  if (failures.length) {
    const uniqueFailures = [
      ...new Map(failures.map(item => [item.name, item])).values(),
    ];
    const allBanned = uniqueFailures.every(item => item.error?.banned);
    uni.showModal({
      title: allBanned ? "账号已封禁" : "账号查询失败",
      content: uniqueFailures
        .map(
          item =>
            `${item.name}：${item.error?.message || "登录或查询失败，请稍后重试"}`
        )
        .join("\n"),
      showCancel: false,
    });
    return;
  }
  uni.showToast({
    title: failCount ? `查询完成，${failCount} 个失败` : "全部账号查询完成",
    icon: "none",
  });
}

// 默认页面
const pickerRef = ref();
function openRolePick3() {
  pickerRef.value.open();
}
function modeconfirm(e) {
  console.log("默认页面", e);
  uni.setStorageSync("defaultPage", e?.indexs?.[0]);
  defaultPage.value = e?.value?.[0]?.name;
  // mode.value = e.value?.[0]?.value;
  // modeName.value = e.value?.[0]?.label;
  getStorageStr();
}

const defaultPage = ref("查询用户");
function initDefaultPage() {
  const idx = uni.getStorageSync("defaultPage");
  const name = tabList?.[idx]?.name ?? "查询用户";
  defaultPage.value = name;
}

// 接口地址
const pickerRef4 = ref();
function openRolePick4() {
  pickerRef4.value.open();
}
function modeconfirm4(e) {
  // console.log("接口地址", e);
  uni.setStorageSync("baseUrl", String(e?.indexs?.[0]));
  baseUrl.value = e?.value?.[0]?.name;
  EventBus.emit("updateBaseUrl");
  getStorageStr();
}

const baseUrl = ref("地址1");
function initBaseUrl() {
  const idx = uni.getStorageSync("baseUrl");
  const urlName = baseUrlList?.[idx]?.name ?? "地址1";
  baseUrl.value = urlName;
}

// #ifdef H5
// 吾玩战绩网页账号池
const wuwanWebAccountInput = ref("");
const wuwanWebPasswordInput = ref("");
const wuwanWebTesting = ref(false);
const wuwanWebAccountRows = ref([]);
function buildWuwanWebRows() {
  const current = getWuwanWebCurrentAccount();
  wuwanWebAccountRows.value = getWuwanWebAccountPool().map(name => ({
    name,
    current: name === current,
    status: name === current ? "当前" : "待切换",
  }));
}
function saveWuwanWebAccount() {
  try {
    addWuwanWebAccount(wuwanWebAccountInput.value, wuwanWebPasswordInput.value);
    wuwanWebAccountInput.value = "";
    wuwanWebPasswordInput.value = "";
    buildWuwanWebRows();
    uni.showToast({ title: "已保存", icon: "success" });
  } catch (error) {
    uni.showToast({ title: error?.message || "保存失败", icon: "none" });
  }
}
function deleteWuwanWebAccount(acc) {
  uni.showModal({
    title: "删除账号",
    content: `确定删除 ${acc.name}？`,
    success: res => {
      if (!res.confirm) return;
      removeWuwanWebAccount(acc.name);
      buildWuwanWebRows();
    },
  });
}
function onWuwanWebAccountClick(acc) {
  if (acc.current) return;
  setWuwanWebCurrentAccount(acc.name);
  buildWuwanWebRows();
  uni.showToast({ title: `已切换到 ${acc.name}`, icon: "success" });
}
async function testWuwanWebLogin() {
  wuwanWebTesting.value = true;
  try {
    const result = await wuwanWebLogin({ account: getWuwanWebCurrentAccount() });
    if (result?.needCaptcha) {
      const level = result.riskLevel ? `（风险等级：${result.riskLevel}）` : "";
      uni.showModal({
        title: "被风控拦截",
        content:
          `服务端判定当前网络环境风险较高${level}，把无感验证升级成了滑块验证。` +
          "常见于开启代理/VPN、机房或共享出口 IP 的情况。请关闭代理、用本地宽带直连后重试；" +
          "若宽带 IP 已被临时风控，可重启光猫换 IP，或改用手机热点。",
        showCancel: false,
      });
    } else {
      uni.showToast({ title: "登录成功", icon: "success" });
    }
  } catch (error) {
    const message = error?.message || "登录失败";
    // 网络/网关类错误信息较长，Toast 会截断，改用弹窗完整展示
    if (message.length > 18) uni.showModal({ title: "登录失败", content: message, showCancel: false });
    else uni.showToast({ title: message, icon: "none" });
  } finally {
    wuwanWebTesting.value = false;
  }
}
// #endif

// 吾玩战绩（地址6）：微信小程序端授权，自动 wx.login 失败时可手动粘贴 token
const wuwanTokenInput = ref("");
const wuwanLogging = ref(false);
function initWuwanToken() {
  wuwanTokenInput.value = getWuwanToken();
}
function saveWuwanToken() {
  setWuwanToken(wuwanTokenInput.value);
  uni.showToast({ title: "令牌已保存", icon: "success" });
}
async function doWuwanLogin() {
  wuwanLogging.value = true;
  try {
    await wuwanLogin();
    wuwanTokenInput.value = getWuwanToken();
    uni.showToast({ title: "授权成功", icon: "success" });
  } catch (error) {
    console.log("吾玩战绩登录失败", error);
    if (error?.code === "WUWAN_CHANNEL_DENIED") {
      uni.showModal({
        title: "自动登录不可用",
        content:
          "吾玩战绩服务端只接受官方小程序的 appid，本项目的小程序未加白名单。可在上方手动粘贴从官方小程序获取的 token，或联系吾玩战绩服务端将本小程序 appid 加入白名单。",
        showCancel: false,
        confirmText: "知道了",
      });
    } else {
      uni.showToast({
        title: error?.message || "授权失败，请手动填写令牌",
        icon: "none",
      });
    }
  } finally {
    wuwanLogging.value = false;
  }
}
function clearWuwanToken() {
  clearWuwanSession();
  wuwanTokenInput.value = "";
  uni.showToast({ title: "已清除", icon: "success" });
}

// vConsole 调试开关（通过 CDN 动态加载）
const VCONSOLE_CDN = "https://unpkg.com/vconsole@3.15.1/dist/vconsole.min.js";
const vconsoleEnabled = ref(false);
let vconsoleInstance = null;

function loadVconsoleScript() {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.VConsole) return resolve();
    const script = document.createElement("script");
    script.src = VCONSOLE_CDN;
    script.onload = resolve;
    script.onerror = () => reject(new Error("vConsole脚本加载失败"));
    document.head.appendChild(script);
  });
}

async function setVconsole(enabled) {
  if (enabled) {
    try {
      await loadVconsoleScript();
      if (!vconsoleInstance) {
        vconsoleInstance = new window.VConsole();
      } else {
        vconsoleInstance.show();
      }
    } catch (error) {
      console.log("加载vConsole失败", error);
      uni.showToast({
        title: "加载vConsole失败",
        icon: "error",
      });
    }
  } else if (vconsoleInstance) {
    vconsoleInstance.destroy();
    vconsoleInstance = null;
  }
}

function onVconsoleChange(val) {
  uni.setStorageSync("vconsole", val ? "1" : "0");
  setVconsole(val);
}

function initVconsole() {
  vconsoleEnabled.value = uni.getStorageSync("vconsole") === "1";
  if (vconsoleEnabled.value) setVconsole(true);
}

// 批量查询的召唤师表格：昵称 / 显示 / 删除
const tableUsers = ref([]);
// 表格默认收起，点击标题展开
const tableVisible = ref(false);

function readJsonStorage(key, fallback = []) {
  try {
    const raw = uni.getStorageSync(key);
    if (raw && Array.isArray(JSON.parse(raw))) {
      return JSON.parse(raw);
    }
  } catch (error) {
    console.log(key + " 解析报错", error);
  }
  return fallback;
}

function initUserOptions() {
  // 合并下拉等处还在用的全量账号池
  const userListArr = readJsonStorage("userList");
  allUserOptions.value = [...defaultUser, ...userListArr];
}

function initUserTable() {
  const pool = readJsonStorage("userList");
  // 可见名单独立于勾选名单；没配置过时默认全部显示
  const rawVisible = uni.getStorageSync("batchVisibleUserList");
  const visibleList = rawVisible ? readJsonStorage("batchVisibleUserList") : null;
  tableUsers.value = [...defaultUser, ...pool].map(u => ({
    ...u,
    visible: visibleList ? visibleList.includes(u.value) : true,
  }));
}

// 显示开关：只控制批量查询下拉的 options，不影响勾选状态
function onVisibleChange(row) {
  let visibleList = readJsonStorage("batchVisibleUserList", null);
  if (!Array.isArray(visibleList)) {
    // 首次切换：以“全部可见”为基数做增减
    visibleList = readJsonStorage("userList").map(v => v.value);
  }
  visibleList = row.visible
    ? [...new Set([...visibleList, row.value])]
    : visibleList.filter(v => v !== row.value);
  uni.setStorageSync("batchVisibleUserList", JSON.stringify(visibleList));
  EventBus.emit("updateOption");
  getStorageStr();
}

// 删除：从账号池、勾选名单、显示名单里一并移除
function deleteUser(index) {
  const row = tableUsers.value[index];
  if (!row) return;
  const pool = readJsonStorage("userList").filter(v => v.value !== row.value);
  uni.setStorageSync("userList", JSON.stringify(pool));
  const selected = readJsonStorage("selectedUserList").filter(
    v => v !== row.value
  );
  uni.setStorageSync("selectedUserList", JSON.stringify(selected));
  const visibleList = readJsonStorage("batchVisibleUserList", null);
  if (Array.isArray(visibleList)) {
    uni.setStorageSync(
      "batchVisibleUserList",
      JSON.stringify(visibleList.filter(v => v !== row.value))
    );
  }
  uni.showToast({ title: "已删除", icon: "success" });
  EventBus.emit("updateOption");
  initUserTable();
  getStorageStr();
}

onMounted(() => {
  getStorageStr();
});

// 本地缓存的导入和导出
const storageStr = ref("");
function getStorageStr() {
  const storageObj = {
    baseUrl: uni.getStorageSync("baseUrl"),
    selectedUserList: uni.getStorageSync("selectedUserList"),
    defaultPage: uni.getStorageSync("defaultPage"),
    userList: uni.getStorageSync("userList"),
    batchVisibleUserList: uni.getStorageSync("batchVisibleUserList"),
    mergeList: uni.getStorageSync("mergeList"),
    czjAccountPool: uni.getStorageSync("czjAccountPool"),
  };
  storageStr.value = JSON.stringify(storageObj);
}

function importStorage() {
  try {
    const storageObj = JSON.parse(storageStr.value);
    Object.keys(storageObj).forEach(key => {
      uni.setStorageSync(key, storageObj[key]);
    });
    EventBus.emit("updateOption");
    init();
    uni.showToast({
      title: "导入成功",
      icon: "success",
    });
  } catch (error) {
    console.log("Error: ", error);

    uni.showToast({
      title: "导入失败",
      icon: "error",
    });
  }
}
function exportStorage() {
  uni.setClipboardData({
    data: storageStr.value,
    success: () => {
      uni.showToast({
        title: "复制成功",
        icon: "success",
      });
    },
    fail: err => {
      console.error("复制失败:", err);
      uni.showToast({
        title: "复制失败",
        icon: "error",
      });
    },
  });
}

const mergeList = ref([
  { source: "", sourceName: "", target: "", targetName: "" },
]);

function addLine() {
  mergeList.value.push({
    source: "",
    sourceName: "",
    target: "",
    targetName: "",
  });
}

function deleteLine(index) {
  mergeList.value.splice(index, 1);
}

function saveLine() {
  uni.setStorageSync("mergeList", JSON.stringify(mergeList.value));
  getStorageStr();
}

function initMergeList() {
  const mergeListStr = uni.getStorageSync("mergeList");
  try {
    if (mergeListStr && Array.isArray(JSON.parse(mergeListStr))) {
      const mergeListArr = JSON.parse(mergeListStr);
      mergeList.value = mergeListArr.map(v => {
        let sourceName = v.sourceName;
        if (!sourceName) {
          sourceName = allUserOptions.value.find(
            x => x.value === v.source
          )?.label;
        }

        let targetName = v.targetName;
        if (!targetName) {
          targetName = allUserOptions.value.find(
            x => x.value === v.target
          )?.label;
        }

        return { ...v, sourceName, targetName };
      });
    }
  } catch (error) {
    console.log("合并数据有问题", error);
  }
}

const pickerMergeRef = ref();
const mergeInput = ref({});
function openMergePick(type, index) {
  mergeInput.value = {
    type,
    index,
    name: `${type}Name`,
  };
  pickerMergeRef.value.open();
}

function mergeConfirm(e) {
  console.log("选择合并", e);
  const index = mergeInput.value.index;
  const type = mergeInput.value.type;
  const name = mergeInput.value.name;
  const confirmDate = e.value?.[0];
  mergeList.value[index][type] = confirmDate?.value;
  mergeList.value[index][name] = confirmDate?.label;
}

const activeTab = ref(1);
function changtab(item) {
  console.log("item", item);
  activeTab.value = item.index;
  // 切到接口账号 tab 时刷新剩余次数
  if (item.index === 0) {
    lesoMySubscription()
      .then(sub => {
        const quota = sub?.[0]?.freeQuota;
        quotaRemaining.value = quota
          ? `${quota.remainingQuantity}/${quota.totalQuantity}`
          : "--";
      })
      .catch(() => {
        quotaRemaining.value = "--";
      });
  }
}
const tabAccountList = [
  {
    name: "接口账号",
    value: "api",
  },
  {
    name: "同步账号",
    value: "synchronous",
  },
  {
    name: "每日签到",
    value: "checkin",
  },
];

// 每日签到（峡谷查个分）
const checkinCode = ref("");
const checkinLoading = ref(false);

async function checkinIN() {
  const code = checkinCode.value.trim();
  if (!code) {
    uni.showToast({ title: "请输入签到口令", icon: "none" });
    return;
  }
  const accountPool = getCzjAccountPool();
  if (!accountPool.length) {
    uni.showToast({ title: "请先添加查战绩账号", icon: "none" });
    return;
  }

  const originalAccount = getCzjCurrentAccount();
  const results = [];
  let hasFailure = false;

  checkinLoading.value = true;
  uni.showLoading({ title: `签到 1/${accountPool.length}...` });
  try {
    for (let index = 0; index < accountPool.length; index += 1) {
      const account = accountPool[index];
      uni.showLoading({
        title: `签到 ${index + 1}/${accountPool.length}...`,
      });
      if (!setCzjCurrentAccount(account)) {
        hasFailure = true;
        results.push(`${account}：失败，账号不存在`);
        continue;
      }
      try {
        const res = await czjCheckin(code);
        const alreadyCheckedIn = res?.data?.alreadyCheckedIn;
        results.push(
          `${account}：${alreadyCheckedIn ? "今日已签到" : "签到成功"}`
        );
      } catch (error) {
        hasFailure = true;
        results.push(
          `${account}：失败，${error?.message || "签到失败，请稍后重试"}`
        );
      }
    }
  } finally {
    if (originalAccount) setCzjCurrentAccount(originalAccount);
    checkinLoading.value = false;
    uni.hideLoading();
  }

  if (!hasFailure) checkinCode.value = "";
  await refreshCzjAccount(false, () => {});
  uni.showModal({
    title: hasFailure ? "签到完成（部分失败）" : "全部签到完成",
    content: results.join("\n"),
    showCancel: false,
  });
}

// 同步账号
const captchaBase64 = ref("");

function getBspappErrorMessage(res, fallback = "操作失败，请稍后重试") {
  const data = res?.data ?? res ?? {};
  return (
    data.message ||
    data.msg ||
    data.error?.message ||
    data.result?.message ||
    fallback
  );
}

function showBspappError(res, fallback) {
  uni.showModal({
    title: "操作失败",
    content: String(getBspappErrorMessage(res, fallback)),
    showCancel: false,
  });
}

// 获取验证码
function queryCaptcha(action) {
  loading.value = true;
  getBspapp({
    action,
    params: {
      deviceId: deviceId.value,
      scene: "register",
    },
  })
    .then(res => {
      console.log("验证码2", res);
      if (res.data?.captchaBase64) {
        captchaBase64.value = res.data.captchaBase64;
      } else {
        showBspappError(res, "获取验证码失败");
      }
    })
    .catch(error => {
      showBspappError(error, "获取验证码失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
onMounted(() => {
  getDeviceId();
});

const deviceId = ref();
function getDeviceId() {
  let deviceIdStr = uni.getStorageSync("deviceId");
  if (!deviceIdStr) {
    deviceIdStr = getGuid();
    uni.setStorageSync("deviceId", deviceIdStr);
  }
  deviceId.value = deviceIdStr;
}

// 同步账号登录
const syncUsername = ref("");
const syncUsernameLogged = ref("");
const captcha = ref("");
const loading = ref(false);

function initSyncAccount() {
  syncUsernameLogged.value = uni.getStorageSync("syncUserName");
}
// 注册
function syncRegister() {
  loading.value = true;
  getBspapp({
    action: "register",
    params: {
      captcha: captcha.value,
      deviceId: deviceId.value,
      id: deviceId.value,
      username: syncUsername.value,
      password: "123456",
      scene: "register",
    },
  })
    .then(res => {
      console.log("注册后", res);
      if (res.data?.result?.code === 0) {
        uni.showToast({
          title: "注册成功",
          icon: "success",
        });
        syncUsernameLogged.value = res.data?.result?.username;
        uni.setStorageSync("syncToken", res.data?.result?.token);
        uni.setStorageSync("syncUserName", res.data?.result?.username);
        getStorageStr();
      } else {
        showBspappError(res, "注册失败");
      }
    })
    .catch(error => {
      showBspappError(error, "注册失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
// 登录
function syncLoginIN() {
  loading.value = true;
  getBspapp({
    action: "login",
    params: {
      username: syncUsername.value,
      password: "123456",
    },
  })
    .then(res => {
      console.log("登陆后", res);
      const data = res.data;
      if (data?.code === 0) {
        uni.showToast({
          title: "登陆成功",
          icon: "success",
        });
        syncUsernameLogged.value = data?.userInfo?.username;
        uni.setStorageSync("syncToken", data?.token);
        uni.setStorageSync("syncUserName", data?.userInfo?.username);
      } else {
        showBspappError(res, "登录失败");
      }
    })
    .catch(error => {
      showBspappError(error, "登录失败");
    })
    .finally(() => {
      loading.value = false;
    });
}

// 退出登录
function logout() {
  loading.value = true;
  getBspapp({
    action: "logout",
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("退出登录", res);
      if (res.data?.code === 0) {
        uni.showToast({
          title: "退出登录成功！",
          icon: "success",
        });
        syncUsernameLogged.value = "";
        uni.removeStorageSync("syncToken");
        uni.removeStorageSync("syncUserName");
      } else {
        showBspappError(res, "退出登录失败");
      }
    })
    .catch(error => {
      showBspappError(error, "退出登录失败");
    })
    .finally(() => {
      loading.value = false;
    });
}

// 同步
function synchronous() {
  loading.value = true;
  getBspapp({
    action: "getUserInfo",
    params: {
      field: ["config_data"],
    },
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("同步后", res);
      if (res.data?.code === 0) {
        const config_data = res.data?.userInfo?.config_data;
        if (config_data) {
          try {
            const storageObj = JSON.parse(config_data);
            Object.keys(storageObj).forEach(key => {
              uni.setStorageSync(key, storageObj[key]);
            });
            getStorageStr();
            EventBus.emit("updateOption");
            init();
            buildCzjRows(getCzjCurrentAccount(), false);
            uni.showToast({
              title: "同步成功",
              icon: "success",
            });
          } catch (error) {
            console.log("Error: ", error);
            showBspappError(error, "同步失败");
          }
        } else {
          showBspappError(res, "没有可同步的云端数据");
        }
      } else {
        showBspappError(res, "同步失败");
      }
    })
    .catch(error => {
      showBspappError(error, "同步失败");
    })
    .finally(() => {
      loading.value = false;
    });
}

// 备份
function backups() {
  getStorageStr();
  loading.value = true;
  getBspapp({
    action: "updateUser",
    params: {
      config_data: storageStr.value,
    },
    uniIdToken: uni.getStorageSync("syncToken"),
  })
    .then(res => {
      console.log("备份", res);
      if (res.data?.code === 0) {
        uni.showToast({
          title: "备份到云端成功！",
          icon: "success",
        });
      } else {
        showBspappError(res, "备份失败");
      }
    })
    .catch(error => {
      showBspappError(error, "备份失败");
    })
    .finally(() => {
      loading.value = false;
    });
}
</script>
