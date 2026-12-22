<template>
  <view>
    <view v-if="hasAssets" class="player-assets flex flex-wrap items-center gap-2">
      <view v-if="showHeroAssets" class="asset-badge">
        <text class="asset-label">英雄:</text>
        <text class="asset-value">{{ assets.heroes }}</text>
      </view>
      <view
        v-if="showHeroAssets"
        class="asset-badge"
        :class="{ 'asset-badge-clickable': hasPreviewAccess }"
        @click.stop="openPreview('skins')"
      >
        <text class="asset-label">皮肤:</text>
        <text class="asset-value">{{ assets.skins }}</text>
      </view>
      <view
        v-if="showHeroAssets"
        class="asset-badge"
        :class="{ 'asset-badge-clickable': hasPreviewAccess }"
        @click.stop="openPreview('chromas')"
      >
        <text class="asset-label">炫彩:</text>
        <text class="asset-value">{{ assets.chromas }}</text>
      </view>
      <view v-if="assets.wards != null" class="asset-badge">
        <text class="asset-label">守卫:</text>
        <text class="asset-value">{{ assets.wards }}</text>
      </view>
      <view v-if="assets.icons != null" class="asset-badge">
        <text class="asset-label">图标:</text>
        <text class="asset-value">{{ assets.icons }}</text>
      </view>
      <view v-if="assets.emotes != null" class="asset-badge">
        <text class="asset-label">表情:</text>
        <text class="asset-value">{{ assets.emotes }}</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { computed } from "vue";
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
  praise: {
    type: [String, Number],
    default: "",
  },
});

const hasAssets = computed(() =>
  ["heroes", "skins", "chromas", "wards", "icons", "emotes"].some(
    key =>
      props.assets?.[key] !== undefined &&
      props.assets?.[key] !== null &&
      props.assets?.[key] !== ""
  )
);

// 英雄数量为 0 时，英雄/皮肤/炫彩一起隐藏
const showHeroAssets = computed(
  () => Number(props.assets?.heroes) > 0
);

const hasPreviewAccess = computed(
  () => props.assets?.source === "lzyumi" && !!props.openId
);

function getCachedItems(kind) {
  return kind === "chromas"
    ? props.assets?.chromaList
    : props.assets?.skinList;
}

async function openPreview(kind) {
  if (!hasPreviewAccess.value) return;
  const cachedItems = getCachedItems(kind);

  // 没有缓存数据时先请求一次，避免新页面重复写请求逻辑
  let items = Array.isArray(cachedItems) ? cachedItems : [];
  if (!items.length) {
    try {
      const assets = await searchPlayerAssets({
        openId: props.openId,
        areaId: props.areaId,
        praise: props.praise,
      });
      items = kind === "chromas" ? assets.chromaList : assets.skinList;
    } catch (error) {
      uni.showToast({
        title: error?.message || "资产预览加载失败",
        icon: "none",
      });
      return;
    }
  }

  uni.navigateTo({
    url: `/pages/assets/index?kind=${kind}&openId=${encodeURIComponent(
      String(props.openId)
    )}&areaId=${encodeURIComponent(
      String(props.areaId)
    )}&praise=${encodeURIComponent(String(props.praise ?? ""))}`,
    success: res => {
      res.eventChannel.emit("cachedAssets", items);
    },
  });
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
</style>
