<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import ProductionOrdersWorkspace from './_components/production-orders-workspace.svelte';
	import ViewRecipeModal from '../inventory/_components/modals/view-recipe-modal.svelte';
	import AddStockModal from '../inventory/_components/modals/add-stock-modal.svelte';

	let { data }: { data: PageData } = $props();

	let showViewRecipeModal = $state(false);
	let viewingRecipeItemId = $state<string | null>(null);
	const viewingRecipeItem = $derived(
		viewingRecipeItemId ? (data.items.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);

	let showAddStockModal = $state(false);
	let selectedStockItemId = $state<string | null>(null);
	let selectedStockSuggestedQty = $state<number | ''>('');
	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items.find((i) => i.id === selectedStockItemId) ?? null) : null
	);

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	function openAddStockForItem(item: Item, suggestedQty: number) {
		selectedStockItemId = item.id;
		selectedStockSuggestedQty = suggestedQty > 0 ? suggestedQty : '';
		showAddStockModal = true;
	}
</script>

<svelte:head>
	<title>Producción — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="production"
	title="Producción"
	description="Cola Bottom-Up de elaboración, componentes consolidados y carga de stock"
>
	<ProductionOrdersWorkspace
		businessId={data.activeBusiness.id}
		items={data.items}
		recipeLines={data.recipeLines}
		productionOrders={data.productionOrders}
		capabilities={data.capabilities}
		initialBatchFilter={data.initialBatchFilter}
		initialNewItemId={data.initialNewItemId}
		onViewRecipe={openViewRecipeModal}
		onOpenAddStock={data.capabilities.canManageStock ? openAddStockForItem : undefined}
	/>

	<ViewRecipeModal
		bind:open={showViewRecipeModal}
		item={viewingRecipeItem}
		recipeSummary={viewingRecipeItem ? data.recipeSummaries[viewingRecipeItem.id] : undefined}
		showCosts={data.capabilities.canViewCosts}
		onClose={() => {
			viewingRecipeItemId = null;
		}}
		onOpenRecipeStructure={data.capabilities.canManageRecipes
			? (itemId) => goto(`/inventory?tab=recipes&item=${encodeURIComponent(itemId)}`)
			: undefined}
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
			onOpenRecipeStructure={data.capabilities.canManageRecipes
				? (itemId) => goto(`/inventory?tab=recipes&item=${encodeURIComponent(itemId)}`)
				: undefined}
			onClose={() => {
				showAddStockModal = false;
				selectedStockItemId = null;
				selectedStockSuggestedQty = '';
			}}
		/>
	{/if}
</AppShell>
