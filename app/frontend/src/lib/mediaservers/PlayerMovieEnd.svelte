<script lang="ts">
	// HolyArrsDev: the end of a movie (designs N1, N3 to N6 in the O3 layout of the episode end screen). The finished
	// movie keeps playing full size behind a dark gradient (never moved or resized: see PlayerEndScreen), named bottom
	// left with its year and, while its credits still roll, Watch the credits. A card on the right offers what comes
	// after it (player-after.ts) under a countdown ring:
	// - the next part of its collection I can play here (N3): Play now, else Cancel; the countdown plays it;
	// - the next part I can't play (N4), or a similar movie (N5 when I can play it, N6 when not): the same, with
	//   Go to movie (its page, to request it) for one I can't play, and a tag saying whether it's in my Library;
	// - nothing to offer (N1): I've finished it, Back to the movie and Play again.
	// Every countdown that doesn't play something closes the player and goes back to the movie's page, as Cancel does.
	// Narrow screens: the card fills the screen over a darker veil.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { sized } from '#lib/core/tmdb-image.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import type { MovieAfter } from './player-after.ts';

	let {
		title,
		after,
		fallback,
		count,
		total,
		early,
		onplay,
		oncancel,
		ongo,
		onagain,
		oncredits
	}: {
		title: string;
		after: MovieAfter | null;
		fallback: string | null;
		count: number;
		total: number;
		early: boolean;
		onplay: () => void;
		oncancel: () => void;
		ongo: () => void;
		onagain: () => void;
		oncredits: () => void;
	} = $props();

	const item = $derived(after?.mode !== 'none' ? (after?.item ?? null) : null);
	const plays = $derived(!!item?.playable);
	const heading = $derived(!item ? t('mediaservers.player.finishedTag') : after?.mode === 'next' && after.collection ? t('mediaservers.player.nextIn', { name: after.collection }) : t('mediaservers.player.alsoLike'));
	const pic = $derived(item ? (item.backdrop ?? null) : fallback);
	let bad = $state(false);
	$effect(() => {
		void pic;
		bad = false;
	});
	const R = 44;
	const C = 2 * Math.PI * R;
	const left = $derived(total > 0 ? Math.max(0, Math.min(1, count / total)) : 0);
	const meta = $derived(item ? [item.year ? String(item.year) : '', item.overview ?? ''].filter(Boolean).join(' · ') : t('mediaservers.player.closesToMovie'));
	let firstBtn = $state<HTMLButtonElement>();
	$effect(() => {
		firstBtn?.focus();
	});
</script>

<div class="end" role="group" aria-label={t('mediaservers.player.movieEnd')} data-testid="player-movie-end" data-mode={item ? after?.mode : 'none'}>
	<div class="next">
		<small>{heading}</small>
		<div class="still">
			{#if pic && !bad}<img src={sized(pic, 'backdrop', 780)} alt="" decoding="async" onerror={() => (bad = true)} />{/if}
			<span class="ring" role="timer" aria-label={plays ? t('mediaservers.player.playingIn', { n: count }) : t('mediaservers.player.closingIn', { n: count })}>
				<svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r={R} class="bg" /><circle cx="48" cy="48" r={R} class="fg" stroke-dasharray="{C} {C}" stroke-dashoffset={C * (1 - left)} /></svg>
				<span class="n" aria-hidden="true">{count}<span>{plays ? t('mediaservers.player.seconds') : t('mediaservers.player.closing')}</span></span>
			</span>
		</div>
		<b dir="auto">{item ? item.name : t('mediaservers.player.finished', { title })}</b>
		<p class="meta" dir="auto">
			{#if item && !item.inLibrary}<span class="tag" data-testid="player-not-in-library">{t('mediaservers.player.notInLibrary')}</span>
			{:else if item && item.inLibrary}<span class="tag in" data-testid="player-in-library">{t('mediaservers.player.inLibrary')}</span>{/if}{#if meta}<span class="words">{meta}</span>{/if}
		</p>
		<div class="buttons">
			{#if !item}
				<button bind:this={firstBtn} type="button" class="play" onclick={oncancel} data-testid="player-back-to-movie">{t('mediaservers.player.backToMovie')}</button>
				<button type="button" class="ghost big plain" onclick={onagain} data-testid="player-play-again">{t('mediaservers.player.playAgain')}</button>
			{:else if plays}
				<button bind:this={firstBtn} type="button" class="play" onclick={onplay} data-testid="player-play-now"><PlayerIcon name="play" size={20} />{t('mediaservers.player.playNow')}</button>
				<button type="button" class="ghost big" aria-label={t('mediaservers.player.cancelToMovie')} onclick={oncancel} data-testid="player-stay"><PlayerIcon name="back" size={18} />{t('mediaservers.player.endCancel')}</button>
			{:else}
				<button type="button" class="ghost big" aria-label={t('mediaservers.player.cancelToMovie')} onclick={oncancel} data-testid="player-stay"><PlayerIcon name="back" size={18} />{t('mediaservers.player.endCancel')}</button>
				<button bind:this={firstBtn} type="button" class="play go" onclick={ongo} data-testid="player-go-to-movie">{t('mediaservers.player.goToMovie')}<PlayerIcon name="chevronRight" size={18} /></button>
			{/if}
			{#if early}<button type="button" class="ghost big plain narrow" onclick={oncredits}>{t('mediaservers.player.watchCredits')}</button>{/if}
		</div>
	</div>
	<div class="was">
		<span class="was-name" dir="auto">{title}{#if after?.year}{' · '}{after.year}{/if}</span>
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
	.play:not(:has(svg)) { padding: 0 20px; }
	.play:hover { background: rgb(255 255 255 / 86%); }
	.ghost { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px 0 10px; border: 1px solid rgb(255 255 255 / 26%); border-radius: 999px; background: rgb(0 0 0 / 40%); color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.ghost.big { height: 44px; padding: 0 16px 0 12px; font-size: 15px; }
	.ghost.plain { padding: 0 16px; }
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
