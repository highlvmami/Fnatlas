<script lang="ts">
  import { tarih } from './bicim';

  type Props = { baslik: string; gun: Date; onsil: (ad: string) => void };
  let { baslik, gun, onsil }: Props = $props();

  function kapat() {
    onsil(baslik);
  }
</script>

<!-- {tarih(gun)} yorum içinde: sayılmaz -->
<article>
  <h2>{baslik}</h2>
  <time>{tarih(gun)}</time>
  <button onclick={kapat}>Sil</button>
</article>

<style>
  h2 { color: red; }
</style>
