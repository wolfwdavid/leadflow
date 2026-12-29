<script lang="ts">
	import { parsePasted } from '#lib/core/input.ts';
	import { run } from '#lib/core/pipeline.ts';
	import { TEAMS } from '#lib/core/route.ts';
	import { DEFAULT_SCORING, RULES } from '#lib/core/score.ts';
	import {
		SOURCE_LABEL,
		type Lead,
		type Row,
		type RunResult,
		type ScoringConfig,
		type Source
	} from '#lib/core/types.ts';
	import { payloads } from '#lib/data/batch.ts';
	import { companyTable } from '#lib/data/company-table.ts';
	import LeadDialog from '#lib/ui/LeadDialog.svelte';
	import ScoringRules from '#lib/ui/ScoringRules.svelte';
	import { painted } from '#lib/ui/painted.ts';
	import { statusText, type Status } from '#lib/ui/status.ts';

	const STEP = 60;
	const PAUSE_MS = 150;
	const OUTCOME_LABEL: Record<Row['outcome'], string> = {
		lead: 'Lead',
		merged: 'Merged',
		rejected: 'Rejected'
	};

	// What each source's schema asks for at intake. A pasted payload is given an id when it has none.
	const FIELDS: { source: Source; required: string; optional: string }[] = [
		{
			source: 'form',
			required: 'source "form", email, first_name, last_name, company, interest (demo, pricing or newsletter)',
			optional: 'id, website, job_title, country'
		},
		{
			source: 'signup',
			required: 'source "signup", email, full_name, workspace, plan (free, trial or team)',
			optional: 'id, job_title, country'
		},
		{
			source: 'event',
			required: 'source "event", email, full_name, organisation, event, booth_scan (true or false)',
			optional: 'id, job_title, country'
		},
		{
			source: 'chat',
			required: 'source "chat", email, topic (sales, support or other)',
			optional: 'id, name, company, website'
		}
	];
	const EXAMPLE = JSON.stringify(
		{
			id: 'mine-1',
			source: 'form',
			email: 'sam.rivers@harbourline.example',
			first_name: 'Sam',
			last_name: 'Rivers',
			company: 'Harbourline',
			interest: 'demo',
			job_title: 'Operations lead',
			country: 'CA'
		},
		null,
		2
	);
	// A payload that is not a JSON object is numbered by its position, like p241. A pasted id of
	// that form is renamed, so it can never meet such a number.
	const POSITION = /^p\d+$/;

	// Pasted payloads and the lead the latest one became or joined. They live in this page's
	// memory only: never sent, never stored, gone on reload.
	let pasted = $state.raw<unknown[]>([]);
	let latest = $state.raw<string | null>(null);
	let text = $state('');
	// The rules the next run will use, and the rules the rows on screen were made with. The
	// published rules are frozen; an edit always makes a new object.
	let scoring = $state.raw<ScoringConfig>(DEFAULT_SCORING);
	let ranWith = $state.raw<ScoringConfig>(DEFAULT_SCORING);
	const edited = $derived(
		ranWith.threshold !== DEFAULT_SCORING.threshold ||
			RULES.some((rule) => ranWith.points[rule.id] !== DEFAULT_SCORING.points[rule.id])
	);
	let status = $state.raw<Status>({ phase: 'idle', total: payloads.length });
	let rows = $state.raw<Row[]>([]);
	let leads = $state.raw(new Map<string, Lead>());
	let selected = $state.raw<Lead | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Set once the page is interactive, so nothing presses a button that cannot answer yet.
	let button: HTMLButtonElement;

	$effect(() => {
		button.dataset.ready = '';
		// A pause still pending when the page is left never resumes.
		return () => clearTimeout(timer);
	});

	// A lead's company domain and how many other leads share it; empty for other rows.
	function company(row: Row): string {
		const lead = row.outcome === 'lead' ? leads.get(row.payloadId) : undefined;
		if (!lead) return '';
		const others = lead.sameCompany.length;
		if (others === 0) return lead.domain;
		return `${lead.domain} (${others} other ${others === 1 ? 'lead' : 'leads'} at this company)`;
	}

	// A lead's total score, marked when it is a marketing-qualified lead; empty for other rows.
	function scoreText(row: Row): string {
		const lead = row.outcome === 'lead' ? leads.get(row.payloadId) : undefined;
		if (!lead) return '';
		return `${lead.score.total}${lead.score.mql ? ' (MQL)' : ''}`;
	}

	// A lead's owner and team, or the Unassigned queue; empty for other rows.
	function ownerText(row: Row): string {
		const routing = row.outcome === 'lead' ? leads.get(row.payloadId)?.routing : undefined;
		if (!routing) return '';
		if (routing.team === 'unassigned') return 'Unassigned';
		return `${routing.owner}, ${TEAMS.find((team) => team.id === routing.team)?.label}`;
	}

	function detail(row: Row): string {
		if (row.outcome === 'lead') return leads.get(row.payloadId)?.email ?? '';
		if (row.outcome === 'merged') return `Merged into ${row.leadId}`;
		return row.reason ?? '';
	}

	function pause(ms: number): Promise<void> {
		return new Promise((resolve) => {
			timer = setTimeout(resolve, ms);
		});
	}

	// Every run on this page uses the rules in the fields and records them.
	function runWith(all: unknown[]): RunResult {
		const result = run(all, companyTable, scoring);
		ranWith = scoring;
		return result;
	}

	function show(result: RunResult) {
		leads = new Map(result.leads.map((lead) => [lead.id, lead]));
		rows = result.rows;
	}

	function runPayload() {
		if (status.phase === 'running') return;
		const all = [...payloads, ...pasted];
		const ids = new Set(run(all, companyTable).rows.map((row) => row.payloadId));
		const parsed = parsePasted(text, { has: (id) => ids.has(id) || POSITION.test(id) });
		if (!parsed.ok) {
			status = { phase: 'note', message: `Your payload was not run: ${parsed.reason}.` };
			return;
		}
		try {
			const result = runWith([...all, parsed.payload]);
			const row = result.rows[result.rows.length - 1];
			pasted = [...pasted, parsed.payload];
			show(result);
			latest = row.leadId ?? null;
			status = {
				phase: 'pasted',
				id: row.payloadId,
				outcome: row.outcome,
				leadId: row.leadId,
				reason: row.reason,
				renamedFrom: parsed.renamedFrom
			};
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			status = { phase: 'note', message: `Your payload was not run: ${reason}.` };
		}
	}

	function clearPasted() {
		if (status.phase === 'running') return;
		pasted = [];
		latest = null;
		show(runWith(payloads));
		status = { phase: 'note', message: 'Pasted payloads cleared.' };
	}

	// The button is never disabled, so it keeps focus; a press during a replay does nothing.
	// Pasted payloads run after the batch.
	async function replay() {
		if (status.phase === 'running') return;
		const all = [...payloads, ...pasted];
		status = { phase: 'running', shown: 0, total: all.length };
		rows = [];
		selected = null;
		await painted();
		try {
			const result = runWith(all);
			const total = result.rows.length;
			show({ rows: [], leads: result.leads });
			// Rows arrive in steps so progress can be followed; with reduced motion, all at once.
			if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
				for (let shown = STEP; shown < total; shown += STEP) {
					rows = result.rows.slice(0, shown);
					status = { phase: 'running', shown, total };
					await pause(PAUSE_MS);
				}
			}
			rows = result.rows;
			const count = (outcome: Row['outcome']) =>
				result.rows.filter((row) => row.outcome === outcome).length;
			status = {
				phase: 'done',
				total,
				leads: count('lead'),
				merged: count('merged'),
				rejected: count('rejected')
			};
		} catch (error) {
			status = { phase: 'error', message: error instanceof Error ? error.message : String(error) };
		}
	}
