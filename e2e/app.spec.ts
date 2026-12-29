import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { contrast, hexToRgb, type Rgb } from '../src/lib/ui/contrast.ts';

let failedResponses: string[];
let consoleErrors: string[];
let offOriginRequests: string[];

test.beforeEach(({ page, baseURL }) => {
	const origin = new URL(baseURL ?? '').origin + '/';
	failedResponses = [];
	consoleErrors = [];
	offOriginRequests = [];
	page.on('response', (response) => {
		if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
	});
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('request', (request) => {
		if (!request.url().startsWith(origin)) offOriginRequests.push(request.url());
	});
});

test.afterEach(() => {
	expect(failedResponses).toEqual([]);
	expect(consoleErrors).toEqual([]);
	expect(offOriginRequests).toEqual([]);
});

test('loads under the base path', async ({ page }) => {
	await page.goto('./');
	await expect(page.getByRole('heading', { level: 1, name: 'leadflow', exact: true })).toBeVisible();
});

test('carries the content security policy', async ({ page }) => {
	await page.goto('./');
	const policy = await page
		.locator('meta[http-equiv="content-security-policy"]')
		.getAttribute('content');
	expect(policy).toContain("connect-src 'self'");
	expect(policy).not.toContain('http');
});

const FINISHED = 'Replay finished: 240 payloads, 186 leads, 30 merged, 24 rejected.';
const PRECEDENCE = 'form, then product sign-up, then event list, then chat';

async function replay(page: Page) {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText(FINISHED);
}

const payloadTable = (page: Page) =>
	page.getByRole('table', { name: 'Every payload in the batch, in order' });

// Every row of the payload table as an object keyed by its column heading.
async function tableRows(page: Page): Promise<Record<string, string>[]> {
	const table = payloadTable(page);
	return table.evaluate((element) => {
		const clean = (cell: Element) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
		const headings = [...element.querySelectorAll('thead th')].map(clean);
		return [...element.querySelectorAll('tbody tr')].map((row) =>
			Object.fromEntries([...row.querySelectorAll('td')].map((cell, i) => [headings[i], clean(cell)]))
		);
	});
}

test('replays the batch', async ({ page }) => {
	await replay(page);
	const rows = await tableRows(page);
	expect(rows).toHaveLength(240);
	const count = (column: string, text: string) =>
		rows.filter((row) => row[column] === text).length;
	expect(count('Outcome', 'Lead')).toBe(186);
	expect(count('Outcome', 'Merged')).toBe(30);
	expect(count('Outcome', 'Rejected')).toBe(24);
	for (const label of ['Form', 'Product sign-up', 'Event list', 'Chat']) {
		expect(count('Source', label), label).toBe(60);
	}
	for (const row of rows.filter((row) => row.Outcome === 'Rejected')) {
		expect(row.Detail, row.Payload).not.toBe('');
	}
	await expect(page.locator('main')).toContainText('invented');
});

test('merges duplicates and links companies', async ({ page }) => {
	await replay(page);
	const rows = await tableRows(page);
	expect(rows).toHaveLength(240);
	const leads = rows.filter((row) => row.Outcome === 'Lead');
	const merged = rows.filter((row) => row.Outcome === 'Merged');
	expect(leads).toHaveLength(186);
	expect(merged).toHaveLength(30);
	expect(rows.filter((row) => row.Outcome === 'Rejected')).toHaveLength(24);

	const leadIds = new Set(leads.map((row) => row.Payload));
	for (const row of merged) {
		expect(row.Detail, row.Payload).toMatch(/^Merged into p\d{3}$/);
		// It names a lead that has its own row, and that is not itself.
		expect(leadIds.has(row.Detail.slice(-4)), row.Payload).toBe(true);
		expect(row.Company, row.Payload).toBe('');
	}
	for (const row of leads) {
		expect(row.Company, row.Payload).toMatch(
			/^[a-z]+\.example( \((1 other lead|\d+ other leads) at this company\))?$/
		);
		expect(row.Detail, row.Payload).toMatch(/^[a-z0-9.]+@[a-z]+\.example$/);
	}
	expect(leads.some((row) => /\.example \(\d+ other leads? at this company\)$/.test(row.Company))).toBe(
		true
	);
	// The count beside a domain is the number of other lead rows with that domain.
	for (const row of leads) {
		const [domain] = row.Company.split(' ');
		const others = leads.filter((other) => other.Company.split(' ')[0] === domain).length - 1;
		const said = Number(/\((\d+) other/.exec(row.Company)?.[1] ?? 0);
		expect(said, row.Payload).toBe(others);
	}
	await expect(page.locator('main')).toContainText(PRECEDENCE);
});

// Records the text of the status region once per painted frame, so a text that was set and
// replaced before the browser painted is not counted: nobody saw or heard it.
async function recordStatus(page: Page) {
	await page.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { seen: string[] }).seen = seen;
		const region = document.querySelector('main [role="status"]')!;
		const sample = () => {
			const text = region.textContent ?? '';
			if (text !== seen.at(-1)) seen.push(text);
			requestAnimationFrame(sample);
		};
		requestAnimationFrame(sample);
	});
	return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
}

test('announces the replay through one status region', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const status = page.getByRole('status');
	const oneRegion = async () => {
		await expect(status).toHaveCount(1);
		// SvelteKit adds its own route announcer, which speaks only on navigation between pages.
		// It is the one other live region allowed, and it must stay silent during a replay.
		await expect(
			page.locator('[aria-live]:not(#svelte-announcer), [role="alert"], [role="log"]')
		).toHaveCount(0);
		await expect(page.locator('#svelte-announcer')).toHaveText('');
	};
	await oneRegion();
	await expect(status).toHaveText('Press Replay batch to run the 240 payloads.');

	const seen = await recordStatus(page);
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(status).toContainText('Replaying');
	await oneRegion();
	await expect(status).toHaveText(FINISHED);
	await oneRegion();

	const texts = await seen();
	const progress = texts.findIndex((text) => /^Replaying: \d+ of 240 payloads\.$/.test(text));
	expect(progress, texts.join(' | ')).toBeGreaterThanOrEqual(0);
	expect(texts.indexOf(FINISHED), texts.join(' | ')).toBeGreaterThan(progress);
	expect(texts.at(-1)).toBe(FINISHED);
});

test('keeps focus on the button and repeats the same table', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const button = page.getByRole('button', { name: 'Replay batch', exact: true });
	const status = page.getByRole('status');
	const table = page.getByRole('table');

	// The skip link comes first, then the two page links, then the button.
	for (let presses = 0; presses < 4; presses++) await page.keyboard.press('Tab');
	await expect(button).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(status).toHaveText(FINISHED);
	await expect(button).toBeFocused();
	await expect(button).toBeEnabled();
	const first = await table.innerText();
	expect(first).toContain('p240');

	await page.keyboard.press('Enter');
	await expect(status).toContainText('Replaying');
	await expect(button).toBeFocused();
	await expect(button).toBeEnabled();
	await expect(status).toHaveText(FINISHED);
	await expect(button).toBeFocused();
	expect(await table.innerText()).toBe(first);
});

test('replays without pacing when reduced motion is asked for', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText(FINISHED);
	await expect(page.locator('tbody').getByRole('row')).toHaveCount(240);
});

