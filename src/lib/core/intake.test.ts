import { describe, expect, it } from 'vitest';
import { intake } from './intake.ts';

const form = {
	id: 'p001',
	source: 'form',
	email: 'ada.quill1@alderworks.example',
	first_name: 'Ada',
	last_name: 'Quill',
	company: 'Alderworks',
	interest: 'demo',
	website: 'www.alderworks.example',
	job_title: 'Founder',
	country: 'GB'
};
const signup = {
	id: 'p002',
	source: 'signup',
	email: 'ben.voss2@cobaltgrid.example',
	full_name: 'Ben Voss',
	workspace: 'Cobaltgrid',
	plan: 'trial',
	job_title: 'Engineer',
	country: 'US'
};
const event = {
	id: 'p003',
	source: 'event',
	email: 'cleo.hale3@emberloop.example',
	full_name: 'Cleo Hale',
	organisation: 'Emberloop',
	event: 'Harbor Summit',
	booth_scan: true,
	job_title: 'Analyst',
	country: 'JP'
};
const chat = {
	id: 'p004',
	source: 'chat',
	email: 'dario.pell4@fennelmint.example',
	topic: 'sales',
	name: 'Dario Pell',
	company: 'Fennelmint',
	website: 'Fennelmint.example'
};

function without(payload: Record<string, unknown>, key: string): Record<string, unknown> {
	const copy = { ...payload };
	delete copy[key];
	return copy;
}

function reason(payload: unknown): string {
	const result = intake(payload, 6);
	if (result.ok) throw new Error('expected a rejection');
	return result.reason;
}

describe('intake accepts', () => {
	it('a full form payload', () => {
		expect(intake(form, 0)).toEqual({
			ok: true,
			payloadId: 'p001',
			record: {
				payloadId: 'p001',
				index: 0,
				source: 'form',
				email: 'ada.quill1@alderworks.example',
				fields: {
					name: 'Ada Quill',
					company: 'Alderworks',
					website: 'www.alderworks.example',
					title: 'Founder',
					country: 'GB'
				},
				data: form
			}
		});
	});

	it('a full signup payload', () => {
		const result = intake(signup, 1);
		expect(result.ok && result.record.fields).toEqual({
			name: 'Ben Voss',
			company: 'Cobaltgrid',
			title: 'Engineer',
			country: 'US'
		});
	});

	it('a full event payload', () => {
		const result = intake(event, 2);
		expect(result.ok && result.record.fields).toEqual({
			name: 'Cleo Hale',
			company: 'Emberloop',
			title: 'Analyst',
			country: 'JP'
		});
	});

	it('a full chat payload', () => {
		const result = intake(chat, 3);
		expect(result.ok && result.record.fields).toEqual({
			name: 'Dario Pell',
			company: 'Fennelmint',
			website: 'Fennelmint.example'
		});
	});

	it('a payload without its optional fields, leaving those fields absent', () => {
		const result = intake({ id: 'p009', source: 'chat', email: chat.email, topic: 'other' }, 8);
		expect(result.ok && result.record.fields).toStrictEqual({});
	});

	it('a required text field with spaces around it, unchanged', () => {
		const result = intake({ ...form, company: ' Alderworks ' }, 0);
		expect(result.ok && result.record.fields.company).toBe(' Alderworks ');
	});

	it('an optional field that is empty or only spaces, as a field the payload does not have', () => {
		const result = intake({ ...chat, name: '', company: '  ', website: '\t' }, 3);
		expect(result.ok && result.record.fields).toStrictEqual({});
		const filled = intake({ ...form, job_title: ' ', country: '' }, 0);
		expect(filled.ok && Object.keys(filled.record.fields)).toEqual(['name', 'company', 'website']);
	});

	it('an email with surrounding spaces, upper-case letters or a plus-tag, trimming only', () => {
		for (const [received, kept] of [
			['  ada.quill1@alderworks.example ', 'ada.quill1@alderworks.example'],
			['Ada.quill1@ALDERWORKS.EXAMPLE', 'Ada.quill1@ALDERWORKS.EXAMPLE'],
			['ada.quill1+form@alderworks.example', 'ada.quill1+form@alderworks.example']
		]) {
			const result = intake({ ...form, email: received }, 0);
			expect(result.ok && result.record.email, received).toBe(kept);
		}
	});

	it('keeps only the fields its schema names', () => {
		const result = intake({ ...chat, kind: 'clean' }, 3);
		expect(result.ok && result.record.data).toEqual(chat);
	});
});

