<template>
  <view class="min-h-screen bg-slate-50 pb-10">
    <view
      class="flex items-center justify-between px-3 py-2 bg-white border-b border-slate-100"
    >
      <view class="min-w-0 flex-1 mr-2">
        <view class="text-base font-medium text-gray-800">接口日志</view>
        <view class="mt-1 text-xs text-gray-400">
          共 {{ logs.length }} 条（最多保留 {{ maxLogs }} 条），密码等敏感字段已打码
        </view>
      </view>
      <view class="flex items-center flex-shrink-0">
        <view
          class="px-2 py-1 mr-2 text-xs rounded bg-slate-100 text-gray-600"
          @click="refresh"
          >刷新</view
        >
        <view
          class="px-2 py-1 text-xs text-red-500 rounded bg-red-50"
          @click="clearAll"
          >清空</view
        >
      </view>
    </view>

    <view
      v-if="!logs.length"
      class="p-8 text-sm text-center text-gray-400"
    >
      暂无请求记录。开启「vConsole调试」后，所有接口的地址、入参、返回值都会记录在这里。
    </view>

    <view
      v-for="item in logs"
      :key="item.id"
      class="p-3 mx-3 mt-3 bg-white rounded-lg shadow-sm"
      @click="toggle(item.id)"
    >
      <view class="flex items-center">
        <text
          class="px-1 text-xs text-white rounded"
          :class="methodClass(item.method)"
          >{{ item.method }}</text
        >
        <text class="ml-2 text-xs" :class="statusClass(item)">{{
          statusText(item)
        }}</text>
        <text class="ml-auto text-xs text-gray-400">{{
          timeText(item.time)
        }}</text>
      </view>

      <view class="mt-1 text-xs break-all text-gray-700">{{ item.url }}</view>

      <view
        v-if="item.params"
        class="mt-1 text-xs text-gray-500 break-all"
      >
        入参：{{ shortText(item.params) }}
      </view>

      <view v-if="expanded === item.id" class="mt-2">
        <view class="text-xs text-gray-500">入参（完整）</view>
        <text
          selectable
          class="block p-2 mt-1 text-xs break-all rounded bg-slate-100 text-gray-700"
          >{{ item.params || "—" }}</text
        >

        <view class="mt-2 text-xs text-gray-500">
          {{ item.error ? "失败原因" : "返回值" }}
        </view>
        <scroll-view scroll-y style="max-height: 260px" class="mt-1">
          <text
            selectable
            class="block p-2 text-xs break-all rounded bg-slate-100 text-gray-700"
            >{{ item.error || item.response || "—" }}</text
          >
        </scroll-view>

        <view
          class="inline-block px-2 py-1 mt-2 text-xs rounded bg-blue-50 text-blue-600"
          @click.stop="copyItem(item)"
          >复制这条</view
        >
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref } from "vue";
import { onShow, onUnload } from "@dcloudio/uni-app";
import {
  clearRequestLogs,
  getRequestLogs,
  MAX_REQUEST_LOGS,
} from "@/utils/debugConsole";

const maxLogs = MAX_REQUEST_LOGS;

const logs = ref([]);
const expanded = ref(0);

function refresh() {
  logs.value = getRequestLogs();
}

onShow(refresh);

// 页面停留时，新的请求/响应实时刷新
function onLogUpdate() {
  refresh();
}
uni.$on("debug:request", onLogUpdate);
uni.$on("debug:response", onLogUpdate);
onUnload(() => {
  uni.$off("debug:request", onLogUpdate);
  uni.$off("debug:response", onLogUpdate);
});

function toggle(id) {
  expanded.value = expanded.value === id ? 0 : id;
}

function clearAll() {
  clearRequestLogs();
  refresh();
  uni.showToast({ title: "已清空", icon: "none" });
}

function copyItem(item) {
  if (!item) return;
  const text = [
    `${item.method} ${item.url}`,
    `状态：${statusText(item)}`,
    `入参：${item.params || "—"}`,
    `${item.error ? "失败原因" : "返回值"}：${item.error || item.response || "—"}`,
  ].join("\n");
  uni.setClipboardData({
    data: text,
    success: () => uni.showToast({ title: "已复制", icon: "none" }),
  });
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function timeText(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function statusText(item) {
  if (!item.status) return "等待返回";
  if (item.status === "FAIL") return `失败 ${item.duration}ms`;
  return `${item.status} · ${item.duration}ms`;
}

function statusClass(item) {
  if (item.status === "FAIL") return "text-red-500";
  const code = Number(item.status);
  if (code >= 200 && code < 300) return "text-emerald-600";
  if (code >= 400) return "text-red-500";
  return "text-amber-600";
}

function methodClass(method) {
  if (method === "POST") return "bg-emerald-500";
  if (method === "GET") return "bg-blue-500";
  if (method === "PUT" || method === "PATCH") return "bg-amber-500";
  if (method === "DELETE") return "bg-red-500";
  return "bg-slate-500";
}

function shortText(text) {
  const value = String(text || "");
  return value.length > 120 ? `${value.slice(0, 120)}…` : value;
}
</script>

<style scoped>
.min-h-screen {
  min-height: 100vh;
}
</style>
