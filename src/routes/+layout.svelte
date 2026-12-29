<script lang="ts">
	import { resolve } from '$app/paths';
	import favicon from '#lib/assets/favicon.svg';
	import '#lib/ui/theme.css';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<a href="#main">Skip to main content</a>

<nav aria-label="Pages">
	<a href={resolve('/')}>Console</a>
	<a href={resolve('/reports')}>Reports</a>
</nav>

<main id="main" tabindex="-1">
	{@render children()}
</main>
