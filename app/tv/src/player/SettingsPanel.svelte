<script lang="ts">
	// The player's Settings panel: the web app's designs S1 to S5 (in the Episodes panel's look) at TV size. Five
	// tabs: Subtitles and Audio (the dock's Subtitles button opens it on Subtitles), Quality and Speed (its Settings
	// button opens it on Quality), and Info (design W4): one card a stream notice (notices.ts), what plays and why and
	// whether the Skip buttons can show, with an amber dot on the tab while a warning is unseen. Settings opens on Info
	// while one is. The ticked row is what plays. Text subtitles switch at once; picture subtitles,
	// another audio track and another quality start the play again where it is (the player says so while it does).
	// Quality's options faster than the measured connection are greyed but can still be picked.
	//
	// The remote: focus starts on the ticked row (on Info, the first card); Up and Down move along the rows, Up from the first reaches the tabs,
	// where Left and Right change tab (a tab shows as soon as it has focus); OK picks; Back closes.
	import { onMount, tick } from 'svelte';
	import { clock } from '../lib/format.ts';
	import { focus } from '../lib/remote.ts';
	import Icon from './Icon.svelte';
	import { scrollOnFocus } from './scrollin.ts';
	import type { PlayerSettings } from './settings.svelte.ts';
	import { audioLine, QUALITIES, qualityName, SPEEDS, subtitleLine, tooFast, trackName, type SettingsTab } from './tracks.ts';

	let { s, time, onclose }: { s: PlayerSettings; time: number; onclose: () => void } = $props();

	type Row = { key: string; name: string; line: string; on: boolean; slow?: boolean; pick: () => void };
	const tab = $derived<SettingsTab>(s.open || 'subs');
	const TABS: [SettingsTab, string][] = [
		['subs', 'Subtitles'],
		['audio', 'Audio'],
		['quality', 'Quality'],
		['speed', 'Speed'],
		['info', 'Info']
	];
	// Showing Info sees its warnings (their dots go), and any that come while it shows.
	$effect(() => {
		if (tab === 'info' && s.notices.length) s.markSeen();
	});
	let trying = $state(false);
	async function retry() {
		if (trying) return;
		trying = true;
		await s.loadSkip();
		trying = false;
	}
	const tr = $derived(s.tracks);
	const rows = $derived.by<Row[]>(() => {
		switch (tab) {
			case 'subs':
				return [{ key: 'off', name: 'Off', line: '', on: s.shown < 0, pick: () => s.pickSubtitle(-1) }].concat(
					(tr ? tr.subtitles : []).map((x) => ({ key: String(x.index), name: trackName(x), line: subtitleLine(x), on: s.shown === x.index, pick: () => s.pickSubtitle(x.index) }))
				);
			case 'audio':
				return (tr ? tr.audio : []).map((x) => ({ key: String(x.index), name: trackName(x), line: audioLine(x), on: s.audio === x.index, pick: () => s.pickAudio(x.index) }));
			case 'quality':
				return QUALITIES.map((q) => ({
					key: String(q),
					name: qualityName(q),
					line: tooFast(q, s.mbps)
						? 'Faster than your connection'
						: q === 'auto'
							? 'Plays the file as it is when your connection takes it, else the best it does'
							: q === 'original'
								? [tr ? tr.video : '', tr && tr.source_bitrate ? `${Math.round(tr.source_bitrate / 1e5) / 10} Mbps` : ''].filter(Boolean).join(' · ')
								: 'Transcoded',
					on: s.quality === q,
					slow: tooFast(q, s.mbps),
					pick: () => s.pickQuality(q)
				}));
			case 'info':
				return [];
			default:
				return SPEEDS.map((x) => ({ key: String(x), name: x === 1 ? 'Normal' : `${x}×`, line: '', on: s.speed === x, pick: () => s.pickSpeed(x) }));
		}
	});
	const heading = 'Playback settings';
	const note = $derived(
		tab === 'audio' && rows.length > 1
			? `Changing the audio restarts the video from ${clock(time)}.`
			: tab === 'quality'
				? (s.mbps !== null ? `Your connection measured about ${s.mbps} Mbps. ` : '') + `Changing the quality restarts the video from ${clock(time)}.`
				: ''
	);
	const foot = $derived(
		tab === 'info'
			? 'Playing from Jellyfin. Checked when the video starts and at each change.'
			: tab === 'speed'
			? 'The speed stays until the player closes.'
			: tab === 'quality'
				? s.method === 'direct'
					? ['Playing the file as it is', tr ? tr.video : ''].filter(Boolean).join(' · ')
					: tr && tr.remux
						? ['Remuxing: the picture plays as it is', tr.video].filter(Boolean).join(' · ')
						: [`Transcoding at up to ${Math.round((tr ? tr.max_bitrate : 0) / 1e5) / 10} Mbps`, tr ? tr.video : ''].filter(Boolean).join(' · ')
				: 'Jellyfin picks the tracks from your Jellyfin profile.'
	);

	let box: HTMLElement;
	let list: HTMLElement;

	onMount(() => void land());

	// A restart (another track or quality) redraws the rows: when they come back, focus goes to the ticked one again.
	$effect(() => {
		if (s.tracks && box && !box.contains(document.activeElement)) void land();
	});

	/** Focus on the ticked row (else the first, else the tab). */
	async function land() {
		await tick();
		list.scrollTop = 0;
		const el = list.querySelector<HTMLElement>('.row.on') || list.querySelector<HTMLElement>('[data-nav]') || box.querySelector<HTMLElement>('.tabs .on');
		if (el) {
			focus(el);
			el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		}
	}

	/** A tab got focus: coming in from outside the tabs lands on the one showing, moving along them shows each. */
	function entered(e: FocusEvent, k: SettingsTab) {
		const from = e.relatedTarget as HTMLElement | null;
		if (k !== tab && !(from && from.getAttribute('role') === 'tab')) {
			focus(box.querySelector<HTMLElement>('.tabs .on'));
			return;
		}
		show(k);
	}

	function show(k: SettingsTab) {
		if (s.open === k) return;
		s.open = k;
		void tick().then(() => (list.scrollTop = 0));
	}
