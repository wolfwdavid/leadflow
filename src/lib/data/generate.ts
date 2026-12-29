// Seeded generator for the demonstration batch. Every name and company is invented and every
// domain is under the reserved .example name. Integer arithmetic only, so the batch is the same
// on every machine. This file is frozen: generate.test.ts pins a digest of its output.

export const SEED = 20261228;

export type Company = {
	id: number;
	name: string;
	domain: string;
	employees: number;
	industry: string;
	country: string;
	region: 'amer' | 'emea' | 'apac';
};

export type Truth = {
	payloadId: string;
	kind: 'clean' | 'incomplete' | 'duplicate' | 'malformed';
	personId: number | null;
	companyId: number | null;
	duplicateOf: string | null;
	variant: 'case' | 'whitespace' | 'plus-tag' | 'other-mailbox' | null;
	malformation: 'missing-email' | 'bad-email' | 'missing-required' | 'wrong-type' | null;
};

type Kind = Truth['kind'];
type Payload = Record<string, unknown>;

const SOURCES = ['form', 'signup', 'event', 'chat'] as const;
type Source = (typeof SOURCES)[number];

const PREFIXES = ['Alder', 'Brindle', 'Cobalt', 'Dapple', 'Ember', 'Fennel', 'Gantry', 'Harrow'];
const SUFFIXES = ['works', 'field', 'loop', 'grid', 'mint', 'quay'];
const SIZES = [8, 25, 60, 150, 400, 1200, 5000];
const INDUSTRIES = ['software', 'logistics', 'healthcare', 'retail', 'finance', 'education'];
const COUNTRIES: [string, Company['region']][] = [
	['US', 'amer'],
	['CA', 'amer'],
	['BR', 'amer'],
	['GB', 'emea'],
	['DE', 'emea'],
	['FR', 'emea'],
	['JP', 'apac'],
	['AU', 'apac'],
	['SG', 'apac']
];
const FIRST = ['Ada', 'Ben', 'Cleo', 'Dario', 'Edda', 'Finn', 'Greta', 'Hugo', 'Ines', 'Jonas', 'Kira', 'Levi', 'Mara', 'Nico', 'Odile', 'Pavel', 'Quinn', 'Rosa', 'Sami', 'Tess', 'Ugo', 'Vera', 'Wren', 'Yara'];
const LAST = ['Quill', 'Marrow', 'Tandy', 'Voss', 'Hale', 'Brask', 'Orrin', 'Pell', 'Sable', 'Thorne', 'Wick', 'Ardent', 'Calder', 'Dunmore', 'Eskil', 'Farrow', 'Garrick', 'Holt', 'Ivers', 'Jarrah', 'Kestrel', 'Lorne', 'Mallow', 'Nettle'];
const TITLES = ['Founder', 'VP Sales', 'Head of Operations', 'Revenue Operations Manager', 'Engineer', 'Marketing Lead', 'Analyst', 'Student'];
const INTERESTS = ['demo', 'pricing', 'newsletter'];
const PLANS = ['free', 'trial', 'team'];
const EVENTS = ['Harbor Summit', 'Ops Field Day', 'Pipeline Live'];
const TOPICS = ['sales', 'support', 'other'];
const VARIANTS = ['case', 'whitespace', 'plus-tag', 'case', 'plus-tag', 'other-mailbox'] as const;
const MALFORMATIONS = ['missing-email', 'bad-email', 'missing-required', 'wrong-type'] as const;

const KIND_COUNTS: [Kind, number][] = [
	['clean', 132],
	['incomplete', 48],
	['duplicate', 36],
	['malformed', 24]
];
const OPTIONAL: Record<Source, string[]> = {
	form: ['website', 'job_title', 'country'],
	signup: ['job_title', 'country'],
	event: ['job_title', 'country'],
	chat: ['name', 'company', 'website']
};
const REQUIRED_TO_DROP: Record<Source, string> = {
	form: 'company',
	signup: 'workspace',
	event: 'organisation',
	chat: 'topic'
};
const WRONG_TYPE: Record<Source, [string, unknown]> = {
	form: ['interest', 7],
	signup: ['plan', 'platinum'],
	event: ['booth_scan', 'yes'],
	chat: ['topic', 42]
};

type Person = { personId: number; first: string; last: string; company: Company; email: string };

