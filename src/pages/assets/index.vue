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
    <scroll-view v-else scroll-y class="assets-scroll">
      <view class="assets-grid">
        <view
          v-for="(skin, index) in items"
          :key="skin.instance_id || skin.id || index"
          class="asset-card"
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
              已拥有 {{ getOwnedDate(skin) }}
            </text>
          </view>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import { searchPlayerAssets } from "@/axios/api";

const items = ref([]);
const loading = ref(false);
const error = ref("");
const failedImages = ref({});

let openId = "";
let areaId = "";
let kind = "skins";

onLoad(query => {
  kind = query.kind === "chromas" ? "chromas" : "skins";
  openId = query.openId || "";
  areaId = query.areaId || "";
  uni.setNavigationBarTitle({
    title: kind === "chromas" ? "炫彩预览" : "皮肤预览",
  });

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

async function loadAssets() {
  loading.value = true;
  try {
    const assets = await searchPlayerAssets({ openId, areaId });
    items.value = kind === "chromas" ? assets.chromaList : assets.skinList;
  } catch (e) {
    error.value = e?.message || "资产预览加载失败";
  } finally {
    loading.value = false;
  }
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
    value => failedImages.value[String(value)] !== "png"
  );
}

function getSkinImageUrl(skin) {
  const key = getSkinImageKey(skin);
  if (key === undefined) return "";
  const extension = failedImages.value[String(key)] === "jpg" ? "png" : "jpg";
  return `https://game.gtimg.cn/images/lol/act/img/skinloading/${encodeURIComponent(
    String(key)
  )}.${extension}`;
}

function getOwnedDate(skin) {
  const createTime = String(skin?.createTime || "").match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})/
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

.assets-scroll {
  box-sizing: border-box;
  height: 100vh;
  padding: 14px;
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
