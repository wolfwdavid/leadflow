import { describe, expect, it } from 'vitest';
import type { Enrichment, Lead, Routing, Row, RunResult, Source, TeamId } from '../core/types.ts';
import { buildReport, CAUSE_TEXT, CAUSES, type Label } from './report.ts';

// A small hand-made run: nothing here comes from the batch or from the pipeline.
const hit = (employees: number, country: string): Enrichment => ({
	hit: true,
	company: 'Alderworks',
	employees,
	industry: 'retail',
	country,
	region: null
});
const team = (id: TeamId, owner: string, assignedBefore: number): Routing => ({
	team: id,
	segment: id.slice(0, 3) as 'smb' | 'mid' | 'ent',
	territory: id.slice(4) as 'amer' | 'intl',
	countryFrom: 'lead',
	rule: 'a rule',
	owner,
	assignedBefore
});
const unassigned: Routing = { team: 'unassigned', segment: null, territory: null, owner: null, reason: 'a reason' };
const label = (id: TeamId, employees: number, country: string): Label => ({
	team: id,
	segment: id.slice(0, 3) as Label['segment'],
	territory: id.slice(4) as Label['territory'],
	employees,
	country
});

function lead(
	sources: [string, Source][],
	enrichment: Enrichment,
	routing: Routing,
	total: number,
	country?: string
): Lead {
	return {
		id: sources[0][0],
		email: `${sources[0][0]}@alderworks.example`,
		domain: 'alderworks.example',
		domainFrom: 'email',
		fields: country ? { country: { value: country, from: sources[0][0] } } : {},
		sameCompany: [],
		payloads: sources.map(([payloadId, source], index) => ({
			payloadId,
			index,
			source,
			email: '',
			fields: {},
			data: {}
		})),
		steps: [],
		enrichment,
		score: { fit: 0, intent: total, total, threshold: 50, mql: total >= 50, fired: [] },
		routing
	};
}

const leads: Lead[] = [
	// On its expected team.
	lead([['a1', 'form'], ['d1', 'chat']], hit(150, 'US'), team('mid-amer', 'Liv C.', 0), 80, 'US'),
	// No company record.
	lead([['a2', 'signup'], ['d3', 'event']], { hit: false }, unassigned, 0, 'US'),
	// Found, but no rule matched.
	lead([['a3', 'form'], ['m1', 'chat']], hit(150, 'ZZ'), unassigned, 20),
	// Old employee count: another segment's team.
	lead([['a4', 'signup']], hit(90, 'US'), team('smb-amer', 'Imre V.', 0), 50, 'US'),
	// No country on the lead and an old country in the table: the other territory's team.
	lead([['a5', 'form']], hit(150, 'US'), team('mid-amer', 'Pax H.', 1), 45),
	// The lead has a country and still went to the other territory.
	lead([['a6', 'signup']], hit(150, 'DE'), team('mid-amer', 'Suri V.', 2), 10, 'US'),
	// Wrong in both segment and territory.
	lead([['a7', 'form']], hit(720, 'US'), team('mid-amer', 'Liv C.', 3), 60),
	// A duplicate that stayed its own lead, on its expected team.
	lead([['d2', 'chat']], hit(60, 'US'), team('smb-amer', 'Sola D.', 1), 30, 'US')
];
const labels: Record<string, Label> = {
	a1: label('mid-amer', 150, 'US'),
	a2: label('smb-amer', 60, 'US'),
	a3: label('mid-intl', 150, 'DE'),
	a4: label('mid-amer', 150, 'US'),
	a5: label('mid-intl', 150, 'DE'),
	a6: label('mid-intl', 150, 'DE'),
	a7: label('ent-intl', 1200, 'JP'),
	d1: label('mid-amer', 150, 'US'),
	d2: label('smb-amer', 60, 'US'),
	d3: label('mid-amer', 150, 'US')
};
// d1 was merged into its original's lead; d2 stayed a lead; d3 was merged into another lead.
const duplicateOf = { d1: 'a1', d2: 'a2', d3: 'a1' };
const row = (payloadId: string, outcome: Row['outcome'], rest: Partial<Row>): Row => ({
	index: 0,
	payloadId,
	source: 'form',
	outcome,
	...rest
});
const rows: Row[] = [
	...leads.map((entry) => row(entry.id, 'lead', { leadId: entry.id })),
	row('d1', 'merged', { leadId: 'a1' }),
	row('d3', 'merged', { leadId: 'a2' }),
	row('m1', 'merged', { leadId: 'a3' }),
	row('r1', 'rejected', { reason: 'email "ada at alderworks.example" is not an email address' }),
	row('r2', 'rejected', { reason: 'email is missing' }),
	row('r3', 'rejected', { reason: 'email "ben at cobaltgrid.example" is not an email address' }),
	row('r4', 'rejected', { reason: 'company is missing' })
].map((entry, index) => ({ ...entry, index }));
const result: RunResult = { rows, leads };
const report = buildReport(result, labels, duplicateOf);

