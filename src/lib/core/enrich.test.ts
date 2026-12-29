import { describe, expect, it } from 'vitest';
import { enrich } from './enrich.ts';
import type { CompanyRecord } from './types.ts';

const table: CompanyRecord[] = [
	{ domain: 'alderworks.example', name: 'Alderworks', employees: 1200, industry: 'software', country: 'DE' },
	{ domain: 'nowhere.example', name: 'Nowhere', employees: 8, industry: 'retail', country: 'ZZ' }
];

describe('enrich', () => {
	it('returns the record for the domain, with the region of its country', () => {
		expect(enrich('alderworks.example', table)).toEqual({
			hit: true,
			company: 'Alderworks',
			employees: 1200,
			industry: 'software',
			country: 'DE',
			region: 'emea'
		});
		expect(enrich('nowhere.example', table)).toMatchObject({ hit: true, country: 'ZZ', region: null });
	});

	it('records a miss for a domain that is not in the table', () => {
		expect(enrich('brindlefield.example', table)).toEqual({ hit: false });
		expect(enrich('alderworks.example', [])).toEqual({ hit: false });
	});

	it('matches the exact domain text only', () => {
		expect(enrich('Alderworks.example', table)).toEqual({ hit: false });
		expect(enrich('www.alderworks.example', table)).toEqual({ hit: false });
		expect(enrich('alderworks.example ', table)).toEqual({ hit: false });
	});
});
