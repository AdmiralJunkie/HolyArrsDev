import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from '#lib/core/api.ts';
import { closePlayer, openPlayer, player } from '#lib/core/trailer/theater.svelte.ts';
import { browserCan, clock, offerResume, TICKS, whyNot } from './player-api.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// HolyArrsDev: the built-in player, step 2.
describe('the Play menu (design Y2)', () => {
	it('takes the theme\'s button corners like the hero\'s other buttons, not a pill', () => {
		const m = read('./PlayMenu.svelte');
		expect(m).toMatch(/\.play-menu \{[^}]*border-radius: var\(--r-btn\);/);
		expect(m).not.toMatch(/\.(play-menu|main|arrow)[^{]*\{[^}]*999px/);
	});
});

describe('player state', () => {
	it('opens and closes on a title', () => {
		openPlayer(7, 'Arrival');
		expect(player.open).toEqual({ titleId: 7, title: 'Arrival' });
		closePlayer();
		expect(player.open).toBeNull();
	});
});

describe('whyNot', () => {
	it('words each reason the server gives, and anything else as the server failing', () => {
		const why = (reason?: string) => whyNot(new ApiError('x', 409, reason ? { reason } : {}));
		const words = ['sign_in', 'not_found', 'no_server', 'kind', 'busy'].map((r) => why(r));
		expect(new Set(words).size).toBe(5);
		expect(why()).toBe(whyNot(new Error('offline')));
		expect(words).not.toContain(why());
	});
});

describe('where Play shows', () => {
	it('the hover card plays an owned movie only when the player is ready, first in its buttons', () => {
		const card = read('../ui/GrowCard.svelte');
		expect(card).toMatch(/const playable = \$derived\(player\.ready && kind === 'movie' && owned\?\.state === 'available' && !!followId\);/);
		expect(card).toMatch(/<div class="buttons">\s*<!--[^>]*-->\s*\{#if playable\}<IconButton class="play"/);
	});
	it('a movie page has the Play menu where Open in was, asking the server what I can play', () => {
		const menu = read('./PlayMenu.svelte');
		expect(menu).toMatch(/const ready = \$derived\(player\.ready && play\);[\s\S]*canPlay\(id\)/);
		// A fresh copy of the title (keep switched) asks again without emptying the menu first.
		expect(menu).toMatch(/if \(id !== answered\) \{\s*can = null;/);
		// Play from the server Play offers first (last used, else the first); the others and Open in under the arrow.
		expect(menu).toMatch(/const first = \$derived\(servers\.find\(\(s\) => s\.id === can\?\.server\) \?\? servers\[0\]\);/);
		expect(menu).toMatch(/openPlayer\(titleId, title, s\.id, s\.episode \? \{ season: s\.episode\.season, episode: s\.episode\.episode \} : undefined\)/);
		expect(menu).toMatch(/\{:else if checked\}\s*\{#each links as l/);
		const page = read('../discover/TitlePage.svelte');
		expect(page).not.toMatch(/<PlayButton|<WatchLinks/);
		expect(page).toMatch(/data-testid="hero-library" \/>\s*<PlayMenu titleId=\{owned\.id\} title=\{d\.name\} play=\{\(d\.kind === 'movie' \|\| d\.kind === 'show'\) && ownState\.kind === 'have'\} links=\{manage && ownState\.kind !== 'missing'\} \/>/);
		expect(read('../../routes/library/[id]/+page.svelte')).toMatch(/<PlayMenu titleId=\{title!\.id\} title=\{title!\.name\} links=\{manage\} \/>/);
	});
	it('the player plays from the server picked, and starts again there', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/const server = open\.server \?\? on\?\.id;/);
		// Starting again (from the beginning, or as a transcode) stays on the same server, and a show on the same episode.
		expect(p).toMatch(/player\.open = \{ \.\.\.open, server: open\.server \?\? playingOn, \.\.\.\(nowEp \? \{ episode: \{ season: nowEp\.season, episode: nowEp\.episode \} \} : \{\}\) \};/);
	});
	it('the app frame mounts the player once and closes it at sign-out', () => {
		const layout = read('../../routes/+layout.svelte');
		expect(layout.match(/<Player \/>/g)).toHaveLength(1);
		expect(layout).toMatch(/player\.ready = false;\s*closePlayer\(\);/);
	});
	it('the player ends its play when closed or when the page goes', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/return \(\) => \{\s*gone = true;\s*finish\(\);/);
		expect(p).toMatch(/onpagehide=\{\(\) => current && void stopPlay\(current, at\(\)\)\}/);
		// The position is read before detaching resets it, and a finished movie ends the play at its end.
		expect(p).toMatch(/const ticks = at\(\);\s*detach\?\.\(\);/);
		// An episode counts down to the next one, or after a show's last to closing; a movie to what's after it.
		expect(p).toMatch(/onended=\{ended\}/);
		expect(p).toMatch(/function ended\(\) \{\s*if \(phase !== 'playing' \|\| ending === 'last'\) \{\s*closePlayer\(\);/);
		expect(read('./player-api.ts')).toMatch(/method: 'POST', body, keepalive: true/);
	});
});

// HolyArrsDev: step 3, resume points.
describe('resume', () => {
	const runtime = 7200 * TICKS;
	it('asks only past the first minute and before the last 5%', () => {
		expect(offerResume({ playable: true, resume_ticks: 0, runtime_ticks: runtime })).toBe(false);
		expect(offerResume({ playable: true, resume_ticks: 59 * TICKS, runtime_ticks: runtime })).toBe(false);
		expect(offerResume({ playable: true, resume_ticks: 600 * TICKS, runtime_ticks: runtime })).toBe(true);
		expect(offerResume({ playable: true, resume_ticks: 6900 * TICKS, runtime_ticks: runtime })).toBe(false);
		expect(offerResume({ playable: true, resume_ticks: 600 * TICKS })).toBe(true);
		expect(offerResume({ playable: true })).toBe(false);
	});
	it('words a position as a clock', () => {
		expect(clock(0)).toBe('0:00');
		expect(clock(65 * TICKS)).toBe('1:05');
		expect(clock(3725 * TICKS + 9_999_999)).toBe('1:02:05');
	});
	it('the player reports progress and starts where I pick', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/startPlay\(open\.titleId, from, /);
		expect(p).toMatch(/if \(Date\.now\(\) - lastSent >= 10_000\) send\('timeupdate'\);/);
		expect(p).toMatch(/startPosition: startAt > 0 \? startAt : -1/);
	});
	it('a stream that never starts says so after 20 s and offers the beginning', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/if \(gone\(\) \|\| started \|\| \(v\.paused && v\.readyState >= 3\)\) return;\s*stalled = true;/);
		expect(p).toMatch(/\{#if stalled\}<Button variant="primary" onclick=\{fromBeginning\}/);
		expect(p).toMatch(/if \(here && offerResume\(here\) && !again\)/);
	});
});

// HolyArrsDev: step 4, direct play.
describe('direct play', () => {
	it('counts only codecs the browser is sure of', () => {
		const answers: Record<string, string> = {
			'video/mp4; codecs="avc1.640028"': 'probably',
			'audio/mp4; codecs="mp4a.40.2"': 'probably',
			'audio/mp4; codecs="opus"': 'maybe',
			'audio/mp4; codecs="ac-3"': ''
		};
		expect(browserCan({ canPlayType: (t: string) => (answers[t] ?? '') as CanPlayTypeResult })).toEqual({ video: ['h264'], audio: ['aac'] });
		expect(browserCan(null)).toEqual({ video: [], audio: [] });
	});
	it('the player offers direct play, and plays a file it fails on again as a transcode from where it got to', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/startPlay\(open\.titleId, from, \{ \.\.\.settings\.startOptions\(can, again\?\.transcode\), server, episode \}\)/);
		expect(p).toMatch(/const ticks = \(v\.currentTime > 0 \? v\.currentTime : startAt\) \* TICKS;\s*settings\.fallBack\(\);\s*again\(ticks, true\);/);
		expect(p).toMatch(/v\.removeEventListener\('error', failed\);/);
	});
});

// HolyArrsDev: the Play menu's look and the Library's Play.
describe('play menu and library play', () => {
	it('the menu says which kind of server to open in, and opens centred under the whole pill', () => {
		const m = read('./PlayMenu.svelte');
		expect(m).toMatch(/t\('mediaservers\.openIn', \{ name: kindOf\(l\.kind\) \}\)/);
		expect(m).toMatch(/const left = Math\.min\(Math\.max\(r\.left \+ r\.width \/ 2 - w \/ 2, 12\), vw - w - 12\);/);
		expect(m).toMatch(/width: max-content;/);
		// The Follow button's frosted look, not the white primary pill.
		expect(m).toMatch(/\.play-menu \{[^}]*background: rgb\(255 255 255 \/ 14%\);[^}]*backdrop-filter: blur\(20px\)/);
	});
	it('each Library view shows Play where the design puts it', () => {
		const list = read('../mediafiles/LibraryList.svelte');
		// Rows and Banners: first in the hover buttons, for anyone who can play (not only managers).
		expect(list.match(/<span class="acts">\{#if !selecting\}<LibraryPlay \{t\} look="icon" tabindex=\{ri === active \? 0 : -1\} \/>\{\/if\}/g)).toHaveLength(2);
		// Overview: right of the kept bell.
		expect(list).toMatch(/size=\{15\}( href=\{keepHref\(t\)\})? \/><\/span><LibraryPlay \{t\} look="button" \/><\/h2>/);
		// Posters: a pill above the details.
		expect(list).toMatch(/playT=\{t\} \/>/);
		expect(read('../mediafiles/LibraryPoster.svelte')).toMatch(/\{#if playT && !selecting\}<LibraryPlay t=\{playT\} look="pill" \/>\{\/if\}\s*<p class="g-state/);
	});
	it('a Library Play only asks for movies with a file there and shows with an episode, all shown titles in one request', () => {
		const p = read('../mediafiles/LibraryPlay.svelte');
		expect(p).toMatch(/const have = \$derived\(t\.kind === 'show' \? \(t\.show\?\.in_library \?\? 0\) > 0 : t\.kind === 'movie' && \(t\.slots \?\? \[\]\)\.some/);
		expect(p).toMatch(/if \(player\.ready && have && !\(t\.id in libraryPlay\.titles\)\) wantPlay\(t\.id\);/);
		const core = read('../core/trailer/theater.svelte.ts');
		expect(core).toMatch(/wantTimer \?\?= setTimeout\(askPlay, 40\);/);
		expect(core).toMatch(/for \(let i = 0; i < ids\.length; i \+= 500\)/);
		expect(read('./Player.svelte')).toMatch(/playingOn = s\.server;\s*settings\.started\(s\);\s*\/\/[^\n]*\n\s*forgetPlay\(\);/);
	});
});

// HolyArrsDev: step 5, shows.
describe('shows', () => {
	it('names episodes S1 E3, S1 E1–2 for a file holding two, and with the name under the show', async () => {
		const { epCode, epLine } = await import('./player-api.ts');
		expect(epCode({ season: 1, episode: 3 })).toBe('S1 E3');
		expect(epCode({ season: 1, episode: 1, last: 2 })).toBe('S1 E1–2');
		expect(epLine({ season: 2, episode: 4, last: 4, name: 'Woe’s Hollow', resume_ticks: 0, runtime_ticks: 0, played: false })).toBe('S2 E4 · Woe’s Hollow');
		expect(epLine({ season: 2, episode: 4, last: 4, name: '', resume_ticks: 0, runtime_ticks: 0, played: false })).toBe('S2 E4');
	});
	it('asks for an episode, or my next one, and starts the same one it asked about', () => {
		const api = read('./player-api.ts');
		expect(api).toMatch(/`\/player\/titles\/\$\{titleId\}\$\{ep \? `\?season=\$\{ep\.season\}&episode=\$\{ep\.episode\}` : ''\}`/);
		expect(api).toMatch(/\.\.\.\(opts\.episode \? \{ season: opts\.episode\.season, episode: opts\.episode\.episode \} : \{\}\)/);
		const p = read('./Player.svelte');
		expect(p).toMatch(/canPlay\(open\.titleId, open\.episode\)/);
		expect(p).toMatch(/const episode = open\.episode \?\? \(nowEp \? \{ season: nowEp\.season, episode: nowEp\.episode \} : undefined\);/);
	});
	it('the player names the episode, offers the Next card, and counts down at the end of an episode', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/<PlayerTitle name=\{player\.open\.title\} ep=\{nowEp \? epLine\(nowEp\) : ''\} logo=\{art\.logo\} known=\{art\.logoKnown\} onclose=\{closePlayer\} bind:button=\{closeBtn\} \/>/);
		expect(read('./PlayerTitle.svelte')).toMatch(/\{#if ep\}<span class="ep" dir="auto" data-testid="player-episode">\{ep\}<\/span>\{\/if\}/);
		expect(p).toMatch(/\{#if upNext && !missing && phase === 'playing' && !ending && !episodesOpen && !settings\.open\}\s*<PlayerNextCard ep=\{upNext\}[^\n]*onplay=\{playNext\} \/>/);
		expect(p).toMatch(/const UP_NEXT_SECONDS = 10;/);
		expect(p).toMatch(/countdown -= 1;\s*if \(countdown <= 0\) \(ending === 'next' \? \(missing \? goToEpisode : playNext\) : ending === 'movie' \? movieDone : closePlayer\)\(\);/);
		expect(p).toMatch(/player\.open = \{ \.\.\.open, server: open\.server \?\? playingOn, episode: \{ season: e\.season, episode: e\.episode \} \};/);
		// Cancel goes back to the show's page; Watch the credits stays on them; closing ends the countdown.
		expect(p).toMatch(/<PlayerEndScreen [^\n]*onplay=\{playNext\} ongo=\{goToEpisode\} oncancel=\{closePlayer\} oncredits=\{watchCredits\} onepisodes=\{openEpisodes\} \/>/);
		expect(p).toMatch(/function finish\(\) \{\s*clearTimeout\(watchdog\);\s*clearInterval\(freezeTimer\);\s*unfreeze = null;\s*stopCountdown\(\);/);
	});
	it('Play on a show names its episode, Resume when I stopped part way, and asks again when the player closes', () => {
		const menu = read('./PlayMenu.svelte');
		expect(menu).toMatch(/'mediaservers\.player\.resumeEpFrom' : 'mediaservers\.player\.playEpFrom', \{ ep: epCode\(s\.episode\) \}/);
		expect(menu).toMatch(/\/\/ Not while the player is open[^\n]*\n\s*if \(player\.open\) return;/);
	});
	it('each episode with a file has ▶ on its picture in the Library tab, asked about once per show', () => {
		const lib = read('../discover/TitleLibrary.svelte');
		expect(lib).toMatch(/<span class="epr-n">\{e\.episode\}<\/span><EpisodePlay titleId=\{o\.id\} title=\{o\.name\} season=\{se\.number\} episode=\{e\.episode\} name=\{e\.name\} have=\{!!st\?\.file\} \/><\/span>/);
		const ep = read('./EpisodePlay.svelte');
		expect(ep).toMatch(/showPlayable\(id\)/);
		expect(read('./episode-play.ts')).toMatch(/const shows = new Map<number, Asked>\(\);/);
		expect(ep).toMatch(/openPlayer\(titleId, title, undefined, \{ season, episode \}\)/);
	});
});

// HolyArrsDev: the Overview's episode cards (title page, Seasons), design "D · Info bar".
describe('episode cards', () => {
	it('an episode the server has gets a bottom band: ▶ with Play / Resume / Watched words, and the server logo on the right', () => {
		const c = read('./EpisodeCardPlay.svelte');
		expect(c).toMatch(/\.band \{ position: absolute; left: 0; right: 0; bottom: 0; height: 64px; background: linear-gradient\(to top/);
		expect(c).toMatch(/\.logo \{ position: absolute; right: 10px; bottom: 15px; display: flex; \}/);
		expect(c).toMatch(/ep\?\.played \? t\('mediaservers\.player\.cardWatched'\) : part \? t\('mediaservers\.player\.cardResume', \{ n: left \}\) : t\('mediaservers\.player\.cardPlay'\)/);
		expect(c).toMatch(/openPlayer\(titleId, title, undefined, \{ season, episode \}\)/);
	});
	it('a partly watched episode has a red progress line with a rounded end; a watched one a Watched tag', () => {
		const c = read('./EpisodeCardPlay.svelte');
		expect(c).toMatch(/\.bar > span \{ display: block; height: 100%; border-radius: 0 2px 2px 0; background: #e5484d; \}/);
		expect(c).toMatch(/\{#if part\}<span class="bar" aria-hidden="true"><span style:width=\{`\$\{done\}%`\}><\/span><\/span>\{\/if\}/);
		expect(c).toMatch(/\{#if ep\.played\}<span class="watched">/);
	});
	it('one request per show lists its episodes (with my progress), and the player closing makes it ask again', () => {
		const e = read('./episode-play.ts');
		expect(e).toMatch(/api\.get<Playable>\(`\/player\/titles\/\$\{titleId\}\?episodes=1`\)/);
		expect(e).toMatch(/if \(had && had\.at > closedAt\) return had\.answer;/);
		expect(e).toMatch(/p\.servers\?\.find\(\(s\) => s\.id === p\.server\)\?\.kind/);
		expect(read('./Player.svelte')).toMatch(/stopCountdown\(\);\n\t+\/\/ The title page's episode cards ask again[^\n]*\n\t+playerClosed\(\);/);
	});
	it('the Seasons list draws it over each episode picture on a Library title', () => {
		const f = read('../shows/SeasonFolds.svelte');
		expect(f).toMatch(/\{@render still\?\.\(shown, c\.key, c\.title\)\}/);
		const page = read('../discover/TitlePage.svelte');
		expect(page).toMatch(/\{#snippet epPlay\(season: number, episode: number, name: string\)\}\{#if owned\}<EpisodeCardPlay titleId=\{owned\.id\} title=\{owned\.name\} \{season\} \{episode\} \{name\} \/>\{\/if\}\{\/snippet\}/);
	});
});

describe('a picture that freezes while the sound plays on', () => {
	it('is watched twice a second while playing, and stops being watched when the play ends', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/freezeTimer = setInterval\(\(\) => \{[\s\S]*?freeze\.check\(\{ now, time: v\.currentTime, frames: decodedFrames\(v\), running \}\)[\s\S]*?\}, FREEZE_LOOK_MS\);/);
		expect(p).toMatch(/function finish\(\) \{\s*clearTimeout\(watchdog\);\s*clearInterval\(freezeTimer\);\s*unfreeze = null;/);
	});

	it('nudges, rebuilds the decoder, then plays the H.264 stream; a file plays again as a transcode', () => {
		const p = read('./Player.svelte');
		expect(p).toMatch(/const step = ladder\.next\(now, !!ending, !!unfreeze\.reset\);/);
		expect(p).toMatch(/if \(step === 'nudge'\) v\.currentTime = Math\.min\(v\.currentTime \+ NUDGE_S, v\.duration \|\| Infinity\);/);
		expect(p).toMatch(/else if \(step === 'reset'\) unfreeze\.reset\?\.\(\);\s*else if \(step === 'fallBack'\) unfreeze\.fallBack\(v\.currentTime \* TICKS\);/);
		expect(p).toMatch(/reset: \(\) => hls\.recoverMediaError\(\),/);
		expect(p).toMatch(/fallBack: \(ticks\) => \(settings\.fallBack\(\) \? again\(ticks, false\) : hls\.recoverMediaError\(\)\),/);
		expect(p).toMatch(/v\.addEventListener\('error', failed, \{ once: true \}\);\s*unfreeze = \{ fallBack: failed \};/);
	});

	it('keeps watching while the end screen shows, where the ladder stops before a restart', () => {
		expect(read('./Player.svelte')).not.toMatch(/if \(ending\) return freeze\.reset\(\);/);
	});

	it('keeps less played video behind on a remux, and caps the buffer by size', () => {
		expect(read('./Player.svelte')).toMatch(/maxBufferSize: 60e6, backBufferLength: settings\.tracks\?\.remux \? 10 : 30/);
	});
});

describe('the title top left (U2, U5, U6)', () => {
	const title = read('./PlayerTitle.svelte');
	const art = read('./player-art.svelte.ts');
	it("shows the title's logo from the title page's metadata, through the picture cache", () => {
		expect(art).toMatch(/api\.get<\{ logo\?: string \| null \}>\(`\/metadata\/\$\{v\.kind\}\/\$\{encodeURIComponent\(tmdb\)\}`\)/);
		expect(art).toMatch(/this\.logo = typeof logo === 'string' && logo\.trim\(\) \? proxied\(logo\) : null;/);
		expect(title).toMatch(/<img class="logo" class:dark src=\{white \?\? shown\} alt=\{name\}/);
	});
	it('shows the whole name, never cut off, when there is no logo or it fails', () => {
		expect(title).toMatch(/const showName = \$derived\(!shown && \(known \|\| waited \|\| failed\)\);/);
		expect(title).toMatch(/\.name \{[^}]*overflow-wrap: anywhere;/);
		expect(title).not.toMatch(/text-overflow: ellipsis/);
	});
	it('gives phones the bare arrow and big screens the solid round button', () => {
		expect(title).toMatch(/\.back \{[^}]*border-radius: 50%;[^}]*background: rgb\(18 18 26 \/ 74%\);/);
		expect(title).toMatch(/@media \(max-width: 640px\), \(max-height: 500px\) \{\s*\.ptitle \{ gap: 4px; \}\s*\.back \{ border: 0; background: transparent;/);
	});
});