describe('intake rejects in plain words', () => {
	it('a payload with no email', () => {
		expect(reason(without(form, 'email'))).toBe('email is missing');
	});

	it('an email that is not an address', () => {
		expect(reason({ ...form, email: 'ada.quill1 at alderworks.example' })).toBe(
			'email "ada.quill1 at alderworks.example" is not an email address'
		);
	});

	it('a form without a company', () => {
		expect(reason(without(form, 'company'))).toBe('company is missing');
	});

	it('a signup with an unknown plan', () => {
		expect(reason({ ...signup, plan: 'platinum' })).toBe('plan must be one of free, trial, team');
	});

	it('an event whose booth_scan is text', () => {
		expect(reason({ ...event, booth_scan: 'yes' })).toBe('booth_scan must be true or false');
	});

	it('a form whose interest is a number', () => {
		expect(reason({ ...form, interest: 7 })).toBe(
			'interest must be one of demo, pricing, newsletter'
		);
	});

	it('a chat whose topic is a number or is missing', () => {
		expect(reason({ ...chat, topic: 42 })).toBe('topic must be one of sales, support, other');
		expect(reason(without(chat, 'topic'))).toBe('topic is missing');
	});

	it('a text field that is not text', () => {
		expect(reason({ ...form, company: 12 })).toBe('company must be text');
		expect(reason({ ...form, email: 12 })).toBe('email must be text');
	});

	it('a required text field that is empty or only spaces', () => {
		const cases: [Record<string, unknown>, string[]][] = [
			[form, ['first_name', 'last_name', 'company']],
			[signup, ['full_name', 'workspace']],
			[event, ['full_name', 'organisation', 'event']]
		];
		for (const [payload, required] of cases) {
			for (const field of required) {
				for (const blank of ['', '   ', '\t\n']) {
					expect(reason({ ...payload, [field]: blank }), field).toBe(`${field} is empty`);
				}
			}
		}
		expect(reason({ ...form, email: '  ' })).toBe('email "" is not an email address');
		expect(reason({ ...form, company: '', last_name: ' ' })).toBe(
			'last_name is empty; company is empty'
		);
	});

	it('an id that is empty or only spaces, naming the payload by its position', () => {
		for (const blank of ['', '  ']) {
			expect(reason({ ...form, id: blank })).toBe('id is empty');
			expect(intake({ ...form, id: blank }, 6).payloadId).toBe('p007');
		}
	});

	it('a value that is not an object', () => {
		for (const value of [null, undefined, 7, 'p001', true, [form]]) {
			expect(reason(value)).toBe('payload is not a JSON object');
		}
	});

	it('an unknown or missing source', () => {
		expect(reason({ ...form, source: 'fax' })).toBe('source must be one of form, signup, event, chat');
		expect(reason({})).toBe('source must be one of form, signup, event, chat');
		expect(reason({ source: ['form'] })).toBe('source must be one of form, signup, event, chat');
	});

	it('several problems at once, joined', () => {
		expect(reason({ ...without(form, 'email'), interest: 7 })).toBe(
			'email is missing; interest must be one of demo, pricing, newsletter'
		);
	});
});

describe('intake', () => {
	it('names the payload by its id, or by its position when it has none', () => {
		expect(intake(without(form, 'email'), 6).payloadId).toBe('p001');
		expect(intake({ ...form, id: 9 }, 6).payloadId).toBe('p007');
		expect(intake(null, 6).payloadId).toBe('p007');
		expect(reason({ ...form, id: 9 })).toBe('id must be text');
	});

	it('never throws', () => {
		const odd: unknown[] = [
			null,
			undefined,
			0,
			-1,
			'',
			'{}',
			[],
			[[]],
			{},
			Object.create(null),
			{ source: null },
			{ source: 'form', email: {} },
			{ source: 'chat', email: [], topic: {} },
			{ source: 'event', id: {}, booth_scan: null, full_name: [1] },
			{ source: 'toString' },
			{ source: '__proto__' },
			JSON.parse('{"__proto__": {"source": "form"}, "source": "form"}')
		];
		for (const value of odd) {
			expect(() => intake(value, 0)).not.toThrow();
			expect(intake(value, 0).ok).toBe(false);
		}
	});
});
