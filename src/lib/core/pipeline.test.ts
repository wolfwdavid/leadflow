import { describe, expect, it } from 'vitest';
import { payloads, truth } from '#lib/data/batch.ts';
import { run } from './pipeline.ts';

const result = run(payloads);

describe('run on the batch', () => {
	it('returns one row per payload, in batch order', () => {
		expect(result.rows).toHaveLength(240);
		expect(result.rows.map((row) => row.index)).toEqual(payloads.map((_, index) => index));
		expect(result.rows.map((row) => row.payloadId)).toEqual(truth.map((entry) => entry.payloadId));
	});

	it('rejects exactly the malformed payloads', () => {
		for (const [index, row] of result.rows.entries()) {
			const expected = truth[index].kind === 'malformed' ? 'rejected' : 'lead';
			expect(row.outcome, row.payloadId).toBe(expected);
		}
		expect(result.rows.filter((row) => row.outcome === 'rejected')).toHaveLength(24);
		expect(result.rows.filter((row) => row.outcome === 'lead')).toHaveLength(216);
	});

	it('gives every rejected row a reason and no lead, and every lead row its own id', () => {
		for (const row of result.rows) {
			if (row.outcome === 'rejected') {
				expect(row.reason, row.payloadId).toBeTruthy();
				expect(row.leadId).toBeUndefined();
			} else {
				expect(row.leadId).toBe(row.payloadId);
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

	it('makes 216 leads, each with one payload and one intake step', () => {
		expect(result.leads).toHaveLength(216);
		for (const lead of result.leads) {
			expect(lead.payloads).toHaveLength(1);
			const [record] = lead.payloads;
			expect(record.payloadId).toBe(lead.id);
			expect(lead.email).toBe(record.email);
			expect(lead.email).toBe(lead.email.trim());
			expect(lead.steps).toEqual([
				{ name: 'intake', payloadId: lead.id, input: payloads[record.index], output: record }
			]);
			expect(lead.steps[0].input).toBe(payloads[record.index]);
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
});
