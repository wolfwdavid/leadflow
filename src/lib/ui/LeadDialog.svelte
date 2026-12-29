<script lang="ts">
	import { TEAMS } from '#lib/core/route.ts';
	import { FIELD_NAMES, SOURCE_LABEL, type FieldName, type Lead } from '#lib/core/types.ts';

	let {
		lead,
		onclose,
		onopen
	}: { lead: Lead | null; onclose: () => void; onopen: (id: string) => void } = $props();

	const FIELD_LABEL: Record<FieldName, string> = {
		name: 'Name',
		company: 'Company',
		website: 'Website',
		title: 'Job title',
		country: 'Country'
	};
	const STEP_LABEL: Record<string, string> = {
		intake: 'Intake',
		match: 'Match by email',
		merge: 'Merge fields',
		company: 'Company',
		enrich: 'Enrichment',
		score: 'Score',
		route: 'Routing'
	};
	const REGION_LABEL = { amer: 'Americas', emea: 'EMEA', apac: 'APAC' };

	const team = $derived(TEAMS.find((candidate) => candidate.id === lead?.routing.team));

	let dialog: HTMLDialogElement;
	let title = $state<HTMLHeadingElement>();
	// The lead on show while the dialog is open.
	let shown: string | null = null;

	// The native modal dialog keeps focus inside, closes on Escape and returns focus to the
	// button that opened it; none of that is written here.
	$effect(() => {
		if (lead && !dialog.open) dialog.showModal();
		else if (!lead && dialog.open) dialog.close();
		// Another lead opened from inside the dialog: the button that was pressed is gone, so focus
		// goes to the heading and never falls back to the page. The dialog itself stays open, so
		// closing it still returns focus to the button that first opened it.
		if (lead && shown !== null && shown !== lead.id) title?.focus();
		shown = lead?.id ?? null;
	});
</script>

<!-- The browser sends `close` a frame after the dialog has closed. Escape and the Close button
     tell the page at once, so an Open pressed inside that frame is not lost, and a late `close`
     for a dialog that has been opened again is ignored. -->
<dialog
	bind:this={dialog}
	aria-labelledby="lead-title"
	oncancel={onclose}
	onclose={() => {
		if (!dialog.open) onclose();
	}}
>
	{#if lead}
		<h2 id="lead-title" tabindex="-1" bind:this={title}>Lead {lead.id}</h2>
		<form method="dialog" onsubmit={onclose}>
			<button>Close</button>
		</form>

		<p>Email: {lead.email}</p>
		<p>
			Payloads: {lead.payloads
				.map((record) => `${record.payloadId} (${SOURCE_LABEL[record.source]})`)
				.join(', ')}
		</p>
		<p>
			Each field is taken by source in this order: form, then product sign-up, then event list,
			then chat; between two payloads from the same source the earlier one wins.
		</p>

		<table>
			<caption>Fields and where they came from</caption>
			<thead>
				<tr>
					<th scope="col">Field</th>
					<th scope="col">Value</th>
					<th scope="col">From payload</th>
				</tr>
			</thead>
			<tbody>
				{#each FIELD_NAMES as name (name)}
					{#if lead.fields[name]}
						<tr>
							<th scope="row">{FIELD_LABEL[name]}</th>
							<td>{lead.fields[name].value}</td>
							<td>{lead.fields[name].from}</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>

		<h3 id="lead-company">Same company</h3>
		<p>
			{lead.domain}, {lead.domainFrom === 'website' ? 'from the website' : 'from the email address'}.
		</p>
		{#if lead.sameCompany.length > 0}
			<p>Other leads with this company domain, not merged with this one:</p>
			<ul aria-labelledby="lead-company">
				{#each lead.sameCompany as id (id)}
					<li><button type="button" onclick={() => onopen(id)}>Open {id}</button></li>
				{/each}
			</ul>
		{:else}
			<p>No other lead in this batch has this company domain.</p>
		{/if}

		<h3>Enrichment</h3>
		{#if lead.enrichment.hit}
			<ul>
				<li>Company: {lead.enrichment.company}</li>
				<li>Employees: {lead.enrichment.employees}</li>
				<li>Industry: {lead.enrichment.industry}</li>
				<li>Country: {lead.enrichment.country}</li>
				<li>
					Region: {lead.enrichment.region ? REGION_LABEL[lead.enrichment.region] : 'unknown'}
				</li>
			</ul>
		{:else}
			<p>
				No record for {lead.domain} in the company table. The lead carries on without company size
				or industry.
			</p>
		{/if}

		<h3>Score</h3>
		<p>
			Fit {lead.score.fit}, intent {lead.score.intent}, total {lead.score.total}. A lead is a
			marketing-qualified lead at {lead.score.threshold} or more: this one {lead.score.mql
				? 'is'
				: 'is not'}.
		</p>
		{#if lead.score.fired.length > 0}
			<table>
				<caption>Scoring rules that fired</caption>
				<thead>
					<tr>
						<th scope="col">Rule</th>
						<th scope="col">Kind</th>
						<th scope="col">Fired on</th>
						<th scope="col">Points</th>
					</tr>
				</thead>
				<tbody>
					{#each lead.score.fired as rule (rule.id)}
						<tr>
							<th scope="row">{rule.label}</th>
							<td>{rule.kind === 'fit' ? 'Fit' : 'Intent'}</td>
							<td>{rule.value}</td>
							<td>{rule.points}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p>No scoring rule fired.</p>
		{/if}

		<h3>Owner</h3>
		{#if lead.routing.team === 'unassigned'}
			<p data-owner>Unassigned: {lead.routing.reason}. No owner is given by default.</p>
		{:else}
			<p data-owner>
				Owner: {lead.routing.owner}, {team?.label}. {lead.routing.rule}. The team had been given
				{lead.routing.assignedBefore}
				{lead.routing.assignedBefore === 1 ? 'lead' : 'leads'} before this one. Its owners take turns
				in this order: {team?.owners.join(', ')}.
			</p>
		{/if}

		<h3 id="lead-timeline">Timeline</h3>
		<ol aria-labelledby="lead-timeline">
			{#each lead.steps as step, position (position)}
				<li>
					<h4>
						{STEP_LABEL[step.name] ?? step.name}
						{step.name === 'intake' || step.name === 'match' ? step.payloadId : ''}
					</h4>
					<dl>
						<dt>Input</dt>
						<dd><pre>{JSON.stringify(step.input, null, 2)}</pre></dd>
						<dt>Output</dt>
						<dd><pre>{JSON.stringify(step.output, null, 2)}</pre></dd>
					</dl>
				</li>
			{/each}
		</ol>
	{/if}
</dialog>

<style>
	dialog {
		background: var(--bg);
		color: var(--text);
		border: 1px solid var(--border);
		box-sizing: border-box;
		max-width: min(60rem, 100%);
	}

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
		overflow-wrap: anywhere;
	}

	dd {
		margin-inline-start: 0;
	}

	/* Long lines wrap, so nothing has to be scrolled sideways. */
	pre {
		background: var(--surface);
		margin-block: 0.25rem;
		padding: 0.5rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
