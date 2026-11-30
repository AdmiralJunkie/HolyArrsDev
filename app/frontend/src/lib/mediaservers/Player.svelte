<script lang="ts">
	// HolyArrsDev: the built-in Jellyfin player, steps 2 to 4. Mounted once in the app frame; shows over everything
	// while player.open is set (a Play button sets it). It asks Jellyfin where I stopped this movie and offers to
	// resume there, starts the movie with my own kept Jellyfin sign-in, plays the file as it is when this browser can
	// (direct play; a file it then fails on is played again as a transcode, from the same place), else the HLS stream
	// HolyArrs relays (hls.js where the browser has Media Source, the browser's own HLS otherwise) with the browser's
	// own controls, tells
	// Jellyfin where I am every 10 seconds and on pause, play and seek, and ends the play at the last position when
	// closed, finished or when the page goes, so Jellyfin keeps the resume point and stops transcoding.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { player, closePlayer, forgetPlay } from '#lib/core/trailer/theater.svelte.ts';
	import { loadHls } from '#lib/core/trailer/hls-player.ts';
	import { browserCan, canPlay, clock, offerResume, reportProgress, startPlay, stopPlay, TICKS, whyNot, type ProgressEvent } from './player-api.ts';

	let video = $state<HTMLVideoElement>();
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

	const at = () => (video && Number.isFinite(video.currentTime) ? video.currentTime * TICKS : undefined);

	$effect(() => {
		const open = player.open;
		if (!open) return;
		const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		phase = 'starting';
		error = '';
		stalled = false;
		let gone = false;
		queueMicrotask(() => closeBtn?.focus());
		void (async () => {
			try {
				// Where I stopped last; a failed look just starts from the beginning.
				const p = await canPlay(open.titleId).catch(() => null);
				if (gone) return;
				// My resume point on the server I play from: the one I picked, else the one Play offers first.
				const on = p?.servers?.find((sv) => sv.id === open.server) ?? p?.servers?.find((sv) => sv.id === p.server);
				const here = on ? { playable: true, resume_ticks: on.resume_ticks, runtime_ticks: on.runtime_ticks } : p;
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
				const s = await startPlay(open.titleId, from, again?.transcode ? { transcode: true, server } : { can: browserCan(), server });
				if (gone) {
					void stopPlay(s.play, s.start_ticks);
					return;
				}
				current = s.play;
				playingOn = s.server;
				// The Library's Play labels name the server I last played from: ask them again.
				forgetPlay();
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

	/** Ends this play and starts the movie again at from, without asking. */
	function again(from: number, transcode: boolean) {
		const open = player.open;
		if (!open) return;
		next = { from, transcode };
		player.open = { ...open, server: open.server ?? playingOn };
	}

	/** After a stall: start the movie again at 0:00. */
	function fromBeginning() {
		again(0, false);
	}

	function finish() {
		clearTimeout(watchdog);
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
		}
	}
</script>

<svelte:window onkeydown={onkey} onpagehide={() => current && void stopPlay(current, at())} />

{#if player.open}
	<div class="player" role="dialog" aria-modal="true" aria-label={t('mediaservers.player.playTitle', { title: player.open.title })} data-testid="player">
		<!-- svelte-ignore a11y_media_has_caption -->
		<video
			bind:this={video}
			class="video"
			controls
			playsinline
			data-testid="player-video"
			{ontimeupdate}
			onpause={() => !video?.ended && send('pause')}
			onplay={() => lastSent && send('unpause')}
			onseeked={() => send('timeupdate')}
			onended={closePlayer}
		></video>
		<div class="top">
			<button bind:this={closeBtn} type="button" class="close" aria-label={t('mediaservers.player.close')} title={t('mediaservers.player.close')} onclick={closePlayer} data-testid="player-close"><Icon name="back" size={22} /></button>
			<span class="name" dir="auto">{player.open.title}</span>
		</div>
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
	.top { position: absolute; inset: 0 0 auto 0; display: flex; align-items: center; gap: 12px; padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 24px; background: linear-gradient(rgb(0 0 0 / 0.6), transparent); pointer-events: none; }
	.close { pointer-events: auto; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; border: 0; background: rgb(255 255 255 / 0.14); color: #fff; cursor: pointer; }
	.close:hover { background: rgb(255 255 255 / 0.24); }
	.close:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.name { font: var(--t-headline); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.note { position: absolute; margin: 0; padding: 0 24px; text-align: center; font: var(--t-body); }
	.failed, .ask { display: grid; gap: 16px; justify-items: center; max-width: 480px; }
	.ask { background: rgb(0 0 0 / 0.7); padding: 24px; border-radius: 16px; }
	.choices { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
</style>
