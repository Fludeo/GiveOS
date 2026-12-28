<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import RecipeCatalogSidebar, {
		type RecipeSummaryData
	} from './recipe-catalog-sidebar.svelte';
	import RecipeDetailPanel from './recipe-detail-panel.svelte';

	interface Props {
		items: Item[];
		recipeSummaries: Record<string, RecipeSummaryData>;
		businessId: string;
		selectedItemId?: string | null;
		onOpenNewPrepared?: () => void;
		onEditItem: () => void;
		onEditCosts?: () => void;
		onAddLine: () => void;
	}

	let {
		items,
		recipeSummaries,
		businessId,
		selectedItemId = $bindable(null),
		onOpenNewPrepared,
		onEditItem,
		onEditCosts,
		onAddLine
	}: Props = $props();

	let recipeSearchQuery = $state(readUrlParam('q') ?? '');
	let catalogPage = $state(1);
	let catalogPageSize = $state(8);
	let recipeTablePage = $state(1);
	let recipeTablePageSize = $state(8);

	// Navegación en 2 pasos en mobile (< lg): false = Catálogo de elaboraciones, true = Detalle de receta
	let mobileShowDetail = $state(Boolean(selectedItemId));

	$effect(() => {
		if (selectedItemId) {
			mobileShowDetail = true;
		}
	});

	$effect(() => {
		syncUrlParams({
			item: selectedItemId || null,
			q: recipeSearchQuery.trim() || null
		});
	});

	const filteredRecipeCatalog = $derived(
		items
			.filter((item) => item.replenishmentMode === 'make' || item.replenishmentMode === 'both')
			.filter((item) => {
				if (recipeSearchQuery.trim()) {
					const q = recipeSearchQuery.toLowerCase().trim();
					return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
				}
				return true;
			})
	);

	$effect(() => {
		void recipeSearchQuery;
		catalogPage = 1;
	});

	const paginatedCatalogItems = $derived(
		filteredRecipeCatalog.slice(
			(catalogPage - 1) * catalogPageSize,
			catalogPage * catalogPageSize
		)
	);

	const selectedRoot = $derived(
		(selectedItemId
			? items.find(
					(i) =>
						i.id === selectedItemId &&
						(i.replenishmentMode === 'make' || i.replenishmentMode === 'both')
				)
			: null) ??
			filteredRecipeCatalog[0] ??
			null
	);

	const selectedTree = $derived.by(() => {
		if (!selectedRoot) return null;
		const summary = recipeSummaries[selectedRoot.id];
		return {
			rootItem: selectedRoot,
			nodes: summary?.nodes ?? [],
			estimatedTotalCost: summary?.estimatedTotalCost ?? selectedRoot.referenceCost,
			estimatedUnitCost: summary?.estimatedUnitCost ?? 0,
			ingredientTotalCost: summary?.ingredientTotalCost,
			operationalTotalCost: summary?.operationalTotalCost ?? 0,
			activeMinutes: summary?.activeMinutes ?? selectedRoot.prepTimeMinutes ?? 0,
			passiveMinutes: summary?.passiveMinutes ?? selectedRoot.passiveTimeMinutes ?? 0
		};
	});

	$effect(() => {
		void selectedRoot?.id;
		recipeTablePage = 1;
	});

	const availableComponentsForSelected = $derived(
		items.filter((item) => item.id !== selectedRoot?.id)
	);

	function selectCatalogItem(itemId: string) {
		selectedItemId = itemId;
		mobileShowDetail = true;
		const idx = filteredRecipeCatalog.findIndex((i) => i.id === itemId);
		if (idx !== -1) {
			catalogPage = Math.floor(idx / catalogPageSize) + 1;
		}
	}
</script>

<div class="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
	<RecipeCatalogSidebar
		visibleOnMobile={!mobileShowDetail}
		filteredItems={filteredRecipeCatalog}
		paginatedItems={paginatedCatalogItems}
		{recipeSummaries}
		selectedRootId={selectedRoot?.id ?? null}
		bind:searchQuery={recipeSearchQuery}
		bind:currentPage={catalogPage}
		bind:pageSize={catalogPageSize}
		onSelectItem={selectCatalogItem}
		{onOpenNewPrepared}
	/>

	<RecipeDetailPanel
		visibleOnMobile={mobileShowDetail}
		{businessId}
		catalogCount={filteredRecipeCatalog.length}
		{selectedRoot}
		{selectedTree}
		canAddIngredient={availableComponentsForSelected.length > 0}
		bind:recipeTablePage
		bind:recipeTablePageSize
		onBackToCatalog={() => (mobileShowDetail = false)}
		onSelectCatalogItem={selectCatalogItem}
		{onEditItem}
		{onEditCosts}
		{onAddLine}
	/>
</div>
