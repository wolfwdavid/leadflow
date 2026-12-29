import { expect, test, type Page } from '@playwright/test';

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

// Every row of the payload table as an object keyed by its column heading.
async function tableRows(page: Page): Promise<Record<string, string>[]> {
	const table = page.getByRole('table', { name: 'Every payload in the batch, in order' });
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

	// The skip link comes first, then the button.
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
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
