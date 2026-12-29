export type Source = 'form' | 'signup' | 'event' | 'chat';

export const SOURCES: readonly Source[] = ['form', 'signup', 'event', 'chat'];

export const SOURCE_LABEL: Record<Source, string> = {
	form: 'Form',
	signup: 'Product sign-up',
	event: 'Event list',
	chat: 'Chat'
};

// The fields that can be merged when two payloads describe the same person, in display order.
export const FIELD_NAMES = ['name', 'company', 'website', 'title', 'country'] as const;
export type FieldName = (typeof FIELD_NAMES)[number];
export type LeadFields = Partial<Record<FieldName, string>>;

// A merged value and the id of the payload it was taken from.
export type MergedField = { value: string; from: string };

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

// `id` is the id of the lead's first payload in batch order. `email` is the normalised email.
// `sameCompany` holds the ids of the other leads with the same domain, in batch order.
export type Lead = {
	id: string;
	email: string;
	domain: string;
	domainFrom: 'website' | 'email';
	fields: Partial<Record<FieldName, MergedField>>;
	sameCompany: string[];
	payloads: Intake[];
	steps: Step[];
};

export type RunResult = { rows: Row[]; leads: Lead[] };
