<script lang="ts">
	import { goto, replaceState } from '$app/navigation';
	import type { PageData } from './$types';
	import type { ReplenishmentMode } from '#lib/features/items/domain/item.entity';

	import RecipesSection from '../_components/sections/recipes-section.svelte';
	import NewItemModal from '../_components/modals/new-item-modal.svelte';
	import AddRecipeLineModal from '../_components/modals/add-recipe-line-modal.svelte';
	import EditRecipeItemModal from '../_components/modals/edit-recipe-item-modal.svelte';
	import EditRecipeCostsModal from '../_components/modals/edit-recipe-costs-modal.svelte';

	let { data }: { data: PageData } = $props();

	let showNewItemModal = $state(false);
	let newItemInitialMode = $state<ReplenishmentMode>('make');
	let showAddRecipeLineModal = $state(false);
	let showEditRecipeItemModal = $state(false);
	let showEditRecipeCostsModal = $state(false);
	let selectedItemId = $state<string | null>(null);

	const selectedRoot = $derived(
		(selectedItemId
			? data.items.find((i) => i.id === selectedItemId && i.replenishmentMode !== 'buy')
			: null) ??
			(data.selectedRecipeTree?.rootItem?.replenishmentMode !== 'buy'
				? data.selectedRecipeTree?.rootItem
				: null) ??
			data.items.find((i) => i.replenishmentMode !== 'buy') ??
			null
	);

	const availableComponentsForSelected = $derived(
		data.items.filter((item) => item.id !== selectedRoot?.id)
	);

	function selectCatalogItem(itemId: string) {
		selectedItemId = itemId;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			url.searchParams.set('item', itemId);
			replaceState(url, {});
		}
	}

	const existingItemCodes = $derived(data.items.map((i) => i.code));
</script>

<svelte:head>
	<title>Recetas — {data.activeBusiness.name}</title>
</svelte:head>

<RecipesSection
	items={data.items}
	recipeSummaries={data.recipeSummaries}
	businessId={data.activeBusiness.id}
	bind:selectedItemId
	onOpenNewPrepared={() => {
		newItemInitialMode = 'make';
		showNewItemModal = true;
	}}
	onEditItem={() => (showEditRecipeItemModal = true)}
	onEditCosts={() => (showEditRecipeCostsModal = true)}
	onAddLine={() => (showAddRecipeLineModal = true)}
/>

<NewItemModal
	bind:open={showNewItemModal}
	formData={data.createItemForm}
	businessId={data.activeBusiness.id}
	existingCodes={existingItemCodes}
	initialMode={newItemInitialMode}
	onClose={() => {}}
	onSuccess={(createdId) => {
		if (createdId) {
			selectCatalogItem(createdId);
		}
	}}
/>

<AddRecipeLineModal
	bind:open={showAddRecipeLineModal}
	formData={data.addRecipeLineForm}
	parentItem={selectedRoot}
	businessId={data.activeBusiness.id}
	availableComponents={availableComponentsForSelected}
	onClose={() => {}}
/>

<EditRecipeItemModal
	bind:open={showEditRecipeItemModal}
	formData={data.editRecipeItemForm}
	item={selectedRoot}
	businessId={data.activeBusiness.id}
	onClose={() => {}}
/>

<EditRecipeCostsModal
	bind:open={showEditRecipeCostsModal}
	formData={data.recipeCostsForm}
	item={selectedRoot}
	businessSettings={data.activeBusiness.settings}
	businessId={data.activeBusiness.id}
	onClose={() => {}}
	onOpenCostsConfig={() => {
		showEditRecipeCostsModal = false;
		goto('/inventory/costs');
	}}
/>
