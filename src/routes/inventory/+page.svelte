<script lang="ts">
	import { replaceState } from '$app/navigation';
	import type { PageData } from './$types';
	import type { Item, ReplenishmentMode } from '#lib/features/items/domain/item.entity';
	import type { StockLoss } from '#lib/features/items/domain/stock-loss.entity';
	import {
		generateNextSalesProductCode,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import Package from '@lucide/svelte/icons/package';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Tag from '@lucide/svelte/icons/tag';
	import Flame from '@lucide/svelte/icons/flame';
	import Coins from '@lucide/svelte/icons/coins';

	// Componentes Modulares por Sección
	import StockSection from './_components/sections/stock-section.svelte';
	import RecipesSection from './_components/sections/recipes-section.svelte';
	import OperationalCostsSection from './_components/sections/operational-costs-section.svelte';
	import ProductsSection from './_components/sections/products-section.svelte';
	import LossesSection from './_components/sections/losses-section.svelte';

	// Modales Modulares
	import AddStockModal from './_components/modals/add-stock-modal.svelte';
	import DiscardStockModal from './_components/modals/discard-stock-modal.svelte';
	import AdjustItemModal from './_components/modals/adjust-item-modal.svelte';
	import DeleteItemModal from './_components/modals/delete-item-modal.svelte';
	import NewItemModal from './_components/modals/new-item-modal.svelte';
	import AddRecipeLineModal from './_components/modals/add-recipe-line-modal.svelte';
	import EditRecipeItemModal from './_components/modals/edit-recipe-item-modal.svelte';
	import EditRecipeCostsModal from './_components/modals/edit-recipe-costs-modal.svelte';
	import ViewRecipeModal from './_components/modals/view-recipe-modal.svelte';
	import NewSalesProductModal from './_components/modals/new-sales-product-modal.svelte';
	import EditSalesProductModal from './_components/modals/edit-sales-product-modal.svelte';
	import DeleteSalesProductModal from './_components/modals/delete-sales-product-modal.svelte';

	type InventoryTab = 'stock' | 'recipes' | 'costs' | 'products' | 'losses';
	type MonthlyLossSummary = { totalLossCost: number; count: number; periodKey: string };
	interface RawMaterialAtpInfo {
		activeStock: number;
		committedQty: number;
		availableToPromise: number;
	}

	let { data }: { data: PageData } = $props();

	const inventoryData = $derived(
		data as PageData & {
			initialTab: InventoryTab;
			stockLosses?: StockLoss[];
			monthlyLossSummary?: MonthlyLossSummary;
			rawMaterialAtpMap?: Record<string, RawMaterialAtpInfo>;
		}
	);
	const stockLosses = $derived<StockLoss[]>(inventoryData.stockLosses ?? []);
	const monthlyLossSummary = $derived<MonthlyLossSummary>(
		inventoryData.monthlyLossSummary ?? { totalLossCost: 0, count: 0, periodKey: '' }
	);
	const rawMaterialAtpMap = $derived<Record<string, RawMaterialAtpInfo>>(
		inventoryData.rawMaterialAtpMap ?? {}
	);

	// Pestaña activa: 'stock' (Inventario) | 'recipes' (Recetas) | 'costs' (Costos Operativos) | 'products' (Productos de Venta) | 'losses' (Mermas)
	let activeTab = $state<InventoryTab | null>(null);
	let lastInitialTab = $state<InventoryTab | null>(null);
	$effect(() => {
		const next = inventoryData.initialTab;
		if (next !== lastInitialTab) {
			lastInitialTab = next;
			activeTab = next;
		}
	});
	const currentTab = $derived<InventoryTab>(activeTab ?? inventoryData.initialTab);

	function switchTab(tab: InventoryTab) {
		activeTab = tab;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			url.searchParams.set('tab', tab);
			replaceState(url, {});
		}
	}

	// =========================================================================
	// ESTADO Y CONTROLADORES DE MODALES
	// =========================================================================

	// 1. Alta de nuevo artículo
	let showNewItemModal = $state(false);
	let newItemInitialMode = $state<ReplenishmentMode>('buy');

	function openNewItemModal(mode: ReplenishmentMode = 'buy') {
		newItemInitialMode = mode;
		showNewItemModal = true;
	}

	// 2. Cargar stock
	let showAddStockModal = $state(false);
	let selectedStockItemId = $state<string | null>(null);
	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items.find((i) => i.id === selectedStockItemId) ?? null) : null
	);

	function openAddStockModal(item: Item) {
		selectedStockItemId = item.id;
		showAddStockModal = true;
	}

	// 2b. Descartar stock (merma)
	let showDiscardStockModal = $state(false);
	let discardingItemId = $state<string | null>(null);
	const discardingItem = $derived(
		discardingItemId ? (data.items.find((i) => i.id === discardingItemId) ?? null) : null
	);

	function openDiscardStockModal(item: Item) {
		discardingItemId = item.id;
		showDiscardStockModal = true;
	}

	// 3. Ajustar ítem
	let showAdjustItemModal = $state(false);
	let adjustItemId = $state<string | null>(null);
	const adjustingItem = $derived(
		adjustItemId ? (data.items.find((i) => i.id === adjustItemId) ?? null) : null
	);

	function openAdjustModal(item: Item) {
		adjustItemId = item.id;
		showAdjustItemModal = true;
	}

	// 4. Eliminar ítem
	let showDeleteItemModal = $state(false);
	let deletingItemId = $state<string | null>(null);
	const deletingItem = $derived(
		deletingItemId ? (data.items.find((i) => i.id === deletingItemId) ?? null) : null
	);

	// 5. Ver receta rápida desde la vista de stock
	let showViewRecipeModal = $state(false);
	let viewingRecipeItemId = $state<string | null>(null);
	const viewingRecipeItem = $derived(
		viewingRecipeItemId ? (data.items.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	// 6. Recetas: agregar línea y editar ficha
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
		activeTab = 'recipes';
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			url.searchParams.set('tab', 'recipes');
			url.searchParams.set('item', itemId);
			replaceState(url, {});
		}
	}

	// 7. Productos para la venta
	let showNewSalesProductModal = $state(false);
	let showEditSalesProductModal = $state(false);
	let editingSalesProduct = $state<SalesProductWithItems | null>(null);
	let showDeleteSalesProductModal = $state(false);
	let deletingSalesProduct = $state<SalesProductWithItems | null>(null);

	function openEditSalesProduct(product: SalesProductWithItems) {
		editingSalesProduct = product;
		showEditSalesProductModal = true;
	}

	function openDeleteSalesProduct(product: SalesProductWithItems) {
		deletingSalesProduct = product;
		showDeleteSalesProductModal = true;
	}

	const linkableItems = $derived(data.items);
	const existingItemCodes = $derived(data.items.map((i) => i.code));
	const nextSalesProductCode = $derived(
		generateNextSalesProductCode(data.salesProducts.map((p) => p.code))
	);
