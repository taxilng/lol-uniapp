<!--
 * @Date: 2024-06-13 17:50:38
 * @LastEditTime: 2024-06-14 16:28:11
 * @Description: lol-装备图标
-->
<template>
  <div class="shadow-sm bg-gray-200 w-6 h-6 m-0.5">
    <image
      v-if="iconId"
      class="w-6 h-6"
      mode="aspectFill"
      :src="imageSrc"
      @error="useFallbackSrc"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";

// 优先用 game.gtimg 的装备图，加载失败回退 wegame 图
const FALLBACK_HOST =
  "https://wegame.gtimg.com/g.26-r.c2d3c/helper/lol/assis/images/resources/items";

const props = defineProps({
  iconId: [String, Number]
});

const useFallback = ref(false);
const imageSrc = computed(() => {
  const iconId = String(props.iconId ?? "");
  return useFallback.value
    ? `${FALLBACK_HOST}/${iconId}.png`
    : `https://game.gtimg.cn/images/lol/act/img/item/${iconId}.png`;
});

watch(
  () => props.iconId,
  () => {
    useFallback.value = false;
  }
);

function useFallbackSrc() {
  useFallback.value = true;
}
</script>

<style lang="scss" scoped></style>
