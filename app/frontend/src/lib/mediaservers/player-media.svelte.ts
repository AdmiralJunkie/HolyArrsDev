// HolyArrsDev: what the player's video is doing, for its own controls: playing or not, where it is and how long it
// is, how far it has loaded, the volume, and whether it is in picture in picture or full screen. attach() follows a
// video element's events; the methods are what the controls (and the keys) do to it.
import { bufferedTo, saveVolume, savedVolume, SKIP, stepVolume, type ControlAction } from './player-controls.ts';

type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitDisplayingFullscreen?: boolean };

export class PlayerMedia {
	playing = $state(false);
	time = $state(0);
	duration = $state(0);
	buffered = $state(0);
	volume = $state(1);
	muted = $state(false);
	waiting = $state(false);
	pip = $state(false);
	full = $state(false);
	/** How long the title is by the server, for a stream that doesn't say (seconds; 0 when unknown). */
	fallback = $state(0);
	canPip = $state(false);
	private video: IosVideo | null = null;
	/** Where a restarted play (another quality or track) was, shown until the new stream gets back there. */
	private held: number | null = null;

	/** Keeps the time on screen at a restarted play's place (seconds) while its new stream loads; null lets go. */
	holdAt(seconds: number | null) {
		this.held = seconds !== null && seconds > 0 ? seconds : null;
		if (this.held !== null) this.time = this.held;
	}

	/** The length the progress bar shows: the video's own, else the server's. */
	get length(): number {
		return Number.isFinite(this.duration) && this.duration > 0 ? this.duration : this.fallback;
	}

	attach(v: HTMLVideoElement): () => void {
		const video = v as IosVideo;
		this.video = video;
		const saved = savedVolume();
		video.volume = saved.volume;
		video.muted = saved.muted;
		this.volume = saved.volume;
		this.muted = saved.muted;
		this.canPip = typeof document !== 'undefined' && !!document.pictureInPictureEnabled && !video.disablePictureInPicture;
		const at = () => {
			const now = video.currentTime || 0;
			// A new stream reads 0 until it has reached the place it starts from: keep the held time till then.
			if (this.held !== null && Math.abs(now - this.held) > 5) return;
			this.held = null;
			this.time = now;
			this.buffered = bufferedTo(video.buffered, this.time);
		};
		const on: Record<string, () => void> = {
			timeupdate: at,
			seeking: at,
			progress: at,
			durationchange: () => (this.duration = video.duration),
			loadedmetadata: () => (this.duration = video.duration),
			play: () => (this.playing = true),
			pause: () => (this.playing = false),
			ended: () => (this.playing = false),
			emptied: () => {
				this.time = this.held ?? 0;
				this.buffered = 0;
				this.duration = 0;
				this.playing = false;
			},
			volumechange: () => {
				this.volume = video.volume;
				this.muted = video.muted;
				saveVolume(video.volume, video.muted);
			},
			waiting: () => (this.waiting = true),
			playing: () => {
				this.waiting = false;
				// Playing from wherever it is: the held time has done its job (even if the stream started elsewhere).
				if (this.held !== null && video.currentTime > 0) {
					this.held = null;
					at();
				}
			},
			canplay: () => (this.waiting = false),
			seeked: () => (this.waiting = false),
			enterpictureinpicture: () => (this.pip = true),
			leavepictureinpicture: () => (this.pip = false),
			webkitbeginfullscreen: () => (this.full = true),
			webkitendfullscreen: () => (this.full = false)
		};
		const onFull = () => (this.full = !!document.fullscreenElement);
		for (const [name, fn] of Object.entries(on)) video.addEventListener(name, fn);
		document.addEventListener('fullscreenchange', onFull);
		return () => {
			for (const [name, fn] of Object.entries(on)) video.removeEventListener(name, fn);
			document.removeEventListener('fullscreenchange', onFull);
			if (this.video === video) this.video = null;
		};
	}

	toggle() {
		const v = this.video;
		if (!v) return;
		if (v.paused || v.ended) void v.play().catch(() => {});
		else v.pause();
	}

	seek(seconds: number) {
		const v = this.video;
		if (!v) return;
		const end = this.length;
		const to = Math.max(0, end > 0 ? Math.min(seconds, end - 0.5) : seconds);
		v.currentTime = to;
		this.time = to;
	}

	skip(by: number) {
		if (this.video) this.seek(this.video.currentTime + by);
	}

	setVolume(volume: number) {
		const v = this.video;
		if (!v) return;
		v.volume = volume;
		if (volume > 0 && v.muted) v.muted = false;
	}

	toggleMute() {
		const v = this.video;
		if (!v) return;
		// Unmuting at no volume would stay silent: bring it back to half.
		if (v.muted || v.volume === 0) {
			v.muted = false;
			if (v.volume === 0) v.volume = 0.5;
		} else v.muted = true;
	}

	togglePip() {
		const v = this.video;
		if (!v) return;
		if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
		else if (this.canPip) void v.requestPictureInPicture().catch(() => {});
	}

	/** Leaves picture in picture when the player closes, so the small window doesn't stay behind. */
	leavePip() {
		if (this.video && document.pictureInPictureElement === this.video) void document.exitPictureInPicture().catch(() => {});
	}

	/** Full screen for the whole player (controls and all); an iPhone, which can't, gets its own video full screen. */
	toggleFull(root: HTMLElement | undefined) {
		if (document.fullscreenElement) {
			void document.exitFullscreen().catch(() => {});
			return;
		}
		if (root?.requestFullscreen && document.fullscreenEnabled) void root.requestFullscreen().catch(() => {});
		else this.video?.webkitEnterFullscreen?.();
	}

	act(action: ControlAction, root: HTMLElement | undefined) {
		if (action === 'toggle') this.toggle();
		else if (action === 'back') this.skip(-SKIP);
		else if (action === 'forward') this.skip(SKIP);
		else if (action === 'louder') this.setVolume(stepVolume(this.volume, 0.1));
		else if (action === 'quieter') this.setVolume(stepVolume(this.volume, -0.1));
		else if (action === 'mute') this.toggleMute();
		else if (action === 'full') this.toggleFull(root);
	}
}
