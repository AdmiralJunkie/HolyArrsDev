<script lang="ts">
	// The end screens' countdown: a ring that empties as the seconds run out, the number in the middle.
	let { count, total, words = 'sec' }: { count: number; total: number; words?: string } = $props();
	const R = 44;
	const C = 2 * Math.PI * R;
	const left = $derived(total > 0 ? Math.max(0, Math.min(1, count / total)) : 0);
</script>

<span class="ring" role="timer" aria-label="{count} {words}">
	<svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r={R} class="bg" /><circle cx="48" cy="48" r={R} class="fg" stroke-dasharray="{C} {C}" stroke-dashoffset={C * (1 - left)} /></svg>
	<span class="n" aria-hidden="true">{count}<span>{words}</span></span>
</span>

<style>
	.ring {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 154px;
		height: 154px;
		margin: -77px 0 0 -77px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	svg {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		transform: rotate(-90deg);
	}
	circle {
		fill: none;
		stroke-width: 3;
	}
	.bg {
		fill: rgb(0 0 0 / 45%);
		stroke: rgb(255 255 255 / 28%);
	}
	.fg {
		stroke: #ffffff;
		stroke-linecap: round;
		transition: stroke-dashoffset 1s linear;
	}
	.n {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		font-size: 45px;
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.n span {
		font-size: 18px;
		font-weight: 500;
		line-height: 1.3;
		opacity: 0.8;
	}
</style>
