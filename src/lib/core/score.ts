import { segmentOf } from './route.ts';
import type { Enrichment, FiredRule, Intake, RuleId, Score, ScoringConfig, Segment, Source } from './types.ts';

// The one field of each source that says what the person wanted.
const SIGNAL_FIELD: Record<Source, string> = {
	form: 'interest',
	signup: 'plan',
	event: 'booth_scan',
	chat: 'topic'
};
const TARGET_INDUSTRIES = ['software', 'finance', 'logistics'];

// Intake has already validated `data` against the schema of its source.
function signalValue(record: Intake): unknown {
	return (record.data as Record<string, unknown>)[SIGNAL_FIELD[record.source]];
}

// The signal as text, for example `interest demo`.
export function signalOf(record: Intake): string {
	return `${SIGNAL_FIELD[record.source]} ${String(signalValue(record))}`;
}

type Test = (enrichment: Enrichment, payloads: Intake[]) => string | null;

const size =
	(segment: Segment): Test =>
	(enrichment) =>
		enrichment.hit && segmentOf(enrichment.employees) === segment
			? `${enrichment.employees} employees`
			: null;

// Fires on the first payload in batch order that carries the signal.
const signal =
	(source: Source, wanted: unknown): Test =>
	(_enrichment, payloads) => {
		const first = payloads.find((record) => record.source === source && signalValue(record) === wanted);
		return first ? `${first.payloadId}: ${signalOf(first)}` : null;
	};

// Each rule returns the value it fired on, or null. Fit rules read the enrichment only, so none
// fires on a miss; intent rules read the payloads only.
export const RULES: readonly { id: RuleId; kind: 'fit' | 'intent'; label: string; test: Test }[] = [
	{ id: 'fit-size-enterprise', kind: 'fit', label: '1,000 or more employees', test: size('ent') },
	{ id: 'fit-size-mid', kind: 'fit', label: '100 to 999 employees', test: size('mid') },
	{ id: 'fit-size-smb', kind: 'fit', label: 'Under 100 employees', test: size('smb') },
	{
		id: 'fit-industry-target',
		kind: 'fit',
		label: 'Industry is software, finance or logistics',
		test: (enrichment) =>
			enrichment.hit && TARGET_INDUSTRIES.includes(enrichment.industry) ? enrichment.industry : null
	},
	{ id: 'intent-form-demo', kind: 'intent', label: 'Form asked for a demo', test: signal('form', 'demo') },
	{ id: 'intent-form-pricing', kind: 'intent', label: 'Form asked about pricing', test: signal('form', 'pricing') },
	{ id: 'intent-signup-team', kind: 'intent', label: 'Signed up on the team plan', test: signal('signup', 'team') },
	{ id: 'intent-signup-trial', kind: 'intent', label: 'Signed up for a trial', test: signal('signup', 'trial') },
	{ id: 'intent-event-booth', kind: 'intent', label: 'Badge scanned at the booth', test: signal('event', true) },
	{ id: 'intent-chat-sales', kind: 'intent', label: 'Chat about sales', test: signal('chat', 'sales') }
];

// Frozen on both levels: nothing at run time can change the published defaults.
export const DEFAULT_SCORING: ScoringConfig = Object.freeze({
	threshold: 50,
	points: Object.freeze({
		'fit-size-enterprise': 30,
		'fit-size-mid': 20,
		'fit-size-smb': 10,
		'fit-industry-target': 20,
		'intent-form-demo': 30,
		'intent-form-pricing': 20,
		'intent-signup-team': 25,
		'intent-signup-trial': 15,
		'intent-event-booth': 10,
		'intent-chat-sales': 25
	})
});

export function score(enrichment: Enrichment, payloads: Intake[], config: ScoringConfig): Score {
	const fired: FiredRule[] = [];
	for (const { id, kind, label, test } of RULES) {
		const value = test(enrichment, payloads);
		if (value !== null) fired.push({ id, kind, label, value, points: config.points[id] });
	}
	const sum = (kind: FiredRule['kind']) =>
		fired.reduce((total, rule) => total + (rule.kind === kind ? rule.points : 0), 0);
	const fit = sum('fit');
	const intent = sum('intent');
	const total = fit + intent;
	return { fit, intent, total, threshold: config.threshold, mql: total >= config.threshold, fired };
}
