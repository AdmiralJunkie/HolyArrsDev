<script lang="ts">
	// Text subtitles on the video, in the web app's one fixed look (S1) at TV size: white with a soft shadow,
	// centred near the bottom; above the dock while the controls show (lifted), lower while they are hidden, and
	// beside a side panel while one is open.
	import { cueAt, type Cue } from './tracks.ts';

	let { cues, time, lifted, side = false }: { cues: Cue[]; time: number; lifted: boolean; side?: boolean } = $props();
	const line = $derived(cues.length ? cueAt(cues, time) : '');
</script>

{#if line}
	<div class="subs" class:lifted class:side aria-live="off"><span dir="auto">{line}</span></div>
{/if}

<style>
	.subs {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 6%;
		display: flex;
		justify-content: center;
		padding: 0 8%;
		pointer-events: none;
		transition: bottom 0.25s;
	}
	.subs.lifted {
		bottom: 179px;
	}
	/* A side panel is open: the lines stay in the screen beside it, as the dock does. */
	.subs.side {
		right: 654px;
		padding: 0 64px;
	}
	span {
		max-width: 100%;
		text-align: center;
		white-space: pre-line;
		color: #ffffff;
		font-size: 50px;
		font-weight: 500;
		line-height: 1.3;
		text-shadow:
			0 0 3px #000000,
			0 0 3px #000000,
			0 3px 13px rgb(0 0 0 / 85%);
	}
</style>