// Opens the lead of the payload table's row at this position, and returns its dialog.
async function openRow(page: Page, index: number, leadId: string) {
	const row = payloadTable(page).locator('tbody tr').nth(index);
	await row.getByRole('button', { name: `Open ${leadId}`, exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	return dialog;
}

// Replays, then opens the lead that the first merged row was merged into.
async function openFirstMerged(page: Page) {
	await replay(page);
	const rows = await tableRows(page);
	const index = rows.findIndex((row) => row.Outcome === 'Merged');
	const leadId = rows[index].Detail.slice(-4);
	const dialog = await openRow(page, index, leadId);
	return { dialog, rows, index, leadId, mergedId: rows[index].Payload };
}

// The payload ids on the dialog's "Payloads:" line, in the order shown.
async function payloadIds(dialog: Locator): Promise<string[]> {
	const line = await dialog.locator('p', { hasText: /^Payloads:/ }).innerText();
	return line.match(/p\d{3}/g) ?? [];
}

test('opens a lead and shows where each field came from', async ({ page }) => {
	const { dialog, rows, leadId, mergedId } = await openFirstMerged(page);
	await expect(dialog).toHaveAccessibleName(`Lead ${leadId}`);
	await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`Lead ${leadId}`);
	const email = rows.find((row) => row.Payload === leadId)?.Detail ?? '';
	expect(email).toMatch(/@[a-z]+\.example$/);
	await expect(dialog).toContainText(email);

	const fields = dialog.getByRole('table', { name: 'Fields and where they came from' });
	await expect(fields.getByRole('columnheader')).toHaveText(['Field', 'Value', 'From payload']);
	const cells = await fields
		.locator('tbody tr')
		.evaluateAll((all) =>
			all.map((row) => [...row.children].map((cell) => (cell.textContent ?? '').trim()))
		);
	expect(cells.length).toBeGreaterThan(0);
	const labels = ['Name', 'Company', 'Website', 'Job title', 'Country'];
	expect(cells.map((row) => row[0])).toEqual(
		labels.filter((label) => cells.some((row) => row[0] === label))
	);
	const ids = await payloadIds(dialog);
	expect(ids[0]).toBe(leadId);
	expect(ids).toContain(mergedId);
	for (const [label, value, from] of cells) {
		expect(value, label).not.toBe('');
		expect(ids, label).toContain(from);
	}
	expect(new Set([...ids, ...cells.map((row) => row[2])]).size).toBeGreaterThanOrEqual(2);
	await expect(dialog).toContainText(
		`Each field is taken by source in this order: ${PRECEDENCE}; between two payloads from the same source the earlier one wins.`
	);
});

test('shows every step in order with input and output', async ({ page }) => {
	const { dialog, leadId } = await openFirstMerged(page);
	const ids = await payloadIds(dialog);
	expect(ids.length).toBeGreaterThanOrEqual(2);
	const items = dialog.getByRole('list', { name: 'Timeline' }).locator('> li');
	const steps = await items.evaluateAll((all) =>
		all.map((item) => ({
			heading: item.querySelector('h4')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
			terms: [...item.querySelectorAll('dt')].map((term) => term.textContent?.trim() ?? ''),
			values: [...item.querySelectorAll('dd pre')].map((value) => value.textContent ?? '')
		}))
	);
	expect(steps.map((step) => step.heading)).toEqual([
		...ids.flatMap((id) => [`Intake ${id}`, `Match by email ${id}`]),
		'Merge fields',
		'Company',
		'Enrichment',
		'Score',
		'Routing'
	]);
	for (const step of steps) {
		expect(step.terms, step.heading).toEqual(['Input', 'Output']);
		expect(step.values, step.heading).toHaveLength(2);
		for (const value of step.values) {
			expect(value.trim(), step.heading).not.toBe('');
			expect(() => JSON.parse(value) as unknown, step.heading).not.toThrow();
		}
	}
	expect(JSON.parse(steps[0].values[0])).toMatchObject({ id: leadId });
	expect(steps[1].values[1]).toContain('new lead');
	expect(steps[3].values[1]).toContain(`merged into ${leadId}`);
});

test('shows leads at the same company without merging them', async ({ page }) => {
	await replay(page);
	const rows = await tableRows(page);
	const index = rows.findIndex((row) => row.Company.includes('at this company'));
	const { Payload: leadId, Company: company } = rows[index];
	const [domain] = company.split(' ');
	const dialog = await openRow(page, index, leadId);
	await expect(dialog.getByRole('heading', { level: 3, name: 'Same company' })).toBeVisible();
	await expect(dialog).toContainText(domain);
	// Each other lead is a button named for it.
	const items = await dialog.getByRole('list', { name: 'Same company' }).locator('> li').allInnerTexts();
	for (const item of items) expect(item.trim()).toMatch(/^Open \S+$/);
	const others = items.map((item) => item.trim().slice('Open '.length));
	expect(others).toHaveLength(Number(/\((\d+) other/.exec(company)?.[1]));
	expect(others).not.toContain(leadId);
	for (const id of others) {
		const row = rows.find((candidate) => candidate.Payload === id);
		expect(row?.Outcome, id).toBe('Lead');
		expect(row?.Company.split(' ')[0], id).toBe(domain);
	}
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();

	// A lead that is alone at its company says so.
	const alone = rows.findIndex((row) => /^[a-z]+\.example$/.test(row.Company));
	expect(alone).toBeGreaterThanOrEqual(0);
	const single = await openRow(page, alone, rows[alone].Payload);
	await expect(single).toContainText('No other lead in this batch has this company domain.');
	await expect(single.getByRole('list', { name: 'Same company' })).toHaveCount(0);
});

test('works with the keyboard alone and keeps focus', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const status = page.getByRole('status');
	const replayButton = page.getByRole('button', { name: 'Replay batch', exact: true });
	const dialog = page.getByRole('dialog');
	const close = dialog.getByRole('button', { name: 'Close', exact: true });
	// The focused element, wherever it is, shows a focus indicator at least 2 pixels wide.
	const focusIsVisible = async (stop: string) => {
		const outline = await page.evaluate(() => {
			const style = getComputedStyle(document.activeElement ?? document.body);
			return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
		});
		expect(outline.style, stop).not.toBe('none');
		expect(outline.width, stop).toBeGreaterThanOrEqual(2);
	};

	await page.keyboard.press('Tab');
	await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
	await focusIsVisible('skip link');
	for (const name of ['Console', 'Reports']) {
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name, exact: true })).toBeFocused();
		await focusIsVisible(`${name} link`);
	}
	await page.keyboard.press('Tab');
	await expect(replayButton).toBeFocused();
	await focusIsVisible('replay button');

	await page.keyboard.press('Enter');
	await expect(status).toContainText('Replaying');
	await expect(replayButton).toBeFocused();
	await expect(status).toHaveText(FINISHED);
	await expect(replayButton).toBeFocused();
	await focusIsVisible('replay button after the replay');

	// The paste section and the scoring rules sit between the replay button and the table.
	const between = [
		page.locator('summary', { hasText: 'Payload fields by source' }),
		page.getByRole('textbox', { name: 'Payload as JSON' }),
		page.getByRole('button', { name: 'Run payload', exact: true }),
		page.getByRole('button', { name: 'Clear pasted payloads', exact: true }),
		page.locator('summary', { hasText: 'Scoring rules' }),
		// The table scrolls inside its own region on a narrow screen, so the region takes focus.
		page.getByRole('region', { name: 'Every payload in the batch, in order' })
	];
	for (const [position, stop] of between.entries()) {
		await page.keyboard.press('Tab');
		await expect(stop).toBeFocused();
		await focusIsVisible(`stop ${position + 1} between the button and the table`);
	}
	await page.keyboard.press('Tab');
	const open = payloadTable(page).locator('tbody tr').first().getByRole('button');
	await expect(open).toHaveText('Open p001');
	await expect(open).toBeFocused();
	await focusIsVisible('open button');

	await page.keyboard.press('Enter');
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveAccessibleName('Lead p001');
	await expect(dialog.locator(':focus')).toHaveCount(1);
	await focusIsVisible('inside the dialog');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(open).toBeFocused();
	await focusIsVisible('open button after Escape');

	await page.keyboard.press('Enter');
	await expect(dialog).toBeVisible();
	// Shift+Tab from the dialog's one control may go to the browser's own controls, as with any
	// modal dialog, but never to the page behind it.
	await page.keyboard.press('Shift+Tab');
	const behind = await page.evaluate(() => {
		const active = document.activeElement;
		return active !== null && active !== document.body && !active.closest('dialog');
	});
	expect(behind).toBe(false);
	for (let presses = 0; presses < 5; presses++) {
		if (await close.evaluate((element) => element === document.activeElement)) break;
		await page.keyboard.press('Tab');
	}
	await expect(close).toBeFocused();
	await focusIsVisible('close button');
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	await expect(open).toBeFocused();
	await focusIsVisible('open button after Close');

	for (const stop of [...between].reverse()) {
		await page.keyboard.press('Shift+Tab');
		await expect(stop).toBeFocused();
	}
	await page.keyboard.press('Shift+Tab');
	await expect(replayButton).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(status).toContainText('Replaying');
	await expect(replayButton).toBeFocused();
	await expect(status).toHaveText(FINISHED);
	await expect(replayButton).toBeFocused();
	await focusIsVisible('replay button after the second replay');
});

