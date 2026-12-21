<script lang="ts">
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import { draftOrderStore } from '#lib/features/orders/ui/draft-order.svelte';

	// Componentes modulares
	import OrdersSummaryCards from './_components/sections/orders-summary-cards.svelte';
	import OrdersListSection from './_components/sections/orders-list-section.svelte';
	import OrdersCommerceLoop from './_components/sections/orders-commerce-loop.svelte';
	import NewOrderModal from './_components/modals/new-order-modal.svelte';
	import ViewOrderModal from './_components/modals/view-order-modal.svelte';
	import PayOrderModal from './_components/modals/pay-order-modal.svelte';
	import CancelOrderModal from './_components/modals/cancel-order-modal.svelte';
	import DeliverOrderModal from './_components/modals/deliver-order-modal.svelte';
	import ConfirmOrderModal from './_components/modals/confirm-order-modal.svelte';
	import ProduceOrdersModal from './_components/modals/produce-orders-modal.svelte';
	import ViewRecipeModal from '../inventory/_components/modals/view-recipe-modal.svelte';
	import AddStockModal from '../inventory/_components/modals/add-stock-modal.svelte';

	let { data }: PageProps = $props();

	interface ProductAvailabilityInfo {
		shelfStock: number;
		maxProducibleNow: number;
		hasImmediateComponent: boolean;
		atpWarningMaterials: string[];
	}

	interface RawMaterialAtpInfo {
		activeStock: number;
		committedQty: number;
		availableToPromise: number;
	}

	const ordersPageData = $derived(
		data as typeof data & {
			monthlyLossesByPeriod?: Record<string, number>;
			totalAllTimeLosses?: number;
			productAvailabilityMap?: Record<string, ProductAvailabilityInfo>;
			rawMaterialAtpMap?: Record<string, RawMaterialAtpInfo>;
		}
	);
	const monthlyLossesByPeriod = $derived<Record<string, number>>(
		ordersPageData.monthlyLossesByPeriod ?? {}
	);
	const totalAllTimeLosses = $derived<number>(ordersPageData.totalAllTimeLosses ?? 0);
	const productAvailabilityMap = $derived<Record<string, ProductAvailabilityInfo>>(
		ordersPageData.productAvailabilityMap ?? {}
	);
	const rawMaterialAtpMap = $derived<Record<string, RawMaterialAtpInfo>>(
		ordersPageData.rawMaterialAtpMap ?? {}
	);

	type TabType = 'orders' | 'loop';
	// Pestaña activa: 'orders' | 'loop'
	let activeTab = $state<TabType | null>(null);

	let lastUrlTab = $state<string | null>(null);
	$effect(() => {
		const currentUrlTab = page.url.searchParams.get('tab');
		if (currentUrlTab !== lastUrlTab) {
			lastUrlTab = currentUrlTab;
			if (currentUrlTab === 'loop') {
				activeTab = 'loop';
			} else {
				activeTab = 'orders';
			}
		}
	});

	const currentTab = $derived<TabType>(
		activeTab ?? (data.initialTab as TabType) ?? 'orders'
	);

	function switchTab(tab: TabType) {
		activeTab = tab;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (tab === 'orders') {
				url.searchParams.delete('tab');
			} else {
				url.searchParams.set('tab', tab);
			}
			goto(`${url.pathname}${url.search}`, { replaceState: true });
		}
	}

	$effect(() => {
		if (data.createdOrderNumber) {
			draftOrderStore.clear();
			toast.success(
				`¡Orden ${data.createdOrderNumber} registrada con éxito!`,
				'Los productos y cobros han sido actualizados en el sistema.'
			);
			replaceState('/orders', {});
		}
	});

	$effect(() => {
		if (data.openNewModalOnLoad) {
			showNewOrderModal = true;
			replaceState('/orders', {});
		}
	});

	// Modales
	let showNewOrderModal = $state(false);
	let viewingOrderId = $state<string | null>(null);
	let payingOrderId = $state<string | null>(null);
	let cancellingOrderId = $state<string | null>(null);
	let deliveringOrderId = $state<string | null>(null);
	let confirmingOrderId = $state<string | null>(null);
	let producingOrders = $state<OrderWithItems[]>([]);
	let producingPeriodLabel = $state<string>('Seleccionados');
	let showAddStockModal = $state(false);
	let selectedStockItemId = $state<string | null>(null);
	let selectedStockSuggestedQty = $state<number | ''>('');
	let showViewRecipeModal = $state(false);
	let viewingRecipeItemId = $state<string | null>(null);
	const viewingRecipeItem = $derived(
		viewingRecipeItemId ? (data.items?.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items?.find((i) => i.id === selectedStockItemId) ?? null) : null
	);

	function openAddStockForItem(item: Item, suggestedQty?: number) {
		selectedStockItemId = item.id;
		selectedStockSuggestedQty = suggestedQty !== undefined && suggestedQty > 0 ? suggestedQty : '';
		showAddStockModal = true;
	}

	const viewingOrder = $derived(
		viewingOrderId ? (data.orders.find((o) => o.id === viewingOrderId) ?? null) : null
	);
	const payingOrder = $derived(
		payingOrderId ? (data.orders.find((o) => o.id === payingOrderId) ?? null) : null
	);
	const cancellingOrder = $derived(
		cancellingOrderId ? (data.orders.find((o) => o.id === cancellingOrderId) ?? null) : null
	);
	const deliveringOrder = $derived(
		deliveringOrderId ? (data.orders.find((o) => o.id === deliveringOrderId) ?? null) : null
	);
	const confirmingOrder = $derived(
		confirmingOrderId ? (data.orders.find((o) => o.id === confirmingOrderId) ?? null) : null
	);
