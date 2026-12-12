<script lang="ts">
	// The focused title's art behind a browsing screen: the whole screen, faded
	// into the left and the bottom. A smaller picture left a hard edge where it
	// began, plain to see on an OLED's blacks.
	let { src, dim = false }: { src: string | null; dim?: boolean } = $props();
</script>

{#if src}
	{#key src}
		<img class="art" class:dim {src} alt="" />
	{/key}
{/if}
<div class="fade"></div>

<style>
	.art {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
		object-fit: cover;
		animation: in 0.4s ease;
		transition: opacity 0.3s ease;
	}
	.art.dim {
		opacity: 0;
	}
	@keyframes in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	.fade {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background:
			linear-gradient(90deg, #0b0b10 18%, rgba(11, 11, 16, 0.72) 42%, rgba(11, 11, 16, 0) 72%),
			linear-gradient(0deg, #0b0b10 36%, rgba(11, 11, 16, 0) 62%);
	}
</style>
