<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import MrpPlannerWorkspace from './_components/mrp-planner-workspace.svelte';
	import { buildAddStockUrl } from '../inventory/_components/stock-add-url';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';

	let { data }: { data: PageData } = $props();

	function openAddStockForItem(item: Item, suggestedQty: number) {
		void goto(
			buildAddStockUrl({
				itemId: item.id,
				qty: suggestedQty,
				returnTo: '/planning',
				businessId: page.url.searchParams.get('business')
			})
		);
	}
</script>

<svelte:head>
	<title>Demanda y Planificación — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="planning"
	title="Demanda y Planificación"
	description="Proyección de demanda, explosión de materiales y compras"
>
	{#if data.capabilities.canViewProduction && data.capabilities.canPlanMrp}
		<div class="mb-4 inline-flex flex-wrap rounded-xl border border-border bg-card p-1 w-fit">
			<a
				href="/planning"
				class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs"
			>
				<Boxes class="size-3.5" />
				<span>Demanda y Planificación</span>
			</a>
			<a
				href="/production"
				class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
			>
				<Factory class="size-3.5" />
				<span>Órdenes de Producción</span>
			</a>
		</div>
	{/if}

	<MrpPlannerWorkspace
		businessId={data.activeBusiness.id}
		items={data.items}
		recipeLines={data.recipeLines}
		salesProducts={data.allSalesProducts}
		orders={data.orders}
		openProductionOrders={data.openProductionOrders}
		capabilities={data.capabilities}
		onOpenAddStock={data.capabilities.canManageStock ? openAddStockForItem : undefined}
	/>
</AppShell>
