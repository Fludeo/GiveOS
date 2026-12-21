<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import ProductionOrdersWorkspace from './_components/production-orders-workspace.svelte';
	import ViewRecipeModal from '../inventory/_components/modals/view-recipe-modal.svelte';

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
	description="Cola Bottom-Up de elaboración, consumos reales y cierre de lotes"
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
</AppShell>
