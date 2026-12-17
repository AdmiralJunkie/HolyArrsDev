<script lang="ts">
	// HolyArrsDev: the player's Settings panel (designs S1 to S5, in the Episodes panel's look). Four tabs: Subtitles
	// and Audio (the dock's CC button opens it on Subtitles), Quality and Speed (its Settings button opens it on
	// Quality). The ticked row is what plays. Text subtitles switch at once; picture subtitles, another audio track and
	// another quality start the play again where it is (the player says so while it does, S5). Quality's options
	// faster than the measured connection are greyed but can still be picked. A fifth tab, Info (design W4), lists the
	// stream notices (player-notices.ts): what plays and why, and whether the Skip buttons can show; an amber dot on it
	// while a warning is unseen. State: player-settings.svelte.ts.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import { fmt } from './player-controls.ts';
	import type { PlayerSettings } from './player-settings.svelte.ts';
	import { audioLine, h264Mbps, qualities, qualityName, SPEEDS, subtitleLine, tooFast, trackName, type Quality, type SettingsTab } from './player-tracks.ts';

	let { s, time, onclose }: { s: PlayerSettings; time: number; onclose: () => void } = $props();

	type Row = { key: string; name: string; line: string; on: boolean; slow?: boolean; pick: () => void };
	const tab = $derived<SettingsTab>(s.open ?? 'subs');
	const TABS: [SettingsTab, string][] = [
		['subs', 'mediaservers.player.tabSubs'],
		['audio', 'mediaservers.player.tabAudio'],
		['quality', 'mediaservers.player.tabQuality'],
		['speed', 'mediaservers.player.tabSpeed'],
		['info', 'mediaservers.player.tabInfo']
	];
	// Showing Info sees its warnings (their dots go), and any that come while it shows.
	$effect(() => {
		if (tab === 'info' && s.notices.length) s.markSeen();
	});
	let trying = $state(false);
	async function retry() {
		trying = true;
		await s.loadSkip();
		trying = false;
	}
	const tr = $derived(s.tracks);
	// A quality's rate, Original as H.264's too (for greying the ones faster than the connection).
	const rate = (q: Quality): Quality => (q === 'h264' && s.file ? h264Mbps(s.file) : q);
	function qualityLine(q: Quality): string {
		if (tooFast(rate(q), s.mbps)) return t('mediaservers.player.qualitySlow');
		if (q === 'auto') return t('mediaservers.player.qualityAutoLine');
		if (q === 'original') return [s.file?.video, s.file?.bitrate ? t('mediaservers.player.mbps', { n: Math.round(s.file.bitrate / 1e5) / 10 }) : ''].filter(Boolean).join(' · ');
		if (q === 'h264') return s.file ? t('mediaservers.player.qualityH264Line', { n: h264Mbps(s.file) }) : '';
		return t('mediaservers.player.qualityTranscoded');
	}
	const rows = $derived.by<Row[]>(() => {
		switch (tab) {
			case 'subs':
				return [
					{ key: 'off', name: t('mediaservers.player.subsOff'), line: '', on: s.shown < 0, pick: () => s.pickSubtitle(-1) },
					...(tr?.subtitles ?? []).map((x) => ({ key: String(x.index), name: trackName(x), line: subtitleLine(x), on: s.shown === x.index, pick: () => s.pickSubtitle(x.index) }))
				];
			case 'audio':
				return (tr?.audio ?? []).map((x) => ({ key: String(x.index), name: trackName(x), line: audioLine(x), on: s.audio === x.index, pick: () => s.pickAudio(x.index) }));
			case 'info':
				return [];
			case 'quality':
				return qualities(s.file).map((q) => ({
					key: String(q),
					name: qualityName(q),
					line: qualityLine(q),
					on: s.quality === q,
					slow: tooFast(rate(q), s.mbps),
					pick: () => s.pickQuality(q)
				}));
			default:
				return SPEEDS.map((x) => ({ key: String(x), name: x === 1 ? t('mediaservers.player.speedNormal') : `${x}×`, line: '', on: s.speed === x, pick: () => s.pickSpeed(x) }));
		}
	});
	// One title on every tab: the panel is the same one whichever dock button opened it.
	const heading = $derived(t('mediaservers.player.settings'));
	const note = $derived(
		tab === 'audio' && rows.length > 1
			? t('mediaservers.player.audioNote', { time: fmt(time) })
			: tab === 'quality'
				? (s.mbps !== null ? t('mediaservers.player.measured', { n: s.mbps }) + ' ' : '') + t('mediaservers.player.qualityNote', { time: fmt(time) })
				: ''
	);
	const foot = $derived(
		tab === 'info'
			? t('mediaservers.player.infoFoot')
			: tab === 'speed'
			? t('mediaservers.player.speedFoot')
			: tab === 'quality'
				? !tr
					? s.switching
					: s.method === 'direct'
					? [t('mediaservers.player.directPlay'), tr?.video].filter(Boolean).join(' · ')
					: tr?.remux
						? [t('mediaservers.player.remuxing'), tr?.video].filter(Boolean).join(' · ')
						: [t('mediaservers.player.transcoding', { n: Math.round((tr?.max_bitrate ?? 0) / 1e5) / 10 }), tr?.video].filter(Boolean).join(' · ')
				: t('mediaservers.player.profileFoot')
	);
	let head = $state<HTMLElement>();
	$effect(() => {
		head?.focus();
	});
	function key(e: KeyboardEvent) {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		const at = TABS.findIndex(([k]) => k === tab);
		const next = TABS[(at + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
		e.preventDefault();
		s.open = next;
		queueMicrotask(() => (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
	}
</script>

<aside class="panel" aria-label={heading} data-testid="player-settings">
	<header>
		<h2 bind:this={head} tabindex="-1">{heading}</h2>
		<button type="button" class="x" aria-label={t('mediaservers.player.closePanel')} title={t('mediaservers.player.closePanel')} onclick={onclose} data-testid="player-settings-close"><PlayerIcon name="close" size={20} /></button>
	</header>
	<div class="tabs" role="tablist" tabindex="-1" onkeydown={key}>
		{#each TABS as [k, words] (k)}
			<button type="button" role="tab" aria-selected={tab === k} tabindex={tab === k ? 0 : -1} class:on={tab === k} onclick={() => (s.open = k)} data-testid="player-tab-{k}">{t(words)}{#if k === 'info' && tab !== 'info' && s.warned}<span class="dot" data-testid="player-info-dot"></span>{/if}</button>
		{/each}
	</div>
	{#if note}<p class="note" data-testid="player-settings-note"><PlayerIcon name="info" size={18} /><span>{note}</span></p>{/if}
	<div class="list" role="tabpanel">
		{#if tab === 'info'}
			<ul class="notices">
				{#each s.notices as n (n.key)}
					<li class="card {n.kind}" data-testid="player-notice-{n.id}">
						<p class="head"><span class="mark"><PlayerIcon name={n.kind === 'warn' ? 'warn' : n.kind === 'ok' ? 'ok' : 'info'} size={20} /></span><b>{n.title}</b></p>
						<p class="body">{n.body}</p>
						{#if n.facts.length}<dl>{#each n.facts as [k, v] (k)}<dt>{k}</dt><dd>{v}</dd>{/each}</dl>{/if}
						{#if n.hint}<p class="hint">{n.hint}</p>{/if}
						{#if n.retry}<button type="button" class="again" disabled={trying} onclick={retry} data-testid="player-notice-retry">{t(trying ? 'mediaservers.player.info.trying' : 'mediaservers.player.info.tryAgain')}</button>{/if}
					</li>
				{:else}
					<li class="empty">{t('mediaservers.player.info.none')}</li>
				{/each}
			</ul>
		{:else if !tr && (tab === 'subs' || tab === 'audio')}
			<p class="empty">{t('mediaservers.player.noTracks')}</p>
		{:else}
			<ul>
				{#each rows as r (r.key)}
					<li>
						<button type="button" class="row" class:on={r.on} class:slow={r.slow} aria-pressed={r.on} onclick={r.pick} data-testid="player-setting-{tab}-{r.key}">
							<span class="words"><b dir="auto">{r.name}</b>{#if r.line}<small>{r.line}</small>{/if}</span>
							{#if r.on}<span class="tick"><PlayerIcon name="check" size={22} /></span>{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
	<p class="foot">{foot}</p>
</aside>

<style>
	/* Design D's side panel, as the Episodes panel: on the right, the dock narrows beside it. Solid, not frosted: a
	   blur over an HDR video (drawn by the graphics hardware on its own layer) made parts of the panel flicker away. */
	.panel { position: absolute; z-index: 3; top: 16px; right: 16px; bottom: 16px; width: min(376px, calc(100vw - 32px)); box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; padding-bottom: 14px; border-radius: 18px; background: rgb(14 14 20 / 92%); border: 1px solid rgb(255 255 255 / 12%); color: #fff; animation: in 0.22s cubic-bezier(.2, .8, .2, 1) both; will-change: opacity, transform; }
	@keyframes in { from { opacity: 0; transform: translateX(24px); } }
	header { display: flex; align-items: center; gap: 6px; padding: 12px 10px 0 18px; }
	h2 { flex: 1; min-width: 0; margin: 0; font: 600 17px/1.3 var(--font-ui); outline: none; }
	.x { flex: none; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #fff; cursor: pointer; }
	.x:hover { background: rgb(255 255 255 / 14%); }
	button:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.tabs { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; margin: 0 14px; padding: 4px; border-radius: 12px; background: rgb(255 255 255 / 8%); }
	.tabs button { position: relative; height: 34px; padding: 0 4px; border: 0; border-radius: 9px; background: transparent; color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.tabs button:hover { background: rgb(255 255 255 / 10%); }
	.tabs button.on { background: #fff; color: #111; }
	.dot { position: absolute; top: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: #ffb224; }
	/* Info (W4): one card a notice; warnings in amber. */
	.notices { gap: 10px; padding-right: 4px; }
	.card { display: grid; gap: 8px; padding: 14px; border-radius: 12px; background: rgb(255 255 255 / 5%); border: 1px solid rgb(255 255 255 / 8%); }
	.card.warn { background: rgb(255 178 36 / 10%); border-color: rgb(255 178 36 / 28%); }
	.card p { margin: 0; }
	.head { display: flex; align-items: center; gap: 10px; }
	.head b { font: 600 14px/1.3 var(--font-ui); }
	.mark { flex: none; display: grid; color: #7aa7ff; }
	.warn .mark { color: #ffb224; }
	.ok .mark { color: #5fd38d; }
	.body { font: 400 13px/1.45 var(--font-ui); color: rgb(255 255 255 / 80%); }
	dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font: 400 12px/1.45 var(--font-ui); }
	dt { color: rgb(255 255 255 / 60%); }
	dd { margin: 0; color: rgb(255 255 255 / 88%); overflow-wrap: anywhere; }
	.hint { font: 400 12px/1.45 var(--font-ui); color: rgb(255 255 255 / 66%); }
	.again { justify-self: start; height: 32px; padding: 0 14px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 999px; background: transparent; color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.again:hover { background: rgb(255 255 255 / 10%); }
	.again:disabled { opacity: 0.6; cursor: default; }
	.note { display: flex; gap: 10px; align-items: center; margin: 0 14px; padding: 10px 12px; border-radius: 12px; background: rgb(255 255 255 / 6%); font: 400 13px/1.4 var(--font-ui); color: rgb(255 255 255 / 80%); }
	.note :global(svg) { flex: none; }
	.list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 6px 0 10px; }
	/* The HolyArrs pill scroll bar, in white for the dark panel (as the Episodes panel). */
	.list::-webkit-scrollbar { width: 12px; background: transparent; }
	.list::-webkit-scrollbar-track { margin: 4px; border: 3px solid transparent; border-radius: 12px; background: rgb(255 255 255 / 6%) padding-box; }
	.list::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
	.list::-webkit-scrollbar-thumb { border: 3px solid transparent; border-radius: 12px; background: rgb(255 255 255 / 26%) padding-box; }
	.list::-webkit-scrollbar-thumb:hover { background: rgb(255 255 255 / 40%) padding-box; }
	@supports not selector(::-webkit-scrollbar) { .list { scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / 24%) transparent; } }
	ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
	.row { width: 100%; min-height: 52px; display: flex; align-items: center; gap: 12px; padding: 6px 12px; border: 0; border-radius: 10px; background: transparent; color: inherit; text-align: start; cursor: pointer; }
	.row:hover { background: rgb(255 255 255 / 8%); }
	.row.on { background: rgb(255 255 255 / 10%); }
	.row.slow { opacity: 0.5; }
	.row.slow small { color: #ffb4a8; opacity: 1; }
	.words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
	b { font: 500 15px/1.3 var(--font-ui); }
	small { font: 400 12px/1.3 var(--font-ui); opacity: 0.66; }
	.tick { flex: none; display: grid; color: #e5484d; }
	.empty { margin: 16px 6px; font: 400 14px/1.5 var(--font-ui); opacity: 0.75; }
	.foot { margin: 0 18px; font: 400 12px/1.5 var(--font-ui); color: rgb(255 255 255 / 60%); }
	@media (max-width: 640px) { .panel { top: 8px; right: 8px; bottom: 8px; width: calc(100vw - 16px); } }
	@media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
</style>
