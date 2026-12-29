import { describe, expect, it } from 'vitest';
import { companies, truth } from './batch.ts';
import { duplicateOf, expectedTeam, labels } from './labels.ts';

describe('expectedTeam', () => {
	it('follows the policy words at the size boundaries', () => {
		expect(expectedTeam({ employees: 99, region: 'amer' })).toBe('smb-amer');
		expect(expectedTeam({ employees: 100, region: 'amer' })).toBe('mid-amer');
		expect(expectedTeam({ employees: 999, region: 'amer' })).toBe('mid-amer');
		expect(expectedTeam({ employees: 1000, region: 'amer' })).toBe('ent-amer');
	});

	it('puts EMEA and APAC in one territory', () => {
		expect(expectedTeam({ employees: 99, region: 'emea' })).toBe('smb-intl');
		expect(expectedTeam({ employees: 100, region: 'apac' })).toBe('mid-intl');
		expect(expectedTeam({ employees: 1000, region: 'emea' })).toBe('ent-intl');
		expect(expectedTeam({ employees: 1000, region: 'apac' })).toBe('ent-intl');
	});
});

describe('labels', () => {
	it('has an entry for each of the 216 real payloads and none for a malformed one', () => {
		expect(Object.keys(labels)).toHaveLength(216);
		for (const entry of truth) {
			expect(entry.payloadId in labels, entry.payloadId).toBe(entry.kind !== 'malformed');
		}
	});

	it("takes every entry from the truth company of the payload's person", () => {
		for (const entry of truth) {
			if (entry.kind === 'malformed') continue;
			const company = companies.find((candidate) => candidate.id === entry.companyId)!;
			const team = expectedTeam(company);
			expect(labels[entry.payloadId], entry.payloadId).toEqual({
				team,
				segment: team.slice(0, 3),
				territory: team.slice(4),
				employees: company.employees,
				country: company.country
			});
		}
	});

	it('gives a duplicate the entry of its original', () => {
		const duplicates = truth.filter((entry) => entry.kind === 'duplicate');
		expect(duplicates).toHaveLength(36);
		expect(Object.keys(duplicateOf)).toHaveLength(36);
		for (const entry of duplicates) {
			expect(duplicateOf[entry.payloadId], entry.payloadId).toBe(entry.duplicateOf);
			expect(labels[entry.payloadId], entry.payloadId).toEqual(labels[entry.duplicateOf ?? '']);
		}
	});
});
