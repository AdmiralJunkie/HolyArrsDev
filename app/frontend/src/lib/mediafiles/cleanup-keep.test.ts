import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// HolyArrsDev: the clean-up Keep moved from a tick box under the hero to a shield button in it.
const get = vi.fn(async (..._a: unknown[]) => ({ keep: false, leaves_at: '2026-12-20T00:00:00Z' }));
const put = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('#lib/core/api.ts', () => ({ api: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) }, message: (e: unknown) => String(e) }));
vi.mock('#lib/core/toasts.svelte.ts', () => ({ toasts: { push: vi.fn() } }));
const { cleanupKeep, loadCleanupKeep, setCleanupKeep } = await import('#lib/ui/title-keep.svelte.ts');

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('clean-up Keep', () => {
	beforeEach(() => {
		get.mockClear();
		put.mockClear();
	});
	it('asks once per title, however many parts of the page show it', async () => {
		loadCleanupKeep(41);
		loadCleanupKeep(41);
		await vi.waitFor(() => expect(cleanupKeep.info).toEqual({ keep: false, leaves_at: '2026-12-20T00:00:00Z' }));
		loadCleanupKeep(41);
		expect(get.mock.calls).toEqual([['/titles/41/keep']]);
	});
	it('reads afresh when the page opens again later', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(Date.now() + 5000);
		loadCleanupKeep(41);
		await vi.waitFor(() => expect(get.mock.calls).toEqual([['/titles/41/keep']]));
		vi.useRealTimers();
	});
	it('the ⋯ menu\'s Never clean up switch uses the same store, so it and the shield always agree', () => {
		const m = read('../ui/TitleInfoMenu.svelte');
		expect(m).toContain("import { cleanupKeep, loadCleanupKeep, setCleanupKeep } from './title-keep.svelte.ts';");
		expect(m).toContain('const info = $derived(cleanupKeep.id === titleId ? cleanupKeep.info : null);');
		expect(m).toContain('void setCleanupKeep(titleId, !info.keep)');
		expect(m).not.toContain('/keep`');
	});
	it('switching Keep on saves it and clears the leave day at once', async () => {
		await setCleanupKeep(41, true);
		expect(put.mock.calls).toEqual([['/titles/41/keep', { keep: true }]]);
		expect(cleanupKeep.info).toEqual({ keep: true, leaves_at: null });
	});
	it('is a round hero button before Following: a filled green shield with the tick cut out when kept, an empty white shield with a clock when not', () => {
		const b = read('./CleanupKeepButton.svelte');
		expect(b).toMatch(/onclick=\{\(\) => setCleanupKeep\(titleId, !kept\)\}/);
		expect(b).toMatch(/\.shield \{ display: grid; place-items: center; color: rgb\(255 255 255 \/ 78%\); \}/);
		expect(b).toMatch(/\.shield\.kept \{ color: #5fd38d; \}/);
		// The shield's outline always; kept fills it with the tick as a hole (evenodd, never a mask); not kept adds a clock.
		expect(b).toMatch(/<path d="M12 2\.6 L19\.2 5\.3 V11\.3[^"]*Z" fill="none" stroke="currentColor"[^>]*\/>\s*\{#if kept\}\s*<path d="M12 2\.6 [^"]*Z M10\.19 [^"]*Z" fill="currentColor" fill-rule="evenodd" \/>\s*\{:else\}\s*<circle cx="12" cy="11\.7" r="3\.7"[^>]*\/>\s*<path d="M12 9\.6 V11\.7 L13\.5 12\.7"[^>]*\/>\s*\{\/if\}/);
		expect(b).not.toMatch(/<mask/);
		// It sits right after the kept bell, inside HeroKeepBell (TitlePage's 800-line cap), so before Following.
		expect(read('../discover/HeroKeepBell.svelte')).toMatch(/<\/ActionButton>\n\t<CleanupKeepButton titleId=\{owned\.id\} \/>\n\{\/if\}/);
		expect(read('../discover/TitlePage.svelte')).toMatch(/<HeroKeepBell \{own\} kind=\{d\.kind\} \/>\{#if d\.kind === 'show' \|\| d\.kind === 'movie'\}<FollowButton/);
	});
	it('the badge under the hero only says when the title leaves; the tick box is gone', () => {
		const badge = read('./LeavingBadge.svelte');
		expect(badge).not.toMatch(/type="checkbox"|keepLabel/);
		expect(badge).toMatch(/\{#if info\?\.leaves_at\}/);
	});
});
