<script lang="ts">
	// The TV player, in the web app's player design (B, the Floating dock) at TV size, so both look alike:
	// the title in a frosted chip top left, the dock along the bottom, the Next card during a show's episode, and
	// the same end screens (G2b at the end of an episode, G4 after a show's last, N1 and N3 to N6 after a movie).
	//
	// It starts a play through HolyArrs (the file as it is when the TV can play it, else Jellyfin's converted
	// stream) and falls back to the plain stream, then the converted one, when a file fails. It reports where I am
	// to Jellyfin every 10 seconds and when I stop, so Resume works here and in Jellyfin's own apps.
	//
	// The remote, while the controls are hidden: OK pauses or plays, Left and Right go back or on 10 seconds
	// (presses add up), Up and Down show the controls; during an intro or recap the dock is just Skip, and OK
	// skips. With the controls showing, focus starts on the progress bar (Left, Right seek; OK pauses); Down goes
	// to the dock's buttons, Up to the Next card. Back hides the controls, then stops. Rewind and Fast forward
	// move 30 seconds; Play, Pause and Stop work as named.
	//
	// The dock's Episodes (a show's), Subtitles and audio, and Settings buttons open the web app's side panels
	// (EpisodesPanel, SettingsPanel), and the end of an episode has Episodes too. While one is open the arrows and OK
	// are the panel's, Back closes it (the Episodes panel goes from a season to the seasons first), and the media keys
	// still work. Text subtitles are drawn on the video (Subtitles); another track or quality starts the play again
	// where it is; a show's next episode starts with tracks like the ones playing (settings.svelte.ts).
	import { onDestroy, onMount } from 'svelte';
	import { epCode, TICKS } from '../lib/format.ts';
	import { loadTitle } from '../lib/library.ts';
	import { offerResume, plainCan, reportProgress, skipTimes, startPlay, stopPlay, tvCan, type Episode, type EpisodePick, type SkipTimes, type Started } from '../lib/playback.ts';
	import { focus, KEY } from '../lib/remote.ts';
	import { back, keys, swap } from '../lib/screens.svelte.ts';
	import { episodeArt, movieAfter, sized, tmdbOf, type EpisodeArt, type MovieAfter } from '../player/art.ts';
	import Dock from '../player/Dock.svelte';
	import EndScreen from '../player/EndScreen.svelte';
	import EpisodesPanel from '../player/EpisodesPanel.svelte';
	import Icon from '../player/Icon.svelte';
	import NextCard from '../player/NextCard.svelte';
	import { creditsFrom, parts, skippable } from '../player/parts.ts';
	import { endSession, PlayerSettings } from '../player/settings.svelte.ts';
	import SettingsPanel from '../player/SettingsPanel.svelte';
	import ShowEnd from '../player/ShowEnd.svelte';
	import Subtitles from '../player/Subtitles.svelte';
	import type { SettingsTab } from '../player/tracks.ts';

	let { id, title, startSeconds, server, episode }: { id: number; title: string; startSeconds: number; server?: number; episode?: EpisodePick } = $props();

	type Mode = 'best' | 'plain' | 'transcode';
	type HlsLike = { destroy(): void; loadSource(u: string): void; attachMedia(v: HTMLVideoElement): void; on(ev: string, f: (e: string, d: { fatal?: boolean }) => void): void };

	const SEEK = 10;
	const UP_NEXT = 10;
	const W = 1920;
	const H = 1080;

	let videoEl: HTMLVideoElement;
	// The video element, kept after the screen closes (bind:this clears its own reference first).
	let video: HTMLVideoElement;
	let root: HTMLElement;
	let hls: HlsLike | null = null;
	let started = $state<Started | null>(null);
	let mode: Mode = 'best';
	// The server this plays from, once it started (a restart stays on it).
	let playingOn = $state(0);
	let usedBeyond = false;
	let phase = $state<'starting' | 'playing' | 'failed'>('starting');
	let problem = $state('');
	let time = $state(0);
	let duration = $state(0);
	let buffered = $state(0);
	let playing = $state(false);
	let waiting = $state(false);
	let awake = $state(true);
	let pending = $state<number | null>(null);
	let skip = $state<SkipTimes | null>(null);
	let ending = $state<null | 'next' | 'last' | 'movie'>(null);
	let early = $state(false);
	let watchingCredits = false;
	let countdown = $state(UP_NEXT);
	let stopped = false;
	let backdrop = $state<string | null>(null);
	let tmdb = $state('');
	let nextArt = $state<EpisodeArt>({});
	let after = $state<MovieAfter | null>(null);
	let sleepTimer: ReturnType<typeof setTimeout> | undefined;
	let seekTimer: ReturnType<typeof setTimeout> | undefined;
	let reportTimer: ReturnType<typeof setInterval> | undefined;
	let countTimer: ReturnType<typeof setInterval> | undefined;
	let watchdog: ReturnType<typeof setInterval> | undefined;
	let lastMove = 0;
	let lastTime = -1;
	// The Episodes panel is open (the Settings panel is open while settings.open names a tab).
	let episodesOpen = $state(false);
	let episodesPanel = $state<{ back(): boolean } | null>(null);
	const settings = new PlayerSettings({
		restart: () => restartHere(),
		report: (i) => {
			if (started) reportProgress(started.play, video.currentTime, video.paused, 'timeupdate', i);
		},
		rate: (x) => {
			if (!video) return;
			video.defaultPlaybackRate = x;
			video.playbackRate = x;
		}
	});
	const panelOf = (x: SettingsTab | null) => (x ? (x === 'subs' || x === 'audio' ? 'subtitles' : 'settings') : null);
	const panel = $derived(episodesOpen ? 'episodes' : panelOf(settings.open));

	const total = $derived(duration > 0 ? duration : started ? started.runtime_ticks / TICKS : 0);
	const shown = $derived(pending !== null ? pending : time);
	const nowEp = $derived(started && started.episode ? started.episode : null);
	const upNext = $derived<Episode | null>(started && started.next ? started.next : null);
	const marks = $derived(parts(skip, total));
	const part = $derived(skippable(marks, time));
	const creditsAt = $derived(creditsFrom(marks));
	// The finished video's window on the end screens: about a third of the screen, top left.
	const shrink = $derived(ending === 'next' || ending === 'movie' ? Math.min(717, W * 0.36) / W : 0);

	/** Shows the controls, and hides them again after 4 seconds of playing untouched. */
	function wake(focusBar = false) {
		if (stopped || !root) return;
		awake = true;
		clearTimeout(sleepTimer);
		sleepTimer = setTimeout(sleep, 4000);
		if (panel || ending) return;
		if (focusBar || !inDock()) requestAnimationFrame(() => root && focus(root.querySelector<HTMLElement>('[data-dock="scrub"]')));
	}

	function sleep() {
		clearTimeout(sleepTimer);
		if (!root || !playing || ending || panel || phase !== 'playing') return;
		awake = false;
		const a = document.activeElement as HTMLElement | null;
		if (a && root.contains(a)) a.blur();
		if (part) requestAnimationFrame(() => root && focus(root.querySelector<HTMLElement>('[data-dock="skip"]')));
	}

	function inDock(): boolean {
		const a = document.activeElement;
		return !!a && !!root && root.contains(a) && a.hasAttribute('data-dock');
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
		settings.stopped();
		try {
			// The connection is timed while the TV is asked what it plays (Quality: Auto, and the options too fast for it).
			const both = await Promise.all([how === 'best' ? tvCan() : Promise.resolve(plainCan()), settings.measure()]);
			const can = both[0];
			usedBeyond = !!can.limits;
			const s = await startPlay(id, from * TICKS, { ...settings.startOptions(can, how === 'transcode'), server: playingOn || server, episode });
			if (stopped) {
				void stopPlay(s.play, from);
				return;
			}
			started = s;
			playingOn = s.server;
			settings.started(s);
			await attach(s, from);
			skipTimes(s.play).then(
				(t) => (skip = t),
				() => {}
			);
			if (s.next && tmdb) episodeArt(tmdb, s.next.season, s.next.episode).then((a) => (nextArt = a));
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
		wake(true);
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

	/** Another track or quality was picked: this play ends and starts again where it is, with them. */
	function restartHere() {
		if (!started) return;
		const at = video.currentTime || time;
		const was = started;
		started = null;
		detach();
		void stopPlay(was.play, at);
		void begin(at, 'best');
	}

	function fail(why: string) {
		phase = 'failed';
		problem = why;
		requestAnimationFrame(() => focus(root.querySelector<HTMLElement>('.failed [data-nav]')));
	}

	function seekBy(delta: number) {
		if (!started) return;
		const from = pending !== null ? pending : video.currentTime;
		pending = Math.max(0, Math.min(Math.max(0, total - 2), from + delta));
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
	}

	function skipPart() {
		if (part) video.currentTime = part.to;
		wake(true);
	}

	async function leave() {
		if (stopped) return;
		stopped = true;
		endSession();
		stopCountdown();
		const s = started;
		const at = video ? video.currentTime : 0;
		if (s) await stopPlay(s.play, at);
		back();
	}

	/** Goes on to another screen in the player's place (the next episode or movie, a movie's page). */
	function replace(next: Parameters<typeof swap>[0]) {
		if (stopped) return;
		stopped = true;
		stopCountdown();
		if (started) void stopPlay(started.play, video.currentTime);
		swap(next);
	}

	function playNext() {
		if (!started || !upNext) return;
		settings.carry();
		replace({ name: 'player', id, title, startSeconds: 0, server: started.server, episode: { season: upNext.season, episode: upNext.episode } });
	}

	/** Plays another episode of this show on the same server, from where I stopped in it (with tracks like these). */
	function playEpisode(e: Episode) {
		if (!started) return;
		settings.carry();
		const from = offerResume(e.resume_ticks, e.runtime_ticks) ? e.resume_ticks / TICKS : 0;
		replace({ name: 'player', id, title, startSeconds: from, server: started.server, episode: { season: e.season, episode: e.episode } });
	}

	/** The Episodes panel; opening it at the end of an episode stops that countdown. Its button again closes it. */
	function openEpisodes() {
		if (episodesOpen) return closePanel();
		clearInterval(countTimer);
		countTimer = undefined;
		settings.open = null;
		episodesOpen = true;
		wake();
	}

	/** The Settings panel on a tab; its button again closes it (the other button moves it to its own tabs). */
	function openPanel(tab: SettingsTab) {
		if (panelOf(settings.open) === panelOf(tab)) return closePanel();
		episodesOpen = false;
		settings.open = tab;
		wake();
	}

	/** Closes the open panel, focus back on the button that opened it. */
	function closePanel() {
		const which = panel;
		episodesOpen = false;
		settings.open = null;
		wake();
		requestAnimationFrame(() => {
			if (!root) return;
			const to = root.querySelector<HTMLElement>(`[data-panel="${which}"]`) || root.querySelector<HTMLElement>('[data-dock="scrub"]');
			focus(to);
		});
	}

	/** The end screen (early: at the credits) and its countdown: the next episode, closing, or a movie's offer. */
	function beginEnd(atCredits: boolean) {
		ending = !nowEp ? 'movie' : upNext ? 'next' : 'last';
		early = atCredits;
		countdown = UP_NEXT;
		clearInterval(countTimer);
		countTimer = setInterval(() => {
			countdown -= 1;
			if (countdown <= 0) (ending === 'next' ? playNext : ending === 'movie' ? movieDone : leave)();
		}, 1000);
	}

	function stopCountdown() {
		clearInterval(countTimer);
		countTimer = undefined;
		ending = null;
	}

	/** Watch the credits: the end screen goes and the video comes back; it ends again when the video does. */
	function watchCredits() {
		stopCountdown();
		early = false;
		watchingCredits = true;
		wake(true);
	}

	function ended() {
		if (!started || ending === 'last') return void leave();
		if (ending === 'next') return playNext();
		if (ending === 'movie') return movieDone();
		beginEnd(false);
	}

	/** A movie's countdown ran out: play what's offered when it plays here, else back to the movie's page. */
	function movieDone() {
		if (after && after.item && after.item.playable) playAfter();
		else void leave();
	}

	function playAfter() {
		const it = after && after.item;
		if (it && it.titleId) replace({ name: 'player', id: it.titleId, title: it.name, startSeconds: 0 });
	}

	function goToAfter() {
		const it = after && after.item;
		if (it && it.titleId) replace({ name: 'title', id: it.titleId });
	}

	function playAgain() {
		stopCountdown();
		early = false;
		watchingCredits = false;
		video.currentTime = 0;
		video.play().catch(() => {});
		wake(true);
	}

	/** Left or Right among the dock's buttons (the progress bar is reached with Up). */
	function along(dir: 1 | -1) {
		const list = Array.prototype.slice.call(root.querySelectorAll('[data-dock="button"]')) as HTMLElement[];
		const at = list.indexOf(document.activeElement as HTMLElement);
		const to = list[Math.max(0, Math.min(list.length - 1, at + dir))];
		if (to) focus(to);
	}

	function key(e: KeyboardEvent): boolean {
		const code = e.keyCode;
		if (code === KEY.back || code === KEY.escape || code === KEY.backspace) {
			if (panel) {
				if (!(episodesOpen && episodesPanel && episodesPanel.back())) closePanel();
				return true;
			}
			if (ending === 'next' || ending === 'last' || ending === 'movie') void leave();
			else if (awake && phase === 'playing' && playing) sleep();
			else void leave();
			return true;
		}
		if (code === KEY.stop) {
			void leave();
			return true;
		}
		if (phase === 'failed' || ending) return false; // their buttons take OK and the arrows
		// An open panel takes OK and the arrows; the media keys still work.
		if (panel) return phase === 'playing' && mediaKey(code);
		if (phase !== 'playing') return true;
		if (mediaKey(code)) return true;
		return dockKey(code);
	}

	/** Play, Pause, Play/Pause, Rewind and Fast forward. Answers whether code was one of them. */
	function mediaKey(code: number): boolean {
		switch (code) {
			case KEY.play:
				video.play().catch(() => {});
				wake();
				return true;
			case KEY.pause:
				video.pause();
				wake();
				return true;
			case KEY.playPause:
				toggle();
				wake();
				return true;
			case KEY.rewind:
				wake();
				seekBy(-30);
				return true;
			case KEY.forward:
				wake();
				seekBy(30);
				return true;
		}
		return false;
	}

	/** The arrows and OK with no panel open: the hidden controls, the progress bar, the Next card, the dock's buttons. */
	function dockKey(code: number): boolean {
		const where = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-dock') : null;
		if (!awake) {
			if (code === KEY.ok && where === 'skip') return false; // the stub's Skip button
			if (code === KEY.ok) toggle();
			if (code === KEY.left) seekBy(-SEEK);
			if (code === KEY.right) seekBy(SEEK);
			wake(true);
			return true;
		}
		wake();
		if (where === 'scrub' || !where) {
			if (code === KEY.left) seekBy(-SEEK);
			else if (code === KEY.right) seekBy(SEEK);
			else if (code === KEY.ok) toggle();
			else if (code === KEY.down) focus(root.querySelector<HTMLElement>('[data-dock="button"]'));
			else if (code === KEY.up) {
				const n = root.querySelector<HTMLElement>('[data-dock="next"]');
				if (n) focus(n);
			}
			return true;
		}
		if (where === 'next') {
			if (code === KEY.down) focus(root.querySelector<HTMLElement>('[data-dock="scrub"]'));
			return code !== KEY.ok;
		}
		// The dock's buttons.
		if (code === KEY.left) along(-1);
		else if (code === KEY.right) along(1);
		else if (code === KEY.up) focus(root.querySelector<HTMLElement>('[data-dock="scrub"]'));
		return code !== KEY.ok;
	}

	onMount(() => {
		video = videoEl;
		keys.handler = key;
		video.addEventListener('timeupdate', () => {
			time = video.currentTime;
			if (video.buffered.length) buffered = video.buffered.end(video.buffered.length - 1);
			if (creditsAt > 0 && !ending && !watchingCredits && time >= creditsAt && time < total - 1) beginEnd(true);
		});
		video.addEventListener('durationchange', () => {
			if (isFinite(video.duration)) duration = video.duration;
		});
		video.addEventListener('pause', () => {
			playing = false;
			wake();
			if (started) reportProgress(started.play, video.currentTime, true, 'pause');
		});
		video.addEventListener('play', () => {
			playing = true;
			wake();
			if (started) reportProgress(started.play, video.currentTime, false, 'unpause');
		});
		video.addEventListener('waiting', () => (waiting = true));
		video.addEventListener('playing', () => (waiting = false));
		video.addEventListener('error', () => void broken());
		video.addEventListener('ended', ended);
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
		// The title's art and ids first (quick), so the Next card and end screens have their pictures.
		loadTitle(id).then(
			(t) => {
				backdrop = t.backdrop;
				tmdb = tmdbOf(t.ids);
				if (started && started.next) episodeArt(tmdb, started.next.season, started.next.episode).then((a) => (nextArt = a));
				if (t.kind === 'movie') movieAfter(tmdb).then((a) => (after = a));
			},
			() => {}
		);
		void begin(startSeconds, 'best');
	});

	onDestroy(() => {
		keys.handler = null;
		clearTimeout(sleepTimer);
		clearTimeout(seekTimer);
		clearInterval(reportTimer);
		clearInterval(countTimer);
		clearInterval(watchdog);
		if (!stopped) {
			endSession();
			if (started) void stopPlay(started.play, video.currentTime);
		}
		if (hls) hls.destroy();
	});

	// The movie's offer, worded as the web app's end screen.
	const movieItem = $derived(after && after.mode !== 'none' && after.item ? after.item : null);
	const movieHeading = $derived(!movieItem ? 'Finished' : after && after.mode === 'next' && after.collection ? `Next in ${after.collection}` : 'You might also like…');
	const movieMeta = $derived(movieItem ? [movieItem.year ? String(movieItem.year) : '', movieItem.overview || ''].filter(Boolean).join(' · ') : 'When the countdown ends, the player closes and takes you back to the movie.');
	const movieChip = $derived(movieItem && !movieItem.inLibrary ? 'Not in your library · request it in HolyArrs' : movieItem && movieItem.playable && after && after.mode === 'similar' ? 'In your library' : '');
	const nextMeta = $derived([nextArt.runtime ? `${nextArt.runtime}m` : '', nextArt.overview || ''].filter(Boolean).join(' · '));
</script>

<div class="player" class:idle={!awake && phase === 'playing'} class:ending={!!ending} bind:this={root}>
	<!-- svelte-ignore a11y_media_has_caption -->
	<video bind:this={videoEl} class="video" class:shrunk={shrink > 0} style={shrink > 0 ? `transform: translate(77px, 77px) scale(${shrink})` : ''} playsinline></video>

	{#if phase === 'playing' && !ending}
		<Subtitles cues={settings.cues} {time} lifted={awake} side={!!panel} />
	{/if}

	{#if phase === 'starting'}
		<p class="note"><span class="spin still"></span>{settings.switching || 'Starting…'}</p>
	{:else if waiting && !ending && phase === 'playing'}
		<span class="spin"></span>
	{/if}

	<div class="top">
		<span class="title-chip">
			<span class="close" aria-hidden="true"><Icon name="back" size={35} /></span>
			<span class="titles">
				<span class="name">{title}</span>
				{#if nowEp}<span class="ep">{epCode(nowEp)}{nowEp.name ? ' · ' + nowEp.name : ''}</span>{/if}
			</span>
		</span>
	</div>

	{#if phase === 'playing' && !ending}
		<div class="dock-wrap" class:keep={!awake && !!part}>
			<Dock
				{playing}
				{time}
				{shown}
				length={total}
				{buffered}
				{marks}
				skip={part}
				stub={!awake && !!part}
				ontoggle={toggle}
				onback={() => seekBy(-SEEK)}
				onforward={() => seekBy(SEEK)}
				onskip={skipPart}
				side={!!panel}
				{panel}
				onepisodes={nowEp ? openEpisodes : undefined}
				onsubtitles={() => openPanel('subs')}
				onsettings={() => openPanel('quality')}
			/>
		</div>
		{#if upNext && !panel}
			<NextCard ep={upNext} art={nextArt} fallback={backdrop} faded={!awake} onplay={playNext} />
		{/if}
	{/if}

	{#if ending === 'next' && upNext}
		<EndScreen
			was={title + (nowEp ? ' · ' + epCode(nowEp) + (nowEp.name ? ' · ' + nowEp.name : '') : '')}
			heading="Up next"
			pic={sized(nextArt.still || backdrop, 1280)}
			name={epCode(upNext) + (upNext.name ? ' · ' + upNext.name : '')}
			meta={nextMeta}
			count={countdown}
			total={UP_NEXT}
			{early}
			windowW={W * shrink}
			windowH={H * shrink}
			oncredits={watchCredits}
		>
			{#snippet buttons()}
				<button type="button" class="play" data-nav onclick={playNext}><Icon name="play" size={32} />Play now</button>
				<button type="button" class="ghost big round" data-nav data-panel="episodes" aria-label="Episodes" onclick={openEpisodes}><Icon name="episodes" size={35} /></button>
				<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the show" onclick={leave}><Icon name="back" size={29} />Cancel</button>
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
			chip={movieChip}
			count={countdown}
			total={UP_NEXT}
			ringWords={movieItem && movieItem.playable ? 'sec' : 'closing'}
			{early}
			windowW={W * shrink}
			windowH={H * shrink}
			oncredits={watchCredits}
		>
			{#snippet buttons()}
				{#if !movieItem}
					<button type="button" class="play text" data-nav onclick={leave}>Back to the movie</button>
					<button type="button" class="ghost big plain" data-nav onclick={playAgain}>Play again</button>
				{:else if movieItem.playable}
					<button type="button" class="play" data-nav onclick={playAfter}><Icon name="play" size={32} />Play now</button>
					<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={leave}><Icon name="back" size={29} />Cancel</button>
				{:else if movieItem.titleId}
					<button type="button" class="play go" data-nav onclick={goToAfter}>Go to movie<Icon name="chevronRight" size={29} /></button>
					<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={leave}><Icon name="back" size={29} />Cancel</button>
				{:else}
					<button type="button" class="ghost big" data-nav aria-label="Cancel and go back to the movie" onclick={leave}><Icon name="back" size={29} />Cancel</button>
				{/if}
			{/snippet}
		</EndScreen>
	{/if}

	{#if ending === 'last'}
		<ShowEnd show={title} count={countdown} {early} onback={leave} oncredits={watchCredits} />
	{/if}

	{#if episodesOpen && nowEp}
		<EpisodesPanel bind:this={episodesPanel} titleId={id} server={playingOn || server} now={nowEp} {tmdb} onplay={playEpisode} onclose={closePanel} />
	{/if}
	{#if settings.open}
		<SettingsPanel s={settings} {time} onclose={closePanel} />
	{/if}

	{#if phase === 'failed'}
		<div class="failed" data-nav-modal>
			<p>{problem}</p>
			<div class="choices">
				<button type="button" class="primary" data-nav onclick={() => begin(time, 'transcode')}>Try again</button>
				<button type="button" class="secondary" data-nav onclick={leave}>Back</button>
			</div>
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
		color: #ffffff;
		z-index: 10;
		overflow: hidden;
	}
	.video {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: #000000;
		transform-origin: 0 0;
		transition: transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.video.shrunk {
		z-index: 2;
		border-radius: 8px;
	}
	/* The title in a frosted chip top left (design B); it and the dock fade together while playing untouched. */
	.top {
		position: absolute;
		top: 32px;
		left: 32px;
		right: 32px;
		display: flex;
		align-items: center;
		transition: opacity 0.25s;
	}
	.title-chip {
		display: flex;
		align-items: center;
		min-width: 0;
		max-width: 1152px;
		padding: 10px 29px 10px 10px;
		border-radius: 45px;
		background: rgb(18 18 26 / 58%);
		-webkit-backdrop-filter: blur(29px);
		backdrop-filter: blur(29px);
		border: 2px solid rgb(255 255 255 / 12%);
	}
	.close {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 70px;
		height: 70px;
		margin-right: 19px;
		border-radius: 50%;
	}
	.titles {
		display: flex;
		align-items: baseline;
		min-width: 0;
	}
	.name {
		flex: none;
		max-width: 640px;
		margin-right: 19px;
		font-size: 24px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ep {
		min-width: 0;
		font-size: 22px;
		opacity: 0.75;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dock-wrap {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 0;
		transition: opacity 0.25s;
	}
	.idle .top,
	.idle .dock-wrap {
		opacity: 0;
	}
	.idle .dock-wrap.keep {
		opacity: 1;
	}
	.ending .top {
		display: none;
	}
	.note {
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		margin: -60px 0 0;
		text-align: center;
		font-size: 26px;
	}
	.spin {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 77px;
		height: 77px;
		margin: -38px 0 0 -38px;
		box-sizing: border-box;
		border-radius: 50%;
		border: 5px solid rgb(255 255 255 / 25%);
		border-top-color: #ffffff;
		animation: spin 0.9s linear infinite;
	}
	.spin.still {
		position: static;
		display: block;
		margin: 0 auto 22px;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.failed {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 768px;
		transform: translate(-50%, -50%);
		padding: 38px;
		box-sizing: border-box;
		border-radius: 26px;
		background: rgb(0 0 0 / 70%);
		text-align: center;
	}
	.failed p {
		margin: 0 0 26px;
		font-size: 26px;
	}
	.choices button {
		height: 70px;
		margin: 0 10px;
		padding: 0 32px;
		border-radius: 35px;
		font-size: 24px;
		font-weight: 600;
		transition: transform 0.15s ease;
	}
	.primary {
		background: #ffffff;
		color: #111111;
	}
	.secondary {
		border: 2px solid rgb(255 255 255 / 22%);
		background: rgb(255 255 255 / 10%);
		color: #ffffff;
	}
	.choices button:focus {
		box-shadow:
			0 0 0 4px #000000,
			0 0 0 8px #ffffff;
		transform: scale(1.06);
	}
</style>
