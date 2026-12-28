<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import ProductionOrdersWorkspace from './_components/production-orders-workspace.svelte';
	import ViewRecipeModal from '../inventory/_components/modals/view-recipe-modal.svelte';
	import { buildAddStockUrl } from '../inventory/_components/stock-add-url';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';

	let { data }: { data: PageData } = $props();

	let showViewRecipeModal = $state(false);
	let viewingRecipeItemId = $state<string | null>(null);
	const viewingRecipeItem = $derived(
		viewingRecipeItemId ? (data.items.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	function openAddStockForItem(item: Item, suggestedQty: number) {
		void goto(
			buildAddStockUrl({
				itemId: item.id,
				qty: suggestedQty,
				returnTo: '/production',
				businessId: page.url.searchParams.get('business')
			})
		);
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
	{#if data.capabilities.canViewProduction && data.capabilities.canPlanMrp}
		<div class="mb-4 inline-flex flex-wrap rounded-xl border border-border bg-card p-1 w-fit">
			<a
				href="/planning"
				class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
			>
				<Boxes class="size-3.5" />
				<span>Demanda y Planificación</span>
			</a>
			<a
				href="/production"
				class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs"
			>
				<Factory class="size-3.5" />
				<span>Órdenes de Producción</span>
			</a>
		</div>
	{/if}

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
			? (itemId) => goto(`/inventory/recipes?item=${encodeURIComponent(itemId)}`)
			: undefined}
	/>
</AppShell>