</script>

<svelte:head>
	<title>Pedidos y Ventas — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="orders"
	title="Pedidos y Ventas"
	description="Gestión de pedidos, producción, entregas y cobranzas"
	hideMobileDock={currentTab === 'loop'}
	hideMobileHeader={currentTab === 'loop'}
>
	{#if currentTab === 'loop'}
		<OrdersCommerceLoop
			businessId={data.activeBusiness.id}
			items={data.items ?? []}
			recipeLines={data.recipeLines ?? []}
			salesProducts={data.allSalesProducts ?? data.salesProducts}
			orders={data.orders}
			productionOrders={data.productionOrders ?? []}
			capabilities={data.capabilities}
			forecastHorizon={data.forecastHorizon}
			onViewOrder={(order: OrderWithItems) => (viewingOrderId = order.id)}
			onConfirmOrder={(order: OrderWithItems) => (confirmingOrderId = order.id)}
			onProduceOrders={(ordersToProduce: OrderWithItems[], periodLabel: string) => {
				producingOrders = ordersToProduce;
				producingPeriodLabel = periodLabel;
			}}
			onDeliverOrder={(order: OrderWithItems) => (deliveringOrderId = order.id)}
			onPayOrder={(order: OrderWithItems) => (payingOrderId = order.id)}
			onOpenAddStockModal={openAddStockForItem}
			onViewRecipe={openViewRecipeModal}
			onSwitchToDetailedTabs={() => switchTab('orders')}
		/>
	{:else if currentTab === 'orders'}
		<!-- 1. Tarjetas de Resumen y KPIs -->
		<OrdersSummaryCards
			orders={data.orders}
			salesProducts={data.allSalesProducts ?? data.salesProducts}
			{monthlyLossesByPeriod}
			{totalAllTimeLosses}
		/>

		<!-- 2. Listado, Filtros y Paginación de Órdenes -->
		<OrdersListSection
			orders={data.orders}
			onViewOrder={(order: OrderWithItems) => (viewingOrderId = order.id)}
			onPayOrder={(order: OrderWithItems) => (payingOrderId = order.id)}
			onDeliverOrder={(order: OrderWithItems) => (deliveringOrderId = order.id)}
			onCancelOrder={(order: OrderWithItems) => (cancellingOrderId = order.id)}
			onConfirmOrder={(order: OrderWithItems) => (confirmingOrderId = order.id)}
			onProduceOrders={(ordersToProduce: OrderWithItems[], periodLabel: string) => {
				producingOrders = ordersToProduce;
				producingPeriodLabel = periodLabel;
			}}
		/>
	{/if}

	<!-- 3. Modales Modulares -->
	<NewOrderModal
		bind:open={showNewOrderModal}
		formData={data.newOrderForm}
		salesProducts={data.salesProducts}
		{productAvailabilityMap}
		businessId={data.activeBusiness.id}
		onClose={() => (showNewOrderModal = false)}
	/>

	<ViewOrderModal
		order={viewingOrder}
		businessId={data.activeBusiness.id}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (viewingOrderId = null)}
		onConfirmOrder={(order) => (confirmingOrderId = order.id)}
		onProduceOrder={(order) => {
			producingOrders = [order];
			producingPeriodLabel = `Orden ${order.orderNumber}`;
		}}
		onDeliverOrder={(order) => (deliveringOrderId = order.id)}
		onPayOrder={(order) => (payingOrderId = order.id)}
		onCancelOrder={(order) => (cancellingOrderId = order.id)}
	/>

	<PayOrderModal
		formData={data.updatePaymentForm}
		order={payingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (payingOrderId = null)}
	/>

	<CancelOrderModal
		order={cancellingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (cancellingOrderId = null)}
	/>

	<DeliverOrderModal
		order={deliveringOrder}
		businessId={data.activeBusiness.id}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (deliveringOrderId = null)}
	/>

	<ConfirmOrderModal
		order={confirmingOrder}
		businessId={data.activeBusiness.id}
		onClose={() => (confirmingOrderId = null)}
	/>

	<ProduceOrdersModal
		orders={producingOrders}
		salesProducts={data.allSalesProducts ?? data.salesProducts}
		businessId={data.activeBusiness.id}
		periodLabel={producingPeriodLabel}
		defaultUseDisplayStock={!data.preserveDisplayStock}
		onClose={() => (producingOrders = [])}
	/>

	<AddStockModal
		bind:open={showAddStockModal}
		formData={data.addStockBatchForm}
		item={selectedStockItem}
		businessId={data.activeBusiness.id}
		allItems={data.items ?? []}
		recipeSummary={selectedStockItem ? data.recipeSummaries?.[selectedStockItem.id] : undefined}
		recipeSummaries={data.recipeSummaries}
		estimatedUnitCost={selectedStockItem ? (data.recipeSummaries?.[selectedStockItem.id]?.estimatedUnitCost ?? 0) : 0}
		initialQty={selectedStockSuggestedQty}
		onClose={() => {
			showAddStockModal = false;
			selectedStockItemId = null;
			selectedStockSuggestedQty = '';
		}}
	/>

	<ViewRecipeModal
		bind:open={showViewRecipeModal}
		item={viewingRecipeItem}
		recipeSummary={viewingRecipeItem ? data.recipeSummaries?.[viewingRecipeItem.id] : undefined}
		showCosts={data.capabilities.canViewCosts}
		onClose={() => {
			viewingRecipeItemId = null;
		}}
		onOpenRecipeStructure={data.capabilities.canManageRecipes
			? (itemId) => goto(`/inventory?tab=recipes&item=${encodeURIComponent(itemId)}`)
			: undefined}
	/>
</AppShell>
