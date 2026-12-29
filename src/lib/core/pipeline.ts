import { mergeFields, normaliseDomain, normaliseEmail } from './dedupe.ts';
import { enrich } from './enrich.ts';
import { intake } from './intake.ts';
import { regionOf, route, TEAMS } from './route.ts';
import { DEFAULT_SCORING, score, signalOf } from './score.ts';
import type { CompanyRecord, Lead, Row, RunResult, ScoringConfig, TeamId } from './types.ts';

// What a lead holds until the last loop of run fills it in.
const NOT_YET = {
	enrichment: { hit: false },
	score: { fit: 0, intent: 0, total: 0, threshold: 0, mql: false, fired: [] },
	routing: { team: 'unassigned', segment: null, territory: null, owner: null, reason: 'not routed yet' }
} satisfies Pick<Lead, 'enrichment' | 'score' | 'routing'>;

// One row per payload, in order: nothing is dropped between the batch and the result.
export function run(
	payloads: unknown[],
	table: CompanyRecord[],
	scoring: ScoringConfig = DEFAULT_SCORING
): RunResult {
	const rows: Row[] = [];
	const leads: Lead[] = [];
	const byEmail = new Map<string, Lead>();
	payloads.forEach((payload, index) => {
		const result = intake(payload, index);
		const { payloadId } = result;
		if (!result.ok) {
			const raw = (payload as { source?: unknown } | null | undefined)?.source;
			const source = typeof raw === 'string' ? raw : 'unknown';
			rows.push({ index, payloadId, source, outcome: 'rejected', reason: result.reason });
			return;
		}
		const { record } = result;
		const email = normaliseEmail(record.email);
		let lead = byEmail.get(email);
		const merged = lead !== undefined;
		if (!lead) {
			// The id stays the first payload in batch order whatever source wins the fields:
			// first touch is credited by batch order.
			lead = { id: payloadId, email, domain: '', domainFrom: 'email', fields: {}, sameCompany: [], payloads: [], steps: [], ...NOT_YET };
			byEmail.set(email, lead);
			leads.push(lead);
		}
		lead.payloads.push(record);
		lead.steps.push(
			{ name: 'intake', payloadId, input: payload, output: record },
			{
				name: 'match',
				payloadId,
				input: { email: record.email },
				output: { normalisedEmail: email, result: merged ? `merged into ${lead.id}` : 'new lead' }
			}
		);
		rows.push({ index, payloadId, source: record.source, outcome: merged ? 'merged' : 'lead', leadId: lead.id });
	});

	const byDomain = new Map<string, Lead[]>();
	for (const lead of leads) {
		lead.fields = mergeFields(lead.payloads);
		const { domain, from } = normaliseDomain(lead.fields.website?.value, lead.email);
		lead.domain = domain;
		lead.domainFrom = from;
		lead.steps.push({
			name: 'merge',
			payloadId: lead.id,
			input: lead.payloads.map(({ payloadId, source, fields }) => ({ payloadId, source, fields })),
			output: lead.fields
		});
		byDomain.set(domain, [...(byDomain.get(domain) ?? []), lead]);
	}
	// Leads at one company are linked, never merged.
	for (const lead of leads) {
		lead.sameCompany = (byDomain.get(lead.domain) ?? [])
			.filter((other) => other !== lead)
			.map((other) => other.id);
		lead.steps.push({
			name: 'company',
			payloadId: lead.id,
			input: { website: lead.fields.website?.value ?? null, email: lead.email },
			output: { domain: lead.domain, from: lead.domainFrom, sameCompany: lead.sameCompany }
		});
	}

	// One set of counters for the whole run: leads are routed in batch order.
	const assigned: Record<TeamId, number> = {
		'smb-amer': 0,
		'smb-intl': 0,
		'mid-amer': 0,
		'mid-intl': 0,
		'ent-amer': 0,
		'ent-intl': 0
	};
	for (const lead of leads) {
		const enrichment = enrich(lead.domain, table);
		lead.enrichment = enrichment;
		lead.score = score(enrichment, lead.payloads, scoring);
		const own = lead.fields.country?.value;
		const ownIsKnown = regionOf(own) !== null;
		lead.routing = route(own, enrichment, assigned);
		const { routing } = lead;
		const employees = enrichment.hit ? enrichment.employees : null;
		lead.steps.push(
			{
				name: 'enrich',
				payloadId: lead.id,
				input: { domain: lead.domain },
				output: enrichment.hit
					? enrichment
					: { hit: false, reason: `no record for ${lead.domain} in the company table` }
			},
			{
				name: 'score',
				payloadId: lead.id,
				input: {
					employees,
					industry: enrichment.hit ? enrichment.industry : null,
					signals: lead.payloads.map((record) => ({
						payloadId: record.payloadId,
						source: record.source,
						signal: signalOf(record)
					}))
				},
				output: lead.score
			},
			{
				name: 'route',
				payloadId: lead.id,
				input: {
					employees,
					country: ownIsKnown ? (own ?? '').trim().toUpperCase() : enrichment.hit ? enrichment.country : null,
					countryFrom: ownIsKnown ? 'lead' : enrichment.hit ? 'company table' : null,
					assignedBefore: routing.team === 'unassigned' ? null : routing.assignedBefore
				},
				output:
					routing.team === 'unassigned'
						? routing
						: { ...routing, owners: TEAMS.find((team) => team.id === routing.team)?.owners }
			}
		);
	}
	return { rows, leads };
}
