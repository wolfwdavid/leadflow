<script lang="ts">
	import { parseWhole } from '#lib/core/input.ts';
	import { RULES } from '#lib/core/score.ts';
	import type { RuleId, ScoringConfig } from '#lib/core/types.ts';

	let {
		scoring,
		onchange,
		onreject,
		onreset
	}: {
		scoring: ScoringConfig;
		onchange: (next: ScoringConfig) => void;
		onreject: (message: string) => void;
		onreset: () => void;
	} = $props();

	// A text field, not a number field: what was typed can be read and refused in words.
	// A refused value puts the previous one back; the config passed in is never changed.
	function setPoints(event: Event, id: RuleId, label: string) {
		const field = event.currentTarget as HTMLInputElement;
		const value = parseWhole(field.value, 100);
		field.value = String(value ?? scoring.points[id]);
		if (value === null) {
			onreject(
				`Points must be a whole number from 0 to 100; ${label} stays at ${scoring.points[id]}.`
			);
		} else {
			onchange({ ...scoring, points: { ...scoring.points, [id]: value } });
		}
	}

	function setThreshold(event: Event) {
		const field = event.currentTarget as HTMLInputElement;
		const value = parseWhole(field.value, 200);
		field.value = String(value ?? scoring.threshold);
		if (value === null) {
			onreject(
				`The threshold must be a whole number from 0 to 200; it stays at ${scoring.threshold}.`
			);
		} else {
			onchange({ ...scoring, threshold: value });
		}
	}
</script>

<details>
	<summary>Scoring rules</summary>
	<p>
		Changing these affects this page only, from the next replay on. The Reports page always uses
		the published rules.
	</p>
	<table>
		<caption>Scoring rules</caption>
		<thead>
			<tr>
				<th scope="col">Rule</th>
				<th scope="col">Kind</th>
				<th scope="col">Points</th>
			</tr>
		</thead>
		<tbody>
			{#each RULES as rule (rule.id)}
				<tr>
					<th scope="row">{rule.label}</th>
					<td>{rule.kind === 'fit' ? 'Fit' : 'Intent'}</td>
					<td>
						<input
							inputmode="numeric"
							autocomplete="off"
							size="4"
							aria-label="Points for {rule.label}"
							value={scoring.points[rule.id]}
							onchange={(event) => setPoints(event, rule.id, rule.label)}
						/>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p>
		<label>
			Threshold
			<input
				inputmode="numeric"
				autocomplete="off"
				size="4"
				value={scoring.threshold}
				onchange={setThreshold}
			/>
		</label>
		A lead is a marketing-qualified lead when its total is the threshold or more.
	</p>
	<button type="button" onclick={onreset}>Reset rules</button>
</details>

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
		/* A long rule label breaks rather than push the table past a narrow screen. */
		overflow-wrap: anywhere;
	}
</style>
