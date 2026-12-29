# leadflow

A browser-only demonstration of a lead pipeline: intake, de-duplication, enrichment, scoring, routing and reporting, run on invented data. It is a portfolio project. It has not been used in production, it has no real integration with any CRM or data provider, and it describes no real person or company. Every number in this file is checked against a committed results file by a test.

Live: https://wolfwdavid.github.io/leadflow/

## What it is

On the Console page a visitor can:

- **Replay a fixed batch** of 240 invented payloads from four sources (a form, a product sign-up, an event list and a chat) and see, for each one, whether it became a lead, was merged into an earlier lead with the same email, or was rejected and why.
- **Open any lead** to see which payload each field came from, the other leads at the same company, the company record it was enriched from or the recorded miss, every scoring rule that fired with its points, the owner with the routing rule and the round-robin turn that gave it, and every step of the pipeline with its input and output.
- **Paste a payload of their own** and watch it go through the same steps. It stays in the page: it is not sent anywhere, not saved, and gone on reload.
- **Change the scoring points and the threshold** and replay. The results are then labelled as made with edited rules.

The Reports page gives the measured results below: data quality, routing accuracy overall and by team, every misrouted lead with its cause, the round-robin spread and first-touch attribution by source. It always runs the fixed batch with the published rules. Pasted payloads and edited rules never reach it.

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

`pnpm lint` and `pnpm check` are the linter and the type check. `pnpm test` runs the unit tests, which include a fresh run of the pipeline compared with the committed results file and the checks on this README. `pnpm test:e2e` builds the site with the production base path and runs the browser tests against a preview of that build, in Chromium. The first time, install the browser with `pnpm exec playwright install chromium`.

`UPDATE_RESULTS=1 pnpm test` writes the results file again from a fresh run. That is only right when the batch or the pipeline is changed on purpose; the file is never edited by hand and has not been regenerated since the first measurement.

A hand-run base-path build in Git Bash on Windows: `MSYS_NO_PATHCONV=1 BASE_PATH=/leadflow pnpm build`

## Results

These numbers come from `src/lib/data/results.json`. A unit test and a browser test compare that file with a fresh run on every push, and another test compares this section with the file.

How routing accuracy is measured. The generator that makes the batch also knows each company's real size and country. A written policy turns that ground truth into the expected team of every lead, in a module that lint rules stop the pipeline from importing. The pipeline sees only the payloads and a company table that is deliberately incomplete and partly out of date: one company in eight is absent, one in eight has an old employee count, one in eight has an old country. The routing rules, the owner roster, the company table and the expected teams were fixed before the first measurement and have not been changed since. Accuracy is counted on the team, not the owner, because the owner inside a team depends on the order of the batch.

Data quality:

- Valid payloads: 216 of 240
- Rejected payloads: 24 of 240
- Duplicates merged: 30 of 36 duplicate payloads. The other 6 were sent from another mailbox, which is a different address, so they stay separate leads by design. No payload was merged into the wrong lead.
- Enrichment hit rate: 166 of 186 leads
- Out-of-date enrichment values: 40 of 166 hits carried an employee count or a country that differs from the ground truth.
- Marketing-qualified leads: 60 of 186 leads, at a threshold of 50 points.

Rejected payloads by reason:

- email "…" is not an email address: 6 of 24
- email is missing: 6 of 24
- plan must be one of free, trial, team: 4 of 24
- organisation is missing: 3 of 24
- booth_scan must be true or false: 2 of 24
- topic is missing: 2 of 24
- company is missing: 1 of 24

Routing:

- Routing accuracy: 164 of 186 leads reached the expected team
- Unassigned: 20 of 186 leads went to the Unassigned queue with a reason instead of to an owner.

| Team | Reached this team, of those expected | Sent to this team, of all leads |
| --- | --- | --- |
| SMB Americas | 30 of 31 | 30 of 186 |
| SMB EMEA and APAC | 41 of 49 | 42 of 186 |
| Mid-market Americas | 3 of 9 | 4 of 186 |
| Mid-market EMEA and APAC | 16 of 17 | 16 of 186 |
| Enterprise Americas | 41 of 45 | 41 of 186 |
| Enterprise EMEA and APAC | 33 of 35 | 33 of 186 |

