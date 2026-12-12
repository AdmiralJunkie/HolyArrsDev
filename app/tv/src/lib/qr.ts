// QR codes, so the start-up screen can show one to open My account on a
// phone. A port of the server's own encoder (internal/accounts/qr): byte
// mode, medium error correction, versions 1 to 10 (up to 213 bytes).

const totalCodewords = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const blocks = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const eccPerBlock = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const alignAt: number[][] = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const dataCodewords = (v: number) => totalCodewords[v] - blocks[v] * eccPerBlock[v];

function gfMul(x: number, y: number): number {
	let z = 0;
	for (let i = 7; i >= 0; i--) {
		z = (z << 1) ^ ((z >> 7) * 0x11d);
		z ^= ((y >> i) & 1) * x;
	}
	return z & 0xff;
}

function rsDivisor(degree: number): number[] {
	const out = new Array<number>(degree).fill(0);
	out[degree - 1] = 1;
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < out.length; j++) {
			out[j] = gfMul(out[j], root);
			if (j + 1 < out.length) out[j] ^= out[j + 1];
		}
		root = gfMul(root, 2);
	}
	return out;
}

function rsRemainder(data: number[], div: number[]): number[] {
	const out = new Array<number>(div.length).fill(0);
	for (const b of data) {
		const f = b ^ out[0];
		out.shift();
		out.push(0);
		for (let i = 0; i < out.length; i++) out[i] ^= gfMul(div[i], f);
	}
	return out;
}

class Code {
	v: number;
	size: number;
	dark: boolean[][];
	fixed: boolean[][];

	constructor(v: number) {
		this.v = v;
		this.size = 17 + 4 * v;
		this.dark = grid(this.size);
		this.fixed = grid(this.size);
	}

	set(x: number, y: number, dark: boolean) {
		this.dark[y][x] = dark;
		this.fixed[y][x] = true;
	}

	functions() {
		const n = this.size;
		for (let i = 0; i < n; i++) {
			this.set(6, i, i % 2 === 0);
			this.set(i, 6, i % 2 === 0);
		}
		this.finder(3, 3);
		this.finder(n - 4, 3);
		this.finder(3, n - 4);
		const pos = alignAt[this.v];
		const last = pos.length - 1;
		for (let i = 0; i < pos.length; i++) {
			for (let j = 0; j < pos.length; j++) {
				if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
				for (let dy = -2; dy <= 2; dy++) {
					for (let dx = -2; dx <= 2; dx++) this.set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
				}
			}
		}
		this.format(0);
		if (this.v >= 7) {
			let rem = this.v;
			for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
			const bits = (this.v << 12) | rem;
			for (let i = 0; i < 18; i++) {
				const on = ((bits >> i) & 1) === 1;
				const a = n - 11 + (i % 3);
				const b = Math.floor(i / 3);
				this.set(a, b, on);
				this.set(b, a, on);
			}
		}
	}

	finder(cx: number, cy: number) {
		for (let dy = -4; dy <= 4; dy++) {
			for (let dx = -4; dx <= 4; dx++) {
				const x = cx + dx;
				const y = cy + dy;
				if (x < 0 || y < 0 || x >= this.size || y >= this.size) continue;
				const d = Math.max(Math.abs(dx), Math.abs(dy));
				this.set(x, y, d !== 2 && d !== 4);
			}
		}
	}

