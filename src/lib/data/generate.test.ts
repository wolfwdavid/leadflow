import { describe, expect, it } from 'vitest';
import { generateBatch, SEED } from './generate.ts';

// The batch is frozen. If this fails, the batch changed: revert the change, do not update the value.
const BATCH_DIGEST = 'c1908e17';

// 32-bit FNV-1a over the UTF-16 code units, as eight hex digits.
function digest(text: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

const OPTIONAL: Record<string, string[]> = {
	form: ['website', 'job_title', 'country'],
	signup: ['job_title', 'country'],
	event: ['job_title', 'country'],
	chat: ['name', 'company', 'website']
};

const batch = generateBatch(SEED);
const payloads = batch.payloads as Record<string, unknown>[];
const { truth, companies } = batch;

function count<T>(values: T[]): Map<T, number> {
	const counts = new Map<T, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	return counts;
}

// Every string and number anywhere in a value.
function leaves(value: unknown): (string | number)[] {
	if (typeof value === 'string' || typeof value === 'number') return [value];
	if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(leaves);
	return [];
}

describe('the seeded batch', () => {
	it('has 240 payloads with ids p001 to p240 in order', () => {
		const ids = Array.from({ length: 240 }, (_, i) => `p${String(i + 1).padStart(3, '0')}`);
		expect(payloads.map((payload) => payload.id)).toEqual(ids);
		expect(truth.map((entry) => entry.payloadId)).toEqual(ids);
	});

	it('has the stated shares', () => {
		expect(Object.fromEntries(count(truth.map((entry) => entry.kind)))).toEqual({
			clean: 132,
			incomplete: 48,
			duplicate: 36,
			malformed: 24
		});
		expect(Object.fromEntries(count(payloads.map((payload) => payload.source)))).toEqual({
			form: 60,
			signup: 60,
			event: 60,
			chat: 60
		});
		const variants = count(truth.map((entry) => entry.variant));
		expect(variants.get('other-mailbox')).toBe(6);
		expect(variants.get(null)).toBe(240 - 36);
		expect(Object.fromEntries(count(truth.flatMap((entry) => entry.malformation ?? [])))).toEqual({
			'missing-email': 6,
			'bad-email': 6,
			'missing-required': 6,
			'wrong-type': 6
		});
		expect(companies).toHaveLength(48);
		expect(new Set(companies.map((company) => company.domain)).size).toBe(48);
	});

	it('labels variants and malformations only where they apply', () => {
		for (const entry of truth) {
			expect(entry.variant !== null, entry.payloadId).toBe(entry.kind === 'duplicate');
			expect(entry.duplicateOf !== null, entry.payloadId).toBe(entry.kind === 'duplicate');
			expect(entry.malformation !== null, entry.payloadId).toBe(entry.kind === 'malformed');
			expect(entry.personId === null, entry.payloadId).toBe(entry.kind === 'malformed');
			expect(entry.companyId === null, entry.payloadId).toBe(entry.kind === 'malformed');
		}
	});

	it('makes every duplicate point at an earlier payload of the same person', () => {
		for (const [index, entry] of truth.entries()) {
			if (entry.kind !== 'duplicate') continue;
			const original = truth.findIndex((other) => other.payloadId === entry.duplicateOf);
			expect(original, entry.payloadId).toBeGreaterThanOrEqual(0);
			expect(original, entry.payloadId).toBeLessThan(index);
			expect(['clean', 'incomplete'], entry.payloadId).toContain(truth[original].kind);
			expect(truth[original].personId).toBe(entry.personId);
			expect(truth[original].companyId).toBe(entry.companyId);
		}
	});

	it('gives every person one email, which only an other-mailbox duplicate departs from', () => {
		const normal = (email: unknown) =>
			String(email)
				.trim()
				.toLowerCase()
				.replace(/\+[^@]*@/, '@');
		const byPerson = new Map<number, string>();
		const owners = new Map<string, number>();
		for (const [index, entry] of truth.entries()) {
			if (entry.kind !== 'clean' && entry.kind !== 'incomplete') continue;
			const email = String(payloads[index].email);
			expect(email, entry.payloadId).toBe(normal(email));
			expect(owners.has(email), `${entry.payloadId} shares ${email}`).toBe(false);
			owners.set(email, entry.personId!);
			byPerson.set(entry.personId!, email);
		}
		expect(byPerson.size).toBe(180);
		for (const [index, entry] of truth.entries()) {
			if (entry.kind !== 'duplicate') continue;
			const email = normal(payloads[index].email);
			if (entry.variant === 'other-mailbox') {
				expect(owners.has(email), entry.payloadId).toBe(false);
				expect(email.split('@')[1]).toBe(byPerson.get(entry.personId!)!.split('@')[1]);
			} else {
				expect(email, entry.payloadId).toBe(byPerson.get(entry.personId!));
				expect(payloads[index].email, entry.payloadId).not.toBe(email);
			}
		}
	});

	it('puts every person at the company whose domain is in the email', () => {
		for (const [index, entry] of truth.entries()) {
			if (entry.companyId === null) continue;
			const company = companies[entry.companyId - 1];
			expect(company.id).toBe(entry.companyId);
			expect(String(payloads[index].email).trim().toLowerCase().endsWith(`@${company.domain}`)).toBe(
				true
			);
		}
	});

	it('leaves out every optional key when incomplete and none when clean', () => {
		for (const [index, entry] of truth.entries()) {
			const payload = payloads[index];
			const present = OPTIONAL[String(payload.source)].filter((key) => key in payload);
			if (entry.kind === 'incomplete') expect(present, entry.payloadId).toEqual([]);
			if (entry.kind === 'clean' || entry.kind === 'duplicate') {
				expect(present, entry.payloadId).toEqual(OPTIONAL[String(payload.source)]);
			}
		}
	});

	it('never puts ground truth inside a payload', () => {
		const truthKeys = Object.keys(truth[0]);
		for (const payload of payloads) {
			for (const key of truthKeys) expect(payload).not.toHaveProperty(key);
		}
	});

	it('uses only invented .example hosts', () => {
		const strings = leaves(batch).filter((leaf) => typeof leaf === 'string');
		const hosted = strings.filter((text) => text.includes('@') || text.includes('.'));
		// 240 emails less 6 removed, the websites, and 48 company domains.
		expect(hosted.length).toBeGreaterThan(234 + 48);
		for (const text of hosted) {
			expect(text.trim().replace(/\/$/, '').toLowerCase(), text).toMatch(/[a-z]\.example$/);
		}
		for (const text of strings) expect(text).not.toContain('http://');
	});

	it('is the same on every call, differs for another seed, and holds only integers', () => {
		expect(generateBatch(SEED)).toEqual(batch);
		expect(generateBatch(SEED + 1)).not.toEqual(batch);
		for (const leaf of leaves(batch)) {
			if (typeof leaf === 'number') expect(Number.isInteger(leaf)).toBe(true);
		}
	});

	it('is frozen', () => {
		expect(digest(JSON.stringify(batch))).toBe(BATCH_DIGEST);
	});
});
