<script lang="ts">
	import { FIELD_NAMES, SOURCE_LABEL, type FieldName, type Lead } from '#lib/core/types.ts';

	let { lead, onclose }: { lead: Lead | null; onclose: () => void } = $props();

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
		company: 'Company'
	};

	let dialog: HTMLDialogElement;

	// The native modal dialog keeps focus inside, closes on Escape and returns focus to the
	// button that opened it; none of that is written here.
	$effect(() => {
		if (lead && !dialog.open) dialog.showModal();
		else if (!lead && dialog.open) dialog.close();
	});
</script>

<dialog bind:this={dialog} aria-labelledby="lead-title" {onclose}>
	{#if lead}
		<h2 id="lead-title">Lead {lead.id}</h2>
		<form method="dialog">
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
					<li>{id}</li>
				{/each}
			</ul>
		{:else}
			<p>No other lead in this batch has this company domain.</p>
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