describe('CAUSES', () => {
	it('lists the five causes in the order they are tried, each with its text', () => {
		expect(CAUSES).toEqual(['enrichment-miss', 'no-rule-matched', 'stale-size', 'incomplete-payload', 'unexplained']);
		expect(CAUSE_TEXT).toEqual({
			'enrichment-miss': 'Company not in the enrichment table, so its size was unknown and no rule matched',
			'no-rule-matched': 'No rule matched although the company was found',
			'stale-size': 'Enrichment table had an out-of-date employee count',
			'incomplete-payload': "Payload had no country and the enrichment table's country was out of date",
			unexplained: 'Not explained by the causes above'
		});
	});
});

describe('buildReport, routing', () => {
	it('counts a lead on its expected team and lists every other lead once, with its cause', () => {
		expect(report.routing.accuracy).toEqual({ count: 2, of: 8 });
		expect(report.routing.unassigned).toEqual({ count: 2, of: 8 });
		expect(report.routing.misroutes).toEqual([
			{ lead: 'a2', expected: 'smb-amer', actual: 'unassigned', cause: 'enrichment-miss' },
			{ lead: 'a3', expected: 'mid-intl', actual: 'unassigned', cause: 'no-rule-matched' },
			{ lead: 'a4', expected: 'mid-amer', actual: 'smb-amer', cause: 'stale-size' },
			{ lead: 'a5', expected: 'mid-intl', actual: 'mid-amer', cause: 'incomplete-payload' },
			{ lead: 'a6', expected: 'mid-intl', actual: 'mid-amer', cause: 'unexplained' },
			{ lead: 'a7', expected: 'ent-intl', actual: 'mid-amer', cause: 'stale-size' }
		]);
	});

	it('gives all five causes in order, zero counts included, summing to the misroutes', () => {
		const one = buildReport({ rows: rows.slice(0, 1), leads: leads.slice(0, 1) }, labels, {});
		expect(one.routing.causes).toEqual(CAUSES.map((cause) => ({ cause, count: 0 })));
		expect(one.routing.misroutes).toEqual([]);
		expect(report.routing.causes).toEqual([
			{ cause: 'enrichment-miss', count: 1 },
			{ cause: 'no-rule-matched', count: 1 },
			{ cause: 'stale-size', count: 2 },
			{ cause: 'incomplete-payload', count: 1 },
			{ cause: 'unexplained', count: 1 }
		]);
		const sum = report.routing.causes.reduce((all, entry) => all + entry.count, 0);
		expect(sum).toBe(report.routing.misroutes.length);
	});

	it('says, for each team, how many leads were expected, reached it and were sent to it', () => {
		expect(report.routing.byTeam).toEqual([
			{ team: 'smb-amer', expected: 2, correct: 1, received: 2 },
			{ team: 'smb-intl', expected: 0, correct: 0, received: 0 },
			{ team: 'mid-amer', expected: 2, correct: 1, received: 4 },
			{ team: 'mid-intl', expected: 3, correct: 0, received: 0 },
			{ team: 'ent-amer', expected: 0, correct: 0, received: 0 },
			{ team: 'ent-intl', expected: 1, correct: 0, received: 0 }
		]);
		const sum = (key: 'expected' | 'correct' | 'received') =>
			report.routing.byTeam.reduce((all, entry) => all + entry[key], 0);
		expect(sum('expected')).toBe(8);
		expect(sum('received') + report.routing.unassigned.count).toBe(8);
		expect(sum('correct')).toBe(report.routing.accuracy.count);
	});

	it('counts the leads of every owner, in roster order', () => {
		expect(report.routing.roundRobin).toEqual([
			{ team: 'smb-amer', owners: [{ owner: 'Imre V.', leads: 1 }, { owner: 'Sola D.', leads: 1 }, { owner: 'Tobin A.', leads: 0 }] },
			{ team: 'smb-intl', owners: [{ owner: 'Kaia R.', leads: 0 }, { owner: 'Odo M.', leads: 0 }] },
			{ team: 'mid-amer', owners: [{ owner: 'Liv C.', leads: 2 }, { owner: 'Pax H.', leads: 1 }, { owner: 'Suri V.', leads: 1 }] },
			{ team: 'mid-intl', owners: [{ owner: 'Bram O.', leads: 0 }, { owner: 'Nell T.', leads: 0 }] },
			{ team: 'ent-amer', owners: [{ owner: 'Cato W.', leads: 0 }, { owner: 'Esme L.', leads: 0 }] },
			{ team: 'ent-intl', owners: [{ owner: 'Juno K.', leads: 0 }, { owner: 'Rafe I.', leads: 0 }, { owner: 'Tam O.', leads: 0 }] }
		]);
		for (const [position, entry] of report.routing.roundRobin.entries()) {
			const given = entry.owners.reduce((all, owner) => all + owner.leads, 0);
			expect(given, entry.team).toBe(report.routing.byTeam[position].received);
		}
	});

	it('refuses a lead that has no expected team', () => {
		expect(() => buildReport(result, { ...labels, a4: undefined } as unknown as Record<string, Label>, duplicateOf)).toThrow(
			'no expected team for lead a4'
		);
	});
});

