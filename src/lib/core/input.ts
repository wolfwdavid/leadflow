// The checks on what a visitor types. Nothing else reads pasted text before parsePasted has.
export const MAX_PASTE = 20000;

export type Pasted =
	| { ok: true; payload: unknown; id: string; renamedFrom: string | null }
	| { ok: false; reason: string };

// Pasted text to one payload with an id no other row has. Never throws.
// The pipeline's intake still decides whether the payload is valid.
export function parsePasted(text: string, taken: { has(id: string): boolean }): Pasted {
	if (!text.trim()) return { ok: false, reason: 'nothing was pasted' };
	if (text.length > MAX_PASTE) {
		return { ok: false, reason: `the text is longer than ${MAX_PASTE} characters` };
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return { ok: false, reason: 'the text is not JSON' };
	}
	let n = 1;
	while (taken.has(`pasted-${n}`)) n++;
	const free = `pasted-${n}`;
	// Not a JSON object: passed on as it is, for intake to reject with its usual reason.
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return { ok: true, payload: value, id: free, renamedFrom: null };
	}
	const old = (value as Record<string, unknown>).id;
	if (typeof old !== 'string' || !old.trim()) {
		return { ok: true, payload: { ...value, id: free }, id: free, renamedFrom: null };
	}
	if (!taken.has(old)) return { ok: true, payload: value, id: old, renamedFrom: null };
	// A spread copies own properties only: a pasted "__proto__" key stays an ordinary key.
	return { ok: true, payload: { ...value, id: free }, id: free, renamedFrom: old };
}

// A whole number from 0 to max written in digits only, or null.
export function parseWhole(text: string, max: number): number | null {
	const digits = text.trim();
	if (!/^[0-9]+$/.test(digits)) return null;
	const value = Number(digits);
	return value <= max ? value : null;
}
