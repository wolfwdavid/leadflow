import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../core/pipeline.ts';
import { TEAMS } from '../core/route.ts';
import { payloads } from '../data/batch.ts';
import { companyTable } from '../data/company-table.ts';
import { duplicateOf, labels } from '../data/labels.ts';
import { buildReport, CAUSES, type Results } from './report.ts';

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
		expect(text).toContain(`${routing.misroutes.length} leads did not reach the expected team`);
	});
});