	format(mask: number) {
		let rem = mask;
		for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
		const bits = ((mask << 10) | rem) ^ 0x5412;
		const bit = (i: number) => ((bits >> i) & 1) === 1;
		const n = this.size;
		for (let i = 0; i <= 5; i++) this.set(8, i, bit(i));
		this.set(8, 7, bit(6));
		this.set(8, 8, bit(7));
		this.set(7, 8, bit(8));
		for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i));
		for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(i));
		for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(i));
		this.set(8, n - 8, true);
	}

	bits(data: Uint8Array): number[] {
		const out: number[] = [];
		let acc = 0;
		let n = 0;
		const put = (val: number, width: number) => {
			for (let i = width - 1; i >= 0; i--) {
				acc = (acc << 1) | ((val >> i) & 1);
				if (++n === 8) {
					out.push(acc & 0xff);
					acc = 0;
					n = 0;
				}
			}
		};
		put(0b0100, 4);
		put(data.length, this.v >= 10 ? 16 : 8);
		for (let i = 0; i < data.length; i++) put(data[i], 8);
		const room = dataCodewords(this.v);
		put(0, Math.min(4, room * 8 - out.length * 8 - n));
		if (n > 0) put(0, 8 - n);
		for (let pad = 0; out.length < room; pad++) out.push(pad % 2 === 0 ? 0xec : 0x11);
		return out;
	}

	withEcc(data: number[]): number[] {
		const nb = blocks[this.v];
		const ecc = eccPerBlock[this.v];
		const short = Math.floor(totalCodewords[this.v] / nb);
		const numShort = nb - (totalCodewords[this.v] % nb);
		const div = rsDivisor(ecc);
		const parts: number[][] = [];
		const eccs: number[][] = [];
		for (let i = 0, at = 0; i < nb; i++) {
			const n = short - ecc + (i >= numShort ? 1 : 0);
			const part = data.slice(at, at + n);
			parts.push(part);
			eccs.push(rsRemainder(part, div));
			at += n;
		}
		const out: number[] = [];
		for (let i = 0; i <= short - ecc; i++) for (const p of parts) if (i < p.length) out.push(p[i]);
		for (let i = 0; i < ecc; i++) for (const e of eccs) out.push(e[i]);
		return out;
	}

	data(words: number[]) {
		let i = 0;
		const n = this.size;
		for (let right = n - 1; right >= 1; right -= 2) {
			if (right === 6) right = 5;
			for (let vert = 0; vert < n; vert++) {
				for (let j = 0; j < 2; j++) {
					const x = right - j;
					const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
					if (!this.fixed[y][x] && i < words.length * 8) {
						this.dark[y][x] = ((words[i >> 3] >> (7 - (i & 7))) & 1) === 1;
						i++;
					}
				}
			}
		}
	}

	mask(m: number) {
		for (let y = 0; y < this.size; y++) {
			for (let x = 0; x < this.size; x++) {
				if (this.fixed[y][x]) continue;
				let flip = false;
				switch (m) {
					case 0:
						flip = (x + y) % 2 === 0;
						break;
					case 1:
						flip = y % 2 === 0;
						break;
					case 2:
						flip = x % 3 === 0;
						break;
					case 3:
						flip = (x + y) % 3 === 0;
						break;
					case 4:
						flip = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
						break;
					case 5:
						flip = ((x * y) % 2) + ((x * y) % 3) === 0;
						break;
					case 6:
						flip = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
						break;
					case 7:
						flip = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
						break;
				}
				if (flip) this.dark[y][x] = !this.dark[y][x];
			}
		}
	}

	penalty(): number {
		const n = this.size;
		const at = (x: number, y: number, rows: boolean) => (rows ? this.dark[y][x] : this.dark[x][y]);
		let score = 0;
		for (const rows of [true, false]) {
			for (let y = 0; y < n; y++) {
				let run = 1;
				for (let x = 1; x <= n; x++) {
					if (x < n && at(x, y, rows) === at(x - 1, y, rows)) {
						run++;
						continue;
					}
					if (run >= 5) score += 3 + run - 5;
					run = 1;
				}
				for (let x = 0; x + 11 <= n; x++) {
					const a: boolean[] = [];
					for (let k = 0; k < 11; k++) a.push(at(x + k, y, rows));
					const p1 = a[0] && !a[1] && a[2] && a[3] && a[4] && !a[5] && a[6] && !a[7] && !a[8] && !a[9] && !a[10];
					const p2 = !a[0] && !a[1] && !a[2] && !a[3] && a[4] && !a[5] && a[6] && a[7] && a[8] && !a[9] && a[10];
					if (p1 || p2) score += 40;
				}
			}
		}
		let dark = 0;
		for (let y = 0; y < n; y++) {
			for (let x = 0; x < n; x++) {
				if (this.dark[y][x]) dark++;
				if (x + 1 < n && y + 1 < n) {
					const d = this.dark[y][x];
					if (this.dark[y][x + 1] === d && this.dark[y + 1][x] === d && this.dark[y + 1][x + 1] === d) score += 3;
				}
			}
		}
		const total = n * n;
		const k = Math.floor((Math.abs(dark * 20 - total * 10) + total - 1) / total) - 1;
		return score + k * 10;
	}
}

function grid(n: number): boolean[][] {
	const g: boolean[][] = [];
	for (let i = 0; i < n; i++) g.push(new Array<boolean>(n).fill(false));
	return g;
}

/** The code's modules row by row (true is dark), or null when the text is too long. Leave a 4-module light margin around it. */
export function qrModules(text: string): boolean[][] | null {
	const data = new TextEncoder().encode(text);
	let v = 1;
	for (; v <= 10; v++) {
		const count = v >= 10 ? 16 : 8;
		if (4 + count + 8 * data.length <= dataCodewords(v) * 8) break;
	}
	if (v > 10) return null;
	const c = new Code(v);
	c.functions();
	c.data(c.withEcc(c.bits(data)));
	let best = 0;
	let bestScore = -1;
	for (let m = 0; m < 8; m++) {
		c.mask(m);
		c.format(m);
		const s = c.penalty();
		if (bestScore < 0 || s < bestScore) {
			best = m;
			bestScore = s;
		}
		c.mask(m);
	}
	c.mask(best);
	c.format(best);
	return c.dark;
}

/** The code as rows of "1" (dark) and "0", as the server's QRRows gives it. */
export function qrRows(text: string): string[] | null {
	const m = qrModules(text);
	return m ? m.map((row) => row.map((d) => (d ? '1' : '0')).join('')) : null;
}
