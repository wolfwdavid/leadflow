export type Status =
	| { phase: 'idle'; total: number }
	| { phase: 'running'; shown: number; total: number }
	| { phase: 'done'; total: number; leads: number; merged: number; rejected: number }
	| { phase: 'error'; message: string }
	| {
			phase: 'pasted';
			id: string;
			outcome: 'lead' | 'merged' | 'rejected';
			leadId?: string;
			reason?: string;
			renamedFrom: string | null;
	  }
	| { phase: 'note'; message: string };

// The text of the page's one status region.
export function statusText(status: Status): string {
	switch (status.phase) {
		case 'idle':
			return `Press Replay batch to run the ${status.total} payloads.`;
		case 'running':
			return `Replaying: ${status.shown} of ${status.total} payloads.`;
		case 'done':
			return `Replay finished: ${status.total} payloads, ${status.leads} leads, ${status.merged} merged, ${status.rejected} rejected.`;
		case 'error':
			return `Replay failed: ${status.message}`;
		case 'pasted': {
			const became =
				status.outcome === 'lead'
					? 'it became a lead'
					: status.outcome === 'merged'
						? `it was merged into lead ${status.leadId}`
						: `it was rejected: ${status.reason}`;
			const renamed = status.renamedFrom
				? ` Its id "${status.renamedFrom}" is already used, so it is shown as ${status.id}.`
				: '';
			return `Your payload ran as ${status.id}: ${became}.${renamed} It is not part of the published numbers.`;
		}
		case 'note':
			return status.message;
	}
}
