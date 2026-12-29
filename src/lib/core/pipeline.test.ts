import { describe, expect, it } from 'vitest';
import { payloads, truth } from '#lib/data/batch.ts';
import { normaliseEmail } from './dedupe.ts';
import { run } from './pipeline.ts';

const result = run(payloads);
const MERGED_VARIANTS = ['case', 'whitespace', 'plus-tag'];

describe('run on the batch', () => {
	it('returns one row per payload, in batch order', () => {
		expect(result.rows).toHaveLength(240);
		expect(result.rows.map((row) => row.index)).toEqual(payloads.map((_, index) => index));
		expect(result.rows.map((row) => row.payloadId)).toEqual(truth.map((entry) => entry.payloadId));
	});

	it('rejects the malformed, merges same-email duplicates and keeps everything else as a lead', () => {
		for (const [index, row] of result.rows.entries()) {
			const entry = truth[index];
			if (entry.kind === 'malformed') {
				expect(row.outcome, row.payloadId).toBe('rejected');
			} else if (entry.variant !== null && MERGED_VARIANTS.includes(entry.variant)) {
				expect(row.outcome, row.payloadId).toBe('merged');
				expect(row.leadId, row.payloadId).toBe(entry.duplicateOf);
			} else {
				// Clean, incomplete and other-mailbox duplicates: a different address is a different lead.
				expect(row.outcome, row.payloadId).toBe('lead');
				expect(row.leadId, row.payloadId).toBe(row.payloadId);
			}
		}
		const count = (outcome: string) => result.rows.filter((row) => row.outcome === outcome).length;
		expect(count('lead')).toBe(186);
		expect(count('merged')).toBe(30);
		expect(count('rejected')).toBe(24);
		expect(result.leads).toHaveLength(186);
	});

	it('keeps the six other-mailbox duplicates as separate leads at the same company', () => {
		const others = truth.filter((entry) => entry.variant === 'other-mailbox');
		expect(others).toHaveLength(6);
		for (const entry of others) {
			const lead = result.leads.find((candidate) => candidate.id === entry.payloadId);
			expect(lead, entry.payloadId).toBeDefined();
			expect(lead?.sameCompany, entry.payloadId).toContain(entry.duplicateOf);
		}
	});

	it('gives every rejected row a reason and no lead, and every other row a lead that exists', () => {
		const ids = new Set(result.leads.map((lead) => lead.id));
		for (const row of result.rows) {
			if (row.outcome === 'rejected') {
				expect(row.reason, row.payloadId).toBeTruthy();
				expect(row.leadId).toBeUndefined();
			} else {
				expect(ids.has(row.leadId ?? ''), row.payloadId).toBe(true);
				expect(row.reason).toBeUndefined();
			}
		}
	});

	it('rejects each malformation for its own reason', () => {
		const pattern = {
			'missing-email': /^email is missing$/,
			'bad-email': /^email ".+ at .+\.example" is not an email address$/,
			'missing-required': /^(company|workspace|organisation|topic) is missing$/,
			'wrong-type': /^(interest|plan|topic) must be one of .+$|^booth_scan must be true or false$/
		};
		for (const [index, entry] of truth.entries()) {
			if (entry.malformation === null) continue;
			expect(result.rows[index].reason, entry.payloadId).toMatch(pattern[entry.malformation]);
		}
	});

	it('names the source of every row', () => {
		const counts = new Map<string, number>();
		for (const row of result.rows) counts.set(row.source, (counts.get(row.source) ?? 0) + 1);
		expect(Object.fromEntries(counts)).toEqual({ form: 60, signup: 60, event: 60, chat: 60 });
	});

	it('puts every accepted payload in exactly one lead, under the lead of its first payload', () => {
		const seen = new Set<string>();
		for (const lead of result.leads) {
			expect(lead.payloads[0].payloadId).toBe(lead.id);
			expect(lead.payloads.map((record) => record.index)).toEqual(
				lead.payloads.map((record) => record.index).sort((a, b) => a - b)
			);
			for (const record of lead.payloads) {
				expect(seen.has(record.payloadId), record.payloadId).toBe(false);
				seen.add(record.payloadId);
				expect(normaliseEmail(record.email)).toBe(lead.email);
				expect(result.rows[record.index].leadId).toBe(lead.id);
			}
		}
		expect(seen.size).toBe(216);
	});

	it('gives no two leads the same normalised email', () => {
		const emails = result.leads.map((lead) => lead.email);
		expect(new Set(emails).size).toBe(emails.length);
		for (const email of emails) expect(email).toBe(normaliseEmail(email));
	});

	it('gives two leads the same domain exactly when they are at the same company', () => {
		const company = (leadId: string) =>
			truth.find((entry) => entry.payloadId === leadId)?.companyId ?? null;
		for (const lead of result.leads) {
			const expected = result.leads
				.filter((other) => other !== lead && company(other.id) === company(lead.id))
				.map((other) => other.id);
			expect(lead.sameCompany, lead.id).toEqual(expected);
			expect(lead.sameCompany).not.toContain(lead.id);
			expect(lead.domain, lead.id).toMatch(/^[a-z]+\.example$/);
		}
		expect(result.leads.some((lead) => lead.domainFrom === 'website')).toBe(true);
		expect(result.leads.some((lead) => lead.domainFrom === 'email')).toBe(true);
	});

	it('records every step of every lead in order, with its input and output', () => {
		for (const lead of result.leads) {
			const perPayload = lead.payloads.flatMap(() => ['intake', 'match']);
			expect(lead.steps.map((step) => step.name), lead.id).toEqual([
				...perPayload,
				'merge',
				'company'
			]);
			lead.payloads.forEach((record, position) => {
				const [intake, match] = lead.steps.slice(position * 2);
				expect(intake).toEqual({
					name: 'intake',
					payloadId: record.payloadId,
					input: payloads[record.index],
					output: record
				});
				expect(match).toEqual({
					name: 'match',
					payloadId: record.payloadId,
					input: { email: record.email },
					output: {
						normalisedEmail: lead.email,
						result: position === 0 ? 'new lead' : `merged into ${lead.id}`
					}
				});
			});
			const [merge, company] = lead.steps.slice(-2);
			expect(merge).toEqual({
				name: 'merge',
				payloadId: lead.id,
				input: lead.payloads.map(({ payloadId, source, fields }) => ({ payloadId, source, fields })),
				output: lead.fields
			});
			expect(company).toEqual({
				name: 'company',
				payloadId: lead.id,
				input: { website: lead.fields.website?.value ?? null, email: lead.email },
				output: { domain: lead.domain, from: lead.domainFrom, sameCompany: lead.sameCompany }
			});
		}
	});

	it('has leads with one, two and more payloads, each with the matching number of steps', () => {
		const sizes = new Set(result.leads.map((lead) => lead.payloads.length));
		expect(sizes.has(1)).toBe(true);
		expect(sizes.has(2)).toBe(true);
		const two = result.leads.find((lead) => lead.payloads.length === 2);
		expect(two?.steps.map((step) => step.name)).toEqual([
			'intake',
			'match',
			'intake',
			'match',
			'merge',
			'company'
		]);
		expect(two?.steps[3].output).toEqual({
			normalisedEmail: two?.email,
			result: `merged into ${two?.id}`
		});
	});

	it('names for every merged field a payload of that lead which carries that value', () => {
		for (const lead of result.leads) {
			for (const [name, merged] of Object.entries(lead.fields)) {
				const origin = lead.payloads.find((record) => record.payloadId === merged.from);
				expect(origin?.fields[name as keyof typeof origin.fields], `${lead.id} ${name}`).toBe(
					merged.value
				);
			}
		}
	});

	it('gives the same result every time', () => {
		expect(run(payloads)).toEqual(result);
	});
});