</script>

<aside class="panel" aria-label={heading} data-nav-modal bind:this={box}>
	<header>
		<h2>{heading}</h2>
		<button type="button" class="x" data-nav aria-label="Close" onclick={onclose}><Icon name="close" size={32} /></button>
	</header>
	<div class="tabs" role="tablist">
		{#each TABS as [k, words] (k)}
			<button type="button" role="tab" aria-selected={tab === k} class:on={tab === k} data-nav data-nav-group="settings-tabs" onfocus={(e) => entered(e, k)} onclick={() => show(k)}>{words}{#if k === 'info' && tab !== 'info' && s.warned}<span class="dot"></span>{/if}</button>
		{/each}
	</div>
	{#if note}<p class="note"><Icon name="info" size={29} /><span>{note}</span></p>{/if}
	<div class="list" role="tabpanel" bind:this={list} onfocusin={scrollOnFocus}>
		{#if tab === 'info'}
			<ul>
				{#each s.notices as n (n.key)}
					<!-- A card takes focus so Up and Down scroll through them; the TheIntroDB card's focus is its Try again. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<li class="card {n.kind}" tabindex={n.retry ? undefined : -1} data-nav={n.retry ? undefined : ''}>
						<p class="head"><span class="mark"><Icon name={n.kind === 'warn' ? 'warn' : n.kind === 'ok' ? 'ok' : 'info'} size={32} /></span><b>{n.title}</b></p>
						<p class="body">{n.body}</p>
						{#if n.facts.length}
							<dl>
								{#each n.facts as [k, v] (k)}<div class="fact"><dt>{k}</dt><dd>{v}</dd></div>{/each}
							</dl>
						{/if}
						{#if n.retry}<button type="button" class="again" class:busy={trying} data-nav onclick={retry}>{trying ? 'Trying…' : 'Try again'}</button>{/if}
					</li>
				{:else}
					<li class="empty">Nothing to tell yet: notices show once the video plays.</li>
				{/each}
			</ul>
		{:else if !tr && (tab === 'subs' || tab === 'audio')}
			<p class="empty">No tracks to choose from.</p>
		{:else}
			<ul>
				{#each rows as r (tab + r.key)}
					<li>
						<button type="button" class="row" class:on={r.on} class:slow={r.slow} aria-pressed={r.on} data-nav onclick={r.pick}>
							<span class="words"><b dir="auto">{r.name}</b>{#if r.line}<small>{r.line}</small>{/if}</span>
							{#if r.on}<span class="tick"><Icon name="check" size={35} /></span>{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
	<p class="foot">{foot}</p>
</aside>

<style>
	/* The web app's side panel at 1.6 times its size, as the Episodes panel. */
	.panel {
		position: absolute;
		z-index: 5;
		top: 26px;
		right: 26px;
		bottom: 26px;
		width: 602px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		padding-bottom: 22px;
		border-radius: 29px;
		background: rgb(14 14 20 / 88%);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
		animation: in 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes in {
		from {
			opacity: 0;
			transform: translateX(38px);
		}
	}
	.panel > * {
		margin-bottom: 19px;
	}
	.panel > *:last-child {
		margin-bottom: 0;
	}
	header {
		display: flex;
		align-items: center;
		padding: 19px 16px 0 29px;
	}
	h2 {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: 27px;
		font-weight: 600;
		line-height: 1.3;
	}
	.x {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 58px;
		height: 58px;
		border-radius: 50%;
		background: transparent;
		color: #ffffff;
	}
	.x:focus {
		background: rgb(255 255 255 / 22%);
		box-shadow: 0 0 0 4px #ffffff;
	}
	.tabs {
		display: flex;
		margin: 0 22px 19px;
		padding: 6px;
		border-radius: 19px;
		background: rgb(255 255 255 / 8%);
	}
	.tabs button {
		flex: 1 1 0;
		min-width: 0;
		position: relative;
		height: 54px;
		margin-right: 6px;
		padding: 0 4px;
		border-radius: 14px;
		background: transparent;
		color: #ffffff;
		font-size: 20px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tabs button:last-child {
		margin-right: 0;
	}
	.tabs button.on {
		background: #ffffff;
		color: #111111;
	}
	.tabs button:focus {
		box-shadow: 0 0 0 4px #ffffff;
	}
	.tabs button.on:focus {
		box-shadow:
			0 0 0 3px rgb(14 14 20 / 90%),
			0 0 0 7px #ffffff;
	}
	.dot {
		position: absolute;
		top: 10px;
		right: 10px;
		width: 11px;
		height: 11px;
		border-radius: 50%;
		background: #ffb224;
	}
	/* Info (W4): one card a notice; warnings in amber. */
	.card {
		margin-bottom: 16px;
		padding: 22px;
		border-radius: 19px;
		background: rgb(255 255 255 / 5%);
		border: 2px solid rgb(255 255 255 / 8%);
	}
	.card.warn {
		background: rgb(255 178 36 / 10%);
		border-color: rgb(255 178 36 / 28%);
	}
	.card:focus {
		outline: none;
		box-shadow: 0 0 0 4px #ffffff;
	}
	.card p {
		margin: 0;
	}
	.head {
		display: flex;
		align-items: center;
	}
	.head b {
		font-size: 22px;
		font-weight: 600;
	}
	.mark {
		flex: none;
		display: flex;
		margin-right: 16px;
		color: #7aa7ff;
	}
	.warn .mark {
		color: #ffb224;
	}
	.ok .mark {
		color: #5fd38d;
	}
	.card .body {
		margin-top: 13px;
		font-size: 21px;
		line-height: 1.45;
		color: rgb(255 255 255 / 80%);
	}
	dl {
		margin: 13px 0 0;
		font-size: 19px;
		line-height: 1.45;
	}
	.fact {
		display: flex;
		margin-top: 6px;
	}
	dt {
		flex: none;
		width: 96px;
		color: rgb(255 255 255 / 60%);
	}
	dd {
		flex: 1;
		min-width: 0;
		margin: 0;
		color: rgb(255 255 255 / 88%);
		word-wrap: break-word;
	}
	.again {
		margin-top: 16px;
		height: 54px;
		padding: 0 26px;
		border: 2px solid rgb(255 255 255 / 22%);
		border-radius: 27px;
		background: transparent;
		color: #ffffff;
		font-size: 21px;
		font-weight: 500;
	}
	.again:focus {
		background: #ffffff;
		color: #111111;
	}
	.again.busy {
		opacity: 0.6;
	}
	.note {
		display: flex;
		align-items: center;
		margin: 0 22px 19px;
		padding: 16px 19px;
		border-radius: 19px;
		background: rgb(255 255 255 / 6%);
		font-size: 21px;
		line-height: 1.4;
		color: rgb(255 255 255 / 80%);
	}
	.note :global(svg) {
		flex: none;
		margin-right: 16px;
	}
	.list {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 6px 16px;
	}
	.list::-webkit-scrollbar {
		width: 0;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		margin-bottom: 3px;
	}
	.row {
		width: 100%;
		min-height: 83px;
		display: flex;
		align-items: center;
		padding: 10px 19px;
		border-radius: 16px;
		background: transparent;
		color: inherit;
		text-align: left;
		transition: background-color 0.15s ease;
	}
	.row.on {
		background: rgb(255 255 255 / 10%);
	}
	.row:focus {
		background: rgb(255 255 255 / 22%);
		box-shadow: 0 0 0 4px #ffffff;
	}
	.row.slow {
		opacity: 0.5;
	}
	.row.slow:focus {
		opacity: 0.8;
	}
	.row.slow small {
		color: #ffb4a8;
		opacity: 1;
	}
	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	b {
		font-size: 24px;
		font-weight: 500;
		line-height: 1.3;
	}
	small {
		margin-top: 5px;
		font-size: 19px;
		line-height: 1.3;
		opacity: 0.66;
	}
	.tick {
		flex: none;
		display: flex;
		margin-left: 16px;
		color: #e5484d;
	}
	.empty {
		margin: 26px 10px;
		font-size: 22px;
		line-height: 1.5;
		opacity: 0.75;
	}
	.foot {
		margin: 0 29px;
		font-size: 19px;
		line-height: 1.5;
		color: rgb(255 255 255 / 60%);
	}
</style>
