<template>
  <view>
    <view v-if="hasAssets" class="player-assets flex flex-wrap items-center gap-2">
      <view class="asset-badge">
        <text class="asset-label">英雄:</text>
        <text class="asset-value">{{ assets.heroes }}</text>
      </view>
      <view
        class="asset-badge"
        :class="{ 'asset-badge-clickable': hasPreviewAccess }"
        @click.stop="openPreview('skins')"
      >
        <text class="asset-label">皮肤:</text>
        <text class="asset-value">{{ assets.skins }}</text>
      </view>
      <view
        class="asset-badge"
        :class="{ 'asset-badge-clickable': hasPreviewAccess }"
        @click.stop="openPreview('chromas')"
      >
        <text class="asset-label">炫彩:</text>
        <text class="asset-value">{{ assets.chromas }}</text>
      </view>
    </view>

    <view v-if="previewVisible" class="asset-preview-mask" @click.stop="closePreview">
      <view class="asset-preview-panel" @click.stop>
        <view class="asset-preview-header">
          <view>
            <text class="asset-preview-title">{{ previewTitle }}</text>
            <text class="asset-preview-count">
              {{ previewItems.length || previewCount }} 个
            </text>
          </view>
          <view class="asset-preview-close" @click.stop="closePreview">
            <uv-icon name="close" size="22" color="#475569"></uv-icon>
          </view>
        </view>

        <scroll-view scroll-y class="asset-preview-scroll">
          <view v-if="previewLoading" class="asset-preview-state">
            <uv-loading-icon color="#3b82f6" size="28"></uv-loading-icon>
            <text class="mt-2">正在加载资产...</text>
          </view>
          <view v-else-if="previewError" class="asset-preview-state">
            <text>{{ previewError }}</text>
          </view>
          <view v-else-if="!previewItems.length" class="asset-preview-state">
            <text>暂无预览数据</text>
          </view>
          <view v-else class="asset-preview-grid">
            <view
              v-for="(skin, index) in previewItems"
              :key="skin.instance_id || skin.id || index"
              class="asset-preview-card"
            >
              <view class="asset-preview-media">
                <image
                  v-if="getSkinImageUrl(skin)"
                  class="asset-preview-image"
                  :src="getSkinImageUrl(skin)"
                  mode="aspectFill"
                  lazy-load
                  @error="handleImageError(skin)"
                ></image>
                <view v-else class="asset-preview-image-empty">
                  暂无图片
                </view>
              </view>
              <view class="asset-preview-caption">
                <text class="asset-preview-name">
                  {{ skin.skinName || skin.name || "未知皮肤" }}
                </text>
                <text
                  v-if="getOwnedDate(skin)"
                  class="asset-preview-owned"
                >
                  已拥有 {{ getOwnedDate(skin) }}
                </text>
              </view>
            </view>
          </view>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { computed, ref } from "vue";
import { searchPlayerAssets } from "@/axios/api";

const props = defineProps({
  assets: {
    type: Object,
    default: () => ({}),
  },
  openId: {
    type: [String, Number],
    default: "",
  },
  areaId: {
    type: [String, Number],
    default: "",
  },
});

const previewVisible = ref(false);
const previewKind = ref("skins");
const previewLoading = ref(false);
const previewItems = ref([]);
const previewError = ref("");
const failedImages = ref({});

const hasAssets = computed(() =>
  ["heroes", "skins", "chromas"].some(
    key =>
      props.assets?.[key] !== undefined &&
      props.assets?.[key] !== null &&
      props.assets?.[key] !== ""
  )
);

const hasPreviewAccess = computed(
  () => props.assets?.source === "lzyumi" && !!props.openId
);

const previewTitle = computed(() =>
  previewKind.value === "chromas" ? "炫彩预览" : "皮肤预览"
);

const previewCount = computed(() =>
  Number(
    previewKind.value === "chromas"
      ? props.assets?.chromas
      : props.assets?.skins
  ) || 0
);

