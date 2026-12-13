// Background pictures at 1920 px, a copy HolyArrs makes once from TMDB's
// original (the most a TV app's 1920x1080 page can show). The last few stay
// decoded, so coming back to a title is instant, and the ones beside the
// focused title are downloaded ahead.
import { root } from './api.ts';

// TMDB pictures, direct or already through HolyArrs: the file name.
const TMDB = /^(?:https?:\/\/image\.tmdb\.org\/t\/p|.*\/api\/v1\/artwork\/tmdb)\/(?:w\d+|h\d+|original)\/([A-Za-z0-9_-]+\.(?:jpg|png|webp))(?:\?.*)?$/;

export type Art = { quick: string; sharp: string };

/** The two steps for a backdrop. A picture HolyArrs stores itself has one size, used for both. */
export function artOf(src: string | null): Art | null {
	if (!src) return null;
	const m = TMDB.exec(src);
	if (!m) return { quick: src, sharp: src };
	return { quick: `${root}/api/v1/artwork/tmdb/w780/${m[1]}`, sharp: `${root}/api/v1/artwork/tmdb/original/${m[1]}?size=1920` };
}

/** A TMDB poster through HolyArrs at 342 px (posters show at 180 to 230 px), anything else as it is. */
export function posterOf(src: string): string {
	const m = TMDB.exec(src);
	return m ? `${root}/api/v1/artwork/tmdb/w342/${m[1]}` : src;
}

/** A TMDB title logo through HolyArrs at 500 px (same origin, so its darkness can be read), anything else as it is. */
export function logoOf(src: string | null): string | null {
	if (!src) return null;
	const m = TMDB.exec(src);
	return m ? `${root}/api/v1/artwork/tmdb/w500/${m[1]}` : src;
}

const KEEP = 6;
const decoded = new Map<string, HTMLImageElement>();

/** Whether src is decoded and kept, so it can show at once. */
export function ready(src: string): boolean {
	return decoded.has(src);
}

/** Loads and decodes src off screen, keeping the last few. */
export async function load(src: string): Promise<void> {
	const had = decoded.get(src);
	if (had) {
		decoded.delete(src);
		decoded.set(src, had);
		return;
	}
	const img = new Image();
	img.src = src;
	await img.decode();
	decoded.set(src, img);
	while (decoded.size > KEEP) decoded.delete(decoded.keys().next().value as string);
}

/** Starts downloading the backgrounds of titles near the focused one, without decoding them. */
export function warm(srcs: (string | null)[]): void {
	for (const s of srcs) {
		const a = artOf(s);
		if (a && !decoded.has(a.sharp)) new Image().src = a.sharp;
	}
}
