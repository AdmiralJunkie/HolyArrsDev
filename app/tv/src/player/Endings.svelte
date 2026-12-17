<script lang="ts">
	// The player's end screens, as the web app's: G2b at the end of an episode (its next one, or the next one the
	// server lacks, to go to), G4 after a show's last, and N1 and N3 to N6 after a movie (what's next in its
	// collection, or one like it). Player.svelte runs the countdown and says what each button does.
	import { epCode } from '../lib/format.ts';
	import type { Episode } from '../lib/playback.ts';
	import { sized, type EpisodeArt, type MovieAfter } from './art.ts';
	import EndScreen from './EndScreen.svelte';
	import Icon from './Icon.svelte';
	import type { Missing } from './missing.ts';
	import ShowEnd from './ShowEnd.svelte';

	let {
		ending,
		title,
		nowEp,
		next,
		missing,
		nextArt,
		backdrop,
		after,
		countdown,
		total,
		early,
		oncredits,
		onplaynext,
		onepisodes,
		onleave,
		ongotoepisode,
		onplayafter,
		ongotoafter,
		onplayagain
	}: {
		ending: 'next' | 'last' | 'movie';
		title: string;
		nowEp: Episode | null;
		/** What the episode end screen offers: the episode the server lacks, else its next one. */
		next: { season: number; episode: number; last?: number; name?: string } | null;
		missing: Missing | null;
		nextArt: EpisodeArt;
		backdrop: string | null;
		after: MovieAfter | null;
		countdown: number;
		total: number;
		early: boolean;
		oncredits: () => void;
		onplaynext: () => void;
		onepisodes: () => void;
		onleave: () => void;
		ongotoepisode: () => void;
		onplayafter: () => void;
		ongotoafter: () => void;
		onplayagain: () => void;
	} = $props();

	// The movie's offer, worded as the web app's end screen.
	const movieItem = $derived(after && after.mode !== 'none' && after.item ? after.item : null);
	const movieHeading = $derived(!movieItem ? 'Finished' : after && after.mode === 'next' && after.collection ? `Next in ${after.collection}` : 'You might also like…');
	const movieMeta = $derived(movieItem ? [movieItem.year ? String(movieItem.year) : '', movieItem.overview || ''].filter(Boolean).join(' · ') : 'When the countdown ends, the player closes and takes you back to the movie.');
	// In my Library whenever it is (the web app's O3), else where to ask for it.
	const movieTag = $derived(!movieItem ? null : movieItem.inLibrary ? { text: 'In your library', inLibrary: true } : { text: 'Not in your library · request it in HolyArrs', inLibrary: false });
	const nextMeta = $derived([nextArt.runtime ? `${nextArt.runtime}m` : '', nextArt.overview || ''].filter(Boolean).join(' · '));
</script>

{#if ending === 'next' && next}
	<EndScreen
		was={title + (nowEp ? ' · ' + epCode(nowEp) + (nowEp.name ? ' · ' + nowEp.name : '') : '')}
		heading={missing ? 'Next episode' : 'Up next'}
		pic={sized(nextArt.still || backdrop, 1280)}
		name={epCode(next) + (next.name ? ' · ' + next.name : '')}
		meta={nextMeta}
		tag={missing ? { text: 'Not in your library', inLibrary: false } : { text: 'In your library', inLibrary: true }}
		count={countdown}
		{total}
		ringWords={missing ? 'closing' : 'sec'}
		{early}
		{oncredits}
	>
		{#snippet buttons()}
			{#if !missing}<button type="button" class="play" data-nav onclick={onplaynext}><Icon name="play" size={32} />Play now</button>{/if}
			<button type="button" class="ghost big round" data-nav data-panel="episodes" aria-label="Episodes" onclick={onepisodes}><Icon name="episodes" size={35} /></button>
			<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the show" onclick={onleave}><Icon name="back" size={29} />Cancel</button>
			{#if missing}<button type="button" class="play go" data-nav data-nav-first onclick={ongotoepisode}>Go to episode<Icon name="chevronRight" size={29} /></button>{/if}
		{/snippet}
	</EndScreen>
{/if}

{#if ending === 'movie'}
	<EndScreen
		was={title + (after && after.year ? ' · ' + after.year : '')}
		heading={movieHeading}
		pic={sized(movieItem ? movieItem.backdrop || null : backdrop, 1280)}
		name={movieItem ? movieItem.name : `You’ve finished ${title}`}
		meta={movieMeta}
		tag={movieTag}
		count={countdown}
		{total}
		ringWords={movieItem && movieItem.playable ? 'sec' : 'closing'}
		{early}
		{oncredits}
	>
		{#snippet buttons()}
			{#if !movieItem}
				<button type="button" class="play text" data-nav onclick={onleave}>Back to the movie</button>
				<button type="button" class="ghost big plain" data-nav onclick={onplayagain}>Play again</button>
			{:else if movieItem.playable}
				<button type="button" class="play" data-nav onclick={onplayafter}><Icon name="play" size={32} />Play now</button>
				<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={onleave}><Icon name="back" size={29} />Cancel</button>
			{:else if movieItem.titleId}
				<button type="button" class="play go" data-nav onclick={ongotoafter}>Go to movie<Icon name="chevronRight" size={29} /></button>
				<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={onleave}><Icon name="back" size={29} />Cancel</button>
			{:else}
				<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={onleave}><Icon name="back" size={29} />Cancel</button>
			{/if}
		{/snippet}
	</EndScreen>
{/if}

{#if ending === 'last'}
	<ShowEnd show={title} count={countdown} {early} onback={onleave} {oncredits} />
{/if}
