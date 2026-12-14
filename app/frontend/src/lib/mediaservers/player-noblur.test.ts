import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Nothing in the player blurs the picture behind it or uses a CSS filter: over an HDR video on Android a backdrop
// blur made Chrome keep switching between handing the video to the screen and drawing it itself, and filtered parts
// (the title logo's shadow and white copy) flashed as the controls came and went.
describe('the player over its video', () => {
	it('has no backdrop blur and no filter', () => {
		const dir = new URL('./', import.meta.url);
		const files = readdirSync(dir).filter((f) => /^Player.*\.svelte$/.test(f));
		expect(files.length).toBeGreaterThan(5);
		for (const f of files) {
			const style = readFileSync(new URL(f, dir), 'utf8').split('<style>')[1] ?? '';
			expect(style, f).not.toMatch(/filter\s*:/);
		}
	});
});
