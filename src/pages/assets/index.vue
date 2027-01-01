<template>
  <view class="assets-page">
    <view v-if="loading" class="assets-state">
      <uv-loading-icon color="#3b82f6" size="28"></uv-loading-icon>
      <text class="mt-2">正在加载资产...</text>
    </view>
    <view v-else-if="error" class="assets-state">
      <text>{{ error }}</text>
    </view>
    <view v-else-if="!items.length" class="assets-state">
      <text>暂无预览数据</text>
    </view>
    <view v-else class="assets-body">
      <view class="assets-search">
        <uv-input
          v-model="keyword"
          :placeholder="kind === 'chromas' ? '搜索炫彩名称' : '搜索皮肤名称'"
          border="surround"
          clearable
        ></uv-input>
      </view>
      <scroll-view scroll-y class="assets-scroll">
        <view v-if="filteredItems.length" class="assets-grid">
          <view
            v-for="(skin, index) in filteredItems"
            :key="skin.instance_id || skin.id || index"
            class="asset-card"
            @click="openDetail(skin)"
          >
            <view class="asset-media">
              <image
                v-if="getSkinImageUrl(skin)"
                class="asset-image"
                :src="getSkinImageUrl(skin)"
                mode="aspectFill"
                lazy-load
                @error="handleImageError(skin)"
              ></image>
              <view v-else class="asset-image-empty">暂无图片</view>
            </view>
            <view class="asset-caption">
              <text class="asset-name">
                {{ skin.skinName || skin.name || "未知皮肤" }}
              </text>
              <text v-if="getOwnedDate(skin)" class="asset-owned">
                {{ getOwnedDate(skin) }}
              </text>
            </view>
          </view>
        </view>
        <view v-else class="assets-empty">
          <text>未找到匹配的{{ kind === "chromas" ? "炫彩" : "皮肤" }}</text>
        </view>
      </scroll-view>
    </view>

    <view
      v-if="detailSkin"
      class="detail-mask"
      @click="closeDetail"
    >
      <view class="detail-panel" @click.stop>
        <view class="detail-close" @click="closeDetail">
          <uv-icon name="close" size="22" color="#475569"></uv-icon>
        </view>
        <image
          v-if="getSkinImageUrl(detailSkin)"
          class="detail-image"
          :src="getSkinImageUrl(detailSkin)"
          mode="aspectFit"
          @error="handleImageError(detailSkin)"
        ></image>
        <view v-else class="detail-image-empty">暂无图片</view>
        <view class="detail-info">
          <text class="detail-name">
            {{ detailSkin.skinName || detailSkin.name || "未知皮肤" }}
          </text>
          <text v-if="getOwnedDateTime(detailSkin)" class="detail-time">
            已拥有 {{ getOwnedDateTime(detailSkin) }}
          </text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import {
  searchPlayerAssets,
  getCachedPlayerAssets,
} from "@/axios/api";

const items = ref([]);
const loading = ref(false);
const error = ref("");
const failedImages = ref({});
// 皮肤/炫彩名称实时筛选关键词
const keyword = ref("");
const kind = ref("skins");

const filteredItems = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return items.value;
  return items.value.filter(skin =>
    String(skin?.skinName || skin?.name || "")
      .toLowerCase()
      .includes(kw)
  );
});

let openId = "";
let areaId = "";
let praise = "";

onLoad(query => {
  kind.value = query.kind === "chromas" ? "chromas" : "skins";
  openId = decodeQueryParam(query.openId);
  areaId = decodeQueryParam(query.areaId);
  praise = decodeQueryParam(query.praise);
  uni.setNavigationBarTitle({
    title: kind.value === "chromas" ? "炫彩预览" : "皮肤预览",
  });

  // 优先读内存缓存（峡谷tab查询时已缓存），有就直接用，不再调接口
  const cached = getCachedPlayerAssets(openId, areaId);
  if (cached) {
    const list =
      kind.value === "chromas" ? cached.chromaList : cached.skinList;
    if (Array.isArray(list) && list.length) {
      items.value = list;
      return;
    }
  }

  // 其次读 eventChannel 传递的缓存数据
  const eventChannel = getCurrentInstanceEventChannel();
  eventChannel?.on("cachedAssets", data => {
    if (Array.isArray(data) && data.length) {
      items.value = data;
    }
  });

  if (items.value.length) return;

  if (!openId) {
    error.value = "缺少玩家信息，无法加载资产";
    return;
  }
  loadAssets();
});

function getCurrentInstanceEventChannel() {
  const pages = getCurrentPages();
  return pages[pages.length - 1]?.eventChannel;
}

