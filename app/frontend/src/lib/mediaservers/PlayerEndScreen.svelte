<script lang="ts">
	// HolyArrsDev: the end of an episode (design O1 with the Q5/Q6 tag). The finished episode keeps playing full size
	// behind a dark gradient: the video is never moved or resized, which on Android makes Chrome swap the decoder's
	// surface and can freeze a hardware-decoded picture. A card slides in on the right: the next episode's still with
	// a countdown ring, its name, a tag saying whether it is in my Library, its length and overview, and the show and
	// episode that ended bottom left with, while its credits still roll, Watch the credits.
	// - In my Library (Q5): Play now, Episodes, Cancel (back to the show's page); the countdown plays it.
	// - Not in my Library (Q6, HolyArrs knows it has aired but the server lacks it): Episodes, Cancel and Go to
	//   episode (the show's Library tab, to request it); the countdown closes the player onto that page.
	// Narrow screens: the card fills the screen over a darker veil.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { sized } from '#lib/core/tmdb-image.ts';
	import { runtimeWords } from '#lib/ui/TitleHero.svelte';
	import PlayerIcon from './PlayerIcon.svelte';
	import { epCode, epLine, type Episode } from './player-api.ts';
	import type { EpisodeArt } from './player-art.svelte.ts';

	let {
		show,
		now,
		ep,
		missing = false,
		art,
		fallback,
		count,
		total,
		early,
		onplay,
		ongo,
		oncancel,
		oncredits,
		onepisodes
	}: {
		show: string;
		now: Episode | null;
		ep: Pick<Episode, 'season' | 'episode'> & { last?: number; name?: string };
		missing?: boolean;
		art: EpisodeArt;
		fallback: string | null;
		count: number;
		total: number;
		early: boolean;
		onplay: () => void;
		ongo: () => void;
		oncancel: () => void;
		oncredits: () => void;
		onepisodes?: () => void;
	} = $props();

	const pic = $derived(art.still ?? fallback);
	let bad = $state(false);
	$effect(() => {
		void pic;
		bad = false;
	});
	// The ring empties as the seconds run out.
	const R = 44;
	const C = 2 * Math.PI * R;
	const left = $derived(total > 0 ? Math.max(0, Math.min(1, count / total)) : 0);
	const meta = $derived([runtimeWords(art.runtime), art.overview ?? ''].filter(Boolean).join(' · '));
	let firstBtn = $state<HTMLButtonElement>();
	$effect(() => {
		firstBtn?.focus();
	});
</script>

