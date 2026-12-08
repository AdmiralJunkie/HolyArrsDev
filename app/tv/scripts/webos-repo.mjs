// Makes the Homebrew Channel repository in webos-repo/ for a built .ipk, so a rooted TV can install and update the
// wrapper from the Homebrew Channel: copies the .ipk there and writes apps.json describing it. Both are committed
// and read from the branch through raw.githubusercontent.com, which sends the CORS header the Homebrew Channel's
// page needs (release downloads don't). Run it after `ares-package` when the wrapper changes, with its version
// in webos/appinfo.json raised so TVs see an update; remove the old .ipk.
//
// Usage: node scripts/webos-repo.mjs <path to .ipk>
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const REPO = 'AdmiralJunkie/HolyArrsDev';
const BRANCH = 'feature/webos-tv';
const [ipk] = process.argv.slice(2);
if (!ipk) {
	console.error('usage: node scripts/webos-repo.mjs <path to .ipk>');
	process.exit(1);
}

const app = JSON.parse(readFileSync('webos/appinfo.json', 'utf8'));
const bytes = readFileSync(ipk);
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/app/tv`;
const iconUri = `${RAW}/webos/icon.png`;
const short = 'HolyArrs on the TV: sign in, browse your library and play through your media server.';

const manifest = {
	id: app.id,
	version: app.version,
	type: app.type,
	title: app.title,
	appDescription: short,
	iconUri,
	sourceUrl: `https://github.com/${REPO}/tree/${BRANCH}/app/tv`,
	rootRequired: false,
	ipkUrl: `${RAW}/webos-repo/${basename(ipk)}`,
	ipkHash: { sha256: createHash('sha256').update(bytes).digest('hex') },
	ipkSize: bytes.length
};

const repo = {
	paging: { page: 1, count: 1, maxPage: 1, itemsTotal: 1, prevUrl: null, nextUrl: null },
	packages: [
		{
			id: app.id,
			title: app.title,
			iconUri,
			manifest,
			pool: 'main',
			category: 'multimedia',
			requirements: { webosRelease: '>=6.0' },
			shortDescription: short
		}
	]
};

mkdirSync('webos-repo', { recursive: true });
copyFileSync(ipk, `webos-repo/${basename(ipk)}`);
writeFileSync('webos-repo/apps.json', JSON.stringify(repo, null, '\t') + '\n');
console.log(`webos-repo/apps.json: ${app.id} ${app.version}, ${bytes.length} bytes, ${manifest.ipkHash.sha256}`);
