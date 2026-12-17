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
	// and plays it. The end of an episode (design O1 with the Q5/Q6 tag, PlayerEndScreen) lays a card over the video,
	// which keeps playing full size: the next episode with a 10 second countdown, Play now and Cancel (back to the
	// show's page), or, for an aired episode HolyArrs knows the server lacks (player-missing.ts), Go to episode; it comes
	// when the credits start (Jellyfin's Outro media segment, else TheIntroDB's credits), with Watch the credits,
	// else when the episode ends. The intro and recap, from the same places, get a Skip button in the dock and bands
	// on its progress bar; while the controls are hidden the dock shrinks to that button (L2). After a show's last episode a card says so and counts down to closing (G4, PlayerShowEnd).
	// While an episode plays, the Next card (design B, PlayerNextCard) offers the next one. A show's Episodes button
	// (in the dock and on the end screen) opens the Episodes panel (F3, PlayerEpisodes) on the right; the dock
	// narrows beside it, and picking an episode plays it on the same server.
	// Its own controls (design B, the Floating dock: PlayerDock) replace the browser's; they and the title chip fade
	// after 3 seconds of playing untouched and come back on any move, tap or key. Keys: Space or K plays and
	// pauses, the arrows (or J and L) skip 10 seconds and change the volume, M mutes, F goes full screen. While the
	// video is in picture in picture, the player says so and offers to bring it back (P4).
	// A movie gets the same skip times; when its credits start (else when it ends) its end screen (N1, N3 to N6,
	// PlayerMovieEnd) offers the next part of its collection or a similar movie, looked up while it plays
	// (player-after.ts); a countdown that doesn't play one closes the player and goes back to the movie's page.
	// The dock's Subtitles and audio and Settings buttons open the Settings panel (step 4, S1 to S5, PlayerSettings):
	// text subtitles are drawn on the video (PlayerSubtitles), another track or quality starts the play again where it
	// is; a show's next episode starts with tracks like the ones playing (player-settings.svelte.ts).
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import { player, closePlayer, forgetPlay } from '#lib/core/trailer/theater.svelte.ts';
	import { loadHls } from '#lib/core/trailer/hls-player.ts';
	import { playerClosed } from './episode-play.ts';
	import PlayerDock from './PlayerDock.svelte';
	import PlayerIcon from './PlayerIcon.svelte';
	import { PlayerMedia } from './player-media.svelte.ts';
	import { controlKey } from './player-controls.ts';
	import PlayerNextCard from './PlayerNextCard.svelte';
	import PlayerNotice from './PlayerNotice.svelte';
	import PlayerEndScreen from './PlayerEndScreen.svelte';
	import PlayerShowEnd from './PlayerShowEnd.svelte';
	import PlayerEpisodes from './PlayerEpisodes.svelte';
	import PlayerMovieEnd from './PlayerMovieEnd.svelte';
	import PlayerSettings from './PlayerSettings.svelte';
	import PlayerSubtitles from './PlayerSubtitles.svelte';
	import { PlayerSettings as SettingsState } from './player-settings.svelte.ts';
	import { browserCaps } from './player-caps.ts';
	import { FREEZE_LOOK_MS, FreezeLadder, FreezeWatch, NUDGE_S, decodedFrames, pictureRuns } from './player-freeze.ts';
	import type { SettingsTab } from './player-tracks.ts';
	import { loadAfter, type MovieAfter } from './player-after.ts';
	import { missingNext, type Missing } from './player-missing.ts';
	import { goto } from '$app/navigation';
	import { appPath, detailPath, to } from '#lib/core/paths.ts';
	import { PlayerArt, type EpisodeArt } from './player-art.svelte.ts';
	import PlayerTitle from './PlayerTitle.svelte';
	import { tileUrl, trickplay, type Trickplay } from './player-trickplay.ts';
	import { fadeAway, stillPlayer } from './player-fade.ts';
	import { browserCan, canPlay, clock, epLine, offerResume, reportProgress, startPlay, stopPlay, TICKS, whyNot, type Episode, type ProgressEvent } from './player-api.ts';
	import { creditsFrom, parts, skippable, type Part } from './player-skip.ts';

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
	// Whether this browser shows HDR (as told to Jellyfin). Jellyfin's playlist for an HDR film offers the copied
	// HDR picture and SDR versions it encodes again at the same bitrate; hls.js takes SDR unless told to prefer HDR.
	let showsHdr = false;
	let watchdog: ReturnType<typeof setTimeout> | undefined;
	// A picture that stopped while the sound plays on: nudge, rebuild the decoder, then play the H.264 stream; during
	// the end screen only the first two (player-freeze.ts).
	const freeze = new FreezeWatch();
	let freezeTimer: ReturnType<typeof setInterval> | undefined;
	// What this stream can do about a freeze: rebuild its decoder (hls.js only), and play from elsewhere.
	let unfreeze: { reset?: () => void; fallBack: (ticks: number) => void } | null = null;
	let started = false;
	let startedFrom = 0;
	let error = $state('');
	let resumeAt = $state(0);
	let current: string | null = null;
	// The server the play is on, so starting again (from the beginning, or as a transcode) stays there.
	let playingOn = $state<number | undefined>();
	// The Episodes panel is open (the controls stay while it is).
	let episodesOpen = $state(false);
	let detach: (() => void) | null = null;
	// The test switch (?playerstill=1): no fades or animations anywhere in the player.
	const still = typeof window !== 'undefined' && stillPlayer();
	let lastSent = 0;
	// Picks where to start while asking; null while not asking.
	let choose: ((ticks: number) => void) | null = null;
	// A show's episode playing, the one after it, and the end of episode countdown. ending: the end screen showing
	// (next: G2, last: G4, movie: PlayerMovieEnd); early: it came when the credits started, so they still roll and can be watched;
	// creditsAt: where they start (seconds; 0 unknown); watchingCredits: I chose to, so they don't end it again.
	let nowEp = $state<Episode | null>(null);
	let upNext = $state<Episode | null>(null);
	let ending = $state<'next' | 'last' | 'movie' | null>(null);
	// What a movie's end screen offers, looked up once it plays.
	let after = $state.raw<MovieAfter | null>(null);
	let early = $state(false);
	// The preview frames over the progress bar, when the media server has them for this play.
	let frames = $state.raw<{ info: Trickplay; url: (tile: number) => string } | null>(null);
	// The episode's intro, recap and credits (player-skip.ts), asked once it plays (settings.skip: the Info tab's too).
	const marks = $derived.by(() => parts(settings.skip, media.length));
	const creditsAt = $derived(creditsFrom(marks));
	const live = $derived(skippable(marks, media.time));
	// The part the Skip button shows: held a moment after it ends, so a shrunk dock fades as it is.
	let skipShown = $state.raw<Part | null>(null);
	let skipHold: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const p = live;
		if (p) {
			clearTimeout(skipHold);
			skipShown = p;
		} else if (skipShown) skipHold = setTimeout(() => (skipShown = null), 300);
	});
	let watchingCredits = false;
	let countdown = $state(0);
	let countTimer: ReturnType<typeof setInterval> | undefined;
	const UP_NEXT_SECONDS = 10;
	// The next episode's still, overview and length, for the Next card and the end screen.
	const art = new PlayerArt();
	let nextArt = $state<EpisodeArt>({});
	// The next aired episode when the server doesn't have it (HolyArrs knows it): the end screen offers it to request.
	let missing = $state.raw<Missing | null>(null);

	const at = () => (video && Number.isFinite(video.currentTime) ? video.currentTime * TICKS : undefined);
	const settings = new SettingsState({
		restart: () => {
			// The time and the panel's note stay where the play was, not 0:00, while the new stream starts.
			media.holdAt(video && Number.isFinite(video.currentTime) ? video.currentTime : null);
			again(at() ?? 0, false);
		},
		report: (i) => current && void reportProgress(current, at() ?? 0, video?.paused ?? false, 'timeupdate', i),
		rate: (x) => {
			if (!video) return;
			video.defaultPlaybackRate = x;
			video.playbackRate = x;
		}
	});
	const panelOf = (x: SettingsTab | null) => (x ? (x === 'subs' || x === 'audio' ? 'subtitles' : 'settings') : null);

	$effect(() => {
		const open = player.open;
		if (!open) {
			media.holdAt(null);
			return settings.reset();
		}
		const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		phase = 'starting';
		error = '';
		stalled = false;
		nowEp = null;
		upNext = null;
		missing = null;
		episodesOpen = false;
		ending = null;
		early = false;
		settings.skip = null;
		frames = null;
		after = null;
		watchingCredits = false;
		media.fallback = 0;
		art.load(open.titleId);
		let gone = false;
		queueMicrotask(() => closeBtn?.focus());
		void (async () => {
			try {
				// The connection, timed while the rest starts (Quality: Auto, and the options too fast for it).
				const measuring = settings.measure();
				// What the browser plays in hardware beyond H.264 (asked once a page; not after such a play failed here).
				const caps = settings.plain ? Promise.resolve(browserCan()) : browserCaps();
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
				// Another film or episode: Jellyfin picks its tracks (like the ones carried from the episode before).
				if (!again) settings.newItem();
				settings.stopped();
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
				await measuring;
				const can = await caps;
				if (gone) return;
				showsHdr = Object.values(can.limits ?? {}).some((l) => l.hdr);
				const s = await startPlay(open.titleId, from, { ...settings.startOptions(can, again?.transcode), server, episode });
				if (gone) {
					void stopPlay(s.play, s.start_ticks);
					return;
				}
				current = s.play;
				playingOn = s.server;
				settings.started(s);
				// The Library's Play labels name the server I last played from: ask them again.
				forgetPlay();
				// A show: the episode playing, and the one after it for Next episode and Up next.
				nowEp = s.episode ?? nowEp;
				upNext = s.next ?? null;
				if (s.episode) void missingNext(open.titleId, s.episode, upNext).then((m) => !gone && (missing = m));
				void settings.loadSkip(() => gone);
				void trickplay(s.play).then((tp) => !gone && (frames = tp ? { info: tp, url: (n) => tileUrl(s.url, tp, n) } : null));
				if (!s.episode) void art.tmdbId().then(loadAfter).then((a) => !gone && (after = a));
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
			if (!player.open) fadeAway();
			returnTo?.focus();
		};
	});

	// The next episode's pictures and words, as it changes.
	$effect(() => {
		const n = missing ?? upNext;
		nextArt = {};
		if (!n) return;
		let live = true;
		void art.episode(n.season, n.episode).then((a) => live && (nextArt = a));
		return () => {
			live = false;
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
			if (media.playing && !overDock && !episodesOpen && !settings.open) awake = false;
		}, 3000);
	}

	/** A mouse click on the picture plays or pauses; a tap shows the controls, or hides them while they show. */
	function tapVideo(e: PointerEvent) {
		if (phase !== 'playing' || e.button > 0) return;
		// The picture behind the end screen: back to its credits.
		if (ending === 'next' || ending === 'movie') {
			if (early) watchCredits();
			return;
		}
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
				settings.fallBack();
				again(ticks, true);
			};
			if (startAt > 0) v.addEventListener('loadedmetadata', () => (v.currentTime = startAt), { once: true });
			v.addEventListener('error', failed, { once: true });
			unfreeze = { fallBack: failed };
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
			// A remux runs at the file's own bitrate: keep less behind, so the browser's video buffer can't fill up.
			const hls = new Hls({ maxBufferLength: 60, maxMaxBufferLength: 120, maxBufferSize: 60e6, backBufferLength: settings.tracks?.remux ? 10 : 30, enableWorker: true, startPosition: startAt > 0 ? startAt : -1, ...(showsHdr ? { videoPreference: { preferHDR: true } } : {}) });
			unfreeze = {
				reset: () => hls.recoverMediaError(),
				// The H.264 stream, if this one was HEVC, AV1 or VP9; else one more rebuild.
				fallBack: (ticks) => (settings.fallBack() ? again(ticks, false) : hls.recoverMediaError()),
			};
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
				// A remuxed HEVC or AV1 picture the browser couldn't show after all: again, as the H.264 stream.
				if (d.type === Hls.ErrorTypes.MEDIA_ERROR && settings.fallBack()) {
					again((v.currentTime > 0 ? v.currentTime : startAt) * TICKS, false);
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
			unfreeze = {
				fallBack: (ticks) => {
					if (settings.fallBack()) again(ticks, false);
				},
			};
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
			// Starting again (the button) plays it as the H.264 stream when this one took more.
			settings.fallBack();
			phase = 'failed';
			error = t('mediaservers.player.whyStalled');
		}, 20_000);
		freeze.reset();
		const ladder = new FreezeLadder();
		clearInterval(freezeTimer);
		freezeTimer = setInterval(() => {
			const now = Date.now();
			const running = pictureRuns(v, document.hidden);
			if (gone() || !unfreeze || !freeze.check({ now, time: v.currentTime, frames: decodedFrames(v), running })) return;
			// The end screen keeps watching too, but never restarts the stream: that would jump into the credits.
			const step = ladder.next(now, !!ending, !!unfreeze.reset);
			if (step === 'nudge') v.currentTime = Math.min(v.currentTime + NUDGE_S, v.duration || Infinity);
			else if (step === 'reset') unfreeze.reset?.();
			else if (step === 'fallBack') unfreeze.fallBack(v.currentTime * TICKS);
		}, FREEZE_LOOK_MS);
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
		// The credits start: the end screen comes while they roll.
		if (creditsAt > 0 && !ending && !watchingCredits && video && video.currentTime >= creditsAt && video.currentTime < media.length - 1) beginEnd(true);
	}

	/** Skip: on to the end of the intro or recap playing. From the stub (controls hidden) the controls stay hidden:
	 *  the stub fades out once the part is over, and only another tap or key brings the whole dock. */
	function skipPart(fromStub = false) {
		const p = live ?? skipShown;
		if (p) media.seek(Math.min(p.to, media.length));
		if (!fromStub) poke();
	}

	/** A pointer moving wakes the controls only for a mouse: a finger moves a little in every tap, and a tap on the
	 *  stub's Skip must not open the whole dock (taps on the picture decide for touch, in tapVideo). */
	const moved = (e: PointerEvent) => player.open && e.pointerType === 'mouse' && poke();

	/** Ends this play and starts the movie (or the same episode) again at from, without asking. */
	function again(from: number, transcode: boolean) {
		const open = player.open;
		if (!open) return;
		next = { from, transcode };
		player.open = { ...open, server: open.server ?? playingOn, ...(nowEp ? { episode: { season: nowEp.season, episode: nowEp.episode } } : {}) };
	}

	/** Go to episode: the player closes onto the show's Library tab, where the missing episode can be requested. */
	function goToEpisode() {
		const open = player.open;
		closePlayer();
		if (open) void goto(to(`/library/${open.titleId}?tab=library`));
	}

	/** Plays the episode after this one, on the same server (this play ends where it is, so Jellyfin keeps its place). */
	function playNext() {
		if (upNext) playEpisode(upNext);
	}

	/** Plays an episode of this show on the same server (this play ends where it is, so Jellyfin keeps its place). */
	function playEpisode(e: Pick<Episode, 'season' | 'episode'>) {
		const open = player.open;
		stopCountdown();
		episodesOpen = false;
		if (!open) return;
		settings.carry();
		player.open = { ...open, server: open.server ?? playingOn, episode: { season: e.season, episode: e.episode } };
	}

	/** The Episodes panel: opening it from the end screen stops that countdown. */
	function openEpisodes() {
		clearInterval(countTimer);
		countTimer = undefined;
		episodesOpen = !episodesOpen;
		settings.open = null;
		poke();
	}

	/** The Settings panel on a tab; its button again closes it (the other button moves it to its own tabs). */
	function openPanel(tab: SettingsTab) {
		settings.open = panelOf(settings.open) === panelOf(tab) ? null : tab;
		episodesOpen = false;
		poke();
	}

	function closeSettings() {
		const which = panelOf(settings.open);
		settings.open = null;
		poke();
		queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-testid="player-${which}-button"]`)?.focus());
	}

	function closeEpisodes() {
		episodesOpen = false;
		poke();
		queueMicrotask(() => root?.querySelector<HTMLElement>('[data-testid="player-episodes-button"], [data-testid="player-end-episodes"]')?.focus());
	}

	/** An episode ended: count down to the next one, or after a show's last to closing; a movie to what's after it. */
	function ended() {
		if (phase !== 'playing' || ending === 'last') {
			closePlayer();
			return;
		}
		// The credits ran out before the countdown did.
		if (ending === 'next') {
			playNext();
			return;
		}
		if (ending === 'movie') {
			movieDone();
			return;
		}
		beginEnd(false);
	}

	/** The end screen (early: at the credits) and its countdown: to the next episode, to closing, or a movie's. */
	function beginEnd(atCredits: boolean) {
		ending = !nowEp ? 'movie' : upNext || missing ? 'next' : 'last';
		early = atCredits;
		countdown = UP_NEXT_SECONDS;
		clearInterval(countTimer);
		countTimer = setInterval(() => {
			countdown -= 1;
			if (countdown <= 0) (ending === 'next' ? (missing ? goToEpisode : playNext) : ending === 'movie' ? movieDone : closePlayer)();
		}, 1000);
	}

	function stopCountdown() {
		clearInterval(countTimer);
		countTimer = undefined;
		ending = null;
	}

	/** Watch the credits: the end screen goes and the video comes back; it ends again when the episode does. */
	function watchCredits() {
		stopCountdown();
		early = false;
		watchingCredits = true;
		poke();
	}

	/** A movie's countdown ran out (or its credits did): play what's offered when it can, else back to its page. */
	function movieDone() {
		if (after?.mode !== 'none' && after?.item?.playable) playAfter();
		else backToMovie();
	}

	/** Plays the movie offered after this one (the server Play offers first for it). */
	function playAfter() {
		const it = after?.item;
		stopCountdown();
		if (it?.titleId) player.open = { titleId: it.titleId, title: it.name };
	}

	/** Cancel, Back to the movie: the player closes onto the finished movie's page. */
	function backToMovie() {
		const open = player.open;
		closePlayer();
		if (!open) return;
		const here = appPath(location.pathname);
		const tmdb = after?.tmdb;
		if (here !== `/library/${open.titleId}` && !(tmdb && here === detailPath('movie', tmdb))) void goto(to(`/library/${open.titleId}`));
	}

	/** Go to movie: the offered movie's page, its Library page when it has one (to request it there). */
	function goToAfter() {
		const it = after?.item;
		closePlayer();
		if (it) void goto(to(it.titleId ? `/library/${it.titleId}` : detailPath(it.kind, it.tmdb)));
	}

	/** Play again: the movie from 0:00, the end screen gone. */
	function playAgain() {
		stopCountdown();
		early = false;
		watchingCredits = false;
		media.seek(0);
		if (video?.paused) void video.play().catch(() => {});
		poke();
	}

	/** After a stall: start the movie again at 0:00. */
	function fromBeginning() {
		again(0, false);
	}

	function finish() {
		clearTimeout(watchdog);
		clearInterval(freezeTimer);
		unfreeze = null;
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
		if (e.key === 'Escape' && settings.open) {
			e.preventDefault();
			closeSettings();
			return;
		}
		if (e.key === 'Escape' && episodesOpen) {
			e.preventDefault();
			closeEpisodes();
			return;
		}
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

<svelte:window onkeydown={onkey} onpointermove={moved} onpagehide={() => current && void stopPlay(current, at())} />

{#if player.open}
	<div bind:this={root} class="player" data-holyarrs-player class:still class:idle={!awake} class:ending={ending === 'next' || ending === 'movie'} class:side={episodesOpen || !!settings.open} role="dialog" aria-modal="true" aria-label={t('mediaservers.player.playTitle', { title: player.open.title })} data-testid="player">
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
		{#if phase === 'playing' && !ending && !media.pip}<PlayerSubtitles cues={settings.cues} time={media.time} lifted={awake} />{/if}
		<div class="top" onpointerenter={() => (overDock = true)} onpointerleave={() => (overDock = false)} role="presentation">
			<PlayerTitle name={player.open.title} ep={nowEp ? epLine(nowEp) : ''} logo={art.logo} known={art.logoKnown} onclose={closePlayer} bind:button={closeBtn} />
		</div>
		{#if phase === 'playing'}
			<div class="dock-wrap" class:keep={!awake && !!live} onpointerenter={() => (overDock = true)} onpointerleave={() => (overDock = false)} onpointermove={moved} role="presentation">
				<PlayerDock {media} {root} {marks} skip={skipShown} stub={!awake && !!skipShown} quiet={!awake && !skipShown} onskip={skipPart} onepisodes={nowEp ? openEpisodes : undefined} {episodesOpen} onsubtitles={() => openPanel('subs')} onsettings={() => openPanel(settings.warned ? 'info' : 'quality')} panel={panelOf(settings.open)} {frames} warn={settings.warned} />
			</div>
		{/if}
		{#if upNext && !missing && phase === 'playing' && !ending && !episodesOpen && !settings.open}
			<PlayerNextCard ep={upNext} art={nextArt} fallback={art.backdrop} faded={!awake} onplay={playNext} />
		{/if}
		{#if ending === 'next' && (missing || upNext)}
			<PlayerEndScreen show={player.open.title} now={nowEp} ep={missing ?? upNext!} missing={!!missing} art={nextArt} fallback={art.backdrop} count={countdown} total={UP_NEXT_SECONDS} {early} onplay={playNext} ongo={goToEpisode} oncancel={closePlayer} oncredits={watchCredits} onepisodes={openEpisodes} />
		{/if}
		{#if ending === 'movie'}
			<PlayerMovieEnd title={player.open.title} {after} fallback={art.backdrop} count={countdown} total={UP_NEXT_SECONDS} {early} onplay={playAfter} oncancel={backToMovie} ongo={goToAfter} onagain={playAgain} oncredits={watchCredits} />
		{/if}
		{#if ending === 'last'}
			<PlayerShowEnd show={player.open.title} count={countdown} {early} onback={closePlayer} oncredits={watchCredits} />
		{/if}
		{#if episodesOpen && nowEp}
			<PlayerEpisodes titleId={player.open.titleId} server={playingOn} now={nowEp} {art} onplay={playEpisode} onclose={closeEpisodes} />
		{/if}
		{#if settings.open}<PlayerSettings s={settings} time={media.time} onclose={closeSettings} />{/if}
		{#if phase === 'playing' && !settings.open && !episodesOpen && !ending && !media.pip}<PlayerNotice notices={settings.notices} ondetails={() => openPanel('info')} />{/if}
		{#if phase === 'starting'}<p class="note" role="status" data-testid="player-starting">{#if settings.switching}<span class="spin still"></span>{/if}{settings.switching || t('mediaservers.player.starting')}</p>{/if}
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
	/* The page behind can't scroll while the player is open, and its scroll bar (and the space kept for it) goes. */
	:global(html:has([data-holyarrs-player])) { overflow: hidden; scrollbar-gutter: auto; }
	/* The page under the player isn't drawn while it is open (as Jellyfin's web app hides its pages): kept drawn under
	   an HDR video, it flashed while a foldable's inner screen switched back out of HDR on leaving. Hidden, not
	   removed, so it keeps its place and scroll; the player shows itself again. */
	:global(html:has([data-holyarrs-player]) body) { visibility: hidden; }
	.player { visibility: visible; }
	/* Fades in as it opens, before its stream is attached (closing fades a black layer instead: player-fade.ts). */
	.player { position: fixed; inset: 0; z-index: 90; background: #000; color: #fff; display: grid; place-items: center; animation: player-in 0.25s ease-out; }
	@keyframes player-in { from { opacity: 0; } }
	.still, .still :global(*), .still :global(*::before), .still :global(*::after) { transition: none !important; animation: none !important; }
	/* The video always fills the player: never moved, resized, transformed or filtered. A hardware-decoded picture
	   (remuxed HEVC) can go black or freeze under a transform on Windows Chrome and Edge, and on Android leaving full
	   size swaps the decoder's surface, which froze it. Anything shown at the end of an episode lies over it.
	   Nothing over it blurs the picture (no backdrop blur): an HDR video on Android goes to the screen as its own
	   layer, and a blur over it made the browser keep switching to drawing it itself, flashing the inner screen of a
	   foldable. The controls use solid backgrounds instead, as the TV app does. */
	.video { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: contain; background: #000; }
	/* The title (PlayerTitle) top left; it and the dock fade together while playing untouched. A soft shade from
	   the top keeps the logo and words readable over a bright picture. */
	.top { position: absolute; top: calc(env(safe-area-inset-top, 0px) + 24px); left: 24px; right: 24px; display: flex; align-items: flex-start; pointer-events: none; transition: opacity 0.25s; will-change: opacity; }
	.top::before { content: ''; position: absolute; z-index: -1; left: -24px; right: -24px; top: calc(-24px - env(safe-area-inset-top, 0px)); height: 220px; background: linear-gradient(rgb(0 0 0 / 58%), rgb(0 0 0 / 0%)); pointer-events: none; }
	@media (max-width: 640px), (max-height: 500px) { .top { top: calc(env(safe-area-inset-top, 0px) + 10px); left: 10px; right: 10px; } .top::before { left: -10px; right: -10px; top: calc(-10px - env(safe-area-inset-top, 0px)); height: 140px; } }
	/* Out of the flow: in the player's centring grid it would take a row and push the video up (seen on phones). */
	.dock-wrap { position: absolute; left: 0; right: 0; bottom: 0; height: 0; transition: opacity 0.25s, --side 0.6s cubic-bezier(.2, .8, .2, 1); will-change: opacity; container-type: inline-size; }
	/* A side panel takes the right: the dock narrows into the rest and grows back when it closes (phones: the panel
	   covers it). --side is the panel's width, eased so the dock's width and middle move together (PlayerDock). */
	@property --side { syntax: '<length>'; inherits: true; initial-value: 0px; }
	@media (min-width: 641px) { .side .dock-wrap { --side: 392px; } }
	.idle { cursor: none; }
	/* What fades over the video stays on its own layer (will-change), as in Jellyfin's web player: otherwise Chrome
	   makes a layer as each fade starts and drops it as it ends, and over an HDR video on Android each change made
	   it combine the page and the picture afresh, which flashed a foldable's inner screen. */
	.idle .top, .idle .dock-wrap:not(.keep) { opacity: 0; pointer-events: none; }
	.idle .top :global(button) { pointer-events: none; }
	/* The end of an episode: the end screen lies over the video, which keeps its size and place. */
	.ending .top, .ending .dock-wrap { display: none; }
	/* Waiting for the stream: a ring in the middle. */
	.spin { position: absolute; width: 48px; height: 48px; border-radius: 50%; border: 3px solid rgb(255 255 255 / 25%); border-top-color: #fff; animation: spin 0.9s linear infinite; pointer-events: none; }
	@keyframes spin { to { transform: rotate(360deg); } }
	/* S5: switching a track or the quality: the ring above the words. */
	.spin.still { position: static; display: block; margin: 0 auto 14px; }
	/* P4: the video plays in its own small window; the player says so and offers it back. */
	.pip-note { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 24px; text-align: center; background: #0b0c12; }
	.pip-mark { display: grid; place-items: center; width: 72px; height: 72px; border-radius: 50%; background: rgb(255 255 255 / 10%); }
	.pip-head { margin: 0; font: 600 22px/1.3 var(--font-ui); }
	.pip-hint { margin: 0; max-width: 380px; font: 400 14px/1.5 var(--font-ui); opacity: 0.72; }
	.pip-back { display: inline-flex; align-items: center; gap: 8px; height: 44px; margin-top: 4px; padding: 0 20px 0 14px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 600 15px/1 var(--font-ui); cursor: pointer; }
	.pip-back:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	@media (prefers-reduced-motion: reduce) { .top, .dock-wrap { transition: none; } .spin { animation-duration: 2.4s; } }
	/* Next episode: the close button's solid look, as a pill on the right. */
	.note { position: absolute; margin: 0; padding: 0 24px; text-align: center; font: var(--t-body); }
	.failed, .ask { display: grid; gap: 16px; justify-items: center; max-width: 480px; }
	.ask { background: rgb(0 0 0 / 0.7); padding: 24px; border-radius: 16px; }
	.choices { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
</style>
