import { describe, expect, it } from 'vitest';
import { regionOf, route, segmentOf, TEAMS } from './route.ts';
import type { Enrichment, TeamId } from './types.ts';

const counters = (): Record<TeamId, number> => ({
	'smb-amer': 0,
	'smb-intl': 0,
	'mid-amer': 0,
	'mid-intl': 0,
	'ent-amer': 0,
	'ent-intl': 0
});
const hit = (employees: number, country: string): Enrichment => ({
	hit: true,
	company: 'Alderworks',
	employees,
	industry: 'software',
	country,
	region: regionOf(country)
});

describe('segmentOf and regionOf', () => {
	it('splits segments at 100 and 1,000 employees', () => {
		expect(segmentOf(99)).toBe('smb');
		expect(segmentOf(100)).toBe('mid');
		expect(segmentOf(999)).toBe('mid');
		expect(segmentOf(1000)).toBe('ent');
	});

	it('knows nine countries, ignoring case and surrounding spaces', () => {
		expect(regionOf('US')).toBe('amer');
		expect(regionOf(' gb ')).toBe('emea');
		expect(regionOf('SG')).toBe('apac');
		expect(regionOf('ZZ')).toBeNull();
		expect(regionOf(undefined)).toBeNull();
		expect(regionOf('constructor')).toBeNull();
	});
});

describe('TEAMS', () => {
	it('lists the six teams in roster order with fifteen different owners', () => {
		expect(TEAMS.map((team) => team.id)).toEqual([
			'smb-amer',
			'smb-intl',
			'mid-amer',
			'mid-intl',
			'ent-amer',
			'ent-intl'
		]);
		for (const team of TEAMS) {
			expect(team.id).toBe(`${team.segment}-${team.territory}`);
			expect([2, 3]).toContain(team.owners.length);
		}
		const owners = TEAMS.flatMap((team) => team.owners);
		expect(owners).toHaveLength(15);
		expect(new Set(owners).size).toBe(15);
	});
});

describe('route', () => {
	it('gives a team its leads in turn and moves no other counter', () => {
		const assigned = counters();
		expect(route('US', hit(150, 'US'), assigned)).toEqual({
			team: 'mid-amer',
			segment: 'mid',
			territory: 'amer',
			countryFrom: 'lead',
			rule: 'Mid-market Americas: 100 to 999 employees (150); country US, from the lead',
			owner: 'Liv C.',
			assignedBefore: 0
		});
		const next = [1, 2, 3].map(() => route('US', hit(150, 'US'), assigned));
		expect(next.map((routing) => routing.owner)).toEqual(['Pax H.', 'Suri V.', 'Liv C.']);
		expect(next.map((routing) => 'assignedBefore' in routing && routing.assignedBefore)).toEqual([1, 2, 3]);
		expect(assigned).toEqual({ ...counters(), 'mid-amer': 4 });
	});

	it("takes the country from the company table when the lead has none, and the lead's own first", () => {
		const assigned = counters();
		expect(route(undefined, hit(60, 'DE'), assigned)).toMatchObject({
			team: 'smb-intl',
			countryFrom: 'company table',
			rule: 'SMB EMEA and APAC: under 100 employees (60); country DE, from the company table'
		});
		expect(route('Atlantis', hit(60, 'DE'), assigned)).toMatchObject({
			team: 'smb-intl',
			countryFrom: 'company table'
		});
		expect(route(' jp ', hit(5000, 'US'), assigned)).toMatchObject({
			team: 'ent-intl',
			territory: 'intl',
			countryFrom: 'lead',
			rule: 'Enterprise EMEA and APAC: 1,000 or more employees (5000); country JP, from the lead'
		});
	});

	it('leaves a lead unassigned, with the reason, when size or country is unknown', () => {
		const assigned = counters();
		expect(route('US', { hit: false }, assigned)).toEqual({
			team: 'unassigned',
			segment: null,
			territory: 'amer',
			owner: null,
			reason: 'company size is unknown: no company record'
		});
		const both = route(undefined, { hit: false }, assigned);
		expect(both.owner).toBeNull();
		expect('reason' in both && both.reason).toBe(
			'company size is unknown: no company record; country is unknown'
		);
		// A record whose country is not one of the nine: the size is known, the country is not.
		expect(route(undefined, hit(150, 'ZZ'), assigned)).toEqual({
			team: 'unassigned',
			segment: 'mid',
			territory: null,
			owner: null,
			reason: 'country is unknown'
		});
		expect(assigned).toEqual(counters());
	});
});
