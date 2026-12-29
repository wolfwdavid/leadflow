export type Source = 'form' | 'signup' | 'event' | 'chat';

export const SOURCES: readonly Source[] = ['form', 'signup', 'event', 'chat'];

export const SOURCE_LABEL: Record<Source, string> = {
	form: 'Form',
	signup: 'Product sign-up',
	event: 'Event list',
	chat: 'Chat'
};

// The fields that can be merged when two payloads describe the same person.
export type LeadFields = {
	name?: string;
	company?: string;
	website?: string;
	title?: string;
	country?: string;
};

// One validated payload. `email` is as received, with surrounding whitespace removed.
// `data` is the whole validated payload, kept for source-specific signals.
export type Intake = {
	payloadId: string;
	index: number;
	source: Source;
	email: string;
	fields: LeadFields;
	data: unknown;
};

export type Step = { name: string; payloadId: string; input: unknown; output: unknown };

export type Outcome = 'lead' | 'merged' | 'rejected';

// One per payload, in batch order. `source` is the raw value as text, or `unknown`.
export type Row = {
	index: number;
	payloadId: string;
	source: string;
	outcome: Outcome;
	leadId?: string;
	reason?: string;
};

// `id` is the id of the lead's first payload in batch order.
export type Lead = { id: string; email: string; payloads: Intake[]; steps: Step[] };

export type RunResult = { rows: Row[]; leads: Lead[] };
