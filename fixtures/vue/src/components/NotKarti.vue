<template>
  <article :class="{ secili: secili, eski: eskiMi(not) }">
    <h2 @click="sec(not)">{{ kisalt(not.baslik) }}</h2>
    <button @click="a = 1; vazgec()">Vazgeç</button>
  </article>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { Not } from '@/stores/not';

const props = defineProps<{ not: Not }>();
const secili = ref(false);

function sec(n: Not) {
  secili.value = true;
}
function vazgec() {
  secili.value = false;
}
function kisalt(s: string) {
  return s.slice(0, 20);
}
const eskiMi = (n: Not) => n.id < 10;
</script>

<style scoped>
h2 { color: red; }
</style>