</script>

<svelte:head>
	<title>leadflow</title>
</svelte:head>

<h1>leadflow</h1>

<p>
	Every name, company and address in this batch is invented by a seeded generator in this
	repository. Nothing here describes a real person or company.
</p>

<button type="button" bind:this={button} onclick={replay}>
	Replay batch
</button>

<p role="status">{statusText(status)}</p>

<section aria-labelledby="paste-title">
	<h2 id="paste-title">Paste your own payload</h2>
	<p>
		Paste one JSON payload. It runs in this page only: it is not sent anywhere, not saved, and not
		part of the published numbers on the Reports page.
	</p>
	<details>
		<summary>Payload fields by source</summary>
		<p>
			A payload with no id, or with an id another payload already has, is shown under a new id
			such as pasted-1.
		</p>
		<table class="wrap">
			<caption>Fields each source accepts</caption>
			<thead>
				<tr>
					<th scope="col">Source</th>
					<th scope="col">Required</th>
					<th scope="col">Optional</th>
				</tr>
			</thead>
			<tbody>
				{#each FIELDS as entry (entry.source)}
					<tr>
						<th scope="row">{SOURCE_LABEL[entry.source]}</th>
						<td>{entry.required}</td>
						<td>{entry.optional}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p>An example, with invented values:</p>
		<pre>{EXAMPLE}</pre>
	</details>
	<label for="paste-text">Payload as JSON</label>
	<textarea id="paste-text" rows="8" spellcheck="false" autocomplete="off" bind:value={text}
	></textarea>
	<p>
		<button type="button" onclick={runPayload}>Run payload</button>
		<button type="button" onclick={clearPasted}>Clear pasted payloads</button>
	</p>
	{#if latest}
		<p>
			Latest pasted payload: lead {latest}
			<button type="button" onclick={() => (selected = leads.get(latest ?? '') ?? null)}>
				Open {latest}
			</button>
		</p>
	{/if}
</section>

<ScoringRules
	{scoring}
	onchange={(next) => (scoring = next)}
	onreject={(message) => (status = { phase: 'note', message })}
	onreset={() => {
		scoring = DEFAULT_SCORING;
		status = { phase: 'note', message: 'Scoring rules reset to the published values.' };
	}}
/>

<p>
	Payloads with the same email (ignoring capital letters, spaces around it and a +tag) are one
	person and are merged into one lead. When they are merged, each field is taken by source in this
	order: form, then product sign-up, then event list, then chat; between two payloads from the same
	source the earlier one wins. Leads whose company domain is the same (from the website, or from
	the email when no website is given) are shown as the same company and are not merged.
</p>

<p>
	Each lead is looked up by company domain in a bundled company table, scored, and routed to a team
	by segment and territory. Segment is by company size: under 100 employees is SMB, 100 to 999 is
	mid-market, 1,000 or more is enterprise. Territory is by country: US, CA and BR are Americas; GB,
	DE, FR, JP, AU and SG are EMEA and APAC. The lead's own country is used when it gives one,
	otherwise the company table's. Inside a team the owners take turns, in batch order. A lead whose
	company size or country is unknown goes to the Unassigned queue with the reason; no one is given
	it by default. A lead is a marketing-qualified lead (MQL) when its fit score plus its intent score
	is 50 or more. The bundled company table is deliberately incomplete and partly out of date: one
	company in eight is absent, one in eight has an old employee count, one in eight has an old
	country.
</p>

{#if edited && rows.length > 0}
	<p>
		These results were made with edited scoring rules. They are not the published numbers; the
		Reports page always uses the published rules.
	</p>
{/if}
{#if pasted.length > 0}
	<p>
		This table includes {pasted.length} pasted {pasted.length === 1 ? 'payload' : 'payloads'} at the
		end. Pasted payloads are not part of the published numbers on the Reports page.
	</p>
{/if}

<!-- Nine columns do not fit a narrow screen: the table scrolls inside this region, which the
     keyboard can reach, and the page itself never scrolls sideways. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroll" role="region" aria-labelledby="payloads-caption" tabindex="0">
	<table>
		<caption id="payloads-caption">Every payload in the batch, in order</caption>
		<thead>
			<tr>
				<th scope="col">#</th>
				<th scope="col">Payload</th>
				<th scope="col">Source</th>
				<th scope="col">Outcome</th>
				<th scope="col">Company</th>
				<th scope="col">Score</th>
				<th scope="col">Owner</th>
				<th scope="col">Lead</th>
				<th scope="col">Detail</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.payloadId)}
				<tr>
					<td>{row.index + 1}</td>
					<td>{row.payloadId}</td>
					<td>{SOURCE_LABEL[row.source as Source] ?? row.source}</td>
					<td>{OUTCOME_LABEL[row.outcome]}</td>
					<td class="detail">{company(row)}</td>
					<td>{scoreText(row)}</td>
					<td>{ownerText(row)}</td>
					<td>
						{#if row.leadId}
							<button type="button" onclick={() => (selected = leads.get(row.leadId ?? '') ?? null)}>
								Open {row.leadId}
							</button>
						{/if}
					</td>
					<td class="detail">{detail(row)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<LeadDialog
	lead={selected}
	onclose={() => (selected = null)}
	onopen={(id) => (selected = leads.get(id) ?? selected)}
/>

<style>
	button {
		padding: 0.25rem 0.75rem;
	}

	.scroll {
		overflow-x: auto;
	}

	table {
		border-collapse: collapse;
	}

	caption {
		text-align: left;
		padding-block: 0.25rem;
	}

	th,
	td {
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		text-align: left;
		vertical-align: top;
	}

	/* Long field names break rather than push a table past a narrow screen, whatever the font. */
	.detail,
	.wrap th,
	.wrap td {
		overflow-wrap: anywhere;
	}

	label,
	textarea {
		display: block;
	}

	textarea {
		width: 100%;
	}

	/* Long lines wrap, so nothing has to be scrolled sideways. */
	pre {
		background: var(--surface);
		padding: 0.5rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