Mid-market Americas did worst: 3 of 9 of its expected leads reached it. All six that did not are leads whose company is missing from the company table.

Leads per owner, in roster order: SMB Americas 10 / 10 / 10; SMB EMEA and APAC 21 / 21; Mid-market Americas 2 / 1 / 1; Mid-market EMEA and APAC 8 / 8; Enterprise Americas 21 / 20; Enterprise EMEA and APAC 11 / 11 / 11. Inside a team the owners take turns, so no owner is more than one lead ahead of another.

First-touch attribution. A lead is credited to the source of its first payload in batch order.

| Source | Leads | MQLs | Routed to a team | Score sum / leads |
| --- | --- | --- | --- | --- |
| Form | 48 of 186 | 29 of 48 | 43 of 48 | 2230 / 48 |
| Product sign-up | 47 of 186 | 14 of 47 | 43 of 47 | 1785 / 47 |
| Event list | 44 of 186 | 7 of 44 | 38 of 44 | 1365 / 44 |
| Chat | 47 of 186 | 10 of 47 | 42 of 47 | 1525 / 47 |

## Misroutes

22 of 186 leads did not reach the expected team. Each is listed under the first cause that applies, in this order: company not in the enrichment table; no rule matched although the company was found; out-of-date employee count; no country in the payload plus an out-of-date country in the table; not explained.

Most misroutes have one cause: 20 of 22 misroutes are leads whose company is missing from the enrichment table. The other 2 of 22 misroutes are leads that gave no country and whose company record had an old one.

### Company not in the enrichment table, so its size was unknown and no rule matched (20)

- `p003`: expected Mid-market Americas, went to Unassigned
- `p004`: expected SMB EMEA and APAC, went to Unassigned
- `p037`: expected Enterprise Americas, went to Unassigned
- `p040`: expected SMB EMEA and APAC, went to Unassigned
- `p072`: expected Mid-market Americas, went to Unassigned
- `p077`: expected SMB EMEA and APAC, went to Unassigned
- `p083`: expected Enterprise Americas, went to Unassigned
- `p099`: expected SMB EMEA and APAC, went to Unassigned
- `p124`: expected Enterprise Americas, went to Unassigned
- `p128`: expected SMB EMEA and APAC, went to Unassigned
- `p138`: expected Enterprise EMEA and APAC, went to Unassigned
- `p142`: expected Mid-market Americas, went to Unassigned
- `p143`: expected Enterprise EMEA and APAC, went to Unassigned
- `p147`: expected SMB EMEA and APAC, went to Unassigned
- `p162`: expected SMB EMEA and APAC, went to Unassigned
- `p189`: expected Mid-market Americas, went to Unassigned
- `p194`: expected Enterprise Americas, went to Unassigned
- `p215`: expected Mid-market Americas, went to Unassigned
- `p221`: expected Mid-market Americas, went to Unassigned
- `p229`: expected SMB EMEA and APAC, went to Unassigned

What this means for someone running such a system: a miss in enrichment sends the lead to a queue with the reason written on it, not to a guessed owner. Nobody gets a lead that is not theirs, but every one of these waits for a person. The fix is in the data (a better company table, or asking for company size on the form), not in the routing rules.

### Payload had no country and the enrichment table's country was out of date (2)

- `p080`: expected Mid-market EMEA and APAC, went to Mid-market Americas
- `p220`: expected SMB Americas, went to SMB EMEA and APAC

What this means: these two leads were given an owner, on the wrong team, and nothing on the lead says so. A wrong owner is harder to notice than an empty one. The lead's own country wins when it gives one, which is why the other old countries in the table did no harm.

Three causes did not occur on this batch: "No rule matched although the company was found", "Enrichment table had an out-of-date employee count" and "Not explained by the causes above". The pipeline was not changed after the measurement to make any misroute go away.

## Where real tools would sit

