<script lang="ts">
	// The TV player. It starts a play through HolyArrs (the file as it is when
	// the TV can play it, else Jellyfin's converted stream), shows a simple
	// bar over the picture, and takes the remote:
	//   OK: pause or play (or Skip intro, Play next when those show)
	//   Left, Right: back or on 10 seconds (presses add up)
	//   Rewind, Fast forward: 30 seconds; Play, Pause, Stop keys work too
	//   Up, Down: show the bar; Back: stop and go back
	// It reports where I am to Jellyfin every 10 seconds and when I stop, so
	// Resume works here and in Jellyfin's own apps.
	import { onDestroy, onMount } from 'svelte';
	import { clock, epCode, TICKS } from '../lib/format.ts';
	import {
		plainCan,
		reportProgress,
		skipTimes,
		startPlay,
		stopPlay,
		tvCan,
		type EpisodePick,
		type SkipPart,
		type SkipTimes,
		type Started
	} from '../lib/playback.ts';
	import { focus, KEY } from '../lib/remote.ts';
	import { back, keys, swap } from '../lib/screens.svelte.ts';

	let { id, title, startSeconds, server, episode }: { id: number; title: string; startSeconds: number; server?: number; episode?: EpisodePick } = $props();

	type Mode = 'best' | 'plain' | 'transcode';
	type HlsLike = { destroy(): void; loadSource(u: string): void; attachMedia(v: HTMLVideoElement): void; on(ev: string, f: (e: string, d: { fatal?: boolean; type?: string }) => void): void };

	let videoEl: HTMLVideoElement;
	// The video element, kept after the screen closes (bind:this clears its own reference first).
	let video: HTMLVideoElement;
	let hls: HlsLike | null = null;
	let started = $state<Started | null>(null);
	let mode: Mode = 'best';
	let usedBeyond = false;
	let phase = $state<'starting' | 'playing' | 'failed'>('starting');
	let problem = $state('');
	let time = $state(0);
	let duration = $state(0);
	let buffered = $state(0);
	let paused = $state(false);
	let waiting = $state(false);
	let barShown = $state(true);
	let pending = $state<number | null>(null);
	let skip = $state<SkipTimes | null>(null);
	let upNext = $state(false);
	let countdown = $state(10);
	let upNextDone = false;
	let stopped = false;
	let barTimer: ReturnType<typeof setTimeout> | undefined;
	let seekTimer: ReturnType<typeof setTimeout> | undefined;
	let reportTimer: ReturnType<typeof setInterval> | undefined;
	let countTimer: ReturnType<typeof setInterval> | undefined;
	let lastMove = 0;
	let lastTime = -1;
	let watchdog: ReturnType<typeof setInterval> | undefined;
	let skipButton = $state<HTMLElement | null>(null);
	let nextButton = $state<HTMLElement | null>(null);

	const total = $derived(duration > 0 ? duration : started ? started.runtime_ticks / TICKS : 0);
	const shownTime = $derived(pending !== null ? pending : time);
	const epLine = $derived(started && started.episode ? epCode(started.episode) + (started.episode.name ? ' · ' + started.episode.name : '') : '');
	const next = $derived(started ? started.next : null);

	/** The intro or recap playing now, with more than a second of it left. */
	const part = $derived.by(() => {
		if (!skip) return null;
		const end = (p: SkipPart) => (p.end_ticks > 0 ? p.end_ticks / TICKS : total);
		for (const [what, p] of [
			['intro', skip.intro],
			['recap', skip.recap]
		] as [string, SkipPart | null][]) {
			if (p && time >= p.start_ticks / TICKS && time < end(p) - 1) return { what, to: end(p) };
		}
		return null;
	});

	function showBar() {
		barShown = true;
		clearTimeout(barTimer);
		barTimer = setTimeout(() => {
			if (!paused) barShown = false;
		}, 4000);
	}

	function detach() {
		if (hls) {
			hls.destroy();
			hls = null;
		}
		video.removeAttribute('src');
		video.load();
	}

	async function begin(from: number, how: Mode) {
		phase = 'starting';
		problem = '';
		mode = how;
		skip = null;
		try {
			const can = how === 'best' ? await tvCan() : plainCan();
			usedBeyond = !!can.limits;
			const s = await startPlay(id, from * TICKS, { can: how === 'transcode' ? plainCan() : can, transcode: how === 'transcode', server, episode });
			if (stopped) {
				void stopPlay(s.play, from);
				return;
			}
			started = s;
			await attach(s, from);
			skipTimes(s.play).then(
				(t) => (skip = t),
				() => {}
			);
		} catch (e) {
			fail(e instanceof Error && e.message ? e.message : "This didn't start.");
		}
	}

	async function attach(s: Started, from: number) {
		lastTime = -1;
		lastMove = Date.now();
		const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
		if (s.method === 'direct' || nativeHls) {
			video.src = s.url;
			if (from > 0) video.addEventListener('loadedmetadata', () => (video.currentTime = from), { once: true });
		} else {
			const Hls = (await import('hls.js')).default;
			if (!Hls.isSupported()) {
				fail("This TV can't play the converted stream.");
				return;
			}
			const h = new Hls({ startPosition: from > 0 ? from : -1 }) as unknown as HlsLike;
			h.on(Hls.Events.ERROR, (_e, d) => {
				if (d.fatal) void broken();
			});
			h.loadSource(s.url);
			h.attachMedia(video);
			hls = h;
		}
		video.play().catch(() => {});
		phase = 'playing';
		showBar();
	}

	/** The play broke: try the plain stream, then a converted one, then say so. */
	async function broken() {
		if (!started || phase === 'failed') return;
		const at = video.currentTime || time;
		const was = started;
		started = null;
		detach();
		void stopPlay(was.play, at);
		if (mode === 'best' && (usedBeyond || was.method === 'direct')) return begin(at, usedBeyond ? 'plain' : 'transcode');
		if (mode === 'plain' && was.method === 'direct') return begin(at, 'transcode');
		fail("The film stopped and didn't recover.");
	}

	function fail(why: string) {
		phase = 'failed';
		problem = why;
		requestAnimationFrame(() => focus(document.querySelector<HTMLElement>('.failed [data-nav]')));
	}

	function seekBy(delta: number) {
		if (!started) return;
		const from = pending !== null ? pending : video.currentTime;
		pending = Math.max(0, Math.min(Math.max(0, total - 2), from + delta));
		showBar();
		clearTimeout(seekTimer);
		seekTimer = setTimeout(() => {
			if (pending !== null) video.currentTime = pending;
			pending = null;
		}, 700);
	}

	function toggle() {
		if (!started) return;
		if (video.paused) video.play().catch(() => {});
		else video.pause();
		showBar();
	}

	async function leave() {
		if (stopped) return;
		stopped = true;
		const s = started;
		const at = video ? video.currentTime : 0;
		if (s) await stopPlay(s.play, at);
		back();
	}

	function playNext() {
		if (!started || !next) return;
		const s = started;
		stopped = true;
		void stopPlay(s.play, video.currentTime);
		swap({ name: 'player', id, title, startSeconds: 0, server: s.server, episode: { season: next.season, episode: next.episode } });
	}

	function showUpNext() {
		if (upNextDone || !next) return;
		upNextDone = true;
		upNext = true;
		countdown = 10;
		countTimer = setInterval(() => {
			countdown -= 1;
			if (countdown <= 0) {
				clearInterval(countTimer);
				playNext();
			}
		}, 1000);
		requestAnimationFrame(() => focus(nextButton));
	}

	function cancelUpNext() {
		clearInterval(countTimer);
		upNext = false;
		void leave();
	}

	function skipPart() {
		if (part) video.currentTime = part.to;
	}

	function key(e: KeyboardEvent): boolean {
		const code = e.keyCode;
		if (code === KEY.back || code === KEY.escape || code === KEY.backspace) {
			if (upNext) cancelUpNext();
			else void leave();
			return true;
		}
		if (code === KEY.stop) {
			void leave();
			return true;
		}
		if (phase === 'failed' || upNext) return false; // the buttons there take OK and the arrows
		const onButton = document.activeElement instanceof HTMLButtonElement && document.activeElement.isConnected;
		switch (code) {
			case KEY.ok:
				if (onButton) return false;
				toggle();
				return true;
			case KEY.play:
				video.play().catch(() => {});
				showBar();
				return true;
			case KEY.pause:
				video.pause();
				showBar();
				return true;
			case KEY.playPause:
				toggle();
				return true;
			case KEY.left:
				if (onButton) (document.activeElement as HTMLElement).blur();
				seekBy(-10);
				return true;
			case KEY.right:
				if (onButton) (document.activeElement as HTMLElement).blur();
				seekBy(10);
				return true;
			case KEY.rewind:
				seekBy(-30);
				return true;
			case KEY.forward:
				seekBy(30);
				return true;
			case KEY.up:
			case KEY.down:
				showBar();
				if (part && skipButton) focus(skipButton);
				return true;
		}
		return false;
	}

	onMount(() => {
		video = videoEl;
		keys.handler = key;
		video.addEventListener('timeupdate', () => {
			time = video.currentTime;
			if (video.buffered.length) buffered = video.buffered.end(video.buffered.length - 1);
			if (skip && skip.credits && next && time >= skip.credits.start_ticks / TICKS && time > 60) showUpNext();
		});
		video.addEventListener('durationchange', () => {
			if (isFinite(video.duration)) duration = video.duration;
		});
		video.addEventListener('pause', () => {
			paused = true;
			barShown = true;
			if (started) reportProgress(started.play, video.currentTime, true, 'pause');
		});
		video.addEventListener('play', () => {
			paused = false;
			showBar();
			if (started) reportProgress(started.play, video.currentTime, false, 'unpause');
		});
		video.addEventListener('waiting', () => (waiting = true));
		video.addEventListener('playing', () => (waiting = false));
		video.addEventListener('error', () => void broken());
		video.addEventListener('ended', () => {
			if (next) {
				if (!upNext) showUpNext();
			} else void leave();
		});
		reportTimer = setInterval(() => {
			if (started && !video.paused) reportProgress(started.play, video.currentTime, false, 'timeupdate');
		}, 10000);
		// No picture for 20 seconds while meant to be playing: treat it as broken.
		watchdog = setInterval(() => {
			if (!started || phase !== 'playing' || video.paused || pending !== null) {
				lastMove = Date.now();
				return;
			}
			if (video.currentTime !== lastTime) {
				lastTime = video.currentTime;
				lastMove = Date.now();
			} else if (Date.now() - lastMove > 20000) {
				lastMove = Date.now();
				void broken();
			}
		}, 2000);
		void begin(startSeconds, 'best');
	});

	onDestroy(() => {
		keys.handler = null;
		clearTimeout(barTimer);
		clearTimeout(seekTimer);
		clearInterval(reportTimer);
		clearInterval(countTimer);
		clearInterval(watchdog);
		if (!stopped && started) void stopPlay(started.play, video.currentTime);
		if (hls) hls.destroy();
	});

	// An intro or recap starting: put focus on its Skip button, so OK skips it.
	$effect(() => {
		if (part && skipButton && !upNext) focus(skipButton);
	});