// H5 的 onLoad query 会自动解码，微信小程序不会；这里补一次解码抹平差异。
// openId 是 base64 形态（+/=），正常不含百分号，重复解码无副作用。
function decodeQueryParam(value) {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value;
  }
}

async function loadAssets() {
  loading.value = true;
  try {
    const assets = await searchPlayerAssets({ openId, areaId, praise });
    items.value = kind.value === "chromas" ? assets.chromaList : assets.skinList;
  } catch (e) {
    error.value = e?.message || "资产预览加载失败";
  } finally {
    loading.value = false;
  }
}

// 点击卡片的大图弹窗
const detailSkin = ref(null);
function openDetail(skin) {
  detailSkin.value = skin;
}
function closeDetail() {
  detailSkin.value = null;
}

function imageKeys(skin) {
  return [
    skin?.previewInstanceId,
    skin?.instance_id,
    skin?.id,
    skin?.skinId,
  ].filter(value => value !== undefined && value !== null && value !== "");
}

function getSkinImageKey(skin) {
  return imageKeys(skin).find(
    value => failedImages.value[String(value)] !== "png",
  );
}

function getSkinImageUrl(skin) {
  const key = getSkinImageKey(skin);
  if (key === undefined) return "";
  const extension = failedImages.value[String(key)] === "jpg" ? "png" : "jpg";
  return `https://game.gtimg.cn/images/lol/act/img/skinloading/${encodeURIComponent(
    String(key),
  )}.${extension}`;
}

function getOwnedDate(skin) {
  const createTime = String(skin?.createTime || "").match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})/,
  );
  if (createTime) {
    const [, year, month, day] = createTime;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  const timestamp = Number(skin?.create_time);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";

  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return "";

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function handleImageError(skin) {
  const currentKey = getSkinImageKey(skin);
  if (currentKey === undefined) return;
  const key = String(currentKey);
  failedImages.value = {
    ...failedImages.value,
    [key]: failedImages.value[key] === "jpg" ? "png" : "jpg",
  };
}

// 弹窗里展示到时分秒
function getOwnedDateTime(skin) {
  const createTime = String(skin?.createTime || "").match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}):(\d{1,2}))?/,
  );
  if (createTime) {
    const [, year, month, day, hour = "0", minute = "0", second = "0"] =
      createTime;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")} ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}:${second.padStart(2, "0")}`;
  }

  const timestamp = Number(skin?.create_time);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";

  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return "";

  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
</script>

<style scoped>
.assets-page {
  min-height: 100vh;
  background: #f8fafc;
}

.assets-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
  color: #64748b;
  font-size: 14px;
}

.assets-body {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.assets-search {
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 10px 14px;
  background: #f8fafc;
}

.assets-scroll {
  box-sizing: border-box;
  flex: 1;
  min-height: 0;
  height: calc(100vh - 60px);
  padding: 0 14px 14px;
}

.assets-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 60px 0;
  color: #94a3b8;
  font-size: 14px;
}

.assets-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.asset-card {
  position: relative;
  aspect-ratio: 116 / 165;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
}

.asset-media {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  background: #e2e8f0;
}

.asset-image,
.asset-image-empty {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.asset-image-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: 11px;
}

.asset-caption {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  box-sizing: border-box;
  padding: 18px 5px 5px;
  color: #fff;
  background: linear-gradient(
    180deg,
    rgba(15, 23, 42, 0) 0%,
    rgba(15, 23, 42, 0.78) 34%,
    rgba(15, 23, 42, 0.94) 100%
  );
  text-shadow: 0 1px 2px rgba(15, 23, 42, 0.7);
}

.detail-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 16px;
  background: rgba(15, 23, 42, 0.62);
}

.detail-panel {
  position: relative;
  box-sizing: border-box;
  width: calc(100% - 32px);
  max-width: 960px;
  padding: 16px;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.3);
}

.detail-close {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f1f5f9;
}

.detail-image {
  display: block;
  width: 100%;
  height: 60vh;
  border-radius: 6px;
  background: #e2e8f0;
}

.detail-image-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 60vh;
  border-radius: 6px;
  background: #e2e8f0;
  color: #94a3b8;
  font-size: 14px;
}

.detail-info {
  margin-top: 12px;
}

.detail-name {
  display: block;
  color: #0f172a;
  font-size: 17px;
  font-weight: 600;
}

.detail-time {
  display: block;
  margin-top: 4px;
  color: #64748b;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.asset-name {
  display: -webkit-box;
  font-size: 11px;
  line-height: 1.35;
  overflow-wrap: anywhere;
  word-break: break-word;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.asset-owned {
  display: block;
  margin-top: 2px;
  color: #f3c78f;
  font-size: 9px;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
