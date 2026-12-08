// HolyArrsDev: tells when the picture stopped while the time runs on (the sound plays, no new frames come), which the
// stall watchdog can't see because the time still moves. Seen with remuxed HEVC: the browser's decoder can stop
// quietly, with no error. The player then rebuilds the decoder, and after a second freeze plays the H.264 stream.

/** One look at the video, taken about once a second. frames: decoded so far (undefined: the browser can't say). */
export type FreezeSample = { now: number; time: number; frames: number | undefined; running: boolean };

/** How long (ms) the picture must stay still while the time moves on. */
export const FREEZE_MS = 3000;
/** How far (s) the time must move in that while: a few seconds of a still scene still decodes frames. */
export const FREEZE_RUN = 2;

export class FreezeWatch {
	private frames = -1;
	private since = 0;
	private from = 0;

	/** Starts watching afresh (a new play, a seek, after a recovery). */
	reset() {
		this.frames = -1;
	}

	/** True once when the picture has stayed still for FREEZE_MS while the time ran on; then it watches afresh. */
	check(s: FreezeSample): boolean {
		if (s.frames === undefined) return false;
		if (!s.running || s.frames !== this.frames || this.frames < 0) {
			this.frames = s.frames;
			this.since = s.now;
			this.from = s.time;
			return false;
		}
		if (s.now - this.since < FREEZE_MS || s.time - this.from < FREEZE_RUN) return false;
		this.reset();
		return true;
	}
}

/** Frames the video has decoded so far, or undefined where the browser doesn't count them. */
export function decodedFrames(v: HTMLVideoElement): number | undefined {
	return typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality().totalVideoFrames : undefined;
}

/** Whether the picture should be moving now: playing, not seeking or waiting, and on screen (a hidden tab may stop
 * decoding the picture on purpose). */
export function pictureRuns(v: HTMLVideoElement, hidden: boolean): boolean {
	return !hidden && !v.paused && !v.seeking && !v.ended && v.readyState >= 3;
}
