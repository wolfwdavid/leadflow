import { describe, expect, it } from 'vitest';
import { companies } from './batch.ts';
import { companyTable } from './company-table.ts';

const RING = ['US', 'CA', 'BR', 'GB', 'DE', 'FR', 'JP', 'AU', 'SG'];
const record = (domain: string) => companyTable.find((row) => row.domain === domain);

describe('the company table', () => {
	it('has 42 of the 48 companies, each once, with no region or id', () => {
		expect(companies).toHaveLength(48);
		expect(companyTable).toHaveLength(42);
		expect(new Set(companyTable.map((row) => row.domain)).size).toBe(42);
		for (const row of companyTable) {
			expect(Object.keys(row)).toEqual(['domain', 'name', 'employees', 'industry', 'country']);
		}
	});

	it('leaves out the companies whose id is divisible by 8', () => {
		const absent = companies.filter((company) => !record(company.domain));
		expect(absent.map((company) => company.id)).toEqual([8, 16, 24, 32, 40, 48]);
	});

	it('carries an old employee count for ids with remainder 3 and nothing else different', () => {
		const old = companies.filter((company) => company.id % 8 === 3);
		expect(old.map((company) => company.id)).toEqual([3, 11, 19, 27, 35, 43]);
		for (const { domain, name, employees, industry, country } of old) {
			const stale = Math.trunc((employees * 3) / 5);
			expect(stale, domain).not.toBe(employees);
			expect(record(domain), domain).toEqual({ domain, name, employees: stale, industry, country });
		}
	});

	it('carries the previous country in the ring for ids with remainder 6 and nothing else different', () => {
		const old = companies.filter((company) => company.id % 8 === 6);
		expect(old.map((company) => company.id)).toEqual([6, 14, 22, 30, 38, 46]);
		for (const { domain, name, employees, industry, country } of old) {
			const previous = RING[(RING.indexOf(country) + 8) % 9];
			expect(previous, domain).not.toBe(country);
			expect(record(domain), domain).toEqual({ domain, name, employees, industry, country: previous });
		}
		expect(RING[(RING.indexOf('US') + 8) % 9]).toBe('SG');
	});

	it('equals the truth for the other 30 companies', () => {
		const same = companies.filter((company) => ![0, 3, 6].includes(company.id % 8));
		expect(same).toHaveLength(30);
		for (const { domain, name, employees, industry, country } of same) {
			expect(record(domain), domain).toEqual({ domain, name, employees, industry, country });
		}
	});
});
