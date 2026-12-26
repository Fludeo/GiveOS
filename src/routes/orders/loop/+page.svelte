<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageProps } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';

	import OrdersCommerceLoop from '../_components/sections/orders-commerce-loop.svelte';
	import ViewOrderModal from '../_components/modals/view-order-modal.svelte';
	import PayOrderModal from '../_components/modals/pay-order-modal.svelte';
	import CancelOrderModal from '../_components/modals/cancel-order-modal.svelte';
	import DeliverOrderModal from '../_components/modals/deliver-order-modal.svelte';
	import ConfirmOrderModal from '../_components/modals/confirm-order-modal.svelte';
	import ProduceOrdersModal from '../_components/modals/produce-orders-modal.svelte';
	import ViewRecipeModal from '../../inventory/_components/modals/view-recipe-modal.svelte';
	import AddStockModal from '../../inventory/_components/modals/add-stock-modal.svelte';

	let { data }: PageProps = $props();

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
		viewingRecipeItemId ? (data.items.find((i) => i.id === viewingRecipeItemId) ?? null) : null
	);
	const selectedStockItem = $derived(
		selectedStockItemId ? (data.items.find((i) => i.id === selectedStockItemId) ?? null) : null
	);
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

	function openViewRecipeModal(itemId: string) {
		viewingRecipeItemId = itemId;
		showViewRecipeModal = true;
	}

	function openAddStockForItem(item: Item, suggestedQty?: number) {
		selectedStockItemId = item.id;
		selectedStockSuggestedQty = suggestedQty !== undefined && suggestedQty > 0 ? suggestedQty : '';
		showAddStockModal = true;
	}
</script>

<svelte:head>
	<title>Flujo Operativo — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="orders"
	title="Flujo Operativo"
	description="Gestión de pedidos, producción, entregas y cobranzas"
	hideMobileDock={true}
	hideMobileHeader={true}
>
	<OrdersCommerceLoop
		businessId={data.activeBusiness.id}
		items={data.items}
		recipeLines={data.recipeLines}
		salesProducts={data.allSalesProducts ?? data.salesProducts}
		orders={data.orders}
		productionOrders={data.productionOrders}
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
		onSwitchToDetailedTabs={() => goto('/orders')}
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
		allItems={data.items}
		recipeSummary={selectedStockItem ? data.recipeSummaries?.[selectedStockItem.id] : undefined}
		recipeSummaries={data.recipeSummaries}
		estimatedUnitCost={selectedStockItem
			? (data.recipeSummaries?.[selectedStockItem.id]?.estimatedUnitCost ?? 0)
			: 0}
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
			? (itemId) => goto(`/inventory/recipes?item=${encodeURIComponent(itemId)}`)
			: undefined}
	/>
</AppShell>
