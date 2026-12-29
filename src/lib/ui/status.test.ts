import { describe, expect, it } from 'vitest';
import { statusText } from './status.ts';

describe('statusText', () => {
	it('invites a replay', () => {
		expect(statusText({ phase: 'idle', total: 240 })).toBe(
			'Press Replay batch to run the 240 payloads.'
		);
	});

	it('reports progress', () => {
		expect(statusText({ phase: 'running', shown: 120, total: 240 })).toBe(
			'Replaying: 120 of 240 payloads.'
		);
	});

	it('reports completion with every count', () => {
		expect(statusText({ phase: 'done', total: 240, leads: 216, merged: 0, rejected: 24 })).toBe(
			'Replay finished: 240 payloads, 216 leads, 0 merged, 24 rejected.'
		);
	});

	it('reports a failure', () => {
		expect(statusText({ phase: 'error', message: 'boom' })).toBe('Replay failed: boom');
	});

	it('reports what became of a pasted payload', () => {
		const tail = ' It is not part of the published numbers.';
		expect(statusText({ phase: 'pasted', id: 'mine-1', outcome: 'lead', renamedFrom: null })).toBe(
			`Your payload ran as mine-1: it became a lead.${tail}`
		);
		expect(
			statusText({ phase: 'pasted', id: 'mine-2', outcome: 'merged', leadId: 'p001', renamedFrom: null })
		).toBe(`Your payload ran as mine-2: it was merged into lead p001.${tail}`);
		expect(
			statusText({
				phase: 'pasted',
				id: 'mine-3',
				outcome: 'rejected',
				reason: 'email is missing',
				renamedFrom: null
			})
		).toBe(`Your payload ran as mine-3: it was rejected: email is missing.${tail}`);
	});

	it('says when a pasted id was already used', () => {
		expect(statusText({ phase: 'pasted', id: 'pasted-1', outcome: 'lead', renamedFrom: 'p004' })).toBe(
			'Your payload ran as pasted-1: it became a lead. Its id "p004" is already used, so it is shown as pasted-1. It is not part of the published numbers.'
		);
	});

	it('gives a note as it is', () => {
		expect(statusText({ phase: 'note', message: 'Pasted payloads cleared.' })).toBe(
			'Pasted payloads cleared.'
		);
	});
});
