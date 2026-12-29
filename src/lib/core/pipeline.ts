import { intake } from './intake.ts';
import type { Lead, Row, RunResult } from './types.ts';

// One row per payload, in order: nothing is dropped between the batch and the result.
export function run(payloads: unknown[]): RunResult {
	const rows: Row[] = [];
	const leads: Lead[] = [];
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
		leads.push({
			id: payloadId,
			email: record.email,
			payloads: [record],
			steps: [{ name: 'intake', payloadId, input: payload, output: record }]
		});
		rows.push({ index, payloadId, source: record.source, outcome: 'lead', leadId: payloadId });
	});
	return { rows, leads };
}
