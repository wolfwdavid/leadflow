import type { Enrichment, Region, Routing, Segment, TeamId, Territory } from './types.ts';

// Segment by company size, territory by the company's country. Every owner name is invented.
export const TEAMS: readonly {
	id: TeamId;
	label: string;
	segment: Segment;
	territory: Territory;
	owners: readonly string[];
}[] = [
	{ id: 'smb-amer', label: 'SMB Americas', segment: 'smb', territory: 'amer', owners: ['Imre V.', 'Sola D.', 'Tobin A.'] },
	{ id: 'smb-intl', label: 'SMB EMEA and APAC', segment: 'smb', territory: 'intl', owners: ['Kaia R.', 'Odo M.'] },
	{ id: 'mid-amer', label: 'Mid-market Americas', segment: 'mid', territory: 'amer', owners: ['Liv C.', 'Pax H.', 'Suri V.'] },
	{ id: 'mid-intl', label: 'Mid-market EMEA and APAC', segment: 'mid', territory: 'intl', owners: ['Bram O.', 'Nell T.'] },
	{ id: 'ent-amer', label: 'Enterprise Americas', segment: 'ent', territory: 'amer', owners: ['Cato W.', 'Esme L.'] },
	{ id: 'ent-intl', label: 'Enterprise EMEA and APAC', segment: 'ent', territory: 'intl', owners: ['Juno K.', 'Rafe I.', 'Tam O.'] }
];

const SEGMENT_BAND: Record<Segment, string> = {
	smb: 'under 100 employees',
	mid: '100 to 999 employees',
	ent: '1,000 or more employees'
};

const REGIONS: Record<string, Region> = {
	US: 'amer',
	CA: 'amer',
	BR: 'amer',
	GB: 'emea',
	DE: 'emea',
	FR: 'emea',
	JP: 'apac',
	AU: 'apac',
	SG: 'apac'
};

export function segmentOf(employees: number): Segment {
	return employees < 100 ? 'smb' : employees < 1000 ? 'mid' : 'ent';
}

export function regionOf(country: string | undefined): Region | null {
	const code = (country ?? '').trim().toUpperCase();
	return Object.hasOwn(REGIONS, code) ? REGIONS[code] : null;
}

// The lead's own country wins when it names a known country; otherwise the company table's.
// `assigned` is the round-robin state: route adds to it and nothing else does.
export function route(
	country: string | undefined,
	enrichment: Enrichment,
	assigned: Record<TeamId, number>
): Routing {
	const segment = enrichment.hit ? segmentOf(enrichment.employees) : null;
	const fromLead = regionOf(country);
	const region = fromLead ?? (enrichment.hit ? enrichment.region : null);
	const territory: Territory | null = region === null ? null : region === 'amer' ? 'amer' : 'intl';
	if (!enrichment.hit || segment === null || territory === null) {
		const unknown = [
			...(segment === null ? ['company size is unknown: no company record'] : []),
			...(territory === null ? ['country is unknown'] : [])
		];
		return { team: 'unassigned', segment, territory, owner: null, reason: unknown.join('; ') };
	}
	const team = TEAMS.find((candidate) => candidate.segment === segment && candidate.territory === territory)!;
	const assignedBefore = assigned[team.id];
	assigned[team.id] = assignedBefore + 1;
	const code = fromLead ? (country ?? '').trim().toUpperCase() : enrichment.country;
	const countryFrom = fromLead ? 'lead' : 'company table';
	return {
		team: team.id,
		segment,
		territory,
		countryFrom,
		rule: `${team.label}: ${SEGMENT_BAND[segment]} (${enrichment.employees}); country ${code}, from the ${countryFrom}`,
		owner: team.owners[assignedBefore % team.owners.length],
		assignedBefore
	};
}
