<script lang="ts">
	import { run } from '#lib/core/pipeline.ts';
	import { TEAMS } from '#lib/core/route.ts';
	import { SOURCE_LABEL } from '#lib/core/types.ts';
	import { payloads } from '#lib/data/batch.ts';
	import { companyTable } from '#lib/data/company-table.ts';
	import { duplicateOf, labels } from '#lib/data/labels.ts';
	import committed from '#lib/data/results.json';
	import { buildReport, CAUSE_TEXT } from '#lib/report/report.ts';

	// Computed once, when the page is built and again when it loads, always from the committed
	// rules and the batch: the prerendered page already holds the numbers.
	const report = buildReport(run(payloads, companyTable), labels, duplicateOf);
	const matches = JSON.stringify(report) === JSON.stringify(committed);
	const { quality, scoring, routing, attribution } = report;
	const leads = routing.accuracy.of;

	const teamLabel = (id: string) => TEAMS.find((team) => team.id === id)?.label ?? 'Unassigned';
	const received = (id: string) => routing.byTeam.find((entry) => entry.team === id)?.received ?? 0;
	// The sum over the leads, then the value to one decimal place.
	const average = (sum: number, count: number) =>
		count === 0 ? '0 / 0' : `${sum} / ${count} (${(sum / count).toFixed(1)})`;

	// Set once the page is interactive, for the browser tests.
	let heading: HTMLHeadingElement;
	$effect(() => {
		heading.dataset.ready = '';
	});
</script>

<svelte:head>
	<title>Reports - leadflow</title>
</svelte:head>

<h1 bind:this={heading}>Reports</h1>

<p>
	Every name, company and address in this batch is invented by a seeded generator in this
	repository. Nothing here describes a real person or company.
</p>
<p>
	{matches
		? 'This run matches the committed results file.'
		: 'This run differs from the committed results file.'}
	These numbers always come from the committed rules and the batch of {quality.valid.of} payloads only.
</p>

<h2>Data quality</h2>
<ul>
	<li>Valid payloads: {quality.valid.count} of {quality.valid.of}</li>
	<li>Rejected payloads: {quality.rejected.count} of {quality.rejected.of}</li>
	<li>
		Duplicates merged: {quality.duplicatesMerged.count} of {quality.duplicatesMerged.of} duplicate payloads.
		A duplicate counts as merged when it is in the same lead as the payload it copies; one sent from
		another mailbox is another address and stays a separate lead.
	</li>
	<li>Enrichment hit rate: {quality.enrichmentHits.count} of {quality.enrichmentHits.of} leads</li>
	<li>
		Out-of-date enrichment values: {quality.staleHits.count} of {quality.staleHits.of} hits
		carried an employee count or a country that differs from the ground truth.
	</li>
	<li>
		Marketing-qualified leads: {scoring.mqls.count} of {scoring.mqls.of} leads, at a threshold of
		{scoring.threshold} points.
	</li>
