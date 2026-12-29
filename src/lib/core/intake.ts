import { z } from 'zod';
import { SOURCES, type Intake, type LeadFields, type Source } from './types.ts';

const text = z.string();
// Surrounding whitespace is removed before the address is checked; nothing else is changed here.
// A required text field must say something: empty or only spaces is rejected, the value is kept as sent.
const required = text.regex(/\S/);
const base = { id: required, email: text.trim().pipe(z.email()) };

const SCHEMAS = {
	form: z.object({
		...base,
		source: z.literal('form'),
		first_name: required,
		last_name: required,
		company: required,
		interest: z.enum(['demo', 'pricing', 'newsletter']),
		website: text.optional(),
		job_title: text.optional(),
		country: text.optional()
	}),
	signup: z.object({
		...base,
		source: z.literal('signup'),
		full_name: required,
		workspace: required,
		plan: z.enum(['free', 'trial', 'team']),
		job_title: text.optional(),
		country: text.optional()
	}),
	event: z.object({
		...base,
		source: z.literal('event'),
		full_name: required,
		organisation: required,
		event: required,
		booth_scan: z.boolean(),
		job_title: text.optional(),
		country: text.optional()
	}),
	chat: z.object({
		...base,
		source: z.literal('chat'),
		topic: z.enum(['sales', 'support', 'other']),
		name: text.optional(),
		company: text.optional(),
		website: text.optional()
	})
} satisfies Record<Source, z.ZodType>;

type Parsed = z.infer<(typeof SCHEMAS)[Source]>;

function fields(data: Parsed): LeadFields {
	const all: LeadFields =
		data.source === 'form'
			? {
					name: `${data.first_name} ${data.last_name}`,
					company: data.company,
					website: data.website,
					title: data.job_title,
					country: data.country
				}
			: data.source === 'signup'
				? {
						name: data.full_name,
						company: data.workspace,
						title: data.job_title,
						country: data.country
					}
				: data.source === 'event'
					? {
							name: data.full_name,
							company: data.organisation,
							title: data.job_title,
							country: data.country
						}
					: { name: data.name, company: data.company, website: data.website };
	// A field the payload did not carry, or sent empty, is absent: it must not win a merge.
	return Object.fromEntries(Object.entries(all).filter(([, value]) => value?.trim()));
}

// One problem in plain words, field name first.
function sentence(issue: z.core.$ZodIssue, payload: Record<string, unknown>): string {
	const field = String(issue.path[0] ?? 'payload');
	const value = payload[field];
	if (value === undefined) return `${field} is missing`;
	if (issue.code === 'invalid_value') return `${field} must be one of ${issue.values.join(', ')}`;
	if (issue.code === 'invalid_format' && issue.format === 'email') {
		return `${field} "${String(value).trim()}" is not an email address`;
	}
	if (issue.code === 'invalid_format' && issue.format === 'regex') return `${field} is empty`;
	if (issue.code === 'invalid_type' && issue.expected === 'boolean') {
		return `${field} must be true or false`;
	}
	if (issue.code === 'invalid_type' && issue.expected === 'string') return `${field} must be text`;
	return `${field} is not valid`;
}

export type IntakeResult =
	| { ok: true; payloadId: string; record: Intake }
	| { ok: false; payloadId: string; reason: string };

// The trust boundary: nothing else reads a payload before its source's schema has accepted it.
export function intake(payload: unknown, index: number): IntakeResult {
	const position = `p${String(index + 1).padStart(3, '0')}`;
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
		return { ok: false, payloadId: position, reason: 'payload is not a JSON object' };
	}
	const raw = payload as Record<string, unknown>;
	const payloadId = typeof raw.id === 'string' && raw.id.trim() ? raw.id : position;
	const source = SOURCES.find((known) => known === raw.source);
	if (!source) {
		return { ok: false, payloadId, reason: `source must be one of ${SOURCES.join(', ')}` };
	}
	const result = SCHEMAS[source].safeParse(raw);
	if (!result.success) {
		const reason = result.error.issues.map((issue) => sentence(issue, raw)).join('; ');
		return { ok: false, payloadId, reason };
	}
	const { data } = result;
	return {
		ok: true,
		payloadId,
		record: { payloadId, index, source, email: data.email, fields: fields(data), data }
	};
}
