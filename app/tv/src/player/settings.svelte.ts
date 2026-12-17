// The Settings panel's state, as the web app's player (player-settings.svelte.ts): what plays (the tracks Jellyfin
// picked, or the ones asked for), the subtitles drawn on the video, the quality and the speed. Track choices last while
// the same film or episode plays (through restarts); quality and speed last until the player closes. A show's next
// episode starts with the tracks most like the ones playing.
//
// The TV opens a fresh player screen for each film or episode, so what lasts beyond one (quality, speed, the tracks
// to carry to the next episode) is kept in `session` here, and cleared when the player closes.
import { skipTimes, type Can, type Like, type SkipTimes, type Started, type Tracks } from '../lib/playback.ts';
import { noticesOf } from './notices.ts';
import { likeOf, measureMbps, parseVtt, startTracks, subtitleUrl, trackName, type Cue, type Quality, type SettingsTab } from './tracks.ts';

export type SettingsHooks = {
	/** Starts the play again where it is (its tracks or quality changed). */
	restart: () => void;
	/** Tells the server the text subtitle track now showing (-1: none). */
	report: (subtitle: number) => void;
	/** Sets the video's speed. */
	rate: (speed: number) => void;
};

/** What lasts from one player screen to the next until the player closes. */
const session: { quality: Quality; speed: number; carried: Like | undefined } = { quality: 'auto', speed: 1, carried: undefined };

/** The player closed: quality and speed back to Auto and Normal, nothing carried. */
export function endSession(): void {
	session.quality = 'auto';
	session.speed = 1;
	session.carried = undefined;
}

export class PlayerSettings {
	/** The open tab; null: the panel is closed. */
	open = $state<SettingsTab | null>(null);
	tracks = $state.raw<Tracks | null>(null);
	method = $state<'direct' | 'transcode'>('transcode');
	/** The audio track playing and the subtitle track showing (-1: none). */
	audio = $state(-1);
	shown = $state(-1);
	/** The text subtitles drawn on the video. */
	cues = $state.raw<Cue[]>([]);
	quality = $state<Quality>(session.quality);
	speed = $state(session.speed);
	/** The measured connection, in Mbps (null: not measured, or it couldn't be). */
	mbps = $state<number | null>(null);
	/** What is switching while the play starts again; '' otherwise. */
	switching = $state('');
	/** The play's skip times (asked once it plays; null until then), and whether it is a film. */
	skip = $state.raw<SkipTimes | null>(null);
	movie = $state(false);
	/** The stream notices (notices.ts), and the warnings seen in the Info tab (their amber dot goes). */
	notices = $derived(noticesOf({ method: this.method, tracks: this.tracks, skip: this.skip, quality: this.quality, movie: this.movie }));
	seen = $state.raw<string[]>([]);
	private play = '';
	private pick: { audio?: number; subtitle?: number } = {};
	private like: Like | undefined;
	private url = '';
	private loading = 0;
	private measuring: Promise<number | null> | null = null;
	private hooks: SettingsHooks;

	constructor(hooks: SettingsHooks) {
		this.hooks = hooks;
		// The tracks carried from the episode before, for this one's start.
		this.like = session.carried;
		session.carried = undefined;
	}

	/** A warning not yet seen in the Info tab: the Settings button's amber dot, and Settings opens on Info. */
	get warned(): boolean {
		return this.notices.some((n) => n.kind === 'warn' && this.seen.indexOf(n.key) < 0);
	}

	/** A play ended (a restart, or the screen closed): its tracks and skip times go. */
	stopped() {
		this.tracks = null;
		this.skip = null;
		this.play = '';
		this.cues = [];
		this.audio = this.shown = -1;
		this.url = '';
		this.loading++;
	}

	/** The next episode of this show is about to start: it should play tracks like these. */
	carry() {
		session.carried = likeOf(this.tracks, this.audio, this.shown);
	}

	/** Measures the connection once (Auto, and the options too fast for it); while the player starts. */
	measure(): Promise<number | null> {
		if (this.mbps !== null) return Promise.resolve(this.mbps);
		if (!this.measuring)
			this.measuring = measureMbps().then((m) => {
				this.mbps = m;
				this.measuring = null;
				return m;
			});
		return this.measuring;
	}

	/** How to start this play: the quality's rules and the tracks asked for (a transcode after the file failed). */
	startOptions(can: Can, transcode: boolean) {
		const o = startTracks(this.quality, this.mbps, can, this.pick, this.like);
		this.like = undefined;
		if (transcode) {
			delete o.original;
			o.transcode = true;
		}
		return o;
	}

	/** The play started: its tracks, and the subtitles to draw. */
	started(s: Started) {
		const tr = s.tracks || null;
		this.tracks = tr;
		this.method = s.method;
		this.audio = tr ? tr.audio_index : -1;
		this.shown = tr ? tr.subtitle_index : -1;
		this.url = s.url;
		this.play = s.play;
		this.movie = !s.episode;
		this.switching = '';
		this.hooks.rate(this.speed);
		void this.load(this.shown);
	}

	/** Asks for the play's skip times (again: Try again in the Info tab). gone: the player closed meanwhile. */
	async loadSkip(gone: () => boolean = () => false) {
		const play = this.play;
		if (!play) return;
		const k = await skipTimes(play).catch(() => null);
		if (k && !gone() && play === this.play) this.skip = k;
	}

	/** The Info tab showed: its warnings are seen. */
	markSeen() {
		const add = this.notices.filter((n) => n.kind === 'warn' && this.seen.indexOf(n.key) < 0).map((n) => n.key);
		if (add.length) this.seen = this.seen.concat(add);
	}

	/** Fetches a text subtitle track to draw (none for picture ones: they are in the picture). */
	private async load(index: number) {
		const n = ++this.loading;
		this.cues = [];
		const tracks = this.tracks;
		const tr = tracks ? tracks.subtitles.filter((x) => x.index === index)[0] : undefined;
		if (!tr || !tr.text || (tracks && tracks.burned) || !this.url) return;
		try {
			const res = await fetch(subtitleUrl(this.url, index), { credentials: 'same-origin' });
			if (!res.ok) return;
			const cues = parseVtt(await res.text());
			if (n === this.loading) this.cues = cues;
		} catch {
			// No subtitles drawn; the track stays picked.
		}
	}

	/** Subtitles: a text track (or none) switches at once; picture ones, or leaving them, start the play again. */
	pickSubtitle(index: number) {
		if (index === this.shown || !this.tracks) return;
		const tr = this.tracks.subtitles.filter((x) => x.index === index)[0];
		this.pick.subtitle = index;
		if (this.tracks.burned || (tr && !tr.text)) {
			this.restart(tr ? `Turning on ${trackName(tr)} subtitles…` : 'Turning the subtitles off…');
			return;
		}
		this.shown = index;
		void this.load(index);
		this.hooks.report(index);
	}

	/** Audio: another track starts the play again with it. */
	pickAudio(index: number) {
		if (index === this.audio || !this.tracks) return;
		const tr = this.tracks.audio.filter((a) => a.index === index)[0];
		this.pick.audio = index;
		this.restart(`Switching to ${tr ? trackName(tr) : 'another'} audio…`);
	}

	/** Quality: another one starts the play again. */
	pickQuality(q: Quality) {
		if (q === this.quality) return;
		this.quality = session.quality = q;
		this.restart('Changing the quality…');
	}

	pickSpeed(speed: number) {
		this.speed = session.speed = speed;
		this.hooks.rate(speed);
	}

	private restart(words: string) {
		this.switching = words;
		this.hooks.restart();
	}
}
