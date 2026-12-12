import { describe, expect, it } from 'vitest';
import { qrRows } from './qr.ts';

// The expected codes come from the server's encoder (internal/accounts/qr), which this ports.
const HI = [
	'111111100111101111111',
	'100000100110101000001',
	'101110101101101011101',
	'101110101100101011101',
	'101110101001101011101',
	'100000101100101000001',
	'111111101010101111111',
	'000000001011100000000',
	'101111100000101111100',
	'011101010010100100001',
	'001100110101010011110',
	'111010000100000110100',
	'111010100001010010101',
	'000000001001111001001',
	'111111100010101100010',
	'100000101111111001001',
	'101110101000100100100',
	'101110101110100100100',
	'101110101001010011100',
	'100000100110000110100',
	'111111101011010011110'
];

describe('qrRows', () => {
	it('draws the same code as the server', () => {
		expect(qrRows('hi')).toEqual(HI);
	});
	it('fits a My account link with finder corners', () => {
		const rows = qrRows('https://holyarrs-dev.example.com/settings/account#linked-me')!;
		const n = rows.length;
		expect(n).toBe(33);
		expect(rows.every((r) => r.length === n && /^[01]+$/.test(r))).toBe(true);
		expect(rows[0].startsWith('1111111') && rows[0].endsWith('1111111')).toBe(true);
	});
	it('says no to text too long for version 10', () => {
		expect(qrRows('x'.repeat(214))).toBeNull();
		expect(qrRows('x'.repeat(213))).not.toBeNull();
	});
});
