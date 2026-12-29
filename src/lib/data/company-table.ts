// The company table the pipeline enriches from. It is deliberately incomplete and partly out of
// date, by a rule on the company id that was fixed before any routing result existed:
// one company in eight is absent (6 of 48), one in eight has an old employee count and one in
// eight has an old country (12 of the 42 rows present carry one out-of-date value, none carries
// two). Industry is never out of date. Every company is invented.
import { companies } from './batch.ts';

const RING = ['US', 'CA', 'BR', 'GB', 'DE', 'FR', 'JP', 'AU', 'SG'];

export const companyTable: {
	domain: string;
	name: string;
	employees: number;
	industry: string;
	country: string;
}[] = companies
	.filter(({ id }) => id % 8 !== 0)
	.map(({ id, domain, name, employees, industry, country }) => ({
		domain,
		name,
		employees: id % 8 === 3 ? Math.trunc((employees * 3) / 5) : employees,
		industry,
		country: id % 8 === 6 ? RING[(RING.indexOf(country) + RING.length - 1) % RING.length] : country
	}));
