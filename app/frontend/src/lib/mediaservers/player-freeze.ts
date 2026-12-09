// HolyArrsDev: tells when the picture stopped while the time runs on (the sound plays, no new frames come), which the
// stall watchdog can't see because the time still moves. Seen with remuxed HEVC: the browser's decoder can stop
// quietly, with no error. The player then tries the gentlest fix first (FreezeLadder): a nudge, a decoder rebuild,
// and only then the H.264 stream, which never happens while the end screen shows.

/** One look at the video, taken about once a second. frames: decoded so far (undefined: the browser can't say). */
export type FreezeSample = { now: number; time: number; frames: number | undefined; running: boolean };

/** How long (ms) the picture must stay still while the time moves on. A still scene (static credits) still decodes
 *  frames, so a short wait is safe. */
export const FREEZE_MS = 1500;
/** How far (s) the time must move in that while. */
export const FREEZE_RUN = 1;
/** How often (ms) the player looks. */
export const FREEZE_LOOK_MS = 500;
/** A freeze this long (ms) after the last one starts the fixes over from the gentlest. */
export const FREEZE_FORGET_MS = 60_000;
/** How far (s) the nudge seeks ahead: enough for the browser to flush the decoder and pick up at the next frames. */
export const NUDGE_S = 0.1;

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

/** What to do about a freeze: nudge (a tiny seek ahead), reset (rebuild the decoder where it is), fallBack (play
 *  the H.264 stream from here) or none (leave it: nothing gentle is left). */
export type FreezeStep = 'nudge' | 'reset' | 'fallBack' | 'none';

/** The fixes in order, gentlest first. During the end screen it stops after the reset: a restart would jump into the
 *  credits and lose the screen. */
export class FreezeLadder {
	private tries = 0;
	private last = -Infinity;

	/** The step for a freeze seen now. canReset: the stream can rebuild its decoder (hls.js). */
	next(now: number, ending: boolean, canReset: boolean): FreezeStep {
		if (now - this.last > FREEZE_FORGET_MS) this.tries = 0;
		this.last = now;
		const steps: FreezeStep[] = ['nudge', ...(canReset ? (['reset'] as const) : []), ...(ending ? [] : (['fallBack'] as const))];
		return steps[this.tries++] ?? 'none';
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