describe('buildReport, data quality and scoring', () => {
	it('counts valid and rejected payloads over all payloads', () => {
		expect(report.quality.valid).toEqual({ count: 11, of: 15 });
		expect(report.quality.rejected).toEqual({ count: 4, of: 15 });
	});

	it('groups rejections whose reasons differ only in a quoted value, largest first then by text', () => {
		expect(report.quality.rejectedByReason).toEqual([
			{ reason: 'email "…" is not an email address', count: 2 },
			{ reason: 'company is missing', count: 1 },
			{ reason: 'email is missing', count: 1 }
		]);
	});

	it("counts a duplicate as merged only when it is in its original's lead", () => {
		expect(report.quality.duplicatesMerged).toEqual({ count: 1, of: 3 });
		// d3 went into the wrong lead and m1 copies nothing: both are wrongly merged.
		expect(report.quality.wronglyMerged).toEqual({ count: 2, of: 3 });
	});

	it('counts enrichment hits, and hits whose size or country differs from the label', () => {
		expect(report.quality.enrichmentHits).toEqual({ count: 7, of: 8 });
		expect(report.quality.staleHits).toEqual({ count: 4, of: 7 });
	});

	it('counts marketing-qualified leads and gives the threshold of the run', () => {
		expect(report.scoring).toEqual({ mqls: { count: 3, of: 8 }, threshold: 50 });
	});
});

describe('buildReport, attribution', () => {
	it("credits each lead to the source of its first payload, with sums that add up", () => {
		expect(report.attribution).toEqual([
			{ source: 'form', leads: 4, mqls: 2, routed: 3, scoreSum: 205 },
			{ source: 'signup', leads: 3, mqls: 1, routed: 2, scoreSum: 60 },
			{ source: 'event', leads: 0, mqls: 0, routed: 0, scoreSum: 0 },
			{ source: 'chat', leads: 1, mqls: 0, routed: 1, scoreSum: 30 }
		]);
		expect(report.attribution.reduce((all, entry) => all + entry.leads, 0)).toBe(8);
	});

	it('holds whole numbers, ids and fixed strings only', () => {
		const text = JSON.stringify(report);
		expect(text).not.toContain('@');
		expect(text).not.toContain('alderworks');
		expect(JSON.parse(text)).toEqual(report);
	});
});