function getCachedItems(kind) {
  return kind === "chromas"
    ? props.assets?.chromaList
    : props.assets?.skinList;
}

async function openPreview(kind) {
  if (!hasPreviewAccess.value) return;
  previewKind.value = kind;
  previewVisible.value = true;
  previewError.value = "";

  const cachedItems = getCachedItems(kind);
  if (Array.isArray(cachedItems) && cachedItems.length) {
    previewItems.value = cachedItems;
    return;
  }

  previewLoading.value = true;
  try {
    const assets = await searchPlayerAssets({
      openId: props.openId,
      areaId: props.areaId,
    });
    previewItems.value =
      kind === "chromas" ? assets.chromaList : assets.skinList;
  } catch (error) {
    previewItems.value = [];
    previewError.value = error?.message || "资产预览加载失败";
  } finally {
    previewLoading.value = false;
  }
}

function closePreview() {
  previewVisible.value = false;
  previewError.value = "";
}

function imageKeys(skin) {
  return [
    skin?.previewInstanceId,
    skin?.instance_id,
    skin?.id,
    skin?.skinId,
  ].filter(
    value => value !== undefined && value !== null && value !== ""
  );
}

function getSkinImageKey(skin) {
  return imageKeys(skin).find(
    value => failedImages.value[String(value)] !== "png"
  );
}

function getSkinImageUrl(skin) {
  const key = getSkinImageKey(skin);
  if (key === undefined) return "";
  const extension =
    failedImages.value[String(key)] === "jpg" ? "png" : "jpg";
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
.player-assets {
  line-height: 1.4;
}

.asset-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  color: #475569;
  background: #f1f5f9;
  font-size: 12px;
}

.asset-badge-clickable {
  cursor: pointer;
  color: #1d4ed8;
  background: #dbeafe;
}

.asset-badge-clickable:active {
  opacity: 0.72;
}

.asset-label {
  margin-right: 3px;
}

.asset-value {
  font-weight: 600;
}

.asset-preview-mask {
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

.asset-preview-panel {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: calc(100% - 32px);
  max-width: 960px;
  max-height: 86vh;
  overflow: hidden;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.3);
}

.asset-preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid #e2e8f0;
}

.asset-preview-title {
  color: #0f172a;
  font-size: 17px;
  font-weight: 600;
}

.asset-preview-count {
  margin-left: 8px;
  color: #64748b;
  font-size: 12px;
}

.asset-preview-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f1f5f9;
  cursor: pointer;
}

.asset-preview-scroll {
  box-sizing: border-box;
  width: 100%;
  height: 68vh;
  min-height: 240px;
  padding: 14px;
}

.asset-preview-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  color: #64748b;
  font-size: 14px;
}

.asset-preview-grid {
  display: grid;
  box-sizing: border-box;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.asset-preview-card {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  aspect-ratio: 116 / 165;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #f8fafc;
}

.asset-preview-media {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  background: #e2e8f0;
}

.asset-preview-image,
.asset-preview-image-empty {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.asset-preview-image-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: 12px;
}

.asset-preview-caption {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  box-sizing: border-box;
  padding: 18px 6px 5px;
  color: #fff;
  background: linear-gradient(
    180deg,
    rgba(15, 23, 42, 0) 0%,
    rgba(15, 23, 42, 0.78) 34%,
    rgba(15, 23, 42, 0.94) 100%
  );
  text-shadow: 0 1px 2px rgba(15, 23, 42, 0.7);
}

.asset-preview-name {
  display: -webkit-box;
  font-size: 11px;
  line-height: 1.35;
  overflow-wrap: anywhere;
  word-break: break-word;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.asset-preview-owned {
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

@media (min-width: 768px) {
  .asset-preview-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
  }

  .asset-preview-caption {
    padding: 18px 8px 7px;
  }

  .asset-preview-name {
    font-size: 12px;
  }

  .asset-preview-owned {
    font-size: 10px;
  }
}
</style>