test('gives the same timelines on every replay', async ({ page }) => {
	const { dialog, index, leadId } = await openFirstMerged(page);
	const first = await dialog.innerText();
	expect(first).toContain('Timeline');
	expect(first).toContain(`merged into ${leadId}`);
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();

	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Replaying');
	await expect(page.getByRole('status')).toHaveText(FINISHED);
	const again = await openRow(page, index, leadId);
	expect(await again.innerText()).toBe(first);
});

const TEAM_LABELS = [
	'SMB Americas',
	'SMB EMEA and APAC',
	'Mid-market Americas',
	'Mid-market EMEA and APAC',
	'Enterprise Americas',
	'Enterprise EMEA and APAC'
];

// Replays, then opens the first lead row that has an owner.
async function openFirstOwned(page: Page) {
	await replay(page);
	const rows = await tableRows(page);
	const index = rows.findIndex((row) => row.Outcome === 'Lead' && row.Owner !== 'Unassigned');
	expect(index).toBeGreaterThanOrEqual(0);
	const row = rows[index];
	const dialog = await openRow(page, index, row.Payload);
	return { dialog, row, rows, index };
}

test('shows enrichment, score and owner for a lead', async ({ page }) => {
	const { dialog, row, rows } = await openFirstOwned(page);
	expect(Object.keys(rows[0])).toContain('Score');
	expect(Object.keys(rows[0])).toContain('Owner');
	const headings = await dialog
		.getByRole('list', { name: 'Timeline' })
		.locator('> li h4')
		.allInnerTexts();
	expect(headings.slice(-3).map((heading) => heading.trim())).toEqual(['Enrichment', 'Score', 'Routing']);
	const fired = dialog.getByRole('table', { name: 'Scoring rules that fired' });
	await expect(fired.getByRole('columnheader')).toHaveText(['Rule', 'Kind', 'Fired on', 'Points']);
	const [owner, team] = row.Owner.split(', ');
	expect(TEAM_LABELS).toContain(team);
	expect(owner).toMatch(/^[A-Z][a-z]+ [A-Z]\.$/);
	await expect(dialog).toContainText(`Owner: ${owner}, ${team}.`);
});

test('shows the rules that fired and the round-robin turn', async ({ page }) => {
	const { dialog, row } = await openFirstOwned(page);
	const [owner, team] = row.Owner.split(', ');
	const cells = await dialog
		.getByRole('table', { name: 'Scoring rules that fired' })
		.locator('tbody tr')
		.evaluateAll((all) =>
			all.map((line) => [...line.children].map((cell) => (cell.textContent ?? '').trim()))
		);
	expect(cells.length).toBeGreaterThan(0);
	for (const [rule, kind, firedOn, points] of cells) {
		expect(rule).not.toBe('');
		expect(['Fit', 'Intent']).toContain(kind);
		expect(firedOn, rule).not.toBe('');
		expect(points, rule).toMatch(/^\d+$/);
	}
	const sum = (kind: string) =>
		cells.filter((line) => line[1] === kind).reduce((all, line) => all + Number(line[3]), 0);
	const total = sum('Fit') + sum('Intent');
	expect(row.Score).toBe(`${total}${total >= 50 ? ' (MQL)' : ''}`);
	await expect(dialog).toContainText(
		`Fit ${sum('Fit')}, intent ${sum('Intent')}, total ${total}. A lead is a marketing-qualified lead at 50 or more: this one ${total >= 50 ? 'is' : 'is not'}.`
	);

	const text = (await dialog.locator('p[data-owner]').innerText()).replace(/\s+/g, ' ');
	expect(text).toMatch(
		new RegExp(
			`^Owner: ${owner.replace('.', '\\.')}, ${team}\\. ${team}: .+ employees \\(\\d+\\); country [A-Z]{2}, from the (lead|company table)\\. The team had been given (\\d+) leads? before this one\\. Its owners take turns in this order: (.+)\\.$`
		)
	);
	// The first lead a team is given goes to the first of its owners.
	// The turn shown gives this owner: the count before this lead, modulo the owners in order.
	const [, before, owners] = /given (\d+) leads? .+ order: (.+)\.$/.exec(text) ?? [];
	const names = (owners ?? '').split(', ');
	expect([2, 3]).toContain(names.length);
	expect(names[Number(before) % names.length]).toBe(owner);
});

test('puts a lead with no company record in the unassigned queue with the reason', async ({ page }) => {
	await replay(page);
	const rows = await tableRows(page);
	const index = rows.findIndex((row) => row.Owner === 'Unassigned');
	expect(index).toBeGreaterThanOrEqual(0);
	expect(rows[index].Outcome).toBe('Lead');
	const dialog = await openRow(page, index, rows[index].Payload);
	const steps = await dialog
		.getByRole('list', { name: 'Timeline' })
		.locator('> li')
		.evaluateAll((all) =>
			all.map((item) => ({
				heading: item.querySelector('h4')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
				output: item.querySelectorAll('dd pre')[1]?.textContent ?? ''
			}))
		);
	expect(steps.slice(-3).map((step) => step.heading)).toEqual(['Enrichment', 'Score', 'Routing']);
	expect(steps.at(-3)?.output).toContain('no record for');
	const owner = dialog.locator('p[data-owner]');
	await expect(owner).toContainText('Unassigned');
	await expect(owner).toContainText('company size is unknown');
	await expect(owner).toContainText('No owner is given by default.');
	await expect(dialog).toContainText('The lead carries on without company size or industry.');
});

test('gives the same owners on every replay', async ({ page }) => {
	await replay(page);
	const first = (await tableRows(page)).map((row) => row.Owner);
	expect(first).toHaveLength(240);
	expect(first.some((owner) => owner === 'Unassigned')).toBe(true);
	expect(first.some((owner) => owner.includes(', '))).toBe(true);
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Replaying');
	await expect(page.getByRole('status')).toHaveText(FINISHED);
	expect((await tableRows(page)).map((row) => row.Owner)).toEqual(first);
});

type Count = { count: number; of: number };
type Results = {
	quality: {
		valid: Count;
		rejected: Count;
		rejectedByReason: { reason: string; count: number }[];
		duplicatesMerged: Count;
		wronglyMerged: Count;
		enrichmentHits: Count;
		staleHits: Count;
	};
	scoring: { mqls: Count; threshold: number };
	routing: {
		accuracy: Count;
		unassigned: Count;
		byTeam: { team: string; expected: number; correct: number; received: number }[];
		causes: { cause: string; count: number }[];
		misroutes: { lead: string; expected: string; actual: string; cause: string }[];
		roundRobin: { team: string; owners: { owner: string; leads: number }[] }[];
	};
	attribution: { source: string; leads: number; mqls: number; routed: number; scoreSum: number }[];
};

// Playwright runs from the project root. Every expected number below is read from this file.
const committedResults = () =>
	JSON.parse(readFileSync('src/lib/data/results.json', 'utf8')) as Results;

async function openReports(page: Page) {
	await page.goto('./reports');
	await page.locator('h1[data-ready]').waitFor();
	return page.locator('main');
}

test('shows the reports and matches the committed results file', async ({ page }) => {
	const { quality, scoring, routing } = committedResults();
	const main = await openReports(page);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
	await expect(main).toContainText('This run matches the committed results file.');
	await expect(main).toContainText('invented');
	const sentences = [
		`Valid payloads: ${quality.valid.count} of ${quality.valid.of}`,
		`Rejected payloads: ${quality.rejected.count} of ${quality.rejected.of}`,
		`Duplicates merged: ${quality.duplicatesMerged.count} of ${quality.duplicatesMerged.of} duplicate payloads`,
		`Enrichment hit rate: ${quality.enrichmentHits.count} of ${quality.enrichmentHits.of} leads`,
		`Out-of-date enrichment values: ${quality.staleHits.count} of ${quality.staleHits.of} hits`,
		`Marketing-qualified leads: ${scoring.mqls.count} of ${scoring.mqls.of} leads`,
		`Routing accuracy: ${routing.accuracy.count} of ${routing.accuracy.of} leads reached the expected team`,
		`Unassigned: ${routing.unassigned.count} of ${routing.unassigned.of} leads`
	];
	for (const sentence of sentences) await expect(main, sentence).toContainText(sentence);
});

