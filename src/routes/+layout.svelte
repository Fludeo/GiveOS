<script lang="ts">
	import './layout.css';
	import { navigating } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import Toaster from '#lib/components/ui/toast/toaster.svelte';
	import { pwaStore } from '#lib/pwa.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	$effect(() => {
		return pwaStore.init();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if navigating.to}
	<div
		class="pointer-events-none fixed inset-x-0 top-0 z-[110] h-0.5 overflow-hidden bg-primary/20"
		role="progressbar"
		aria-label="Cargando página"
	>
		<div class="h-full w-1/3 bg-primary animate-nav-progress"></div>
	</div>
{/if}

<Toaster />
{@render children()}
