<script lang="ts">
	// HolyArrsDev: the built-in Jellyfin player, steps 2 to 4. Mounted once in the app frame; shows over everything
	// while player.open is set (a Play button sets it). It asks Jellyfin where I stopped this movie and offers to
	// resume there, starts the movie with my own kept Jellyfin sign-in, plays the file as it is when this browser can
	// (direct play; a file it then fails on is played again as a transcode, from the same place), else the HLS stream
	// HolyArrs relays (hls.js where the browser has Media Source, the browser's own HLS otherwise), tells
	// Jellyfin where I am every 10 seconds and on pause, play and seek, and ends the play at the last position when
	// closed, finished or when the page goes, so Jellyfin keeps the resume point and stops transcoding.
	// Shows (step 5) play an episode: the one asked for (player.open.episode), else my next one, named under the
	// show's name. Next episode starts the one after it; when an episode ends, an Up next card counts down 10 seconds
	// and plays it (Play now starts it at once, Cancel stays on the finished episode).
	// Its own controls (design B, the Floating dock: PlayerDock) replace the browser's; they and the title chip fade
	// after 3 seconds of playing untouched and come back on any move, tap or key. Keys: Space or K plays and
	// pauses, the arrows (or J and L) skip 10 seconds and change the volume, M mutes, F goes full screen. While the
	// video is in picture in picture, the player says so and offers to bring it back (P4).
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { player, closePlayer, forgetPlay } from '#lib/core/trailer/theater.svelte.ts';
	import { loadHls } from '#lib/core/trailer/hls-player.ts';
	import { playerClosed } from './episode-play.ts';
	import PlayerDock from './PlayerDock.svelte';
	import PlayerIcon from './PlayerIcon.svelte';
	import { PlayerMedia } from './player-media.svelte.ts';
	import { controlKey } from './player-controls.ts';
	import { browserCan, canPlay, clock, epCode, epLine, offerResume, reportProgress, startPlay, stopPlay, TICKS, whyNot, type Episode, type ProgressEvent } from './player-api.ts';

	let video = $state<HTMLVideoElement>();
	let root = $state<HTMLDivElement>();
	const media = new PlayerMedia();
	// The controls show; they fade after 3 seconds of playing untouched (never while paused or over the dock).
	let awake = $state(true);
	let overDock = false;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let closeBtn = $state<HTMLButtonElement>();
	let phase = $state<'starting' | 'asking' | 'playing' | 'failed'>('starting');
	// The stream didn't start in time: the failure offers the beginning too.
	let stalled = $state(false);
	// Set to start again without the resume question: from the beginning after a stall, or as a transcode from where
	// a file played as it is failed.
	let next: { from: number; transcode: boolean } | null = null;
	let watchdog: ReturnType<typeof setTimeout> | undefined;
	let started = false;
	let startedFrom = 0;
	let error = $state('');
	let resumeAt = $state(0);
	let current: string | null = null;
	// The server the play is on, so starting again (from the beginning, or as a transcode) stays there.
	let playingOn: number | undefined;
	let detach: (() => void) | null = null;
	let lastSent = 0;
	// Picks where to start while asking; null while not asking.
	let choose: ((ticks: number) => void) | null = null;
	// A show's episode playing, the one after it, and the Up next card's countdown once an episode has ended.
	let nowEp = $state<Episode | null>(null);
	let upNext = $state<Episode | null>(null);
	let showNext = $state(false);
	let countdown = $state(0);
	let countTimer: ReturnType<typeof setInterval> | undefined;
	const UP_NEXT_SECONDS = 10;

	const at = () => (video && Number.isFinite(video.currentTime) ? video.currentTime * TICKS : undefined);

	$effect(() => {
		const open = player.open;
		if (!open) return;
		const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		phase = 'starting';
		error = '';
		stalled = false;
		nowEp = null;
		upNext = null;
		media.fallback = 0;
		let gone = false;
		queueMicrotask(() => closeBtn?.focus());
		void (async () => {
			try {
				// Where I stopped last; a failed look just starts from the beginning.
				const p = await canPlay(open.titleId, open.episode).catch(() => null);
				if (gone) return;
				// My resume point on the server I play from: the one I picked, else the one Play offers first.
				const on = p?.servers?.find((sv) => sv.id === open.server) ?? p?.servers?.find((sv) => sv.id === p.server);
				const here = on ? { playable: true, resume_ticks: on.resume_ticks, runtime_ticks: on.runtime_ticks } : p;
				// The progress bar's length while a stream doesn't give its own.
				media.fallback = (here?.runtime_ticks ?? 0) / TICKS;
				// A show: the episode that server plays (asked for, else my next one), named while it starts.
				nowEp = on?.episode ?? p?.episode ?? null;
				const episode = open.episode ?? (nowEp ? { season: nowEp.season, episode: nowEp.episode } : undefined);
				const again = next;
				next = null;
				let from = again?.from ?? 0;
				if (here && offerResume(here) && !again) {
					resumeAt = here.resume_ticks ?? 0;
					phase = 'asking';
					from = await new Promise<number>((done) => (choose = done));
					choose = null;
					if (gone) return;
					phase = 'starting';
				}
				const server = open.server ?? on?.id;
				const s = await startPlay(open.titleId, from, again?.transcode ? { transcode: true, server, episode } : { can: browserCan(), server, episode });
				if (gone) {
					void stopPlay(s.play, s.start_ticks);
					return;
				}
				current = s.play;
				playingOn = s.server;
				// The Library's Play labels name the server I last played from: ask them again.
				forgetPlay();
				// A show: the episode playing, and the one after it for Next episode and Up next.
				nowEp = s.episode ?? nowEp;
				upNext = s.next ?? null;
				await attach(s.url, s.method, s.start_ticks / TICKS, () => gone);
			} catch (e) {
				if (!gone) {
					phase = 'failed';
					error = whyNot(e);
				}
			}
		})();
		return () => {
			gone = true;
			finish();
			returnTo?.focus();
		};
	});

	// The controls follow the video while it is there.
	$effect(() => {
		if (video) return media.attach(video);
	});

	// Paused (or not playing yet): the controls stay. Playing: they fade after 3 seconds untouched.
	$effect(() => {
		if (media.playing) poke();
		else {
			clearTimeout(hideTimer);
			awake = true;
		}
	});

	function poke() {
		awake = true;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => {
			if (media.playing && !overDock) awake = false;
		}, 3000);
	}

	/** A mouse click on the picture plays or pauses; a tap shows the controls, or hides them while they show. */
	function tapVideo(e: PointerEvent) {
		if (phase !== 'playing' || e.button > 0) return;
		if (e.pointerType === 'mouse') {
			media.toggle();
			poke();
		} else if (awake && media.playing) {
			clearTimeout(hideTimer);
			awake = false;
		} else poke();
	}

	async function attach(url: string, method: 'direct' | 'transcode', startAt: number, gone: () => boolean) {
		const v = video;
		if (!v) return;
		if (method === 'direct') {
			// The file as it is: the browser seeks by asking for ranges. If it can't play it after all, play it again
			// as a transcode from where it got to.
			const failed = () => {
				if (gone()) return;
				const ticks = (v.currentTime > 0 ? v.currentTime : startAt) * TICKS;
				again(ticks, true);
			};
			if (startAt > 0) v.addEventListener('loadedmetadata', () => (v.currentTime = startAt), { once: true });
			v.addEventListener('error', failed, { once: true });
			v.src = url;
			detach = () => {
				v.removeEventListener('error', failed);
				v.removeAttribute('src');
				v.load();
			};
			play(v, startAt, gone);
			return;
		}
		const Hls = await loadHls().catch(() => null);
		if (gone()) return;
		if (Hls?.isSupported()) {
			// A movie buffers further ahead than a trailer; it never needs the whole file.
			// The playlist covers the whole movie, so the video's time is the movie's time; a resume starts in it.
			const hls = new Hls({ maxBufferLength: 60, maxMaxBufferLength: 120, backBufferLength: 30, enableWorker: true, startPosition: startAt > 0 ? startAt : -1 });
			let retried = false;
			hls.on(Hls.Events.ERROR, (_e, d) => {
				if (!d.fatal) return;
				if (!retried && d.type === Hls.ErrorTypes.NETWORK_ERROR) {
					retried = true;
					hls.startLoad();
					return;
				}
				if (!retried && d.type === Hls.ErrorTypes.MEDIA_ERROR) {
					retried = true;
					hls.recoverMediaError();
					return;
				}
				phase = 'failed';
				error = t('mediaservers.player.whyStream');
			});
			hls.loadSource(url);
			hls.attachMedia(v);
			detach = () => {
				hls.destroy();
				v.removeAttribute('src');
				v.load();
			};
		} else if (v.canPlayType('application/vnd.apple.mpegurl')) {
			if (startAt > 0) v.addEventListener('loadedmetadata', () => (v.currentTime = startAt), { once: true });
			v.src = url;
			detach = () => {
				v.removeAttribute('src');
				v.load();
			};
		} else {
			phase = 'failed';
			error = t('mediaservers.player.whyBrowser');
			return;
		}
		play(v, startAt, gone);
	}

	function play(v: HTMLVideoElement, startAt: number, gone: () => boolean) {
		phase = 'playing';
		// Starting with sound may need a tap first; the controls are there for it.
		void v.play().catch(() => {});
		// If no picture comes (the time never moves and nothing is ready to show), say so rather than stay black.
		started = false;
		startedFrom = startAt;
		clearTimeout(watchdog);
		watchdog = setTimeout(() => {
			if (gone() || started || (v.paused && v.readyState >= 3)) return;
			stalled = true;
			phase = 'failed';
			error = t('mediaservers.player.whyStalled');
		}, 20_000);
	}

	function pick(ticks: number) {
		choose?.(ticks);
	}

	function send(event: ProgressEvent) {
		const ticks = at();
		if (!current || ticks === undefined || phase !== 'playing') return;
		lastSent = Date.now();
		void reportProgress(current, ticks, video?.paused ?? false, event);
	}

	function ontimeupdate() {
		if (!started && video && !video.paused && Math.abs(video.currentTime - startedFrom) > 0.5) {
			started = true;
			clearTimeout(watchdog);
		}
		if (Date.now() - lastSent >= 10_000) send('timeupdate');
	}

	/** Ends this play and starts the movie (or the same episode) again at from, without asking. */
	function again(from: number, transcode: boolean) {
		const open = player.open;
		if (!open) return;
		next = { from, transcode };
		player.open = { ...open, server: open.server ?? playingOn, ...(nowEp ? { episode: { season: nowEp.season, episode: nowEp.episode } } : {}) };
	}

	/** Plays the episode after this one, on the same server (this play ends where it is, so Jellyfin keeps its place). */
	function playNext() {
		const open = player.open;
		const n = upNext;
		stopCountdown();
		if (!open || !n) return;
		player.open = { ...open, server: open.server ?? playingOn, episode: { season: n.season, episode: n.episode } };
	}

	/** An episode ended: count down to the next one, or close when there is none (a movie, or the last episode). */
	function ended() {
		if (!upNext || phase !== 'playing') {
			closePlayer();
			return;
		}
		showNext = true;
		countdown = UP_NEXT_SECONDS;
		clearInterval(countTimer);
		countTimer = setInterval(() => {
			countdown -= 1;
			if (countdown <= 0) playNext();
		}, 1000);
	}

	function stopCountdown() {
		clearInterval(countTimer);
		countTimer = undefined;
		showNext = false;
	}

	/** After a stall: start the movie again at 0:00. */
	function fromBeginning() {
		again(0, false);
	}

	function finish() {
		clearTimeout(watchdog);
		stopCountdown();
		// The title page's episode cards ask again: resume points and watched marks have moved on.
		playerClosed();
		// The small window would stay behind the closed player.
		media.leavePip();
		// The position first: detaching resets the video's time.
		const ticks = at();
		detach?.();
		detach = null;
		if (current) {
			void stopPlay(current, ticks);
			current = null;
		}
		choose?.(0);
		choose = null;
		lastSent = 0;
	}

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape' && player.open && !document.fullscreenElement) {
			e.preventDefault();
			closePlayer();
			return;
		}
		if (!player.open || phase !== 'playing' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
		const act = controlKey(e.key, e.target);
		if (!act) return;
		e.preventDefault();
		poke();
		media.act(act, root);
	}