const CAUSE_TEXT: Record<string, string> = {
	'enrichment-miss': 'Company not in the enrichment table, so its size was unknown and no rule matched',
	'no-rule-matched': 'No rule matched although the company was found',
	'stale-size': 'Enrichment table had an out-of-date employee count',
	'incomplete-payload': "Payload had no country and the enrichment table's country was out of date",
	unexplained: 'Not explained by the causes above'
};
const TEAM_IDS = ['smb-amer', 'smb-intl', 'mid-amer', 'mid-intl', 'ent-amer', 'ent-intl'];
const teamLabel = (id: string) => TEAM_LABELS[TEAM_IDS.indexOf(id)] ?? 'Unassigned';

// The body rows of the table with this caption, each as the text of its cells.
async function cellsOf(page: Page, caption: string): Promise<string[][]> {
	const table = page.getByRole('table', { name: caption, exact: true });
	await expect(table).toHaveCount(1);
	return table
		.locator('tbody tr')
		.evaluateAll((all) =>
			all.map((line) =>
				[...line.children].map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
			)
		);
}

test('lists every misroute beside its cause', async ({ page }) => {
	const { routing } = committedResults();
	await openReports(page);
	expect(await cellsOf(page, 'Leads that did not reach the expected team')).toEqual(
		routing.misroutes.map((entry) => [
			entry.lead,
			teamLabel(entry.expected),
			teamLabel(entry.actual),
			CAUSE_TEXT[entry.cause]
		])
	);
	expect(routing.causes).toHaveLength(5);
	expect(await cellsOf(page, 'Misroutes by cause')).toEqual(
		routing.causes.map((entry) => [
			CAUSE_TEXT[entry.cause],
			`${entry.count} of ${routing.misroutes.length}`
		])
	);
	await expect(page.locator('main')).toContainText(
		'A misroute is listed under the first cause that applies, in this order.'
	);
});

test('shows routing accuracy by team and the round-robin spread', async ({ page }) => {
	const { routing } = committedResults();
	await openReports(page);
	expect(routing.byTeam.map((entry) => entry.team)).toEqual(TEAM_IDS);
	expect(await cellsOf(page, 'Routing accuracy by team')).toEqual(
		routing.byTeam.map((entry) => [
			teamLabel(entry.team),
			`${entry.correct} of ${entry.expected}`,
			`${entry.received} of ${routing.accuracy.of}`
		])
	);
	expect(await cellsOf(page, 'Round-robin spread')).toEqual(
		routing.roundRobin.flatMap((entry, position) =>
			entry.owners.map((owner) => [
				teamLabel(entry.team),
				owner.owner,
				`${owner.leads} of ${routing.byTeam[position].received}`
			])
		)
	);
});

test('shows data quality and first-touch attribution', async ({ page }) => {
	const { quality, routing, attribution } = committedResults();
	await openReports(page);
	expect(await cellsOf(page, 'Rejected payloads by reason')).toEqual(
		quality.rejectedByReason.map((entry) => [
			entry.reason,
			`${entry.count} of ${quality.rejected.count}`
		])
	);
	const labels: Record<string, string> = {
		form: 'Form',
		signup: 'Product sign-up',
		event: 'Event list',
		chat: 'Chat'
	};
	const rows = await cellsOf(page, 'First-touch attribution by source');
	expect(rows.map((row) => row.slice(0, 4))).toEqual(
		attribution.map((entry) => [
			labels[entry.source],
			`${entry.leads} of ${routing.accuracy.of}`,
			`${entry.mqls} of ${entry.leads}`,
			`${entry.routed} of ${entry.leads}`
		])
	);
	attribution.forEach((entry, position) => {
		expect(rows[position][4]).toContain(`${entry.scoreSum} / ${entry.leads}`);
	});
	await expect(page.locator('main')).toContainText(
		'A lead is credited to the source of its first payload in batch order'
	);
	// Nothing on this page changes after it loads, so it has no live region of its own.
	await expect(page.locator('main [role="status"], main [aria-live]')).toHaveCount(0);
});

