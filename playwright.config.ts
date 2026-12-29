import process from 'node:process';
import { defineConfig, devices } from '@playwright/test';

// Default is http://localhost:4173/leadflow/. E2E_PORT lets a local run avoid a port another project holds.
const port = process.env.E2E_PORT ?? '4173';
const url = `http://localhost:${port}/leadflow/`;

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	reporter: 'list',
	// Generous for a slow CI runner; a replay reveals its rows in short paced steps.
	expect: { timeout: 10000 },
	use: {
		// The trailing slash matters: tests navigate with relative URLs ('./').
		baseURL: url
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm build && pnpm preview --port ${port} --strictPort`,
		url,
		env: { BASE_PATH: '/leadflow' },
		reuseExistingServer: !process.env.CI,
		timeout: 120000
	}
});
