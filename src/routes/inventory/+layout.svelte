<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import Package from '@lucide/svelte/icons/package';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Flame from '@lucide/svelte/icons/flame';
	import Coins from '@lucide/svelte/icons/coins';

	let { data, children }: LayoutProps = $props();

	const pathname = $derived(page.url.pathname);
	const isStock = $derived(pathname.startsWith('/inventory/stock') || pathname === '/inventory');
	const isRecipes = $derived(pathname.startsWith('/inventory/recipes'));
	const isCosts = $derived(pathname.startsWith('/inventory/costs'));
	const isLosses = $derived(pathname.startsWith('/inventory/losses'));

	const businessSuffix = $derived.by(() => {
		const b = page.url.searchParams.get('business');
		return b ? `?business=${encodeURIComponent(b)}` : '';
	});
</script>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="inventory"
	title="Inventario"
	description="Artículos, recetas, costos operativos y mermas"
>
	<!-- Barra de Pestañas Unificada (solo visible en mobile/tablet; en desktop se usa el directorio del sidebar) -->
	<div class="sticky top-2 z-20 grid grid-cols-4 gap-1 rounded-2xl border border-border bg-card/95 p-1.5 shadow-xs backdrop-blur-md sm:inline-flex sm:w-auto sm:gap-1.5 lg:hidden">
		<a
			href={`/inventory/stock${businessSuffix}`}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors {isStock
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Package class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate sm:hidden">Stock</span>
			<span class="hidden sm:inline">Inventario</span>
		</a>

		<a
			href={`/inventory/recipes${businessSuffix}`}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors {isRecipes
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<GraphHub class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate">Recetas</span>
		</a>

		<a
			href={`/inventory/costs${businessSuffix}`}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors {isCosts
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Coins class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate sm:hidden">Costos</span>
			<span class="hidden sm:inline">Costos Operativos</span>
		</a>

		<a
			href={`/inventory/losses${businessSuffix}`}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors {isLosses
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Flame class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate">Mermas</span>
			{#if data.monthlyLossSummary.count > 0}
				<span
					class="hidden sm:inline rounded-full px-1.5 py-0.2 text-[10px] font-bold shrink-0 {isLosses
						? 'bg-primary-foreground/20 text-primary-foreground'
						: 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}"
				>
					{data.monthlyLossSummary.count}
				</span>
			{/if}
		</a>
	</div>

	{@render children()}
</AppShell>
