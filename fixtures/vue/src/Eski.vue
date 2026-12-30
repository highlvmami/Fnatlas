<script>
import { getir } from './api';

export default {
  data() {
    return { id: 1 };
  },
  methods: {
    yukle() {
      getir(1);
      this.bitir();
    },
    bitir() {},
  },
};
</script>

<template>
  <button @click="yukle()">Yükle</button>
</template>
