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
});
