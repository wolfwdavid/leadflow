import { TEAMS } from '../core/route.ts';
import { SOURCES, type Lead, type RunResult, type Segment, type Source, type TeamId, type Territory } from '../core/types.ts';

// The measuring instrument: it compares a finished run with the expected teams, which it is
// handed as arguments. It holds whole numbers, ids and fixed strings only.

export type Label = {
	team: TeamId;
	segment: Segment;
	territory: Territory;
	employees: number;
	country: string;
};

// A misroute is listed under the first cause that applies, in this order.
export const CAUSES = [
	'enrichment-miss',
	'no-rule-matched',
	'stale-size',
	'incomplete-payload',
	'unexplained'
] as const;
export type Cause = (typeof CAUSES)[number];

export const CAUSE_TEXT: Record<Cause, string> = {
	'enrichment-miss': 'Company not in the enrichment table, so its size was unknown and no rule matched',
	'no-rule-matched': 'No rule matched although the company was found',
	'stale-size': 'Enrichment table had an out-of-date employee count',
	'incomplete-payload': "Payload had no country and the enrichment table's country was out of date",
	unexplained: 'Not explained by the causes above'
};

export type Count = { count: number; of: number };

export type Results = {
	quality: {
		valid: Count;
		rejected: Count;
		rejectedByReason: { reason: string; count: number }[];
		duplicatesMerged: Count;
		wronglyMerged: Count;
		enrichmentHits: Count;
		staleHits: Count;
	};
	scoring: { mqls: Count; threshold: number };
	routing: {
		accuracy: Count;
		unassigned: Count;
		byTeam: { team: TeamId; expected: number; correct: number; received: number }[];
		causes: { cause: Cause; count: number }[];
		misroutes: { lead: string; expected: TeamId; actual: TeamId | 'unassigned'; cause: Cause }[];
		roundRobin: { team: TeamId; owners: { owner: string; leads: number }[] }[];
	};
	attribution: { source: Source; leads: number; mqls: number; routed: number; scoreSum: number }[];
};

function causeOf(lead: Lead, expected: Label): Cause {
	const { routing } = lead;
	if (!lead.enrichment.hit) return 'enrichment-miss';
	if (routing.team === 'unassigned') return 'no-rule-matched';
	if (routing.segment !== expected.segment) return 'stale-size';
	if (routing.territory !== expected.territory && lead.fields.country === undefined) {
		return 'incomplete-payload';
	}
	return 'unexplained';
}

// A lead's expected team is the label of its first payload, which is the lead id. The owner is
// not compared: it depends on the order of the batch.
export function buildReport(
	result: RunResult,
	labels: Record<string, Label>,
	duplicateOf: Record<string, string>
): Results {
	const { rows, leads } = result;
	const of = leads.length;
	const expectedOf = (lead: Lead): Label => {
		const label = labels[lead.id];
		if (!label) throw new Error(`no expected team for lead ${lead.id}`);
		return label;
	};

	const rejected = rows.filter((row) => row.outcome === 'rejected');
	const reasons = new Map<string, number>();
	for (const row of rejected) {
		// A quoted value is left out, so six different bad addresses are one reason.
		const reason = (row.reason ?? '').replace(/"[^"]*"/g, '"…"');
		reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
	}

	// Which lead holds each payload.
	const holder = new Map<string, string>();
	for (const lead of leads) for (const record of lead.payloads) holder.set(record.payloadId, lead.id);
	const merged = rows.filter((row) => row.outcome === 'merged');
	const rightlyMerged = merged.filter((row) => {
		const original = duplicateOf[row.payloadId];
		return original !== undefined && row.leadId === holder.get(original);
	});

	const hits = leads.filter((lead) => lead.enrichment.hit);
	const stale = hits.filter((lead) => {
		const expected = expectedOf(lead);
		return (
			lead.enrichment.hit &&
			(lead.enrichment.employees !== expected.employees || lead.enrichment.country !== expected.country)
		);
	});

	const misroutes: Results['routing']['misroutes'] = [];
	for (const lead of leads) {
		const expected = expectedOf(lead);
		if (lead.routing.team !== expected.team) {
			misroutes.push({
				lead: lead.id,
				expected: expected.team,
				actual: lead.routing.team,
				cause: causeOf(lead, expected)
			});
		}
	}
	const count = (test: (lead: Lead) => boolean) => leads.filter(test).length;

	return {
		quality: {
			valid: { count: rows.length - rejected.length, of: rows.length },
			rejected: { count: rejected.length, of: rows.length },
			rejectedByReason: [...reasons]
				.map(([reason, total]) => ({ reason, count: total }))
				.sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0)),
			duplicatesMerged: { count: rightlyMerged.length, of: Object.keys(duplicateOf).length },
			wronglyMerged: { count: merged.length - rightlyMerged.length, of: merged.length },
			enrichmentHits: { count: hits.length, of },
			staleHits: { count: stale.length, of: hits.length }
		},
		scoring: {
			mqls: { count: count((lead) => lead.score.mql), of },
			threshold: leads[0]?.score.threshold ?? 0
		},
		routing: {
			accuracy: { count: of - misroutes.length, of },
			unassigned: { count: count((lead) => lead.routing.team === 'unassigned'), of },
			byTeam: TEAMS.map(({ id }) => ({
				team: id,
				expected: count((lead) => expectedOf(lead).team === id),
				correct: count((lead) => expectedOf(lead).team === id && lead.routing.team === id),
				received: count((lead) => lead.routing.team === id)
			})),
			causes: CAUSES.map((cause) => ({
				cause,
				count: misroutes.filter((entry) => entry.cause === cause).length
			})),
			misroutes,
			roundRobin: TEAMS.map(({ id, owners }) => ({
				team: id,
				owners: owners.map((owner) => ({
					owner,
					leads: count((lead) => lead.routing.team === id && lead.routing.owner === owner)
				}))
			}))
		},
		attribution: SOURCES.map((source) => {
			const credited = leads.filter((lead) => lead.payloads[0]?.source === source);
			return {
				source,
				leads: credited.length,
				mqls: credited.filter((lead) => lead.score.mql).length,
				routed: credited.filter((lead) => lead.routing.team !== 'unassigned').length,
				scoreSum: credited.reduce((sum, lead) => sum + lead.score.total, 0)
			};
		})
	};
}
