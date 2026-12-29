# leadflow

A browser-only demonstration of a lead pipeline: intake, de-duplication, enrichment, scoring and routing, run on invented data. It is not used in production and describes no real person or company. The pipeline is still being built. Today a visitor can replay a fixed batch of 240 invented payloads from four sources and see, for each one, whether intake accepted it as a lead, merged it into an earlier lead with the same email, or rejected it and why. Any lead opens to show which payload each field came from, the other leads at the same company, and every step with its input and output. Enrichment, scoring and routing are not built yet.

Live: https://wolfwdavid.github.io/leadflow/

## Run it

Needs Node 24 and pnpm.

```bash
pnpm install
pnpm dev
pnpm lint
pnpm check
pnpm test
pnpm test:e2e   # set E2E_PORT if port 4173 is taken
```

`pnpm test` runs the unit tests. `pnpm test:e2e` builds the site with the production base path and runs the browser tests against a preview of that build, in Chromium. The first time, install the browser with `pnpm exec playwright install chromium`.

## License

MIT. See [LICENSE](LICENSE).
