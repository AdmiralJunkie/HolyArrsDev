<script lang="ts">
	// A frame counter for checking smoothness on the TV, turned on in Account:
	// frames drawn in the last second and the longest gap between two of them.
	import { onMount } from 'svelte';

	let fps = $state(0);
	let worst = $state(0);

	onMount(() => {
		let raf = 0;
		let last = performance.now();
		let start = last;
		let n = 0;
		let gap = 0;
		const tick = (now: number) => {
			n++;
			gap = Math.max(gap, now - last);
			last = now;
			if (now - start >= 1000) {
				fps = Math.round((n * 1000) / (now - start));
				worst = Math.round(gap);
				n = 0;
				gap = 0;
				start = now;
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	});
</script>

<div class="frames" class:bad={fps < 50}>{fps} fps · longest {worst} ms</div>

<style>
	.frames {
		position: absolute;
		left: 24px;
		bottom: 20px;
		padding: 6px 14px;
		border-radius: 10px;
		background: rgba(0, 0, 0, 0.75);
		font-size: 20px;
		font-weight: 600;
		color: #7ee2a8;
		pointer-events: none;
		z-index: 50;
	}
	.frames.bad {
		color: #ffb4a8;
	}
</style>
