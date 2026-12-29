import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING, RULES, score } from './score.ts';
import type { Enrichment, Intake, ScoringConfig, Source } from './types.ts';

const hit = (employees: number, industry: string): Enrichment => ({
	hit: true,
	company: 'Alderworks',
	employees,
	industry,
	country: 'US',
	region: 'amer'
});
const miss: Enrichment = { hit: false };
let position = 0;
const payload = (payloadId: string, source: Source, data: Record<string, unknown>): Intake => ({
	payloadId,
	index: position++,
	source,
	email: 'ada.quill1@alderworks.example',
	fields: {},
	data: { source, ...data }
});

describe('RULES and DEFAULT_SCORING', () => {
	it('lists the ten rules in order, with the published points and threshold', () => {
		expect(RULES.map((rule) => [rule.id, rule.kind, rule.label, DEFAULT_SCORING.points[rule.id]])).toEqual([
			['fit-size-enterprise', 'fit', '1,000 or more employees', 30],
			['fit-size-mid', 'fit', '100 to 999 employees', 20],
			['fit-size-smb', 'fit', 'Under 100 employees', 10],
			['fit-industry-target', 'fit', 'Industry is software, finance or logistics', 20],
			['intent-form-demo', 'intent', 'Form asked for a demo', 30],
			['intent-form-pricing', 'intent', 'Form asked about pricing', 20],
			['intent-signup-team', 'intent', 'Signed up on the team plan', 25],
			['intent-signup-trial', 'intent', 'Signed up for a trial', 15],
			['intent-event-booth', 'intent', 'Badge scanned at the booth', 10],
			['intent-chat-sales', 'intent', 'Chat about sales', 25]
		]);
		expect(DEFAULT_SCORING.threshold).toBe(50);
		expect(Object.keys(DEFAULT_SCORING.points)).toHaveLength(10);
	});

	it('cannot be changed', () => {
		expect(Object.isFrozen(DEFAULT_SCORING)).toBe(true);
		expect(Object.isFrozen(DEFAULT_SCORING.points)).toBe(true);
	});
});

describe('score', () => {
	it('adds fit and intent rule by rule, with what each fired on', () => {
		const result = score(hit(1200, 'software'), [payload('p012', 'form', { interest: 'demo' })], DEFAULT_SCORING);
		expect(result).toEqual({
			fit: 50,
			intent: 30,
			total: 80,
			threshold: 50,
			mql: true,
			fired: [
				{ id: 'fit-size-enterprise', kind: 'fit', label: '1,000 or more employees', value: '1200 employees', points: 30 },
				{ id: 'fit-industry-target', kind: 'fit', label: 'Industry is software, finance or logistics', value: 'software', points: 20 },
				{ id: 'intent-form-demo', kind: 'intent', label: 'Form asked for a demo', value: 'p012: interest demo', points: 30 }
			]
		});
	});

	it('fires one size rule per band and the industry rule for the three target industries only', () => {
		const ids = (employees: number, industry: string) =>
			score(hit(employees, industry), [], DEFAULT_SCORING).fired.map((rule) => rule.id);
		expect(ids(99, 'retail')).toEqual(['fit-size-smb']);
		expect(ids(100, 'retail')).toEqual(['fit-size-mid']);
		expect(ids(999, 'healthcare')).toEqual(['fit-size-mid']);
		expect(ids(1000, 'education')).toEqual(['fit-size-enterprise']);
		expect(ids(8, 'finance')).toEqual(['fit-size-smb', 'fit-industry-target']);
		expect(ids(8, 'logistics')).toEqual(['fit-size-smb', 'fit-industry-target']);
	});

	it('fires nothing on a miss with no signal', () => {
		expect(score(miss, [payload('p001', 'signup', { plan: 'free' })], DEFAULT_SCORING)).toEqual({
			fit: 0,
			intent: 0,
			total: 0,
			threshold: 50,
			mql: false,
			fired: []
		});
	});

	it('reads each source by its own signal', () => {
		const one = (source: Source, data: Record<string, unknown>) =>
			score(miss, [payload('p009', source, data)], DEFAULT_SCORING).fired.map((rule) => [rule.id, rule.value, rule.points]);
		expect(one('form', { interest: 'pricing' })).toEqual([['intent-form-pricing', 'p009: interest pricing', 20]]);
		expect(one('form', { interest: 'newsletter' })).toEqual([]);
		expect(one('signup', { plan: 'team' })).toEqual([['intent-signup-team', 'p009: plan team', 25]]);
		expect(one('signup', { plan: 'trial' })).toEqual([['intent-signup-trial', 'p009: plan trial', 15]]);
		expect(one('event', { booth_scan: true })).toEqual([['intent-event-booth', 'p009: booth_scan true', 10]]);
		expect(one('event', { booth_scan: false })).toEqual([]);
		expect(one('chat', { topic: 'sales' })).toEqual([['intent-chat-sales', 'p009: topic sales', 25]]);
		expect(one('chat', { topic: 'support' })).toEqual([]);
		// A signal under another source's field name does not count.
		expect(one('chat', { interest: 'demo', topic: 'other' })).toEqual([]);
	});

	it('adds signals from different payloads and fires each rule once, on the earliest payload', () => {
		const both = score(miss, [payload('p001', 'form', { interest: 'pricing' }), payload('p002', 'chat', { topic: 'sales' })], DEFAULT_SCORING);
		expect(both.intent).toBe(45);
		expect(both.mql).toBe(false);
		const twice = score(miss, [payload('p003', 'form', { interest: 'demo' }), payload('p007', 'form', { interest: 'demo' })], DEFAULT_SCORING);
		expect(twice.fired).toEqual([
			{ id: 'intent-form-demo', kind: 'intent', label: 'Form asked for a demo', value: 'p003: interest demo', points: 30 }
		]);
		expect(twice.intent).toBe(30);
	});

	it('makes a lead marketing-qualified at exactly the threshold', () => {
		// Mid-market (20) and a demo request (30) is 50; mid-market (20), a trial (15) and a booth scan (10) is 45.
		expect(score(hit(150, 'retail'), [payload('p001', 'form', { interest: 'demo' })], DEFAULT_SCORING)).toMatchObject({ total: 50, mql: true });
		const config: ScoringConfig = { threshold: 50, points: { ...DEFAULT_SCORING.points, 'intent-form-demo': 29 } };
		expect(score(hit(150, 'retail'), [payload('p001', 'form', { interest: 'demo' })], config)).toMatchObject({ total: 49, mql: false });
	});

	it('uses the points and threshold it is given and leaves the defaults alone', () => {
		const config: ScoringConfig = { threshold: 10, points: { ...DEFAULT_SCORING.points, 'fit-size-smb': 12 } };
		expect(score(hit(8, 'retail'), [], config)).toMatchObject({ fit: 12, total: 12, threshold: 10, mql: true });
		expect(score(hit(8, 'retail'), [], DEFAULT_SCORING)).toMatchObject({ fit: 10, total: 10, threshold: 50, mql: false });
		expect(DEFAULT_SCORING.points['fit-size-smb']).toBe(10);
	});
});
