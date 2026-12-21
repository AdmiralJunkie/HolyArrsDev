<script lang="ts">
	// The player's controls: the web app's design B (the Floating dock) at TV size. One frosted pill along the
	// bottom: Play/Pause (white), back and forward 10 seconds, the time played, the progress bar, the time left.
	// The progress bar shows the intro, recap and credits as lighter bands. During an intro or a recap an outlined
	// Skip pill (filling as the part runs) sits after the time played. With the controls hidden the dock shrinks to
	// that Skip pill alone, with the time left in the part beside it (the web app's L2).
	//
	// The remote (Player.svelte moves focus): the progress bar has focus first, where Left and Right seek and OK
	// pauses; Down goes to the buttons, Left and Right then move along them and Up goes back to the bar. After the
	// time left: Episodes (a show's), Subtitles and audio, and Settings, which open the side panels (EpisodesPanel,
	// SettingsPanel); the dock narrows beside an open one.
	import { clock } from '../lib/format.ts';
	import Icon from './Icon.svelte';
	import { through, type Part } from './parts.ts';

	let {
		playing,
		time,
		shown,
		length,
		buffered,
		marks = [],
		skip = null,
		stub = false,
		side = false,
		panel = null,
		ontoggle,
		onback,
		onforward,
		onskip,
		onepisodes,
		onsubtitles,
		onsettings,
		warn = false
	}: {
		playing: boolean;
		time: number;
		shown: number;
		length: number;
		buffered: number;
		marks?: Part[];
		skip?: Part | null;
		stub?: boolean;
		side?: boolean;
		panel?: 'episodes' | 'subtitles' | 'settings' | null;
		ontoggle: () => void;
		onback: () => void;
		onforward: () => void;
		onskip: () => void;
		onepisodes?: () => void;
		onsubtitles: () => void;
		onsettings: () => void;
		/** A stream warning not yet seen in Info: an amber dot on Settings. */
		warn?: boolean;
	} = $props();

	const pct = (s: number) => (length > 0 ? Math.min(100, Math.max(0, (s / length) * 100)) : 0);
	const left = $derived(Math.max(0, length - shown));
	const markWords = { intro: 'Intro', recap: 'Recap', credits: 'Credits' } as const;
	const tipMark = $derived(marks.filter((m) => shown >= m.from && shown < m.to)[0]);
	const seeking = $derived(Math.abs(shown - time) > 0.5);
	const skipWords = $derived(skip && skip.kind === 'recap' ? 'Skip recap' : 'Skip intro');
	const partLeft = $derived(skip ? (skip.kind === 'recap' ? 'Recap' : 'Intro') + ' · ' + clock(Math.max(0, skip.to - time)) + ' left' : '');
</script>