<div class="end" role="group" aria-label={t(missing ? 'mediaservers.player.nextEpisodeTitle' : 'mediaservers.player.upNext')} data-testid="player-up-next" data-library={missing ? 'no' : 'yes'}>
	<div class="next">
		<small>{t(missing ? 'mediaservers.player.nextEpisodeTitle' : 'mediaservers.player.upNext')}</small>
		<div class="still">
			{#if pic && !bad}<img src={sized(pic, 'backdrop', 780)} alt="" decoding="async" onerror={() => (bad = true)} />{/if}
			<span class="ring" role="timer" aria-label={missing ? t('mediaservers.player.closingIn', { n: count }) : t('mediaservers.player.playingIn', { n: count })}>
				<svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r={R} class="bg" /><circle cx="48" cy="48" r={R} class="fg" stroke-dasharray="{C} {C}" stroke-dashoffset={C * (1 - left)} /></svg>
				<span class="n" aria-hidden="true">{count}<span>{missing ? t('mediaservers.player.closing') : t('mediaservers.player.seconds')}</span></span>
			</span>
		</div>
		<b dir="auto">{epCode(ep)}{#if ep.name}{' · '}{ep.name}{/if}</b>
		<p class="meta" dir="auto">
			<span class="tag" class:in={!missing} data-testid={missing ? 'player-not-in-library' : 'player-in-library'}>{t(missing ? 'mediaservers.player.notInLibrary' : 'mediaservers.player.inLibrary')}</span>{#if meta}<span class="words">{meta}</span>{/if}
		</p>
		<div class="buttons">
			{#if !missing}<button bind:this={firstBtn} type="button" class="play" onclick={onplay} data-testid="player-play-now"><PlayerIcon name="play" size={20} />{t('mediaservers.player.playNow')}</button>{/if}
			{#if onepisodes}<button type="button" class="ghost round" aria-label={t('mediaservers.player.episodes')} title={t('mediaservers.player.episodes')} onclick={onepisodes} data-testid="player-end-episodes"><PlayerIcon name="episodes" size={22} /></button>{/if}
			<button type="button" class="ghost big" aria-label={t('mediaservers.player.endCancelLabel')} onclick={oncancel} data-testid="player-stay"><PlayerIcon name="back" size={18} />{t('mediaservers.player.endCancel')}</button>
			{#if missing}<button bind:this={firstBtn} type="button" class="play go" onclick={ongo} data-testid="player-go-to-episode">{t('mediaservers.player.goToEpisode')}<PlayerIcon name="chevronRight" size={18} /></button>{/if}
			{#if early}<button type="button" class="ghost big plain narrow" onclick={oncredits}>{t('mediaservers.player.watchCredits')}</button>{/if}
		</div>
	</div>
	<div class="was">
		<span class="was-name" dir="auto">{show}{#if now}{' · '}{epLine(now)}{/if}</span>
		{#if early}<button type="button" class="ghost big" onclick={oncredits} data-testid="player-credits"><PlayerIcon name="back" size={18} />{t('mediaservers.player.watchCredits')}</button>{/if}
	</div>
</div>

<style>
	/* Taps outside the card and the buttons reach the picture (the player: back to the credits). */
	.end { position: absolute; inset: 0; z-index: 1; pointer-events: none; color: #fff; background: linear-gradient(90deg, rgb(8 9 14 / 0%) 34%, rgb(8 9 14 / 72%) 54%, rgb(8 9 14 / 94%) 72%); animation: in 0.35s ease both; }
	@keyframes in { from { opacity: 0; } }
	@keyframes slide { from { opacity: 0; transform: translateX(32px); } }
	.next { pointer-events: auto; position: absolute; right: 56px; top: 48px; bottom: 48px; width: min(528px, 42vw); display: flex; flex-direction: column; justify-content: center; gap: 14px; animation: slide 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
	.was { pointer-events: auto; position: absolute; left: 48px; bottom: 44px; max-width: 40vw; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
	.was-name { font: 400 14px/1.4 var(--font-ui); opacity: 0.8; text-shadow: 0 1px 6px rgb(0 0 0 / 60%); }
	small { font: 500 13px/1.3 var(--font-ui); letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.78; }
	.still { position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 46vh; border-radius: 16px; overflow: hidden; background: rgb(255 255 255 / 6%); box-shadow: 0 12px 40px rgb(0 0 0 / 55%); }
	.still img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.ring { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; transform: translate(-50%, -50%); display: grid; place-items: center; }
	.ring svg { position: absolute; inset: 0; transform: rotate(-90deg); }
	.ring circle { fill: none; stroke-width: 3; }
	.ring .bg { fill: rgb(0 0 0 / 45%); stroke: rgb(255 255 255 / 28%); }
	.ring .fg { stroke: #fff; stroke-linecap: round; transition: stroke-dashoffset 1s linear; }
	.n { position: relative; display: flex; flex-direction: column; align-items: center; font: 700 28px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
	.n span { font: 500 11px/1.3 var(--font-ui); opacity: 0.8; }
	b { font: 700 30px/1.2 var(--font-ui); }
	.meta { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font: 400 14px/1.5 var(--font-ui); }
	.words { opacity: 0.78; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.tag { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 999px; background: rgb(255 255 255 / 14%); color: #e4e4e8; font: 600 12px/1 var(--font-ui); white-space: nowrap; }
	.tag.in { background: rgb(95 211 141 / 18%); color: #9be8b9; }
	.buttons { display: flex; flex-wrap: wrap; gap: 10px; }
	.play { display: inline-flex; align-items: center; gap: 6px; height: 44px; padding: 0 20px 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 15px/1 var(--font-ui); cursor: pointer; }
	.play.go { gap: 4px; padding: 0 14px 0 20px; }
	.play:hover { background: rgb(255 255 255 / 86%); }
	.ghost { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px 0 10px; border: 1px solid rgb(255 255 255 / 26%); border-radius: 999px; background: rgb(0 0 0 / 40%); color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.ghost.big { height: 44px; padding: 0 16px 0 12px; font-size: 15px; }
	.ghost.plain { padding: 0 16px; }
	.ghost.round { width: 44px; height: 44px; padding: 0; justify-content: center; }
	.ghost:hover { background: rgb(255 255 255 / 18%); }
	.play:focus-visible, .ghost:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.narrow { display: none; }
	@media (max-width: 760px) {
		.end { background: rgb(8 9 14 / 86%); }
		.next { left: 24px; right: 24px; top: 24px; bottom: 24px; width: auto; }
		.was { display: none; }
		.narrow { display: inline-flex; }
		b { font-size: 22px; }
		.ring { width: 72px; height: 72px; }
		.n { font-size: 22px; }
	}
	@media (max-height: 520px) { .still { max-height: 34vh; } }
	@media (prefers-reduced-motion: reduce) { .end, .next { animation: none; } .ring .fg { transition: none; } }
</style>
