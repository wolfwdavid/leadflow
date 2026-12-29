// The routing policy, in words. The expected team of every payload is worked out from these
// words and the generator's ground truth, and from nothing else: not from a payload, not from the
// company table, not from anything the pipeline produced.
//
// - Segment by company size: under 100 employees is SMB; 100 to 999 is mid-market; 1,000 or more
//   is enterprise.
// - Territory by the company's country: US, CA and BR are Americas; GB, DE, FR (EMEA) and JP, AU,
//   SG (APAC) are one territory, EMEA and APAC.
// - A lead goes to the team for its segment and territory. Inside a team, leads are given to the
//   owners in turn, in batch order.
// - A lead whose segment or territory cannot be decided goes to the Unassigned queue with the
//   reason. There is no default owner.
import { companies, truth } from './batch.ts';

export type ExpectedTeam = 'smb-amer' | 'smb-intl' | 'mid-amer' | 'mid-intl' | 'ent-amer' | 'ent-intl';

export type Label = {
	team: ExpectedTeam;
	segment: 'smb' | 'mid' | 'ent';
	territory: 'amer' | 'intl';
	employees: number;
	country: string;
};

export function expectedTeam(company: { employees: number; region: 'amer' | 'emea' | 'apac' }): ExpectedTeam {
	const size = company.employees >= 1000 ? 'ent' : company.employees >= 100 ? 'mid' : 'smb';
	return `${size}-${company.region === 'amer' ? 'amer' : 'intl'}`;
}

// Payload id to the expected team of the person behind it. A duplicate has its original's
// company, so its entry equals its original's. Malformed payloads have no entry.
export const labels: Record<string, Label> = {};
// Duplicate payload id to the payload it copies.
export const duplicateOf: Record<string, string> = {};

for (const entry of truth) {
	const company = companies.find((candidate) => candidate.id === entry.companyId);
	if (!company) continue;
	const team = expectedTeam(company);
	const [segment, territory] = team.split('-') as [Label['segment'], Label['territory']];
	labels[entry.payloadId] = { team, segment, territory, employees: company.employees, country: company.country };
	if (entry.duplicateOf !== null) duplicateOf[entry.payloadId] = entry.duplicateOf;
}