{#if stub && skip}
	<div class="dock stub" role="group" aria-label="Skip">
		<span class="lab">{partLeft}</span>
		<button type="button" class="skipb" data-dock="skip" onclick={onskip}>
			<span class="fill" style="width: {through(skip, time) * 100}%"></span>
			<span class="words">{skipWords}</span>
		</button>
	</div>
{:else}
	<div class="dock" class:side role="group" aria-label="Player controls">
		<button type="button" class="b main" data-dock="button" aria-label={playing ? 'Pause' : 'Play'} onclick={ontoggle}><Icon name={playing ? 'pause' : 'play'} /></button>
		<button type="button" class="b" data-dock="button" aria-label="Back 10 seconds" onclick={onback}><Icon name="back10" size={42} /></button>
		<button type="button" class="b" data-dock="button" aria-label="Forward 10 seconds" onclick={onforward}><Icon name="forward10" size={42} /></button>
		<span class="time">{clock(shown)}</span>
		{#if skip}
			<button type="button" class="skipb inrow" data-dock="button" data-skip onclick={onskip}>
				<span class="fill" style="width: {through(skip, time) * 100}%"></span>
				<span class="words">{skipWords}</span>
			</button>
		{/if}
		<div class="scrub" class:seeking tabindex="0" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(shown)} data-dock="scrub">
			<span class="track">
				<span class="buf" style="width: {pct(buffered)}%"></span>
				{#each marks as m (m.kind)}
					<span class="mark" style="left: {pct(m.from)}%; width: {pct(m.to) - pct(m.from)}%"></span>
				{/each}
				<span class="done" style="width: {pct(shown)}%"></span>
			</span>
			<span class="knob" style="left: {pct(shown)}%"></span>
			{#if seeking && length > 0}
				<span class="tip" style="left: {Math.min(96, Math.max(4, pct(shown)))}%">{clock(shown)}{#if tipMark}{' · '}{markWords[tipMark.kind]}{/if}</span>
			{/if}
		</div>
		<span class="time left">-{clock(left)}</span>
		{#if onepisodes}
			<button type="button" class="b" class:on={panel === 'episodes'} data-dock="button" data-panel="episodes" aria-label="Episodes" aria-expanded={panel === 'episodes'} onclick={onepisodes}><Icon name="episodes" /></button>
		{/if}
		<button type="button" class="b" class:on={panel === 'subtitles'} data-dock="button" data-panel="subtitles" aria-label="Subtitles and audio" aria-expanded={panel === 'subtitles'} onclick={onsubtitles}><Icon name="subtitles" /></button>
		<button type="button" class="b" class:on={panel === 'settings'} data-dock="button" data-panel="settings" aria-label={warn ? 'Playback settings, a notice to see' : 'Playback settings'} aria-expanded={panel === 'settings'} onclick={onsettings}><Icon name="settings" />{#if warn}<span class="warn-dot"></span>{/if}</button>
	</div>
{/if}

<style>
	/* The web app's dock at 1.6 times its size: 1000 by 62 px there, 1600 by 100 here. */
	.dock {
		position: absolute;
		left: 50%;
		bottom: 45px;
		transform: translateX(-50%);
		width: 1600px;
		max-width: calc(100% - 64px);
		height: 100px;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		padding: 0 26px 0 14px;
		border-radius: 50px;
		background: rgb(18 18 26 / 74%);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
		/* Both ways: narrowing beside a panel and growing back when it closes. */
		transition:
			left 0.3s ease,
			width 0.3s ease;
	}
	.dock > * {
		margin-right: 10px;
	}
	.dock > *:last-child {
		margin-right: 0;
	}
	/* A side panel is open: the dock narrows into the screen beside it, as in the web app. */
	.dock.side {
		left: 641px;
		width: 1218px;
	}
	.dock.stub {
		width: auto;
		transition: none;
		padding: 0 14px 0 29px;
	}
	.dock.stub .lab {
		margin-right: 24px;
	}
	.b {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 70px;
		height: 70px;
		border-radius: 50%;
		background: transparent;
		color: inherit;
		transition:
			transform 0.15s ease,
			background-color 0.15s ease;
	}
	.b.on {
		background: rgb(255 255 255 / 14%);
	}
	.b:focus {
		background: rgb(255 255 255 / 22%);
		box-shadow: 0 0 0 4px #ffffff;
		transform: scale(1.08);
	}
	.main {
		background: #ffffff;
		color: #111111;
	}
	.main:focus {
		background: #ffffff;
		box-shadow:
			0 0 0 4px rgb(18 18 26 / 90%),
			0 0 0 8px #ffffff;
	}
	.time {
		flex: none;
		margin: 0 10px;
		font-size: 21px;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	.left {
		color: rgb(255 255 255 / 75%);
	}
	.scrub {
		position: relative;
		flex: 1 1 auto;
		min-width: 100px;
		height: 46px;
		display: flex;
		align-items: center;
		border-radius: 23px;
	}
	.track {
		position: relative;
		width: 100%;
		height: 6px;
		border-radius: 3px;
		background: rgb(255 255 255 / 22%);
		overflow: hidden;
		transition: height 0.12s;
	}
	.scrub:focus .track {
		height: 10px;
		border-radius: 5px;
	}
	.buf,
	.done,
	.mark {
		position: absolute;
		top: 0;
		bottom: 0;
	}
	.buf,
	.done {
		left: 0;
		border-radius: 5px;
	}
	.buf {
		background: rgb(255 255 255 / 38%);
	}
	.mark {
		background: rgb(255 255 255 / 55%);
	}
	.done {
		background: #e5484d;
	}
	.knob {
		position: absolute;
		top: 50%;
		width: 20px;
		height: 20px;
		margin: -10px 0 0 -10px;
		border-radius: 50%;
		background: #ffffff;
		box-shadow: 0 2px 10px rgb(0 0 0 / 45%);
		transition: transform 0.12s;
	}
	.scrub:focus .knob {
		transform: scale(1.4);
		box-shadow:
			0 0 0 4px rgb(18 18 26 / 80%),
			0 2px 10px rgb(0 0 0 / 45%);
	}
	.tip {
		position: absolute;
		bottom: 48px;
		transform: translateX(-50%);
		padding: 6px 13px;
		border-radius: 10px;
		background: rgb(0 0 0 / 78%);
		font-size: 20px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	/* Skip: the outlined pill, in capitals, filling from the left as the part runs. */
	.skipb {
		position: relative;
		flex: none;
		height: 46px;
		box-sizing: border-box;
		padding: 0 22px;
		border: 2px solid rgb(255 255 255 / 85%);
		border-radius: 23px;
		overflow: hidden;
		background: rgb(0 0 0 / 18%);
		color: #ffffff;
		font-size: 16px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		white-space: nowrap;
		transition: transform 0.15s ease;
	}
	.skipb:focus {
		box-shadow: 0 0 0 3px #ffffff;
		transform: scale(1.06);
	}
	.fill {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		background: rgb(255 255 255 / 18%);
		transition: width 0.25s linear;
	}
	.words {
		position: relative;
	}
	.lab {
		margin-right: 16px;
		white-space: nowrap;
		color: rgb(255 255 255 / 75%);
		font-size: 21px;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	/* A stream warning not yet seen (notices.ts): an amber dot on Settings, which opens on Info. */
	.warn-dot {
		position: absolute;
		top: 11px;
		right: 11px;
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: #ffb224;
		box-shadow: 0 0 0 3px #12121a;
	}
</style>
