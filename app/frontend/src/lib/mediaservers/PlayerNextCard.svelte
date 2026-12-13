<script lang="ts">
	// HolyArrsDev: the Next card (design B) while a show's episode plays: the next episode's still, "Next · S1 E4",
	// its name and a white Play next pill, bottom right above the dock. It fades with the controls (faded).
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { sized } from '#lib/core/tmdb-image.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import { epCode, epLine, type Episode } from './player-api.ts';
	import type { EpisodeArt } from './player-art.svelte.ts';

	let { ep, art, fallback, faded = false, onplay }: { ep: Episode; art: EpisodeArt; fallback: string | null; faded?: boolean; onplay: () => void } = $props();

	const pic = $derived(art.still ?? fallback);
	let bad = $state(false);
	$effect(() => {
		void pic;
		bad = false;
	});
</script>

<div class="next-card" class:faded role="group" aria-label={t('mediaservers.player.nextEpisodeIs', { ep: epLine(ep) })} data-testid="player-next-card">
	<span class="thumb">{#if pic && !bad}<img src={sized(pic, 'backdrop', 300)} alt="" decoding="async" onerror={() => (bad = true)} />{/if}</span>
	<span class="words">
		<small>{t('mediaservers.player.nextLabel', { ep: epCode(ep) })}</small>
		{#if ep.name}<b dir="auto">{ep.name}</b>{/if}
		<button type="button" class="play" onclick={onplay} data-testid="player-next"><PlayerIcon name="play" size={16} />{t('mediaservers.player.playNext')}</button>
	</span>
</div>

<style>
	.next-card { position: absolute; right: 24px; bottom: calc(env(safe-area-inset-bottom, 0px) + 112px); width: 320px; box-sizing: border-box; display: flex; gap: 12px; align-items: center; padding: 10px; border-radius: 16px; background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 1px solid rgb(255 255 255 / 12%); color: #fff; }
	.next-card { transition: opacity 0.25s; }
	.faded { opacity: 0; pointer-events: none; }
	@media (prefers-reduced-motion: reduce) { .next-card { transition: none; } }
	.thumb { flex: none; width: 112px; height: 63px; border-radius: 9px; overflow: hidden; background: rgb(255 255 255 / 8%); }
	.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.words { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; }
	small { font: 500 11px/1.3 var(--font-ui); letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.72; }
	b { max-width: 100%; font: 600 14px/1.3 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.play { display: inline-flex; align-items: center; gap: 4px; height: 32px; margin-top: 4px; padding: 0 12px 0 8px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 13px/1 var(--font-ui); cursor: pointer; }
	.play:hover { background: rgb(255 255 255 / 86%); }
	.play:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	/* Above the phone docks: H1's two rows, and H4's smaller row. */
	@media (max-width: 640px) { .next-card { left: 16px; right: 16px; width: auto; bottom: calc(env(safe-area-inset-bottom, 0px) + 154px); } }
	@media (max-height: 500px) and (min-width: 641px) { .next-card { right: 16px; width: 280px; padding: 6px; bottom: calc(env(safe-area-inset-bottom, 0px) + 84px); } }
</style>
