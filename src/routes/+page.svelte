<script lang="ts">
	import { run } from '#lib/core/pipeline.ts';
	import { SOURCE_LABEL, type Row, type Source } from '#lib/core/types.ts';
	import { payloads } from '#lib/data/batch.ts';
	import { painted } from '#lib/ui/painted.ts';
	import { statusText, type Status } from '#lib/ui/status.ts';

	const STEP = 60;
	const PAUSE_MS = 150;

	let status = $state.raw<Status>({ phase: 'idle', total: payloads.length });
	let rows = $state.raw<Row[]>([]);
	let emails = $state.raw(new Map<string, string>());
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Set once the page is interactive, so nothing presses a button that cannot answer yet.
	let button: HTMLButtonElement;

	$effect(() => {
		button.dataset.ready = '';
		// A pause still pending when the page is left never resumes.
		return () => clearTimeout(timer);
	});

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
		await painted();
		try {
			const result = run(payloads);
			const total = result.rows.length;
			emails = new Map(result.leads.map((lead) => [lead.id, lead.email]));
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
		{#each rows as row (row.payloadId)}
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