export function generateBatch(seed: number): {
	payloads: unknown[];
	truth: Truth[];
	companies: Company[];
} {
	// The integer steps of mulberry32, without its final division.
	let state = seed >>> 0;
	const next = (): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return (t ^ (t >>> 14)) >>> 0;
	};
	const pick = (n: number): number => next() % n;

	const companies: Company[] = [];
	for (const prefix of PREFIXES) {
		for (const suffix of SUFFIXES) {
			const name = prefix + suffix;
			const employees = SIZES[pick(SIZES.length)];
			const industry = INDUSTRIES[pick(INDUSTRIES.length)];
			const [country, region] = COUNTRIES[pick(COUNTRIES.length)];
			companies.push({
				id: companies.length + 1,
				name,
				domain: `${name.toLowerCase()}.example`,
				employees,
				industry,
				country,
				region
			});
		}
	}

	const kinds: Kind[] = KIND_COUNTS.flatMap(([kind, count]) => Array<Kind>(count).fill(kind));
	for (let i = kinds.length - 1; i > 0; i--) {
		const j = pick(i + 1);
		[kinds[i], kinds[j]] = [kinds[j], kinds[i]];
	}
	// A duplicate always needs an earlier person to copy.
	const firstPerson = kinds.findIndex((kind) => kind === 'clean' || kind === 'incomplete');
	[kinds[0], kinds[firstPerson]] = [kinds[firstPerson], kinds[0]];

	// A new person. Malformed payloads pass 0, which no real person has, and do not count up.
	const person = (personId: number): Person & { title: string } => {
		const first = FIRST[pick(FIRST.length)];
		const last = LAST[pick(LAST.length)];
		const company = companies[pick(companies.length)];
		const title = TITLES[pick(TITLES.length)];
		const email = `${first}.${last}${personId}@${company.domain}`.toLowerCase();
		return { personId, first, last, company, email, title };
	};

	const website = (domain: string): string => {
		const form = pick(3);
		if (form === 0) return `https://www.${domain}/`;
		if (form === 1) return `www.${domain}`;
		return domain[0].toUpperCase() + domain.slice(1);
	};

	// A full payload for the source, every optional field present.
	const build = (id: string, source: Source, who: Person, title: string): Payload => {
		const { first, last, company, email } = who;
		const name = `${first} ${last}`;
		if (source === 'form') {
			const interest = INTERESTS[pick(INTERESTS.length)];
			const site = website(company.domain);
			return { id, source, email, first_name: first, last_name: last, company: company.name, interest, website: site, job_title: title, country: company.country };
		}
		if (source === 'signup') {
			const plan = PLANS[pick(PLANS.length)];
			return { id, source, email, full_name: name, workspace: company.name, plan, job_title: title, country: company.country };
		}
		if (source === 'event') {
			const event = EVENTS[pick(EVENTS.length)];
			const booth_scan = pick(2) === 1;
			return { id, source, email, full_name: name, organisation: company.name, event, booth_scan, job_title: title, country: company.country };
		}
		const topic = TOPICS[pick(TOPICS.length)];
		const site = website(company.domain);
		return { id, source, email, topic, name, company: company.name, website: site };
	};

	const payloads: Payload[] = [];
	const truth: Truth[] = [];
	const originals: { payloadId: string; who: Person }[] = [];
	let people = 0;
	let duplicates = 0;
	let malformed = 0;

	for (let i = 0; i < kinds.length; i++) {
		const id = `p${String(i + 1).padStart(3, '0')}`;
		const source = SOURCES[i % SOURCES.length];
		const kind = kinds[i];
		const entry: Truth = { payloadId: id, kind, personId: null, companyId: null, duplicateOf: null, variant: null, malformation: null };

		if (kind === 'clean' || kind === 'incomplete') {
			const who = person(++people);
			const payload = build(id, source, who, who.title);
			if (kind === 'incomplete') for (const key of OPTIONAL[source]) delete payload[key];
			payloads.push(payload);
			originals.push({ payloadId: id, who });
			entry.personId = who.personId;
			entry.companyId = who.company.id;
		} else if (kind === 'duplicate') {
			const { payloadId, who } = originals[pick(originals.length)];
			const title = TITLES[pick(TITLES.length)];
			const payload = build(id, source, who, title);
			const variant = VARIANTS[duplicates++ % VARIANTS.length];
			const [local, domain] = who.email.split('@');
			if (variant === 'case') {
				payload.email = `${local[0].toUpperCase()}${local.slice(1)}@${domain.toUpperCase()}`;
			} else if (variant === 'whitespace') {
				payload.email = `  ${who.email} `;
			} else if (variant === 'plus-tag') {
				payload.email = `${local}+${source}@${domain}`;
			} else {
				payload.email = `${who.first[0]}${who.last}${who.personId}@${domain}`.toLowerCase();
			}
			payloads.push(payload);
			entry.personId = who.personId;
			entry.companyId = who.company.id;
			entry.duplicateOf = payloadId;
			entry.variant = variant;
		} else {
			const who = person(0);
			const payload = build(id, source, who, who.title);
			const malformation = MALFORMATIONS[malformed++ % MALFORMATIONS.length];
			if (malformation === 'missing-email') {
				delete payload.email;
			} else if (malformation === 'bad-email') {
				payload.email = who.email.replace('@', ' at ');
			} else if (malformation === 'missing-required') {
				delete payload[REQUIRED_TO_DROP[source]];
			} else {
				const [key, value] = WRONG_TYPE[source];
				payload[key] = value;
			}
			payloads.push(payload);
			entry.malformation = malformation;
		}
		truth.push(entry);
	}

	return { payloads, truth, companies };
}
