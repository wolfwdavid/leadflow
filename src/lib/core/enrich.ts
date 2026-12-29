import { regionOf } from './route.ts';
import type { CompanyRecord, Enrichment } from './types.ts';

// Looks the company up by its exact domain. A domain with no record is a miss, not an error.
export function enrich(domain: string, table: CompanyRecord[]): Enrichment {
	const record = table.find((row) => row.domain === domain);
	if (!record) return { hit: false };
	const { name, employees, industry, country } = record;
	return { hit: true, company: name, employees, industry, country, region: regionOf(country) };
}
