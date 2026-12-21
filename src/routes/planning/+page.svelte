<script lang="ts">
	import type { PageData } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import MrpPlannerWorkspace from './_components/mrp-planner-workspace.svelte';
	import AddStockModal from '../inventory/_components/modals/add-stock-modal.svelte';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';

	let { data }: { data: PageData } = $props();

	let showAddStockModal = $state(false);
	let selectedStockItemId = $state<string | null>(null);
	let selectedStockSuggestedQty = $state<number | ''>('');

	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items.find((i) => i.id === selectedStockItemId) ?? null) : null
	);

	function openAddStockForItem(item: Item, suggestedQty: number) {
		selectedStockItemId = item.id;
		selectedStockSuggestedQty = suggestedQty > 0 ? suggestedQty : '';
		showAddStockModal = true;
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

	{#if data.capabilities.canManageStock}
		<AddStockModal
			bind:open={showAddStockModal}
			formData={data.addStockBatchForm}
			item={selectedStockItem}
			businessId={data.activeBusiness.id}
			allItems={data.items}
			recipeSummary={selectedStockItem ? data.recipeSummaries[selectedStockItem.id] : undefined}
			recipeSummaries={data.recipeSummaries}
			estimatedUnitCost={selectedStockItem
				? (data.recipeSummaries[selectedStockItem.id]?.estimatedUnitCost ?? 0)
				: 0}
			initialQty={selectedStockSuggestedQty}
			onClose={() => {
				showAddStockModal = false;
				selectedStockItemId = null;
				selectedStockSuggestedQty = '';
			}}
		/>
	{/if}
</AppShell>
