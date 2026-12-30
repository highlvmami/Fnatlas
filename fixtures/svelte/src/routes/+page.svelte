<script lang="ts">
  import Kart from '$lib/Kart.svelte';
  import { sayac, artir, sifirla } from '$lib/store';
  import { Liste, odakla } from '$lib/bicim';

  const liste = new Liste();
  let ad = $state('');

  function gonder(e: Event) {
    e.preventDefault();
    if (!gecerli(ad)) return;
    liste.ekle(ad);
  }
  function gecerli(x: string) {
    return x.length > 0;
  }
  function tarih() {
    return 'yerel';
  }
</script>

<form onsubmit={gonder}>
  <input use:odakla bind:value={ad} />
</form>

{#if $sayac > 0}
  <button onclick={() => sifirla()}>Sıfırla</button>
{:else}
  <button onclick={() => artir(1)}>Artır</button>
{/if}

{#each liste.ogeler as gonder, i (gonder)}
  <!-- buradaki "gonder" fonksiyon değil, listenin öğesi -->
  <p>{i}: {gonder}</p>
  <Kart baslik={gonder} gun={new Date()} onsil={(x) => liste.sil(x)} />
{/each}

<p style:color={tarih()}>{"} tırnak içinde {"}</p>
