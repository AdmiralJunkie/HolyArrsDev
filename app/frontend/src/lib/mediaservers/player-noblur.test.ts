import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Nothing in the player blurs the picture behind it: over an HDR video a backdrop blur made Android Chrome keep
// switching between handing the video to the screen and drawing it itself, which flashed the page.
describe('the player over its video', () => {
	it('has no backdrop blur', () => {
		const dir = new URL('./', import.meta.url);
		const files = readdirSync(dir).filter((f) => /^Player.*\.svelte$/.test(f));
		expect(files.length).toBeGreaterThan(5);
		for (const f of files) expect(readFileSync(new URL(f, dir), 'utf8'), f).not.toMatch(/backdrop-filter/);
	});
});
