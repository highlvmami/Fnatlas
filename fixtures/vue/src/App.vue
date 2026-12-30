<script setup lang="ts">
import NotKarti from '@/components/NotKarti.vue';
import { getir } from './api';
import { useNotlar } from './stores/not';

const { notlar, kaldir } = useNotlar();
function temizle() {
  for (const n of notlar) kaldir(n.id);
}
function kaldirHepsi() {
  temizle();
}
</script>

<template>
  <!-- @click="temizle" yorum içinde -->
  <ul>
    <li v-for="(temizle, i) in notlar" :key="i" @click="getir(temizle.id)">
      <NotKarti :not="temizle" />
    </li>
  </ul>
  <button @click="kaldirHepsi">Hepsini kaldır</button>
  <p title="temizle()">temizle()</p>
</template>
