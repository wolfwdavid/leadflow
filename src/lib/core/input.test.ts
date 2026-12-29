import { describe, expect, it } from 'vitest';
import { MAX_PASTE, parsePasted, parseWhole } from './input.ts';

const none = new Set<string>();

describe('parsePasted', () => {
	it('refuses an empty box', () => {
		expect(parsePasted('', none)).toEqual({ ok: false, reason: 'nothing was pasted' });
		expect(parsePasted('  \n\t ', none)).toEqual({ ok: false, reason: 'nothing was pasted' });
	});

	it('refuses a text that is too long before parsing it', () => {
		expect(MAX_PASTE).toBe(20000);
		// Valid JSON, one character over the limit: refused for its length, not parsed.
		const long = `"${'a'.repeat(MAX_PASTE - 1)}"`;
		expect(long).toHaveLength(MAX_PASTE + 1);
		expect(parsePasted(long, none)).toEqual({
			ok: false,
			reason: 'the text is longer than 20000 characters'
		});
		expect(parsePasted(long.slice(1), none)).toEqual({ ok: false, reason: 'the text is not JSON' });
	});

	it('refuses text that is not JSON', () => {
		expect(parsePasted('{not json', none)).toEqual({ ok: false, reason: 'the text is not JSON' });
		expect(parsePasted('hello', none)).toEqual({ ok: false, reason: 'the text is not JSON' });
	});

	it('keeps an id that is free', () => {
		const result = parsePasted('{"id":"mine-1","source":"form"}', new Set(['p001']));
		expect(result).toEqual({
			ok: true,
			payload: { id: 'mine-1', source: 'form' },
			id: 'mine-1',
			renamedFrom: null
		});
	});

	it('renames an id that is already used to the first free pasted-N', () => {
		expect(parsePasted('{"id":"p004"}', new Set(['p004']))).toEqual({
			ok: true,
			payload: { id: 'pasted-1' },
			id: 'pasted-1',
			renamedFrom: 'p004'
		});
		expect(parsePasted('{"id":"p004","a":1}', new Set(['p004', 'pasted-1']))).toEqual({
			ok: true,
			payload: { id: 'pasted-2', a: 1 },
			id: 'pasted-2',
			renamedFrom: 'p004'
		});
	});

	it('gives an object without a usable id the first free pasted-N', () => {
		for (const text of ['{"a":1}', '{"a":1,"id":7}', '{"a":1,"id":""}', '{"a":1,"id":"  "}']) {
			expect(parsePasted(text, none), text).toEqual({
				ok: true,
				payload: { a: 1, id: 'pasted-1' },
				id: 'pasted-1',
				renamedFrom: null
			});
		}
	});

	it('passes on a value that is not an object unchanged', () => {
		expect(parsePasted('[1]', none)).toEqual({ ok: true, payload: [1], id: 'pasted-1', renamedFrom: null });
		expect(parsePasted('7', none)).toEqual({ ok: true, payload: 7, id: 'pasted-1', renamedFrom: null });
		expect(parsePasted('null', new Set(['pasted-1']))).toEqual({
			ok: true,
			payload: null,
			id: 'pasted-2',
			renamedFrom: null
		});
	});

	it('does not let a __proto__ key reach other objects', () => {
		for (const taken of [none, new Set(['a'])]) {
			const result = parsePasted('{"__proto__":{"x":1},"id":"a"}', taken);
			expect(result.ok).toBe(true);
			expect(({} as Record<string, unknown>).x).toBeUndefined();
			expect(Object.prototype).not.toHaveProperty('x');
			if (result.ok) expect(Object.getPrototypeOf(result.payload)).toBe(Object.prototype);
		}
	});

	it('never throws, whatever the text', () => {
		for (const text of ['{', '}', '[', '"', '\u0000', '{"id":{}}', '1e999', 'undefined', 'NaN', '{"id":null}']) {
			expect(() => parsePasted(text, none), text).not.toThrow();
		}
	});
});

describe('parseWhole', () => {
	it('reads a whole number from 0 to the maximum', () => {
		expect(parseWhole('25', 100)).toBe(25);
		expect(parseWhole(' 0 ', 100)).toBe(0);
		expect(parseWhole('100', 100)).toBe(100);
		expect(parseWhole('200', 200)).toBe(200);
	});

	it('refuses everything else', () => {
		for (const text of ['101', '-1', '2.5', '1e2', '', 'abc', '١٢', '0x10', '1 2']) {
			expect(parseWhole(text, 100), text).toBeNull();
		}
	});
});
