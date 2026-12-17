// HolyArrsDev: the player's Settings panel state (step 4; designs S1 to S5). What plays (the tracks Jellyfin picked,
// or the ones asked for), the subtitles drawn on the video, the quality and the speed. Track choices last while the
// same film or episode plays (through restarts); quality and speed last until the player closes. A show's next
// episode starts with the tracks most like the ones playing (the server applies them when my Jellyfin profile
// remembers selections, as Jellyfin's own app does).
import { t } from '#lib/core/i18n/i18n.svelte.ts';
import { skipTimes, type BrowserCan, type Like, type SkipTimes, type Started, type Tracks } from './player-api.ts';
import { beyondH264 } from './player-caps.ts';
import { noticesOf, onEdgeWindows } from './player-notices.ts';
import { likeOf, measureMbps, parseVtt, startTracks, subtitleUrl, trackName, type Cue, type FileInfo, type Quality, type SettingsTab } from './player-tracks.ts';

export type SettingsHooks = {
	/** Starts the play again where it is (its tracks or quality changed), saying what is switching. */
	restart: (words: string) => void;
	/** Tells the server the text subtitle track now showing (-1: none). */
	report: (subtitle: number) => void;
	/** Sets the video's speed. */
	rate: (speed: number) => void;
};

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
	quality = $state<Quality>('auto');
	speed = $state(1);
	/** The measured connection, in Mbps (null: not measured, or it couldn't be). */
	mbps = $state<number | null>(null);
	/** The file playing (its rate and picture, for the Quality options), kept while it starts again; a next episode
	 *  starts with the one before's, its likely match, for Original as H.264's rate. */
	file = $state.raw<FileInfo | null>(null);
	/** What is switching while the play starts again (S5); '' otherwise. */
	switching = $state('');
	/** The play's skip times (asked once it plays; null until then), and whether it is a film. */
	skip = $state.raw<SkipTimes | null>(null);
	movie = $state(false);
	/** The stream notices (player-notices.ts), and the warnings seen in the Info tab (their amber dot goes). */
	notices = $derived(noticesOf({ method: this.method, tracks: this.tracks, skip: this.skip, quality: this.quality, movie: this.movie, edge: onEdgeWindows() }));
	seen = $state.raw<ReadonlySet<string>>(new Set());
	/** A warning not yet seen in the Info tab: the Settings button's amber dot, and Settings opens on Info. */
	get warned() {
		return this.notices.some((n) => n.kind === 'warn' && !this.seen.has(n.key));
	}
	private play = '';
	/** This play told the server the browser plays HEVC, AV1 or VP9 (player-caps.ts); plain: a play like that failed
	 *  here, so until the player closes it plays as before (H.264). */
	wide = false;
	plain = false;
	// The tracks asked for while this film or episode plays, and the tracks the next episode should be like.
	private pick: { audio?: number; subtitle?: number } = {};
	private like: Like | undefined;
	private carried: Like | undefined;
	private url = '';
	private loading = 0;
	private measuring: Promise<number | null> | null = null;

	constructor(private hooks: SettingsHooks) {}

	/** The player closed: everything back as it was. */
	reset() {
		this.open = null;
		this.quality = 'auto';
		this.speed = 1;
		this.plain = false;
		this.file = null;
		this.stopped();
		this.pick = {};
		this.like = this.carried = undefined;
	}

	/** A play ended (another starts, or the player closed): its tracks go. */
	stopped() {
		this.tracks = null;
		this.cues = [];
		this.audio = this.shown = -1;
		this.url = '';
		this.loading++;
	}

	/** Another film or episode starts (not a restart of this one): Jellyfin picks its tracks, like the ones carried. */
	newItem() {
		this.pick = {};
		this.like = this.carried;
		this.carried = undefined;
		this.switching = '';
	}

	/** The next episode of this show is about to start: it should play tracks like these. */
	carry() {
		this.carried = likeOf(this.tracks, this.audio, this.shown);
	}

	/** Measures the connection once (Auto, and the options too fast for it); while the player starts. */
	measure(): Promise<number | null> {
		if (this.mbps !== null) return Promise.resolve(this.mbps);
		this.measuring ??= measureMbps().then((m) => {
			this.mbps = m;
			this.measuring = null;
			return m;
		});
		return this.measuring;
	}

	/** How to start this play: the quality's rules and the tracks asked for (a transcode after the file failed). */
	startOptions(can: BrowserCan, transcode = false) {
		const o = startTracks(this.quality, this.mbps, can, this.pick, this.like, this.file);
		this.like = undefined;
		if (transcode) {
			delete o.original;
			o.transcode = true;
		}
		// Whether this play asks for more than H.264 (a rate or Original as H.264 never does).
		this.wide = !!o.can && beyondH264(o.can);
		return o;
	}

	/** The play started: its tracks, and the subtitles to draw. */
	started(s: Started) {
		this.tracks = s.tracks ?? null;
		if (s.tracks?.source_bitrate) this.file = { bitrate: s.tracks.source_bitrate, video: s.tracks.video };
		this.method = s.method;
		this.audio = s.tracks?.audio_index ?? -1;
		this.shown = s.tracks?.subtitle_index ?? -1;
		this.url = s.url;
		this.play = s.play;
		this.movie = !s.episode;
		this.switching = '';
		this.hooks.rate(this.speed);
		void this.load(this.shown);
	}

	/** Asks for the play's skip times (again: Try again in the Info tab). gone: the play ended meanwhile. */
	async loadSkip(gone: () => boolean = () => false) {
		const play = this.play;
		const k = await skipTimes(play).catch(() => null);
		if (k && !gone() && play === this.play) this.skip = k;
	}

	/** The Info tab showed: its warnings are seen. */
	markSeen() {
		this.seen = new Set([...this.seen, ...this.notices.filter((n) => n.kind === 'warn').map((n) => n.key)]);
	}

	/** Fetches a text subtitle track to draw (none for picture ones: they are in the picture). */
	private async load(index: number) {
		const n = ++this.loading;
		this.cues = [];
		const tr = this.tracks?.subtitles.find((s) => s.index === index);
		if (!tr?.text || this.tracks?.burned || !this.url) return;
		try {
			const res = await fetch(subtitleUrl(this.url, index), { credentials: 'same-origin' });
			if (!res.ok) return;
			const cues = parseVtt(await res.text());
			if (n === this.loading) this.cues = cues;
		} catch {
			// No subtitles drawn; the track stays picked.
		}
	}

	/** A play that took more than H.264 failed: play this one again as before, and the rest until the player closes.
	 *  False when there's nothing plainer to fall back to. */
	fallBack(): boolean {
		if (!this.wide || this.plain) return false;
		this.plain = true;
		return true;
	}

	/** Subtitles: a text track (or none) switches at once; picture ones, or leaving them, start the play again. */
	pickSubtitle(index: number) {
		if (index === this.shown || !this.tracks) return;
		const tr = this.tracks.subtitles.find((s) => s.index === index);
		this.pick.subtitle = index;
		if (this.tracks.burned || (tr && !tr.text)) {
			this.restart(tr ? t('mediaservers.player.switchingSubs', { name: trackName(tr) }) : t('mediaservers.player.switchingOff'));
			return;
		}
		this.shown = index;
		void this.load(index);
		this.hooks.report(index);
	}

	/** Audio: another track starts the play again with it. */
	pickAudio(index: number) {
		if (index === this.audio || !this.tracks) return;
		const tr = this.tracks.audio.find((a) => a.index === index);
		this.pick.audio = index;
		this.restart(t('mediaservers.player.switchingAudio', { name: tr ? trackName(tr) : '' }));
	}

	/** Quality: another one starts the play again. */
	pickQuality(q: Quality) {
		if (q === this.quality) return;
		this.quality = q;
		this.restart(t('mediaservers.player.switchingQuality'));
	}

	pickSpeed(speed: number) {
		this.speed = speed;
		this.hooks.rate(speed);
	}

	private restart(words: string) {
		this.switching = words;
		this.hooks.restart(words);
	}
}