</ul>
{#if quality.wronglyMerged.count > 0}
	<p>
		Wrongly merged: {quality.wronglyMerged.count} of {quality.wronglyMerged.of} merged payloads were
		not a copy of a payload in the lead they were merged into.
	</p>
{/if}

<table>
	<caption>Rejected payloads by reason</caption>
	<thead>
		<tr>
			<th scope="col">Reason</th>
			<th scope="col">Payloads</th>
		</tr>
	</thead>
	<tbody>
		{#each quality.rejectedByReason as entry (entry.reason)}
			<tr>
				<th scope="row">{entry.reason}</th>
				<td>{entry.count} of {quality.rejected.count}</td>
			</tr>
		{/each}
	</tbody>
</table>

<h2>Routing accuracy</h2>
<ul>
	<li>
		Routing accuracy: {routing.accuracy.count} of {routing.accuracy.of} leads reached the expected team
	</li>
	<li>Unassigned: {routing.unassigned.count} of {routing.unassigned.of} leads</li>
</ul>
<p>
	The expected team of a lead comes from the generator's ground truth (the company's real size and
	country) through a written policy, in a module the pipeline cannot read. The routing rules and
	the expected teams were fixed before the first measurement. Accuracy is measured on the team:
	the owner inside a team depends on the order of the batch. The pipeline sees only the payloads
	and a company table that is deliberately incomplete and partly out of date: one company in eight
	is absent, one in eight has an old employee count, one in eight has an old country.
</p>

<table>
	<caption>Routing accuracy by team</caption>
	<thead>
		<tr>
			<th scope="col">Team</th>
			<th scope="col">Reached this team</th>
			<th scope="col">Sent to this team</th>
		</tr>
	</thead>
	<tbody>
		{#each routing.byTeam as entry (entry.team)}
			<tr>
				<th scope="row">{teamLabel(entry.team)}</th>
				<td>{entry.correct} of {entry.expected}</td>
				<td>{entry.received} of {leads}</td>
			</tr>
		{/each}
	</tbody>
</table>

<p>A misroute is listed under the first cause that applies, in this order.</p>
<table>
	<caption>Misroutes by cause</caption>
	<thead>
		<tr>
			<th scope="col">Cause</th>
			<th scope="col">Leads</th>
		</tr>
	</thead>
	<tbody>
		{#each routing.causes as entry (entry.cause)}
			<tr>
				<th scope="row">{CAUSE_TEXT[entry.cause]}</th>
				<td>{entry.count} of {routing.misroutes.length}</td>
			</tr>
		{/each}
	</tbody>
</table>

<table>
	<caption>Leads that did not reach the expected team</caption>
	<thead>
		<tr>
			<th scope="col">Lead</th>
			<th scope="col">Expected team</th>
			<th scope="col">Routed to</th>
			<th scope="col">Cause</th>
		</tr>
	</thead>
	<tbody>
		{#each routing.misroutes as entry (entry.lead)}
			<tr>
				<th scope="row">{entry.lead}</th>
				<td>{teamLabel(entry.expected)}</td>
				<td>{teamLabel(entry.actual)}</td>
				<td>{CAUSE_TEXT[entry.cause]}</td>
			</tr>
		{/each}
	</tbody>
</table>

<table>
	<caption>Round-robin spread</caption>
	<thead>
		<tr>
			<th scope="col">Team</th>
			<th scope="col">Owner</th>
			<th scope="col">Leads</th>
		</tr>
	</thead>
	<tbody>
		{#each routing.roundRobin as entry (entry.team)}
			{#each entry.owners as owner (owner.owner)}
				<tr>
					<th scope="row">{teamLabel(entry.team)}</th>
					<td>{owner.owner}</td>
					<td>{owner.leads} of {received(entry.team)}</td>
				</tr>
			{/each}
		{/each}
	</tbody>
</table>

<h2>Source attribution</h2>
<p>
	A lead is credited to the source of its first payload in batch order, whatever came later. The
	average score is the sum of the leads' total scores over the leads.
</p>
<table>
	<caption>First-touch attribution by source</caption>
	<thead>
		<tr>
			<th scope="col">Source</th>
			<th scope="col">Leads</th>
			<th scope="col">MQLs</th>
			<th scope="col">Routed to a team</th>
			<th scope="col">Average score</th>
		</tr>
	</thead>
	<tbody>
		{#each attribution as entry (entry.source)}
			<tr>
				<th scope="row">{SOURCE_LABEL[entry.source]}</th>
				<td>{entry.leads} of {leads}</td>
				<td>{entry.mqls} of {entry.leads}</td>
				<td>{entry.routed} of {entry.leads}</td>
				<td>{average(entry.scoreSum, entry.leads)}</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	table {
		border-collapse: collapse;
		margin-block: 1rem;
	}

	caption {
		text-align: left;
		padding-block: 0.25rem;
		font-weight: bold;
	}

	th,
	td {
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		text-align: left;
		vertical-align: top;
		overflow-wrap: anywhere;
	}
</style>
