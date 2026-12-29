export type Status =
	| { phase: 'idle'; total: number }
	| { phase: 'running'; shown: number; total: number }
	| { phase: 'done'; total: number; leads: number; merged: number; rejected: number }
	| { phase: 'error'; message: string };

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
	}
}
