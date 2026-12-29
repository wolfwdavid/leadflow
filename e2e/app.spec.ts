import { expect, test } from '@playwright/test';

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

test('replays the batch', async ({ page }) => {
	await page.goto('./');
	await page.locator('button[data-ready]').waitFor();
	await page.getByRole('button', { name: 'Replay batch', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Replay finished');

	const rows = page.locator('tbody').getByRole('row');
	await expect(rows).toHaveCount(240);
	// Columns: #, Payload, Source, Outcome, Detail.
	const cells = await rows.evaluateAll((all) =>
		all.map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim() ?? ''))
	);
	const count = (column: number, text: string) =>
		cells.filter((row) => row[column] === text).length;
	expect(count(3, 'Lead')).toBe(216);
	expect(count(3, 'Rejected')).toBe(24);
	for (const label of ['Form', 'Product sign-up', 'Event list', 'Chat']) {
		expect(count(2, label), label).toBe(60);
	}
	for (const row of cells.filter((row) => row[3] === 'Rejected')) {
		expect(row[4], row[1]).not.toBe('');
	}
	await expect(page.locator('main')).toContainText('invented');
});
