<script lang="ts">
	// HolyArrsDev: text subtitles on the video, in one fixed look (S1): white with a soft shadow, centred near the
	// bottom; above the dock while the controls show (lifted), lower while they are hidden.
	import { cueAt, type Cue } from './player-tracks.ts';

	let { cues, time, lifted }: { cues: Cue[]; time: number; lifted: boolean } = $props();
	const line = $derived(cues.length ? cueAt(cues, time) : '');
</script>

{#if line}
	<div class="subs" class:lifted aria-live="off" data-testid="player-subtitles"><span dir="auto">{line}</span></div>
{/if}

<style>
	.subs { position: absolute; left: 0; right: 0; bottom: calc(env(safe-area-inset-bottom, 0px) + 6%); display: flex; justify-content: center; padding: 0 8%; pointer-events: none; transition: bottom 0.25s; }
	.subs.lifted { bottom: calc(env(safe-area-inset-bottom, 0px) + 112px); }
	@media (max-width: 640px) { .subs.lifted { bottom: calc(env(safe-area-inset-bottom, 0px) + 156px); } }
	/* Above the dock's two rows beside a side panel on a narrower screen (PlayerDock's tight), as on an upright phone. */
	:global([data-holyarrs-player]:has([data-dock-tight])) .subs.lifted { bottom: calc(env(safe-area-inset-bottom, 0px) + 156px); }
	@media (max-height: 500px) and (min-width: 641px) { .subs.lifted { bottom: calc(env(safe-area-inset-bottom, 0px) + 84px); } }
	span { max-width: 100%; text-align: center; white-space: pre-line; color: #fff; font: 500 clamp(18px, 2.6vw, 34px)/1.3 var(--font-ui); text-shadow: 0 0 2px #000, 0 0 2px #000, 0 2px 8px rgb(0 0 0 / 85%); }
	@media (prefers-reduced-motion: reduce) { .subs { transition: none; } }
</style>