</script>

<svelte:head>
	<title>Inventario, Recetas y Productos — {data.activeBusiness.name}</title>
</svelte:head>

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
		<button
			type="button"
			onclick={() => switchTab('stock')}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
			'stock'
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Package class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate sm:hidden">Stock</span>
			<span class="hidden sm:inline">Inventario</span>
		</button>

		<button
			type="button"
			onclick={() => switchTab('recipes')}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
			'recipes'
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<GraphHub class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate">Recetas</span>
		</button>

		<button
			type="button"
			onclick={() => switchTab('costs')}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
			'costs'
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Coins class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate sm:hidden">Costos</span>
			<span class="hidden sm:inline">Costos Operativos</span>
		</button>

		<button
			type="button"
			onclick={() => switchTab('losses')}
			class="inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
			'losses'
				? 'bg-primary text-primary-foreground shadow-xs font-semibold'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Flame class="size-3.5 sm:size-4 shrink-0" />
			<span class="truncate">Mermas</span>
			{#if monthlyLossSummary.count > 0}
				<span
					class="hidden sm:inline rounded-full px-1.5 py-0.2 text-[10px] font-bold shrink-0 {currentTab ===
					'losses'
						? 'bg-primary-foreground/20 text-primary-foreground'
						: 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}"
				>
					{monthlyLossSummary.count}
				</span>
			{/if}
		</button>
	</div>

	<!-- Vistas Principales por Sección -->
	{#if currentTab === 'stock'}
		<StockSection
			items={data.items}
			recipeSummaries={data.recipeSummaries}
			restockItemId={data.restockItemId}
			{monthlyLossSummary}
			{rawMaterialAtpMap}
			canCreateProductionOrder={data.canAccessProduction}
			onOpenNewItem={() => openNewItemModal('buy')}
			onOpenAddStock={openAddStockModal}
			onOpenDiscard={openDiscardStockModal}
			onOpenAdjust={openAdjustModal}
			onSelectCatalogItem={selectCatalogItem}
			onViewRecipe={openViewRecipeModal}
			onOpenLosses={() => switchTab('losses')}
		/>
	{:else if currentTab === 'recipes'}
		<RecipesSection
			items={data.items}
			recipeSummaries={data.recipeSummaries}
			businessId={data.activeBusiness.id}
			bind:selectedItemId
			onOpenNewPrepared={() => openNewItemModal('make')}
			onEditItem={() => (showEditRecipeItemModal = true)}
			onEditCosts={() => (showEditRecipeCostsModal = true)}
			onAddLine={() => (showAddRecipeLineModal = true)}
		/>
	{:else if currentTab === 'costs'}
		<OperationalCostsSection
			businessId={data.activeBusiness.id}
			businessName={data.activeBusiness.name}
			savedCosts={data.activeBusiness.settings?.operationalCosts}
		/>
	{:else if currentTab === 'products'}
		<ProductsSection
			salesProducts={data.salesProducts}
			items={data.items}
			businessId={data.activeBusiness.id}
			onOpenNewProduct={() => (showNewSalesProductModal = true)}
			onOpenEditProduct={openEditSalesProduct}
			onOpenDeleteProduct={openDeleteSalesProduct}
			onSelectCatalogItem={selectCatalogItem}
		/>
	{:else if currentTab === 'losses'}
		<LossesSection {stockLosses} {monthlyLossSummary} />
	{/if}

	<!-- Modales de Stock e Inventario -->
	<NewItemModal
		bind:open={showNewItemModal}
		formData={data.createItemForm}
		businessId={data.activeBusiness.id}
		existingCodes={existingItemCodes}
		initialMode={newItemInitialMode}
		onClose={() => {}}
		onSuccess={(createdId) => {
			if (createdId && currentTab === 'recipes') {
				selectCatalogItem(createdId);
			}
		}}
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
		onOpenRecipeStructure={selectCatalogItem}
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
		onRequestDelete={(item) => {
			deletingItemId = item.id;
			showDeleteItemModal = true;
		}}
	/>

	<DeleteItemModal
		bind:open={showDeleteItemModal}
		item={deletingItem}
		businessId={data.activeBusiness.id}
		onClose={() => {
			deletingItemId = null;
		}}
	/>

	<ViewRecipeModal
		bind:open={showViewRecipeModal}
		item={viewingRecipeItem}
		recipeSummary={viewingRecipeItem ? data.recipeSummaries[viewingRecipeItem.id] : undefined}
		onClose={() => {
			viewingRecipeItemId = null;
		}}
		onOpenRecipeStructure={selectCatalogItem}
	/>

	<!-- Modales de Recetas -->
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
		onRequestDelete={(item) => {
			deletingItemId = item.id;
			showDeleteItemModal = true;
		}}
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
			switchTab('costs');
		}}
	/>

	<!-- Modales de Productos de Venta -->
	<NewSalesProductModal
		bind:open={showNewSalesProductModal}
		formData={data.newSalesProductForm}
		businessId={data.activeBusiness.id}
		linkableItems={linkableItems}
		recipeSummaries={data.recipeSummaries}
		nextCode={nextSalesProductCode}
		onClose={() => {}}
		onOpenNewItem={() => openNewItemModal('buy')}
	/>

	<EditSalesProductModal
		bind:open={showEditSalesProductModal}
		formData={data.editSalesProductForm}
		product={editingSalesProduct}
		businessId={data.activeBusiness.id}
		linkableItems={linkableItems}
		recipeSummaries={data.recipeSummaries}
		onClose={() => {
			editingSalesProduct = null;
		}}
	/>

	<DeleteSalesProductModal
		bind:open={showDeleteSalesProductModal}
		product={deletingSalesProduct}
		businessId={data.activeBusiness.id}
		onClose={() => {
			deletingSalesProduct = null;
		}}
	/>
</AppShell>
