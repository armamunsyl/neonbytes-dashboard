<script setup>
import { computed } from "vue";
const props = defineProps({
  name: { type: String, required: true },
  size: { type: Number, default: 26 },
});
const catalog = [
  {
    id: "openai",
    label: "OpenAI",
    match: /chat\s*(?:gpt|pgt)|chatt\s*gtp|\bopenai\b/i,
    file: "openai.svg",
  },
  {
    id: "google",
    label: "Google",
    match: /\bgoogle\b|\bgemini\b/i,
    file: "google.svg",
  },
  { id: "claude", label: "Claude", match: /\bclaude\b/i, file: "claude.svg" },
  {
    id: "netflix",
    label: "Netflix",
    match: /\bnetflix\b/i,
    file: "netflix.svg",
  },
  {
    id: "quillbot",
    label: "QuillBot",
    match: /quill\s*(?:bot|boat)/i,
    file: "quillbot.png",
  },
  { id: "canva", label: "Canva", match: /\bcanva\b/i, file: "canva.png" },
  {
    id: "grammarly",
    label: "Grammarly",
    match: /\bgrammarly\b/i,
    file: "grammarly.svg",
  },
];
const brands = computed(() =>
  catalog.filter((brand) => brand.match.test(props.name)),
);
</script>

<template>
  <span
    v-if="brands.length"
    class="product-logos"
    :style="{ '--product-logo-size': size + 'px' }"
  >
    <span
      v-for="brand in brands"
      :key="brand.id"
      class="product-logo"
      :class="'product-logo-' + brand.id"
    >
      <img
        :src="'/brands/' + brand.file"
        :alt="brand.label + ' logo'"
        :width="size"
        :height="size"
        decoding="async"
      />
    </span>
  </span>
</template>
