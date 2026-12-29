<script lang="ts">
	import { run } from '#lib/core/pipeline.ts';
	import { SOURCE_LABEL, type RunResult, type Source } from '#lib/core/types.ts';
	import { payloads } from '#lib/data/batch.ts';

	let result = $state.raw<RunResult | undefined>();
	let emails = $derived(new Map(result?.leads.map((lead) => [lead.id, lead.email])));
	let status = $derived.by(() => {
		if (!result) return `Press Replay batch to run the ${payloads.length} payloads.`;
		const count = (outcome: string) =>
			result!.rows.filter((row) => row.outcome === outcome).length;
		return `Replay finished: ${result.rows.length} payloads, ${count('lead')} leads, ${count('rejected')} rejected.`;
	});
	// Set once the page is interactive, so nothing presses a button that cannot answer yet.
	let button: HTMLButtonElement;

	$effect(() => {
		button.dataset.ready = '';
	});
</script>

<svelte:head>
	<title>leadflow</title>
</svelte:head>

<h1>leadflow</h1>

<p>
	Every name, company and address in this batch is invented by a seeded generator in this
	repository. Nothing here describes a real person or company.
</p>

<button type="button" bind:this={button} onclick={() => (result = run(payloads))}>
	Replay batch
</button>

<p role="status">{status}</p>

<table>
	<caption>Every payload in the batch, in order</caption>
	<thead>
		<tr>
			<th scope="col">#</th>
			<th scope="col">Payload</th>
			<th scope="col">Source</th>
			<th scope="col">Outcome</th>
			<th scope="col">Detail</th>
		</tr>
	</thead>
	<tbody>
		{#each result?.rows ?? [] as row (row.payloadId)}
			<tr>
				<td>{row.index + 1}</td>
				<td>{row.payloadId}</td>
				<td>{SOURCE_LABEL[row.source as Source] ?? row.source}</td>
				<td>{row.outcome === 'lead' ? 'Lead' : 'Rejected'}</td>
				<td class="detail">{row.outcome === 'lead' ? emails.get(row.leadId ?? '') : row.reason}</td>
			</tr>
		{/each}
	</tbody>
</table>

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
