import { FIELD_NAMES, type FieldName, type Intake, type MergedField, type Source } from './types.ts';

// Two payloads are the same person when this is equal: case, surrounding spaces and a +tag
// in the local name are ignored. Nothing else is, so another mailbox is another person.
export function normaliseEmail(email: string): string {
	return email
		.trim()
		.toLowerCase()
		.replace(/\+[^@]*(?=@)/, '');
}

// The company domain: from the website when there is one, otherwise from the email.
// String work only, so no website text can make it throw.
export function normaliseDomain(
	website: string | undefined,
	email: string
): { domain: string; from: 'website' | 'email' } {
	const site = (website ?? '')
		.trim()
		.toLowerCase()
		.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
		.replace(/^www\./, '')
		.replace(/[/:?#].*$/, '');
	if (site) return { domain: site, from: 'website' };
	const address = normaliseEmail(email);
	return { domain: address.slice(address.lastIndexOf('@') + 1), from: 'email' };
}

// Which source wins a field when payloads are merged: the lowest rank that has a value.
export const SOURCE_RANK: Record<Source, number> = { form: 0, signup: 1, event: 2, chat: 3 };

// Each field from the best-ranked payload that has it; between two of one source, the earlier.
export function mergeFields(records: Intake[]): Partial<Record<FieldName, MergedField>> {
	const ranked = [...records].sort(
		(a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || a.index - b.index
	);
	const merged: Partial<Record<FieldName, MergedField>> = {};
	for (const name of FIELD_NAMES) {
		const winner = ranked.find((record) => record.fields[name] !== undefined);
		const value = winner?.fields[name];
		if (winner && value !== undefined) merged[name] = { value, from: winner.payloadId };
	}
	return merged;
}
