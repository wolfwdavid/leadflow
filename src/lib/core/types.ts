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
	enrichment: Enrichment;
	score: Score;
	routing: Routing;
};

export type RunResult = { rows: Row[]; leads: Lead[] };

export type Region = 'amer' | 'emea' | 'apac';
export type Segment = 'smb' | 'mid' | 'ent';
export type Territory = 'amer' | 'intl';
export type TeamId = 'smb-amer' | 'smb-intl' | 'mid-amer' | 'mid-intl' | 'ent-amer' | 'ent-intl';

// One row of the company table the pipeline enriches from.
export type CompanyRecord = {
	domain: string;
	name: string;
	employees: number;
	industry: string;
	country: string;
};

export type Enrichment =
	| { hit: true; company: string; employees: number; industry: string; country: string; region: Region | null }
	| { hit: false };

export type RuleId =
	| 'fit-size-enterprise'
	| 'fit-size-mid'
	| 'fit-size-smb'
	| 'fit-industry-target'
	| 'intent-form-demo'
	| 'intent-form-pricing'
	| 'intent-signup-team'
	| 'intent-signup-trial'
	| 'intent-event-booth'
	| 'intent-chat-sales';

export type ScoringConfig = { threshold: number; points: Record<RuleId, number> };

// `value` says what the rule fired on.
export type FiredRule = {
	id: RuleId;
	kind: 'fit' | 'intent';
	label: string;
	value: string;
	points: number;
};

export type Score = {
	fit: number;
	intent: number;
	total: number;
	threshold: number;
	mql: boolean;
	fired: FiredRule[];
};

// `assignedBefore` is how many leads the team had been given before this one.
export type Routing =
	| {
			team: TeamId;
			segment: Segment;
			territory: Territory;
			countryFrom: 'lead' | 'company table';
			rule: string;
			owner: string;
			assignedBefore: number;
	  }
	| {
			team: 'unassigned';
			segment: Segment | null;
			territory: Territory | null;
			owner: null;
			reason: string;
	  };