test('moves between the console and the reports', async ({ page }) => {
	const { routing } = committedResults();
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const nav = page.getByRole('navigation', { name: 'Pages' });
	await expect(nav.getByRole('link')).toHaveText(['Console', 'Reports']);
	await nav.getByRole('link', { name: 'Reports', exact: true }).click();
	await expect(page).toHaveURL(/\/leadflow\/reports$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
	await expect(page.locator('main')).toContainText('This run matches the committed results file.');

	await nav.getByRole('link', { name: 'Console', exact: true }).click();
	await expect(page).toHaveURL(/\/leadflow\/$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('leadflow');

	// A misroute named on the Reports page can be looked up on the console.
	const [misroute] = routing.misroutes;
	if (misroute) {
		await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
		await expect(page.getByRole('status')).toHaveText(FINISHED);
		const row = (await tableRows(page)).find((candidate) => candidate.Payload === misroute.lead);
		expect(row?.Outcome).toBe('Lead');
		expect(row?.Owner.endsWith(teamLabel(misroute.actual))).toBe(true);
	}
});

const NOT_PUBLISHED = 'It is not part of the published numbers.';
const PASTED_NOTE = (count: number) =>
	`This table includes ${count} pasted ${count === 1 ? 'payload' : 'payloads'} at the end. Pasted payloads are not part of the published numbers on the Reports page.`;

const pasteSection = (page: Page) => page.getByRole('region', { name: 'Paste your own payload' });

// Puts this text (or this value as JSON) in the paste box and presses Run payload.
async function runPayload(page: Page, payload: unknown) {
	const section = pasteSection(page);
	await section
		.getByRole('textbox', { name: 'Payload as JSON' })
		.fill(typeof payload === 'string' ? payload : JSON.stringify(payload));
	const button = section.getByRole('button', { name: 'Run payload', exact: true });
	await button.click();
	await expect(button).toBeFocused();
}

const formPayload = (id: string, email: string, more: Record<string, string> = {}) => ({
	id,
	source: 'form',
	email,
	first_name: 'Vee',
	last_name: 'Sitor',
	company: 'Visitor Works',
	interest: 'demo',
	...more
});

test('runs a pasted payload through every step', async ({ page }) => {
	await replay(page);
	const before = await tableRows(page);
	// A lead with an owner is at a company the company table knows.
	const known = before.find((row) => row.Outcome === 'Lead' && row.Owner !== 'Unassigned');
	const [domain] = (known?.Company ?? '').split(' ');
	expect(domain).toMatch(/\.example$/);

	await runPayload(page, formPayload('mine-1', `visitor@${domain}`, { website: domain }));
	await expect(page.getByRole('status')).toHaveText(
		`Your payload ran as mine-1: it became a lead. ${NOT_PUBLISHED}`
	);
	const rows = await tableRows(page);
	expect(rows).toHaveLength(241);
	expect(rows.slice(0, 240).map((row) => row.Payload)).toEqual(before.map((row) => row.Payload));
	const last = rows[240];
	expect(last.Payload).toBe('mine-1');
	expect(last.Outcome).toBe('Lead');
	expect(last.Score).toMatch(/^\d+( \(MQL\))?$/);
	expect(last.Owner).toMatch(/^[A-Z][a-z]+ [A-Z]\., .+$/);
	await expect(page.locator('main')).toContainText(PASTED_NOTE(1));

	await pasteSection(page).getByRole('button', { name: 'Open mine-1', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toHaveAccessibleName('Lead mine-1');
	const headings = await dialog.getByRole('list', { name: 'Timeline' }).locator('> li h4').allInnerTexts();
	expect(headings.map((heading) => heading.replace(/\s+/g, ' ').trim())).toEqual([
		'Intake mine-1',
		'Match by email mine-1',
		'Merge fields',
		'Company',
		'Enrichment',
		'Score',
		'Routing'
	]);
});

test('merges a pasted payload into a batch lead', async ({ page }) => {
	await replay(page);
	const lead = (await tableRows(page)).find((row) => row.Outcome === 'Lead');
	const [local, domain] = (lead?.Detail ?? '').split('@');
	expect(domain).toMatch(/\.example$/);

	await runPayload(page, formPayload('mine-2', `${local}+again@${domain}`.toUpperCase()));
	await expect(page.getByRole('status')).toHaveText(
		`Your payload ran as mine-2: it was merged into lead ${lead?.Payload}. ${NOT_PUBLISHED}`
	);
	const rows = await tableRows(page);
	expect(rows).toHaveLength(241);
	expect(rows[240]).toMatchObject({
		Payload: 'mine-2',
		Outcome: 'Merged',
		Detail: `Merged into ${lead?.Payload}`
	});

	await pasteSection(page).getByRole('button', { name: `Open ${lead?.Payload}`, exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toHaveAccessibleName(`Lead ${lead?.Payload}`);
	await expect(dialog.locator('p', { hasText: /^Payloads:/ })).toContainText('mine-2 (Form)');
});

test('gives a plain reason for text that is not JSON or fails the schema', async ({ page }) => {
	await replay(page);
	const status = page.getByRole('status');
	const batch = await tableRows(page);
	// The page still replays after each paste, with the pasted payloads at the end.
	const replaysWith = async (pasted: number) => {
		await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
		await expect(status).toHaveText(
			`Replay finished: ${240 + pasted} payloads, 186 leads, 30 merged, ${24 + pasted} rejected.`
		);
		const rows = await tableRows(page);
		expect(rows.slice(0, 240)).toEqual(batch);
		return rows;
	};

	await runPayload(page, '{not json');
	await expect(status).toHaveText('Your payload was not run: the text is not JSON.');
	expect(await tableRows(page)).toEqual(batch);
	expect(await replaysWith(0)).toHaveLength(240);

	await runPayload(page, '   ');
	await expect(status).toHaveText('Your payload was not run: nothing was pasted.');
	expect(await tableRows(page)).toEqual(batch);

	await runPayload(page, '[1, 2]');
	await expect(status).toContainText('it was rejected: payload is not a JSON object.');
	let rows = await tableRows(page);
	expect(rows).toHaveLength(241);
	expect(rows[240]).toMatchObject({ Outcome: 'Rejected', Detail: 'payload is not a JSON object' });
	expect(await replaysWith(1)).toHaveLength(241);

	const withoutEmail: Record<string, unknown> = formPayload('mine-3', 'unused@nowhere.example');
	delete withoutEmail.email;
	await runPayload(page, withoutEmail);
	await expect(status).toHaveText(
		`Your payload ran as mine-3: it was rejected: email is missing. ${NOT_PUBLISHED}`
	);
	rows = await tableRows(page);
	expect(rows).toHaveLength(242);
	expect(rows[241]).toMatchObject({ Payload: 'mine-3', Outcome: 'Rejected', Detail: 'email is missing' });
	expect(await replaysWith(2)).toHaveLength(242);
	await expect(page.locator('main')).toContainText(PASTED_NOTE(2));
});

test('renames a pasted id that is already used', async ({ page }) => {
	await replay(page);
	const before = (await tableRows(page)).find((row) => row.Payload === 'p004');
	const payload = { id: 'p004', source: 'chat', email: 'someone@newco.example', topic: 'sales' };

	await runPayload(page, payload);
	await expect(page.getByRole('status')).toContainText(
		'Its id "p004" is already used, so it is shown as pasted-1.'
	);
	let rows = await tableRows(page);
	expect(rows).toHaveLength(241);
	expect(rows[240]).toMatchObject({ Payload: 'pasted-1', Outcome: 'Lead' });
	expect(rows.find((row) => row.Payload === 'p004')).toEqual(before);

	await runPayload(page, payload);
	await expect(page.getByRole('status')).toContainText(
		'Its id "p004" is already used, so it is shown as pasted-2.'
	);
	rows = await tableRows(page);
	expect(rows).toHaveLength(242);
	expect(rows[241]).toMatchObject({ Payload: 'pasted-2', Outcome: 'Merged', Detail: 'Merged into pasted-1' });
	expect(new Set(rows.map((row) => row.Payload)).size).toBe(rows.length);
});

test('keeps a pasted payload on the page only', async ({ page }) => {
	const { routing } = committedResults();
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const url = page.url();
	const requests: string[] = [];
	const record = (request: { url(): string }) => requests.push(request.url());
	page.on('request', record);

	await runPayload(page, formPayload('mine-4', 'private.person@secret.example'));
	await expect(page.getByRole('status')).toContainText('Your payload ran as mine-4');
	expect(await tableRows(page)).toHaveLength(241);
	expect(requests).toEqual([]);
	expect(page.url()).toBe(url);
	expect(
		await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])
	).toEqual([0, 0, '']);
	page.off('request', record);

	await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Reports' }).click();
	const main = page.locator('main');
	await expect(main).toContainText('This run matches the committed results file.');
	await expect(main).toContainText(
		`Routing accuracy: ${routing.accuracy.count} of ${routing.accuracy.of} leads reached the expected team`
	);
	await expect(main).not.toContainText('mine-4');

	await replay(page);
	expect(await tableRows(page)).toHaveLength(240);
	await expect(main).not.toContainText('This table includes');
	await expect(main).not.toContainText('secret.example');
});

test('clears pasted payloads', async ({ page }) => {
	await replay(page);
	const batch = await tableRows(page);
	await runPayload(page, formPayload('mine-5', 'visitor@newco.example'));
	expect(await tableRows(page)).toHaveLength(241);
	await expect(page.locator('main')).toContainText(PASTED_NOTE(1));

	const clear = pasteSection(page).getByRole('button', { name: 'Clear pasted payloads', exact: true });
	await clear.click();
	await expect(page.getByRole('status')).toHaveText('Pasted payloads cleared.');
	expect(await tableRows(page)).toEqual(batch);
	await expect(page.locator('main')).not.toContainText('pasted payload at the end');
	await expect(pasteSection(page).getByRole('button', { name: /^Open / })).toHaveCount(0);
	await expect(clear).toBeFocused();
});

const EDITED =
	'These results were made with edited scoring rules. They are not the published numbers; the Reports page always uses the published rules.';
const DEMO_RULE = 'Form asked for a demo';
// The published points, in the order of the scoring-rules table, and the published threshold.
const PUBLISHED_POINTS = ['30', '20', '10', '20', '30', '20', '25', '15', '10', '25'];
const PUBLISHED_THRESHOLD = '50';

async function replayAgain(page: Page) {
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Replaying');
	await expect(page.getByRole('status')).toHaveText(FINISHED);
}

// Opens the scoring rules and returns the points field of this rule.
async function pointsField(page: Page, rule: string) {
	const summary = page.locator('summary', { hasText: 'Scoring rules' });
	if (!(await summary.evaluate((element) => (element.parentElement as HTMLDetailsElement).open))) {
		await summary.click();
	}
	return page.getByRole('textbox', { name: `Points for ${rule}`, exact: true });
}

// Types a value into a field and commits it with Enter, which leaves focus in the field.
async function commit(field: Locator, value: string) {
	await field.fill(value);
	await field.press('Enter');
	await expect(field).toBeFocused();
}

test('replays with an edited scoring rule and labels the results', async ({ page }) => {
	await replay(page);
	const before = await tableRows(page);
	await expect(page.locator('main')).not.toContainText(EDITED);

	const rules = page.getByRole('table', { name: 'Scoring rules', exact: true });
	const field = await pointsField(page, DEMO_RULE);
	await expect(rules.getByRole('columnheader')).toHaveText(['Rule', 'Kind', 'Points']);
	await expect(rules.locator('tbody th[scope="row"]')).toHaveCount(10);
	await commit(field, '0');
	// Changing a rule does not replay by itself.
	await expect(page.locator('main')).not.toContainText(EDITED);
	expect(await tableRows(page)).toEqual(before);

	await replayAgain(page);
	await expect(page.locator('main p', { hasText: EDITED })).toHaveText(EDITED);
	const after = await tableRows(page);
	expect(after.map((row) => row.Owner)).toEqual(before.map((row) => row.Owner));
	const total = (row: Record<string, string>) => Number(row.Score.split(' ')[0]);
	const changed = after.findIndex((row, index) => row.Score !== before[index].Score);
	expect(changed).toBeGreaterThanOrEqual(0);
	for (const [index, row] of after.entries()) {
		if (row.Outcome === 'Lead') expect(total(row), row.Payload).toBeLessThanOrEqual(total(before[index]));
	}
	expect(total(after[changed])).toBe(total(before[changed]) - 30);

	const dialog = await openRow(page, changed, after[changed].Payload);
	const fired = dialog.getByRole('table', { name: 'Scoring rules that fired' });
	await expect(fired.locator('tbody tr', { hasText: DEMO_RULE }).locator('td').last()).toHaveText('0');
});

test('changes who is a marketing-qualified lead with the threshold', async ({ page }) => {
	await replay(page);
	await pointsField(page, DEMO_RULE);
	await commit(page.getByRole('textbox', { name: 'Threshold', exact: true }), '0');
	await replayAgain(page);
	await expect(page.locator('main')).toContainText(EDITED);
	const rows = await tableRows(page);
	const leads = rows.filter((row) => row.Outcome === 'Lead');
	expect(leads).toHaveLength(186);
	for (const row of leads) expect(row.Score, row.Payload).toMatch(/^\d+ \(MQL\)$/);

	const index = rows.findIndex((row) => row.Outcome === 'Lead');
	const dialog = await openRow(page, index, rows[index].Payload);
	await expect(dialog).toContainText('A lead is a marketing-qualified lead at 0 or more: this one is.');
});

test('keeps the published numbers when rules are edited', async ({ page }) => {
	const { scoring } = committedResults();
	await replay(page);
	await commit(await pointsField(page, DEMO_RULE), '0');
	await commit(page.getByRole('textbox', { name: 'Threshold', exact: true }), '5');
	await replayAgain(page);
	await expect(page.locator('main')).toContainText(EDITED);

	await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Reports' }).click();
	const main = page.locator('main');
	await expect(main).toContainText('This run matches the committed results file.');
	await expect(main).toContainText(
		`Marketing-qualified leads: ${scoring.mqls.count} of ${scoring.mqls.of} leads, at a threshold of ${scoring.threshold} points.`
	);
	await expect(main).not.toContainText(EDITED);
});

test('resets the scoring rules', async ({ page }) => {
	await replay(page);
	const first = (await tableRows(page)).map((row) => row.Score);
	const field = await pointsField(page, DEMO_RULE);
	const threshold = page.getByRole('textbox', { name: 'Threshold', exact: true });
	const fields = page.getByRole('table', { name: 'Scoring rules', exact: true }).getByRole('textbox');
	const values = () => fields.evaluateAll((all) => all.map((input) => (input as HTMLInputElement).value));
	expect(await values()).toEqual(PUBLISHED_POINTS);
	await expect(threshold).toHaveValue(PUBLISHED_THRESHOLD);

	await commit(field, '5');
	await commit(threshold, '70');
	await replayAgain(page);
	await expect(page.locator('main')).toContainText(EDITED);
	expect((await tableRows(page)).map((row) => row.Score)).not.toEqual(first);

	const reset = page.getByRole('button', { name: 'Reset rules', exact: true });
	await reset.click();
	await expect(page.getByRole('status')).toHaveText('Scoring rules reset to the published values.');
	await expect(reset).toBeFocused();
	expect(await values()).toEqual(PUBLISHED_POINTS);
	await expect(threshold).toHaveValue(PUBLISHED_THRESHOLD);
	// The results on screen were still made with the edited rules.
	await expect(page.locator('main')).toContainText(EDITED);

	await replayAgain(page);
	await expect(page.locator('main')).not.toContainText(EDITED);
	expect((await tableRows(page)).map((row) => row.Score)).toEqual(first);
});

test('refuses points that are not a whole number from 0 to 100', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	const status = page.getByRole('status');
	const field = await pointsField(page, DEMO_RULE);
	const refused = `Points must be a whole number from 0 to 100; ${DEMO_RULE} stays at 30.`;
	for (const value of ['2.5', '-3', '101', 'ten']) {
		await commit(field, '30');
		await commit(field, value);
		await expect(status, value).toHaveText(refused);
		await expect(field, value).toHaveValue('30');
	}

	// Clearing the field and leaving it: the value comes back and focus goes where Tab took it.
	await commit(field, '12');
	await field.fill('');
	await page.keyboard.press('Tab');
	await expect(status).toHaveText(`Points must be a whole number from 0 to 100; ${DEMO_RULE} stays at 12.`);
	await expect(field).toHaveValue('12');
	await expect(page.getByRole('textbox', { name: 'Points for Form asked about pricing', exact: true })).toBeFocused();

	const threshold = page.getByRole('textbox', { name: 'Threshold', exact: true });
	await commit(threshold, '201');
	await expect(status).toHaveText('The threshold must be a whole number from 0 to 200; it stays at 50.');
	await expect(threshold).toHaveValue('50');
	await commit(threshold, '200');
	await expect(threshold).toHaveValue('200');
});

test('opens a same-company lead from the lead view', async ({ page }) => {
	await replay(page);
	const rows = await tableRows(page);
	const index = rows.findIndex((row) => row.Company.includes('at this company'));
	const first = rows[index].Payload;
	const dialog = await openRow(page, index, first);
	const heading = dialog.getByRole('heading', { level: 2 });
	const list = dialog.getByRole('list', { name: 'Same company' });
	await expect(list.getByRole('button')).toHaveCount(await list.locator('> li').count());
	const button = list.getByRole('button').first();
	const other = (await button.innerText()).trim().slice('Open '.length);
	expect(rows.find((row) => row.Payload === other)?.Outcome).toBe('Lead');

	// By keyboard: the same dialog now shows the other lead, and focus is on its heading.
	await button.focus();
	await page.keyboard.press('Enter');
	await expect(heading).toHaveText(`Lead ${other}`);
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveAccessibleName(`Lead ${other}`);
	await expect(heading).toBeFocused();
	await expect(list.getByRole('button', { name: `Open ${first}`, exact: true })).toHaveCount(1);
	await expect(list.getByRole('button', { name: `Open ${other}`, exact: true })).toHaveCount(0);

	// And back again, then Escape returns focus to the row button that first opened the dialog.
	await list.getByRole('button', { name: `Open ${first}`, exact: true }).focus();
	await page.keyboard.press('Enter');
	await expect(heading).toHaveText(`Lead ${first}`);
	await expect(heading).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(
		payloadTable(page).locator('tbody tr').nth(index).getByRole('button', { name: `Open ${first}`, exact: true })
	).toBeFocused();
});

// The three states with the most on them: the console after a replay with a pasted payload and
// every details open, the Reports page, and the console with a lead view open.
const VIEWS = ['console', 'reports', 'lead'] as const;
type View = (typeof VIEWS)[number];
const SCHEMES = ['light', 'dark'] as const;

async function show(page: Page, view: View) {
	if (view === 'reports') {
		await openReports(page);
		return;
	}
	await replay(page);
	await runPayload(page, formPayload('mine-9', 'visitor@newco.example'));
	await expect(payloadTable(page).locator('tbody tr')).toHaveCount(241);
	await page.evaluate(() => {
		for (const details of document.querySelectorAll('details')) details.open = true;
	});
	if (view === 'lead') {
		// A lead with an owner, rules that fired and other leads at its company.
		const rows = await tableRows(page);
		const index = rows.findIndex(
			(row) => row.Company.includes('at this company') && row.Owner.includes(', ') && row.Score !== '0'
		);
		expect(index).toBeGreaterThanOrEqual(0);
		await openRow(page, index, rows[index].Payload);
	}
}

// A colour the page reports that is not a plain opaque rgb() counts as no contrast at all.
function ratio(foreground: string, background: string): number {
	const read = (text: string): Rgb | null => {
		const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(text);
		return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : null;
	};
	const [a, b] = [read(foreground), read(background)];
	return a && b ? contrast(a, b) : 0;
}

test('meets contrast in light and dark themes', async ({ page }) => {
	const lowest: Record<string, { ratio: number; what: string }> = {};
	const lowestEdge: Record<string, number> = {};
	for (const view of VIEWS) {
		await show(page, view);
		// Focus arrives by keyboard, so the focus outline is drawn.
		await page.keyboard.press('Tab');
		for (const scheme of SCHEMES) {
			await page.emulateMedia({ colorScheme: scheme });
			const seen = await page.evaluate(() => {
				// The nearest ancestor-or-self that paints a background.
				const behind = (start: Element | null): string => {
					for (let node = start; node; node = node.parentElement) {
						const colour = getComputedStyle(node).backgroundColor;
						if (colour !== 'rgba(0, 0, 0, 0)') return colour;
					}
					return 'none';
				};
				const what = (element: Element) =>
					`${element.tagName} ${(element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}`;
				const all = [...document.body.querySelectorAll('*')].filter((element) =>
					element.checkVisibility()
				);
				const focused = document.activeElement!;
				const outline = getComputedStyle(focused);
				return {
					body: getComputedStyle(document.body).backgroundColor,
					// Every element that holds text of its own, and every field.
					text: all
						.filter(
							(element) =>
								element.matches('input, textarea') ||
								[...element.childNodes].some(
									(node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== ''
								)
						)
						.map((element) => ({
							what: what(element),
							color: getComputedStyle(element).color,
							background: behind(element)
						})),
					controls: all
						.filter((element) => element.matches('button, input, textarea, summary'))
						.map((element) => {
							const style = getComputedStyle(element);
							return {
								what: what(element),
								tag: element.tagName,
								bordered: style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) >= 1,
								border: style.borderTopColor,
								color: style.color,
								around: behind(element.parentElement)
							};
						}),
					outline: {
						what: what(focused),
						style: outline.outlineStyle,
						color: outline.outlineColor,
						own: behind(focused),
						around: behind(focused.parentElement)
					}
				};
			});
			const where = `${view}, ${scheme}`;
			expect(seen.body, where).toBe(scheme === 'dark' ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)');
			expect(seen.text.length, where).toBeGreaterThan(20);
			const measured = seen.text.map((entry) => ({ ...entry, ratio: ratio(entry.color, entry.background) }));
			expect(measured.filter((entry) => entry.ratio < 4.5), where).toEqual([]);

			// A control is told from what is around it by its border; a summary has none and is
			// told by its text and marker, which take the text colour.
			// The Reports page has links only.
			expect(seen.controls.length, where).toBeGreaterThan(view === 'reports' ? -1 : 0);
			const edges = seen.controls.map((entry) => ({
				...entry,
				ratio: ratio(entry.bordered ? entry.border : entry.color, entry.around)
			}));
			expect(edges.filter((entry) => entry.ratio < 3), where).toEqual([]);
			expect(edges.filter((entry) => entry.tag !== 'SUMMARY' && !entry.bordered), where).toEqual([]);

			expect(seen.outline.style, `${where}: ${seen.outline.what}`).toBe('solid');
			expect(ratio(seen.outline.color, seen.body), where).toBeGreaterThanOrEqual(3);
			expect(ratio(seen.outline.color, seen.outline.own), where).toBeGreaterThanOrEqual(3);
			expect(ratio(seen.outline.color, seen.outline.around), where).toBeGreaterThanOrEqual(3);

			lowestEdge[scheme] = Math.min(
				lowestEdge[scheme] ?? 22,
				ratio(seen.outline.color, seen.outline.own),
				ratio(seen.outline.color, seen.outline.around),
				...edges.map((entry) => entry.ratio)
			);
			for (const entry of measured) {
				if (entry.ratio < (lowest[scheme]?.ratio ?? 22)) lowest[scheme] = entry;
			}
		}
		await page.emulateMedia({ colorScheme: null });
	}
	// Shown in the test report: the lowest text contrast found on the rendered pages.
	const description = SCHEMES.map(
		(scheme) =>
			`${scheme} ${lowest[scheme].ratio.toFixed(2)} (${lowest[scheme].what}), control edges and focus outline ${lowestEdge[scheme].toFixed(2)}`
	).join('; ');
	test.info().annotations.push({ type: 'lowest text contrast', description });
	console.log(`lowest text contrast: ${description}`);
});

test('has landmarks, one heading and a name for every control', async ({ page }) => {
	const titles: string[] = [];
	for (const view of VIEWS) {
		await show(page, view);
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		titles.push(await page.title());
		await expect(page.locator('main')).toHaveCount(1);
		await expect(page.locator('nav')).toHaveCount(1);
		await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(1);
		await expect(page.locator('h1')).toHaveCount(1);
		const found = await page.evaluate(() => {
			const text = (ids: string | null) =>
				(ids ?? '')
					.split(/\s+/)
					.map((id) => document.getElementById(id)?.textContent ?? '')
					.join(' ');
			return {
				levels: [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((heading) =>
					Number(heading.tagName.slice(1))
				),
				controls: document.querySelectorAll('button, input, textarea, select, summary, a').length,
				unnamed: [...document.querySelectorAll('button, input, textarea, select, summary, a, [role="region"]')]
					.filter((element) => {
						const labels =
							'labels' in element
								? [...((element as HTMLInputElement).labels ?? [])].map((label) => label.textContent).join(' ')
								: '';
						const name =
							element.getAttribute('aria-label') ??
							(text(element.getAttribute('aria-labelledby')).trim() ||
								labels.trim() ||
								(element.matches('input, textarea, select, [role="region"]') ? '' : element.textContent));
						return (name ?? '').trim() === '';
					})
					.map((element) => element.outerHTML.slice(0, 80))
			};
		});
		// At least the skip link and the two page links.
		expect(found.controls, view).toBeGreaterThanOrEqual(3);
		expect(found.unnamed, view).toEqual([]);
		expect(found.levels[0], view).toBe(1);
		found.levels.forEach((level, index) => {
			if (index > 0) expect(level, view).toBeLessThanOrEqual(found.levels[index - 1] + 1);
		});
	}
	expect(titles.every((title) => title.trim() !== '')).toBe(true);
	expect(new Set(titles).size).toBe(2);

	// The skip link is the first stop on both pages and moves focus to the main landmark.
	for (const path of ['./', './reports']) {
		await page.goto(path);
		await page.locator('[data-ready]').waitFor();
		await page.keyboard.press('Tab');
		const skip = page.getByRole('link', { name: 'Skip to main content' });
		await expect(skip).toBeFocused();
		expect(
			await page.evaluate(
				() =>
					document.querySelector('a[href], button, input, textarea, select, summary, [tabindex="0"]') ===
					document.activeElement
			)
		).toBe(true);
		await page.keyboard.press('Enter');
		await expect(page.locator('main')).toBeFocused();
	}
});

test('gives every table a caption and header cells', async ({ page }) => {
	const counts: Record<string, number> = {};
	for (const view of VIEWS) {
		await show(page, view);
		const tables = await page.evaluate(() =>
			[...document.querySelectorAll('table')]
				.filter((table) => table.checkVisibility())
				.map((table) => {
					const body = [...table.querySelectorAll('tbody tr')];
					return {
						caption: (table.querySelector('caption')?.textContent ?? '').trim(),
						inDialog: table.closest('dialog') !== null,
						head: [...table.querySelectorAll('thead tr > *')].map(
							(cell) => `${cell.tagName} ${cell.getAttribute('scope')}`
						),
						rows: body.length,
						emptyRows: body.filter((row) => row.children.length === 0).length,
						rowHeaders: body.filter((row) => row.querySelectorAll('th[scope="row"]').length === 1).length,
						roles: table.querySelectorAll('[role]').length + (table.hasAttribute('role') ? 1 : 0)
					};
				})
		);
		counts[view] = tables.length;
		for (const table of tables) {
			const where = `${view}: ${table.caption}`;
			expect(table.caption, where).not.toBe('');
			expect(table.head.length, where).toBeGreaterThan(1);
			expect(table.head.every((cell) => cell === 'TH col'), where).toBe(true);
			expect(table.rows, where).toBeGreaterThan(0);
			expect(table.emptyRows, where).toBe(0);
			expect(table.roles, where).toBe(0);
			// Every table but the long payload table names each row by its first cell.
			if (table.caption !== 'Every payload in the batch, in order') {
				expect(table.rowHeaders, where).toBe(table.rows);
			}
		}
		expect(new Set(tables.map((table) => table.caption)).size, view).toBe(tables.length);
	}
	// Console: payloads, fields by source, scoring rules. Reports: six. The lead view adds two.
	expect(counts).toEqual({ console: 3, reports: 6, lead: 5 });
});

test('puts text beside everything colour shows', async ({ page }) => {
	// The seven tokens of each theme, as the browser reports colours.
	const [light, dark] = readFileSync('src/lib/ui/theme.css', 'utf8')
		.split('@media (prefers-color-scheme: dark)')
		.map((part) =>
			[...part.matchAll(/--[a-z-]+:\s*(#[0-9a-f]{6});/g)].map((match) => `rgb(${hexToRgb(match[1]).join(', ')})`)
		);
	expect(light).toHaveLength(7);
	expect(dark).toHaveLength(7);
	for (const view of VIEWS) {
		await show(page, view);
		for (const scheme of SCHEMES) {
			await page.emulateMedia({ colorScheme: scheme });
			const allowed = [...(scheme === 'light' ? light : dark), 'rgba(0, 0, 0, 0)'];
			const used = await page.evaluate(() => {
				const colours = new Map<string, string>();
				for (const element of [document.body, ...document.body.querySelectorAll('*')]) {
					if (!element.checkVisibility()) continue;
					const style = getComputedStyle(element);
					for (const colour of [style.color, style.backgroundColor]) {
						if (!colours.has(colour)) colours.set(colour, element.outerHTML.slice(0, 60));
					}
				}
				return [...colours];
			});
			// No colour outside the theme, so no state or meaning can be shown by a colour of its own.
			expect(used.filter(([colour]) => !allowed.includes(colour)), `${view}, ${scheme}`).toEqual([]);
			expect(used.length, `${view}, ${scheme}`).toBeGreaterThanOrEqual(3);
		}
		await page.emulateMedia({ colorScheme: null });
	}
	// What the table tells is told in words: outcome, MQL and the Unassigned queue are text.
	await show(page, 'console');
	const rows = await tableRows(page);
	expect(rows.every((row) => ['Lead', 'Merged', 'Rejected'].includes(row.Outcome))).toBe(true);
	expect(rows.some((row) => row.Score.endsWith('(MQL)'))).toBe(true);
	expect(rows.some((row) => row.Owner === 'Unassigned')).toBe(true);
});

// Presses Tab once for each visible focusable element after the focused one inside this root,
// and expects focus to visit them in document order, each with a visible focus indicator.
async function followsOrder(page: Page, root: string, where: string) {
	const count = await page.evaluate((selector) => {
		const stops = [
			...document
				.querySelector(selector)!
				.querySelectorAll('a[href], button, input, textarea, select, summary, [tabindex="0"]')
		].filter((element) => element.checkVisibility());
		stops.forEach((element, index) => element.setAttribute('data-stop', String(index)));
		return stops.length;
	}, root);
	expect(count, where).toBeGreaterThan(0);
	const start = await page.evaluate(() => Number(document.activeElement?.getAttribute('data-stop') ?? -1));
	const visited: number[] = [];
	for (let stop = start + 1; stop < count; stop++) {
		await page.keyboard.press('Tab');
		const at = await page.evaluate(() => {
			const active = document.activeElement ?? document.body;
			const style = getComputedStyle(active);
			return {
				html: active.outerHTML.slice(0, 80),
				stop: Number(active.getAttribute('data-stop') ?? -1),
				outline: style.outlineStyle,
				width: parseFloat(style.outlineWidth)
			};
		});
		visited.push(at.stop);
		expect(at.outline, `${where}, stop ${stop}: ${at.html}`).not.toBe('none');
		expect(at.width, `${where}, stop ${stop}`).toBeGreaterThanOrEqual(2);
	}
	expect(visited, where).toEqual(Array.from({ length: count - start - 1 }, (_, index) => start + 1 + index));
	return count;
}

test('follows reading order with the keyboard on both pages', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	// Skip link, two page links, Replay batch, two summaries, the paste box and its two buttons,
	// and the region the payload table scrolls in.
	expect(await followsOrder(page, 'body', 'console before a replay')).toBe(10);

	await openReports(page);
	expect(await followsOrder(page, 'body', 'reports')).toBeGreaterThanOrEqual(3);

	await show(page, 'lead');
	expect(await followsOrder(page, 'dialog', 'lead view')).toBeGreaterThanOrEqual(2);

	// The whole console after a replay, with everything open, from the top of a fresh page.
	await show(page, 'console');
	await page.getByRole('link', { name: 'Skip to main content' }).focus();
	// 217 rows have an Open button: 186 leads, 30 merged payloads and the pasted one.
	expect(await followsOrder(page, 'body', 'console after a replay')).toBeGreaterThan(217);
});

test('reflows at 320 pixels without sideways scrolling', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 800 });
	for (const view of VIEWS) {
		await show(page, view);
		const found = await page.evaluate(() => {
			const visible = [...document.body.querySelectorAll('*')].filter((element) =>
				element.checkVisibility()
			) as HTMLElement[];
			const dialog = document.querySelector('dialog[open]');
			return {
				width: document.documentElement.scrollWidth,
				dialog: dialog ? [dialog.scrollWidth, dialog.clientWidth] : null,
				// A table wider than the space it is given must sit in a named, focusable region.
				wide: visible
					.filter((element) => element.matches('table'))
					.filter((table) => table.offsetWidth > (table.parentElement?.clientWidth ?? 0))
					.map((table) => {
						const region = table.parentElement!;
						const caption = table.querySelector('caption');
						return {
							caption: (caption?.textContent ?? '').trim(),
							region:
								region.getAttribute('role') === 'region' &&
								region.getAttribute('tabindex') === '0' &&
								caption !== null &&
								caption.id !== '' &&
								region.getAttribute('aria-labelledby') === caption.id,
							scrolls: getComputedStyle(region).overflowX === 'auto'
						};
					}),
				short: visible
					.filter((element) => element.matches('button, input, textarea, summary, nav a'))
					.map((element) => ({ element, box: element.getBoundingClientRect() }))
					.filter(({ box }) => box.height < 24)
					.map(({ element, box }) => `${element.outerHTML.slice(0, 60)} ${box.width}x${box.height}`),
				// SvelteKit's route announcer is hidden from sight on purpose; nothing else may clip text.
				clipped: visible
					.filter((element) => element.id !== 'svelte-announcer')
					.filter((element) => {
						const style = getComputedStyle(element);
						const clips = (value: string) => value === 'hidden' || value === 'clip';
						return (
							(clips(style.overflowX) && element.scrollWidth > element.clientWidth) ||
							(clips(style.overflowY) && element.scrollHeight > element.clientHeight)
						);
					})
					.map((element) => element.outerHTML.slice(0, 60))
			};
		});
		// Soft, so one run lists everything that does not fit.
		expect.soft(found.width, view).toBeLessThanOrEqual(320);
		if (view === 'lead') {
			expect(found.dialog).not.toBeNull();
			expect.soft(found.dialog![0], 'lead view').toBeLessThanOrEqual(found.dialog![1]);
		}
		for (const table of found.wide) {
			expect
				.soft(table, `${view}: ${table.caption}`)
				.toEqual({ caption: table.caption, region: true, scrolls: true });
		}
		expect.soft(found.short, view).toEqual([]);
		expect.soft(found.clipped, view).toEqual([]);
	}

	// The widest table scrolls inside its own region with the arrow keys.
	await show(page, 'console');
	const region = page.getByRole('region', { name: 'Every payload in the batch, in order' });
	await region.focus();
	await expect(region).toBeFocused();
	expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
});
