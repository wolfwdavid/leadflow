import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../core/pipeline.ts';
import { TEAMS } from '../core/route.ts';
import { SOURCE_LABEL } from '../core/types.ts';
import { payloads } from '../data/batch.ts';
import { companyTable } from '../data/company-table.ts';
import { duplicateOf, labels } from '../data/labels.ts';
import { buildReport, CAUSE_TEXT, CAUSES, type Results } from './report.ts';

const file = fileURLToPath(new URL('../data/results.json', import.meta.url));
const readme = fileURLToPath(new URL('../../../README.md', import.meta.url));

const result = run(payloads, companyTable);
const fresh = buildReport(result, labels, duplicateOf);
const committed = () => JSON.parse(readFileSync(file, 'utf8')) as Results;

// These tests hold no target: whatever the run measures is what the file says.
describe('committed results file', () => {
	it('equals a fresh run of the pipeline on the batch', () => {
		// Regenerate with UPDATE_RESULTS=1 pnpm test. The file is never edited by hand.
		if (process.env.UPDATE_RESULTS) {
			writeFileSync(file, JSON.stringify(fresh, null, '\t') + '\n');
		}
		expect(fresh).toEqual(committed());
	});

	it('adds up', () => {
		const { quality, scoring, routing, attribution } = committed();
		expect(quality.valid.of).toBe(240);
		expect(quality.rejected.of).toBe(240);
		expect(quality.valid.count + quality.rejected.count).toBe(240);
		expect(quality.rejectedByReason.reduce((all, entry) => all + entry.count, 0)).toBe(quality.rejected.count);
		const leads = routing.accuracy.of;
		expect(leads).toBe(result.leads.length);
		expect(quality.enrichmentHits.of).toBe(leads);
		expect(scoring.mqls.of).toBe(leads);
		expect(routing.unassigned.of).toBe(leads);
		expect(quality.staleHits.of).toBe(quality.enrichmentHits.count);
		expect(routing.misroutes).toHaveLength(leads - routing.accuracy.count);
		expect(routing.causes.map((entry) => entry.cause)).toEqual([...CAUSES]);
		expect(routing.causes.reduce((all, entry) => all + entry.count, 0)).toBe(routing.misroutes.length);
		expect(attribution.reduce((all, entry) => all + entry.leads, 0)).toBe(leads);
	});

	it('names only leads of the run and teams of the roster in its misroutes', () => {
		const ids = new Set(result.leads.map((lead) => lead.id));
		const teams: string[] = TEAMS.map((team) => team.id);
		for (const entry of committed().routing.misroutes) {
			expect(ids.has(entry.lead), entry.lead).toBe(true);
			expect(teams, entry.lead).toContain(entry.expected);
			expect([...teams, 'unassigned'], entry.lead).toContain(entry.actual);
			expect(entry.actual, entry.lead).not.toBe(entry.expected);
		}
	});

	it('holds no address', () => {
		expect(readFileSync(file, 'utf8')).not.toContain('@');
	});

	it('gives the README its numbers', () => {
		const { quality, routing } = committed();
		const text = readFileSync(readme, 'utf8').replace(/\r\n/g, '\n');
		expect(text).toContain(`Valid payloads: ${quality.valid.count} of ${quality.valid.of}`);
		expect(text).toContain(
			`Duplicates merged: ${quality.duplicatesMerged.count} of ${quality.duplicatesMerged.of} duplicate payloads`
		);
		expect(text).toContain(
			`Enrichment hit rate: ${quality.enrichmentHits.count} of ${quality.enrichmentHits.of} leads`
		);
		expect(text).toContain(
			`Routing accuracy: ${routing.accuracy.count} of ${routing.accuracy.of} leads reached the expected team`
		);
		expect(text).toContain(
			`${routing.misroutes.length} of ${routing.accuracy.of} leads did not reach the expected team`
		);
	});
});

