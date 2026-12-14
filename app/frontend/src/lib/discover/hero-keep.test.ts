import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// HolyArrsDev: the title page hero keeps its kept bell. Upstream has none, so a merge can drop it without anything
// else failing.
describe('the hero kept bell', () => {
	const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
	it('is on the title page, before the clean-up Keep shield', () => {
		expect(read('./TitlePage.svelte')).toMatch(/<HeroKeepBell \{own\} kind=\{d\.kind\} \/>\s*<!-- HolyArrsDev: clean-up Keep as a shield button/);
	});
	it('switches a movie for a manager and opens the Library tab otherwise', () => {
		const b = read('./HeroKeepBell.svelte');
		expect(b).toMatch(/const flip = \$derived\(kind === 'movie' && own\.manage\);/);
		expect(b).toMatch(/onclick=\{\(\) => \(flip \? own\.ownRun\('keep'\) : own\.setTab\('library'\)\)\}/);
		expect(b).toMatch(/<KeepBell \{look\} size=\{20\} bare \/>/);
		expect(b).toMatch(/\{#if owned && \(kind === 'movie' \|\| kind === 'show'\)\}/);
	});
	it('starts its own line of the hero buttons', () => {
		expect(read('./HeroKeepBell.svelte')).toMatch(/<span class="hero-break" aria-hidden="true" use:lineBreak><\/span>/);
	});
});