</script>

<div class="player" class:bare={!barShown && phase === 'playing'}>
	<video bind:this={videoEl} playsinline></video>

	{#if phase === 'starting' || waiting}
		<div class="spinner" aria-label="Loading"></div>
	{/if}

	<div class="top">
		<div class="name">{title}</div>
		{#if epLine}<div class="ep muted">{epLine}</div>{/if}
	</div>

	{#if phase === 'playing' && !upNext}
		<div class="bottom">
			<div class="times">
				<span>{clock(shownTime)}</span>
				<span class="muted">{total > 0 ? '-' + clock(total - shownTime) : ''}</span>
			</div>
			<div class="track">
				<div class="buf" style="width: {total > 0 ? Math.min(100, (buffered / total) * 100) : 0}%"></div>
				<div class="done" style="width: {total > 0 ? Math.min(100, (shownTime / total) * 100) : 0}%"></div>
				<div class="knob" style="left: {total > 0 ? Math.min(100, (shownTime / total) * 100) : 0}%"></div>
			</div>
			<div class="hint muted">{paused ? 'Paused · ' : ''}OK {paused ? 'play' : 'pause'} · ◀ ▶ 10 seconds · Back to stop</div>
		</div>
	{/if}

	{#if part && !upNext}
		<button class="btn skip" data-nav bind:this={skipButton} onclick={skipPart}>Skip {part.what}</button>
	{/if}

	{#if upNext && next}
		<div class="next" data-nav-modal>
			<div class="label muted">Next · {epCode(next)}</div>
			<div class="nname">{next.name || epCode(next)}</div>
			<div class="acts">
				<button class="btn" data-nav bind:this={nextButton} onclick={playNext}>▶ Play now ({countdown})</button>
				<button class="btn" data-nav onclick={cancelUpNext}>Cancel</button>
			</div>
		</div>
	{/if}

	{#if phase === 'failed'}
		<div class="failed" data-nav-modal>
			<p>{problem}</p>
			<button class="btn" data-nav onclick={() => begin(time, 'transcode')}>Try again</button>
			<button class="btn" data-nav onclick={leave}>Back</button>
		</div>
	{/if}
</div>

<style>
	.player {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: #000000;
		z-index: 10;
	}
	video {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: #000000;
	}
	.top,
	.bottom {
		position: absolute;
		left: 0;
		right: 0;
		padding: 0 96px;
		transition: opacity 0.3s ease;
	}
	.top {
		top: 0;
		padding-top: 56px;
		padding-bottom: 80px;
		background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0));
	}
	.bottom {
		bottom: 0;
		padding-top: 120px;
		padding-bottom: 56px;
		background: linear-gradient(0deg, rgba(0, 0, 0, 0.8), rgba(0, 0, 0, 0));
	}
	.bare .top,
	.bare .bottom {
		opacity: 0;
	}
	.name {
		font-size: 44px;
		font-weight: 700;
	}
	.ep {
		font-size: 30px;
		margin-top: 6px;
	}
	.times {
		display: flex;
		justify-content: space-between;
		font-size: 30px;
		margin-bottom: 16px;
	}
	.track {
		position: relative;
		height: 10px;
		border-radius: 5px;
		background: rgba(255, 255, 255, 0.2);
	}
	.buf,
	.done {
		position: absolute;
		top: 0;
		left: 0;
		bottom: 0;
		border-radius: 5px;
	}
	.buf {
		background: rgba(255, 255, 255, 0.38);
	}
	.done {
		background: #e5484d;
	}
	.knob {
		position: absolute;
		top: -9px;
		width: 28px;
		height: 28px;
		margin-left: -14px;
		border-radius: 14px;
		background: #ffffff;
	}
	.hint {
		margin-top: 22px;
		font-size: 24px;
	}
	.skip {
		position: absolute;
		right: 96px;
		bottom: 230px;
		margin-right: 0;
		background: rgba(0, 0, 0, 0.55);
		border: 2px solid rgba(255, 255, 255, 0.85);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.skip:focus {
		background: #ffffff;
		color: #0b0b10;
	}
	.next {
		position: absolute;
		right: 96px;
		bottom: 96px;
		width: 640px;
		padding: 36px;
		border-radius: 24px;
		background: rgba(14, 14, 20, 0.88);
		border: 1px solid rgba(255, 255, 255, 0.14);
	}
	.next .label {
		font-size: 26px;
	}
	.nname {
		font-size: 36px;
		font-weight: 600;
		margin: 6px 0 28px;
	}
	.failed {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		background: rgba(0, 0, 0, 0.8);
		text-align: center;
	}
	.failed p {
		max-width: 1100px;
		margin: 0 0 40px;
	}
	.failed .btn {
		margin: 0 0 20px;
	}
	.spinner {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 96px;
		height: 96px;
		margin: -48px 0 0 -48px;
		border-radius: 50%;
		border: 8px solid rgba(255, 255, 255, 0.2);
		border-top-color: #ffffff;
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