// The README is checked against the results file: no expected number below is typed in, each is
// read from the file, so the README cannot drift from the committed run.
describe('README', () => {
	const text = () => readFileSync(readme, 'utf8').replace(/\r\n/g, '\n');
	const flat = () => text().replace(/\s+/g, ' ');
	// From a heading line to the next line that matches `until`.
	const from = (whole: string, heading: string, until: RegExp): string => {
		const lines = whole.split('\n');
		const start = lines.indexOf(heading);
		expect(start, `heading "${heading}"`).toBeGreaterThanOrEqual(0);
		const rest = lines.slice(start + 1);
		const end = rest.findIndex((line) => until.test(line));
		return rest.slice(0, end === -1 ? undefined : end).join('\n');
	};
	const teamLabel = (id: string) => TEAMS.find((team) => team.id === id)?.label ?? 'Unassigned';
	const backticked = (block: string) => [...block.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

	it('has its sections in order', () => {
		expect(text().split('\n').filter((line) => line.startsWith('## '))).toEqual([
			'## What it is',
			'## Run it',
			'## Results',
			'## Misroutes',
			'## Where real tools would sit',
			'## What the numbers do not show',
			'## Accessibility',
			'## How it is built',
			'## License'
		]);
	});

	it('reports every measured number in Results', () => {
		const { quality, scoring, routing, attribution } = committed();
		const results = from(text(), '## Results', /^## /);
		const leads = routing.accuracy.of;
		for (const sentence of [
			`Valid payloads: ${quality.valid.count} of ${quality.valid.of}`,
			`Rejected payloads: ${quality.rejected.count} of ${quality.rejected.of}`,
			`Duplicates merged: ${quality.duplicatesMerged.count} of ${quality.duplicatesMerged.of} duplicate payloads`,
			`Enrichment hit rate: ${quality.enrichmentHits.count} of ${quality.enrichmentHits.of} leads`,
			`Out-of-date enrichment values: ${quality.staleHits.count} of ${quality.staleHits.of} hits`,
			`Marketing-qualified leads: ${scoring.mqls.count} of ${scoring.mqls.of} leads`,
			`Routing accuracy: ${routing.accuracy.count} of ${routing.accuracy.of} leads reached the expected team`,
			`Unassigned: ${routing.unassigned.count} of ${routing.unassigned.of} leads`
		]) {
			expect(results).toContain(sentence);
		}
		expect(results).toContain(`a threshold of ${scoring.threshold} points`);
		for (const entry of quality.rejectedByReason) {
			expect(results).toContain(`- ${entry.reason}: ${entry.count} of ${quality.rejected.count}`);
		}
		for (const entry of routing.byTeam) {
			expect(results).toContain(
				`| ${teamLabel(entry.team)} | ${entry.correct} of ${entry.expected} | ${entry.received} of ${leads} |`
			);
		}
		for (const entry of attribution) {
			expect(results).toContain(
				`| ${SOURCE_LABEL[entry.source]} | ${entry.leads} of ${leads} | ${entry.mqls} of ${entry.leads} | ${entry.routed} of ${entry.leads} | ${entry.scoreSum} / ${entry.leads} |`
			);
		}
		for (const entry of routing.roundRobin) {
			expect(results).toContain(
				`${teamLabel(entry.team)} ${entry.owners.map((owner) => owner.leads).join(' / ')}`
			);
		}
		// The team with the lowest share of its expected leads is named as the one that did worst.
		const worst = routing.byTeam.reduce((low, entry) =>
			entry.correct * low.expected < low.correct * entry.expected ? entry : low
		);
		expect(results).toContain(
			`${teamLabel(worst.team)} did worst: ${worst.correct} of ${worst.expected}`
		);
	});

	it('lists every misroute under its cause, with where it was expected and where it went', () => {
		const { routing } = committed();
		const section = from(text(), '## Misroutes', /^## /);
		const total = routing.misroutes.length;
		expect(section).toContain(`${total} of ${routing.accuracy.of} leads did not reach the expected team`);
		const absent: string[] = [];
		for (const { cause, count } of routing.causes) {
			const heading = `### ${CAUSE_TEXT[cause]} (${count})`;
			if (count === 0) {
				expect(section).not.toContain(`### ${CAUSE_TEXT[cause]}`);
				absent.push(CAUSE_TEXT[cause]);
				continue;
			}
			const block = from(section, heading, /^#/);
			const entries = routing.misroutes.filter((entry) => entry.cause === cause);
			expect(entries).toHaveLength(count);
			expect(backticked(block), heading).toEqual(entries.map((entry) => entry.lead));
			for (const entry of entries) {
				expect(block.split('\n'), entry.lead).toContain(
					`- \`${entry.lead}\`: expected ${teamLabel(entry.expected)}, went to ${teamLabel(entry.actual)}`
				);
			}
			expect(section).toContain(`${count} of ${total} misroutes`);
		}
		// The causes that did not occur are named together in one sentence.
		if (absent.length > 0) {
			expect(section.split('\n').some((line) => absent.every((cause) => line.includes(cause)))).toBe(true);
		}
		// Each misrouted lead is listed once, and no lead that reached its team is listed at all.
		const ids = new Set(result.leads.map((lead) => lead.id));
		const listed = backticked(section).filter((token) => ids.has(token));
		expect([...listed].sort()).toEqual(routing.misroutes.map((entry) => entry.lead).sort());
	});

	it('uses no count over a total that the results file does not hold', () => {
		const { quality, scoring, routing, attribution } = committed();
		const leads = routing.accuracy.of;
		const pair = (count: number, of: number) => `${count} of ${of}`;
		const allowed = new Set([
			...[quality.valid, quality.rejected, quality.duplicatesMerged, quality.wronglyMerged].map((entry) => pair(entry.count, entry.of)),
			...[quality.enrichmentHits, quality.staleHits, scoring.mqls, routing.accuracy, routing.unassigned].map((entry) => pair(entry.count, entry.of)),
			...quality.rejectedByReason.map((entry) => pair(entry.count, quality.rejected.count)),
			...routing.byTeam.flatMap((entry) => [pair(entry.correct, entry.expected), pair(entry.received, leads)]),
			...routing.causes.map((entry) => pair(entry.count, routing.misroutes.length)),
			pair(routing.misroutes.length, leads),
			...attribution.flatMap((entry) => [
				pair(entry.leads, leads),
				pair(entry.mqls, entry.leads),
				pair(entry.routed, entry.leads)
			])
		]);
		const used = [...text().matchAll(/\b\d+ of \d+\b/g)].map((match) => match[0]);
		expect(used.length).toBeGreaterThan(20);
		expect(used.filter((found) => !allowed.has(found))).toEqual([]);
	});

	it('maps each step to where real tools sit and claims no integration', () => {
		const section = from(text(), '## Where real tools would sit', /^## /);
		for (const step of ['Intake', 'De-duplication', 'Enrichment', 'Scoring', 'Routing', 'Reporting']) {
			expect(section.split('\n').filter((line) => line.startsWith(`| ${step} |`)), step).toHaveLength(1);
		}
		const said = section.replace(/\s+/g, ' ');
		expect(said).toContain('no real integration');
		expect(said).toContain('connects to none of them');
		// A product is only ever named as an example of a kind of tool.
		const products = ['Salesforce', 'HubSpot', 'Marketo', 'Clearbit', 'Apollo', 'ZoomInfo', 'LeanData', 'Chili Piper'];
		for (const line of text().split('\n')) {
			if (products.some((product) => line.includes(product))) {
				expect(line).not.toMatch(/integrated with|connected to|integrates with|built on|uses? /i);
				expect(line).toContain('for example');
			}
		}
	});

	it('says what it is, how to run it and what was not checked', () => {
		const whole = flat();
		for (const statement of [
			'https://wolfwdavid.github.io/leadflow/',
			'invented',
			'has not been used in production',
			'no real integration',
			'fixed before the first measurement',
			'No automated accessibility scanner and no screen reader was used',
			'Chromium',
			'pnpm lint',
			'pnpm check',
			'pnpm test',
			'pnpm test:e2e'
		]) {
			expect(whole).toContain(statement);
		}
	});

	it('names no assistant or planning tool', () => {
		expect(text()).not.toMatch(/claude|chatgpt|gemini|copilot|gsd/i);
	});
});
