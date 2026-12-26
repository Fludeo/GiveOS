<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import type { Item, ReplenishmentMode } from '#lib/features/items/domain/item.entity';

	import StockSection from '../_components/sections/stock-section.svelte';
	import AddStockModal from '../_components/modals/add-stock-modal.svelte';
	import DiscardStockModal from '../_components/modals/discard-stock-modal.svelte';
	import AdjustItemModal from '../_components/modals/adjust-item-modal.svelte';
	import NewItemModal from '../_components/modals/new-item-modal.svelte';
	import ViewRecipeModal from '../_components/modals/view-recipe-modal.svelte';

	let { data }: { data: PageData } = $props();

	let showNewItemModal = $state(false);
	let newItemInitialMode = $state<ReplenishmentMode>('buy');

	function openNewItemModal(mode: ReplenishmentMode = 'buy') {
		newItemInitialMode = mode;
		showNewItemModal = true;
	}

	let showAddStockModal = $state(false);
	let selectedStockItemId = $state<string | null>(null);
	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items.find((i) => i.id === selectedStockItemId) ?? null) : null
	);

	function openAddStockModal(item: Item) {
		selectedStockItemId = item.id;
		showAddStockModal = true;
	}

	let showDiscardStockModal = $state(false);
	let discardingItemId = $state<string | null>(null);
	const discardingItem = $derived(
		discardingItemId ? (data.items.find((i) => i.id === discardingItemId) ?? null) : null
	);

	function openDiscardStockModal(item: Item) {
		discardingItemId = item.id;
		showDiscardStockModal = true;
	}

	let showAdjustItemModal = $state(false);
	let adjustItemId = $state<string | null>(null);
	const adjustingItem = $derived(
		adjustItemId ? (data.items.find((i) => i.id === adjustItemId) ?? null) : null
	);

	function openAdjustModal(item: Item) {
		adjustItemId = item.id;
		showAdjustItemModal = true;
	}

	let showViewRecipeModal = $state(false);
	let viewingRecipeItemId = $state<string | null>(null);
	const viewingRecipeItem = $derived(
		viewingRecipeItemId ? (data.items.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	function openRecipeStructure(itemId: string) {
		goto(`/inventory/recipes?item=${encodeURIComponent(itemId)}`);
	}

	const existingItemCodes = $derived(data.items.map((i) => i.code));
</script>

<svelte:head>
	<title>Inventario — {data.activeBusiness.name}</title>
</svelte:head>

<StockSection
	items={data.items}
	recipeSummaries={data.recipeSummaries}
	restockItemId={data.restockItemId}
	monthlyLossSummary={data.monthlyLossSummary}
	rawMaterialAtpMap={data.rawMaterialAtpMap}
	canCreateProductionOrder={data.canAccessProduction}
	onOpenNewItem={() => openNewItemModal('buy')}
	onOpenAddStock={openAddStockModal}
	onOpenDiscard={openDiscardStockModal}
	onOpenAdjust={openAdjustModal}
	onSelectCatalogItem={openRecipeStructure}
	onViewRecipe={openViewRecipeModal}
	onOpenLosses={() => goto('/inventory/losses')}
/>

<NewItemModal
	bind:open={showNewItemModal}
	formData={data.createItemForm}
	businessId={data.activeBusiness.id}
	existingCodes={existingItemCodes}
	initialMode={newItemInitialMode}
	onClose={() => {}}
/>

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
	onClose={() => {
		selectedStockItemId = null;
	}}
	onOpenRecipeStructure={openRecipeStructure}
/>

<DiscardStockModal
	bind:open={showDiscardStockModal}
	item={discardingItem}
	businessId={data.activeBusiness.id}
	estimatedUnitCost={discardingItem
		? (data.recipeSummaries[discardingItem.id]?.estimatedUnitCost ?? 0)
		: 0}
	onClose={() => {
		discardingItemId = null;
	}}
/>

<AdjustItemModal
	bind:open={showAdjustItemModal}
	formData={data.adjustItemForm}
	item={adjustingItem}
	businessId={data.activeBusiness.id}
	onClose={() => {
		adjustItemId = null;
	}}
/>

<ViewRecipeModal
	bind:open={showViewRecipeModal}
	item={viewingRecipeItem}
	recipeSummary={viewingRecipeItem ? data.recipeSummaries[viewingRecipeItem.id] : undefined}
	onClose={() => {
		viewingRecipeItemId = null;
	}}
	onOpenRecipeStructure={openRecipeStructure}
/>
