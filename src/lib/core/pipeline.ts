import { mergeFields, normaliseDomain, normaliseEmail } from './dedupe.ts';
import { intake } from './intake.ts';
import type { Lead, Row, RunResult } from './types.ts';

// One row per payload, in order: nothing is dropped between the batch and the result.
export function run(payloads: unknown[]): RunResult {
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
			lead = { id: payloadId, email, domain: '', domainFrom: 'email', fields: {}, sameCompany: [], payloads: [], steps: [] };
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
	return { rows, leads };
}