</script>

<svelte:window onkeydown={onkey} onpointermove={() => player.open && poke()} onpagehide={() => current && void stopPlay(current, at())} />

{#if player.open}
	<div bind:this={root} class="player" class:idle={!awake} role="dialog" aria-modal="true" aria-label={t('mediaservers.player.playTitle', { title: player.open.title })} data-testid="player">
		<!-- svelte-ignore a11y_media_has_caption -->
		<video
			bind:this={video}
			class="video"
			playsinline
			data-testid="player-video"
			{ontimeupdate}
			onpause={() => !video?.ended && send('pause')}
			onplay={() => lastSent && send('unpause')}
			onseeked={() => send('timeupdate')}
			onended={ended}
			onpointerup={tapVideo}
			ondblclick={() => media.toggleFull(root)}
		></video>
		{#if phase === 'playing' && media.waiting && !media.pip}<span class="spin" role="status" aria-label={t('mediaservers.player.loading')}></span>{/if}
		{#if media.pip}
			<div class="pip-note" role="status" data-testid="player-pip-note">
				<span class="pip-mark"><PlayerIcon name="pip" size={34} /></span>
				<p class="pip-head">{t('mediaservers.player.pipNow')}</p>
				<p class="pip-hint">{t('mediaservers.player.pipHint')}</p>
				<button type="button" class="pip-back" onclick={() => media.togglePip()} data-testid="player-pip-back"><PlayerIcon name="pipBack" size={20} />{t('mediaservers.player.pipBack')}</button>
			</div>
		{/if}
		<div class="top" onpointerenter={() => (overDock = true)} onpointerleave={() => (overDock = false)} role="presentation">
			<span class="title-chip">
			<button bind:this={closeBtn} type="button" class="close" aria-label={t('mediaservers.player.close')} title={t('mediaservers.player.close')} onclick={closePlayer} data-testid="player-close"><Icon name="back" size={22} /></button>
			<span class="titles">
				<span class="name" dir="auto">{player.open.title}</span>
				{#if nowEp}<span class="ep" dir="auto" data-testid="player-episode">{epLine(nowEp)}</span>{/if}
			</span>
			</span>
			{#if upNext && phase === 'playing' && !showNext}
				<button type="button" class="next-ep" aria-label={t('mediaservers.player.nextEpisodeIs', { ep: epLine(upNext) })} title={epLine(upNext)} onclick={playNext} data-testid="player-next"><span>{t('mediaservers.player.nextEpisode')}</span><Icon name="chevronRight" size={18} /></button>
			{/if}
		</div>
		{#if phase === 'playing'}
			<div class="dock-wrap" onpointerenter={() => (overDock = true)} onpointerleave={() => (overDock = false)} onpointermove={poke} role="presentation">
				<PlayerDock {media} {root} />
			</div>
		{/if}
		{#if showNext && upNext}
			<div class="up-next" role="group" aria-label={t('mediaservers.player.upNext')} data-testid="player-up-next">
				<small>{t('mediaservers.player.upNext')}</small>
				<b dir="auto">{epCode(upNext)}{#if upNext.name} · {upNext.name}{/if}</b>
				<span class="count" role="timer" aria-live="off">{t('mediaservers.player.playingIn', { n: countdown })}</span>
				<div class="choices">
					<Button variant="primary" onclick={playNext} data-testid="player-play-now">{t('mediaservers.player.playNow')}</Button>
					<Button variant="secondary" onclick={stopCountdown} data-testid="player-stay">{t('mediaservers.player.cancelNext')}</Button>
				</div>
			</div>
		{/if}
		{#if phase === 'starting'}<p class="note" role="status" data-testid="player-starting">{t('mediaservers.player.starting')}</p>{/if}
		{#if phase === 'asking'}
			<div class="note ask" role="group" aria-label={t('mediaservers.player.resumeAsk')} data-testid="player-resume">
				<p>{t('mediaservers.player.resumeAsk')}</p>
				<div class="choices">
					<Button variant="primary" onclick={() => pick(resumeAt)} data-testid="player-resume-yes">{t('mediaservers.player.resumeFrom', { time: clock(resumeAt) })}</Button>
					<Button variant="secondary" onclick={() => pick(0)} data-testid="player-resume-no">{t('mediaservers.player.fromStart')}</Button>
				</div>
			</div>
		{/if}
		{#if phase === 'failed'}
			<div class="note failed" role="alert" data-testid="player-failed">
				<p>{error}</p>
				<div class="choices">
					{#if stalled}<Button variant="primary" onclick={fromBeginning} data-testid="player-from-start">{t('mediaservers.player.fromStart')}</Button>{/if}
					<Button variant="secondary" onclick={closePlayer}>{t('mediaservers.player.close')}</Button>
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.player { position: fixed; inset: 0; z-index: 90; background: #000; color: #fff; display: grid; place-items: center; }
	.video { width: 100%; height: 100%; object-fit: contain; background: #000; }
	/* Design B: the title in a frosted chip top left; it and the dock fade together while playing untouched. */
	.top { position: absolute; top: calc(env(safe-area-inset-top, 0px) + 20px); left: 20px; right: 20px; display: flex; align-items: center; gap: 12px; pointer-events: none; transition: opacity 0.25s; }
	/* Not ".chip": the app has a global .chip (a 24px status pill with a dot). */
	.title-chip { pointer-events: auto; display: flex; align-items: center; gap: 12px; min-width: 0; max-width: min(720px, 100%); padding: 6px 18px 6px 6px; border-radius: 999px; background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 1px solid rgb(255 255 255 / 12%); }
	.close { flex: none; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; border: 0; background: transparent; color: #fff; cursor: pointer; }
	.close:hover { background: rgb(255 255 255 / 0.14); }
	.close:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.titles { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
	.name { flex: none; max-width: 60%; font: 600 15px/1.3 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.ep { min-width: 0; font: 400 14px/1.3 var(--font-ui); opacity: 0.75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	/* Out of the flow: in the player's centring grid it would take a row and push the video up (seen on phones). */
	.dock-wrap { position: absolute; left: 0; right: 0; bottom: 0; height: 0; transition: opacity 0.25s; }
	.idle { cursor: none; }
	.idle .top, .idle .dock-wrap { opacity: 0; pointer-events: none; }
	.idle .title-chip, .idle .next-ep { pointer-events: none; }
	/* Waiting for the stream: a ring in the middle. */
	.spin { position: absolute; width: 48px; height: 48px; border-radius: 50%; border: 3px solid rgb(255 255 255 / 25%); border-top-color: #fff; animation: spin 0.9s linear infinite; pointer-events: none; }
	@keyframes spin { to { transform: rotate(360deg); } }
	/* P4: the video plays in its own small window; the player says so and offers it back. */
	.pip-note { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 24px; text-align: center; background: #0b0c12; }
	.pip-mark { display: grid; place-items: center; width: 72px; height: 72px; border-radius: 50%; background: rgb(255 255 255 / 10%); }
	.pip-head { margin: 0; font: 600 22px/1.3 var(--font-ui); }
	.pip-hint { margin: 0; max-width: 380px; font: 400 14px/1.5 var(--font-ui); opacity: 0.72; }
	.pip-back { display: inline-flex; align-items: center; gap: 8px; height: 44px; margin-top: 4px; padding: 0 20px 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 15px/1 var(--font-ui); cursor: pointer; }
	.pip-back:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	@media (prefers-reduced-motion: reduce) { .top, .dock-wrap { transition: none; } .spin { animation-duration: 2.4s; } }
	/* Next episode: the close button's frosted look, as a pill on the right. */
	.next-ep { pointer-events: auto; flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 4px; height: 44px; padding: 0 12px 0 16px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 12%); background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); color: #fff; font: 600 14px/1 var(--font-ui); cursor: pointer; }
	.next-ep:hover { background: rgb(255 255 255 / 0.24); }
	.next-ep:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	/* Up next: the resume question's card, in the corner above the dock. */
	.up-next { position: absolute; right: 24px; bottom: calc(env(safe-area-inset-bottom, 0px) + 112px); display: grid; gap: 6px; max-width: min(360px, calc(100vw - 48px)); padding: 18px 20px; border-radius: 16px; background: rgb(0 0 0 / 0.72); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
	.up-next small { font: 600 12px/1 var(--font-ui); letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.7; }
	.up-next b { font: var(--t-headline); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.up-next .count { font: var(--t-footnote); opacity: 0.75; }
	.up-next .choices { justify-content: flex-start; margin-top: 8px; }
	.note { position: absolute; margin: 0; padding: 0 24px; text-align: center; font: var(--t-body); }
	.failed, .ask { display: grid; gap: 16px; justify-items: center; max-width: 480px; }
	.ask { background: rgb(0 0 0 / 0.7); padding: 24px; border-radius: 16px; }
	.choices { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
</style>
