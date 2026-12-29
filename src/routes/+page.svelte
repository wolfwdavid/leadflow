<script lang="ts">
	import { run } from '#lib/core/pipeline.ts';
	import { TEAMS } from '#lib/core/route.ts';
	import { SOURCE_LABEL, type Lead, type Row, type Source } from '#lib/core/types.ts';
	import { payloads } from '#lib/data/batch.ts';
	import { companyTable } from '#lib/data/company-table.ts';
	import LeadDialog from '#lib/ui/LeadDialog.svelte';
	import { painted } from '#lib/ui/painted.ts';
	import { statusText, type Status } from '#lib/ui/status.ts';

	const STEP = 60;
	const PAUSE_MS = 150;
	const OUTCOME_LABEL: Record<Row['outcome'], string> = {
		lead: 'Lead',
		merged: 'Merged',
		rejected: 'Rejected'
	};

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

	// The button is never disabled, so it keeps focus; a press during a replay does nothing.
	async function replay() {
		if (status.phase === 'running') return;
		status = { phase: 'running', shown: 0, total: payloads.length };
		rows = [];
		selected = null;
		await painted();
		try {
			const result = run(payloads, companyTable);
			const total = result.rows.length;
			leads = new Map(result.leads.map((lead) => [lead.id, lead]));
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

<table>
	<caption>Every payload in the batch, in order</caption>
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

<LeadDialog lead={selected} onclose={() => (selected = null)} />

<style>
	button {
		padding: 0.25rem 0.75rem;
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

	.detail {
		overflow-wrap: anywhere;
	}
</style>
