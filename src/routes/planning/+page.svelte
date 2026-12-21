<script lang="ts">
	import type { PageData } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import MrpPlannerWorkspace from './_components/mrp-planner-workspace.svelte';
	import AddStockModal from '../inventory/_components/modals/add-stock-modal.svelte';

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
	<title>Planificación MRP — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="planning"
	title="Planificación MRP"
	description="Proyección de demanda, explosión de materiales y compras"
>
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