| Step | What this project does | Where it sits in a real stack |
| --- | --- | --- |
| Intake | Checks each payload against the schema of its source and rejects it with a reason in words | Form tools, product events and event lists posting webhooks to an endpoint, or a CRM's lead API (a CRM being, for example, Salesforce or HubSpot) |
| De-duplication | Merges payloads with the same normalised email; links leads at one company without merging them | The CRM's duplicate rules or a data-quality tool |
| Enrichment | Looks the company domain up in a bundled, deliberately incomplete table | A data provider looked up by domain, for example Clearbit, Apollo or ZoomInfo |
| Scoring | Adds ten fit and intent rules and compares the total with a threshold | A marketing automation platform (for example Marketo) or the CRM's own lead scoring |
| Routing | Picks a team by company size and country, then an owner by round-robin, or the Unassigned queue | CRM assignment rules or a routing tool, for example LeanData or Chili Piper |
| Reporting | Counts data quality, routing accuracy and first-touch attribution into a committed file | CRM reports, or a warehouse with a dashboard on top |

The products are named only as examples of a kind of tool. This project connects to none of them: it has no real integration, holds no keys and makes no network call beyond loading its own pages.

## What the numbers do not show

- The data is invented and far tidier than real inbound data. Every rejected payload fails in one of a few planned ways.
- The batch is 240 payloads, from one seed. The numbers say nothing about other data.
- The expected teams come from the same generator that made the payloads. Accuracy measures the pipeline against one written policy, not against a sales team's judgement.
- The gaps and old values in the company table were set by a fixed rule. The enrichment hit rate says nothing about any real provider.
- An enrichment hit is not a correct record: 40 of 166 hits carried an out-of-date value.
- No misroute was caused by an old employee count. That is a property of this batch and of how the old counts were made; it is not evidence that out-of-date sizes are harmless.
- Accuracy is on the team only. The owner inside a team is not compared with anything.
- The scoring points and the threshold were chosen, not learned, and were not validated against any outcome. A marketing-qualified lead here is a lead over a chosen line.
- First-touch attribution goes by batch order, because the payloads carry no timestamps.
- Email matching handles capital letters, surrounding spaces and a +tag, nothing else. The same person writing from two mailboxes is two leads.
- A lead whose country is unknown although its company size is known goes to the Unassigned queue. The bundled table cannot produce that case, so only a unit test covers it.
- There are no real integrations, no production use, and nothing here about volume, latency, retries or failure handling.
- The invented names were not checked against real people or companies.

## Accessibility

What is checked, and how:

- Contrast of text, links, control borders and the focus outline in a light and a dark theme, against WCAG 2.2 AA (4.5 to 1 for text, 3 to 1 for borders and the focus outline). A unit test computes the ratios from the colour tokens, and a browser test computes them from the rendered Console page, Reports page and lead view in both themes. The theme follows the system setting.
- No colour outside the theme's seven tokens appears on either page, and what a row tells (outcome, marketing-qualified, unassigned) is written as text.
- One `main`, one named `nav` and one `h1` per page, heading levels that never skip, a name for every control, a caption and header cells on every table.
- Keyboard order follows reading order on both pages and in the lead view, with a visible focus indicator at every stop. Focus stays on the button that was pressed and returns to it when the lead view closes.
- One status region on the Console reports progress and what became of a pasted payload.
- At 320 pixels wide neither page nor the lead view scrolls sideways; the nine-column payload table scrolls inside its own region, which the keyboard can reach. Controls are at least 24 pixels tall.

No automated accessibility scanner and no screen reader was used. The browser tests run in Chromium only. Nobody who relies on assistive technology has tested it.

## How it is built

A SvelteKit site prerendered to static files and served by GitHub Pages; there is no server. TypeScript in strict mode, with zod schemas at intake. `src/lib/core` holds the pipeline as plain functions with no framework code, no clock and no randomness: intake, de-duplication, enrichment, scoring, routing, and the checks on what a visitor types. `src/lib/data` holds the seeded generator, the company table, the expected teams and the committed results file; lint rules keep core and data from importing each other, so the pipeline can never read the answers. `src/lib/report` builds the report from a run and the expected teams. `src/routes` and `src/lib/ui` are the two pages and the lead view. The content security policy allows scripts and connections from the site's own origin only. Lint, type check, unit tests and browser tests run on every push, and the site is deployed only when they pass.

## License

MIT. See [LICENSE](LICENSE).
