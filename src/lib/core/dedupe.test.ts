import { describe, expect, it } from 'vitest';
import { mergeFields, normaliseDomain, normaliseEmail, SOURCE_RANK } from './dedupe.ts';
import type { Intake, LeadFields, Source } from './types.ts';

function record(payloadId: string, index: number, source: Source, fields: LeadFields): Intake {
	return { payloadId, index, source, email: 'ada.quill17@alderworks.example', fields, data: {} };
}

describe('normaliseEmail', () => {
	it('removes surrounding spaces, capital letters and the plus-tag', () => {
		expect(normaliseEmail('  Ada.Quill17+event@ALDERWORKS.Example ')).toBe(
			'ada.quill17@alderworks.example'
		);
	});

	it('only lowers case and trims an address with no plus-tag', () => {
		expect(normaliseEmail(' Ada.Quill17@Alderworks.example')).toBe('ada.quill17@alderworks.example');
		expect(normaliseEmail('ada.quill17@alderworks.example')).toBe('ada.quill17@alderworks.example');
	});

	it('removes the local name from the first plus sign, and nothing before it', () => {
		expect(normaliseEmail('ada.quill17+a+b@alderworks.example')).toBe(
			'ada.quill17@alderworks.example'
		);
		expect(normaliseEmail('a.d-a_q+x@alderworks.example')).toBe('a.d-a_q@alderworks.example');
	});

	it('keeps different mailboxes different', () => {
		expect(normaliseEmail('aquill17@alderworks.example')).not.toBe(
			normaliseEmail('ada.quill17@alderworks.example')
		);
	});
});

describe('normaliseDomain', () => {
	it('takes the domain from the website in each of its written forms', () => {
		const expected = { domain: 'alderworks.example', from: 'website' };
		expect(normaliseDomain('https://WWW.Alderworks.example/pricing', 'x@other.example')).toEqual(
			expected
		);
		expect(normaliseDomain('https://www.alderworks.example/', 'x@other.example')).toEqual(expected);
		expect(normaliseDomain('www.alderworks.example', 'x@other.example')).toEqual(expected);
		expect(normaliseDomain('Alderworks.example', 'x@other.example')).toEqual(expected);
		expect(normaliseDomain(' http://alderworks.example:8080?x=1 ', 'x@other.example')).toEqual(
			expected
		);
	});

	it('takes the domain from the email when there is no website', () => {
		const expected = { domain: 'alderworks.example', from: 'email' };
		expect(normaliseDomain(undefined, 'Ada@AlderWorks.example')).toEqual(expected);
		expect(normaliseDomain('', 'Ada@AlderWorks.example')).toEqual(expected);
		expect(normaliseDomain('https://', 'Ada@AlderWorks.example')).toEqual(expected);
	});

	it('never throws, whatever the website text', () => {
		for (const website of ['://', 'www.', '/', '%%%', 'http://[::1', ' ', 'a b c', '\u0000']) {
			expect(() => normaliseDomain(website, 'ada@alderworks.example'), website).not.toThrow();
		}
	});
});

describe('mergeFields', () => {
	it('ranks the sources form, sign-up, event list, chat', () => {
		expect(SOURCE_RANK).toEqual({ form: 0, signup: 1, event: 2, chat: 3 });
	});

	it('takes each field from the form even when the chat came first', () => {
		const merged = mergeFields([
			record('p004', 3, 'chat', { title: 'Analyst', website: 'www.alderworks.example' }),
			record('p010', 9, 'form', { name: 'Ada Quill', title: 'Founder' })
		]);
		expect(merged).toEqual({
			name: { value: 'Ada Quill', from: 'p010' },
			website: { value: 'www.alderworks.example', from: 'p004' },
			title: { value: 'Founder', from: 'p010' }
		});
	});

	it('between two payloads of one source takes the earlier, and fills what only the later has', () => {
		const merged = mergeFields([
			record('p011', 10, 'event', { name: 'Ada Q.', company: 'Alderworks', country: 'GB' }),
			record('p003', 2, 'event', { name: 'Ada Quill', company: 'Alder Works' })
		]);
		expect(merged).toEqual({
			name: { value: 'Ada Quill', from: 'p003' },
			company: { value: 'Alder Works', from: 'p003' },
			country: { value: 'GB', from: 'p011' }
		});
	});

	it('lists the fields in a fixed order and leaves out the ones nobody has', () => {
		const merged = mergeFields([
			record('p002', 1, 'signup', { country: 'US', name: 'Ben Voss' }),
			record('p001', 0, 'form', { title: 'Engineer', company: 'Cobaltgrid' })
		]);
		expect(Object.keys(merged)).toEqual(['name', 'company', 'title', 'country']);
		expect(mergeFields([])).toStrictEqual({});
	});

	it('does not reorder the records it was given', () => {
		const records = [record('p004', 3, 'chat', {}), record('p001', 0, 'form', {})];
		mergeFields(records);
		expect(records.map((entry) => entry.payloadId)).toEqual(['p004', 'p001']);
	});
});