describe('run', () => {
	it('returns nothing for an empty batch', () => {
		expect(run([])).toEqual({ rows: [], leads: [] });
	});

	it('keeps a row for values that are not payloads at all', () => {
		expect(run([null, 7, { source: 'fax', id: 'x1' }])).toEqual({
			rows: [
				{ index: 0, payloadId: 'p001', source: 'unknown', outcome: 'rejected', reason: 'payload is not a JSON object' },
				{ index: 1, payloadId: 'p002', source: 'unknown', outcome: 'rejected', reason: 'payload is not a JSON object' },
				{ index: 2, payloadId: 'x1', source: 'fax', outcome: 'rejected', reason: 'source must be one of form, signup, event, chat' }
			],
			leads: []
		});
	});

	it('keeps the first payload as the lead id even when a later source wins the fields', () => {
		const chat = { id: 'a1', source: 'chat', email: 'Ada.Quill17@Alderworks.example', topic: 'sales', name: 'A. Quill' };
		const form = { id: 'a2', source: 'form', email: ' ada.quill17+form@alderworks.example', first_name: 'Ada', last_name: 'Quill', company: 'Alderworks', interest: 'demo', website: 'https://www.alderworks.example/' };
		const other = { id: 'a3', source: 'chat', email: 'aquill17@alderworks.example', topic: 'other' };
		const { rows, leads } = run([chat, form, other]);
		expect(rows.map((row) => [row.outcome, row.leadId])).toEqual([
			['lead', 'a1'],
			['merged', 'a1'],
			['lead', 'a3']
		]);
		expect(leads.map((lead) => lead.id)).toEqual(['a1', 'a3']);
		expect(leads[0].email).toBe('ada.quill17@alderworks.example');
		expect(leads[0].fields).toEqual({
			name: { value: 'Ada Quill', from: 'a2' },
			company: { value: 'Alderworks', from: 'a2' },
			website: { value: 'https://www.alderworks.example/', from: 'a2' }
		});
		expect(leads[0]).toMatchObject({ domain: 'alderworks.example', domainFrom: 'website', sameCompany: ['a3'] });
		expect(leads[1]).toMatchObject({ domain: 'alderworks.example', domainFrom: 'email', sameCompany: ['a1'] });
	});
});
