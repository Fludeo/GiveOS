<script lang="ts">
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Boxes from '@lucide/svelte/icons/boxes';
	import { toast } from '#lib/components/ui/toast';
	import { draftOrderStore } from '#lib/features/orders/ui/draft-order.svelte';

	// Componentes modulares
	import OrdersSummaryCards from './_components/sections/orders-summary-cards.svelte';
	import OrdersListSection from './_components/sections/orders-list-section.svelte';
	import OrdersForecastSection from './_components/sections/orders-forecast-section.svelte';
	import OrdersCommerceLoop from './_components/sections/orders-commerce-loop.svelte';
	import NewOrderModal from './_components/modals/new-order-modal.svelte';
	import ViewOrderModal from './_components/modals/view-order-modal.svelte';
	import PayOrderModal from './_components/modals/pay-order-modal.svelte';
	import CancelOrderModal from './_components/modals/cancel-order-modal.svelte';
	import DeliverOrderModal from './_components/modals/deliver-order-modal.svelte';
	import ConfirmOrderModal from './_components/modals/confirm-order-modal.svelte';
	import ProduceOrdersModal from './_components/modals/produce-orders-modal.svelte';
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

	type TabType = 'orders' | 'forecast' | 'loop';
	// Pestaña activa: 'orders' | 'forecast' | 'loop'
	let activeTab = $state<TabType | null>(null);

	let lastUrlTab = $state<string | null>(null);
	$effect(() => {
		const currentUrlTab = page.url.searchParams.get('tab');
		if (currentUrlTab !== lastUrlTab) {
			lastUrlTab = currentUrlTab;
			if (currentUrlTab && ['orders', 'forecast', 'loop'].includes(currentUrlTab)) {
				activeTab = currentUrlTab as TabType;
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
	currentSection={currentTab === 'forecast' ? 'inventory' : 'orders'}
	title={currentTab === 'forecast' ? 'Demanda y Materiales' : 'Pedidos y Ventas'}
	description={currentTab === 'forecast'
		? 'Explosión de materiales, insumos comprometidos y órdenes de producción'
		: 'Gestión de pedidos, producción, entregas y cobranzas'}
	hideMobileDock={currentTab === 'loop'}
	hideMobileHeader={currentTab === 'loop'}
>
	{#if currentTab !== 'loop'}
		<!-- Barra de 2 Pestañas Unificadas (solo mobile/tablet; en desktop se navega desde el sidebar) -->
		<div class="sticky top-2 z-20 grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card/95 p-1.5 shadow-xs backdrop-blur-md sm:inline-flex sm:w-auto sm:gap-1.5 lg:hidden">
			<button
				type="button"
				onclick={() => switchTab('orders')}
				class="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:px-4 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'orders'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<ShoppingBag class="size-3.5 sm:size-4 shrink-0" />
				<span>Pedidos</span>
				{#if data.preorderForecast.pendingOrdersCount > 0}
					<span
						class="rounded-full px-1.5 py-0.2 text-[10px] font-bold shrink-0 {currentTab ===
						'orders'
							? 'bg-primary-foreground/20 text-primary-foreground'
							: 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}"
					>
						{data.preorderForecast.pendingOrdersCount}
					</span>
				{/if}
			</button>

			<button
				type="button"
				onclick={() => switchTab('forecast')}
				class="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:px-4 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'forecast'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Boxes class="size-3.5 sm:size-4 shrink-0" />
				<span class="truncate sm:hidden">Demanda</span>
				<span class="hidden sm:inline">Demanda y Materiales</span>
				{#if data.preorderForecast.subAssemblyForecast.some((i) => i.isShortage) || data.preorderForecast.rawMaterialForecast.some((i) => i.isShortage)}
					<span
						class="size-2 rounded-full bg-red-500 shrink-0 sm:hidden"
						title="Hay faltantes de materiales o ensambles"
					></span>
					<span
						class="hidden sm:inline ml-1 rounded-full px-1.5 py-0.2 text-[10px] font-bold {currentTab ===
						'forecast'
							? 'bg-primary-foreground/20 text-primary-foreground'
							: 'bg-red-500/15 text-red-700 dark:text-red-400'}"
					>
						Faltantes
					</span>
				{/if}
			</button>
		</div>
	{/if}

	{#if currentTab === 'loop'}
		<OrdersCommerceLoop
			items={data.items ?? []}
			orders={data.orders}
			forecast={data.preorderForecast}
			forecastHorizon={data.forecastHorizon}
			preserveDisplayStock={data.preserveDisplayStock}
			onViewOrder={(order: OrderWithItems) => (viewingOrderId = order.id)}
			onConfirmOrder={(order: OrderWithItems) => (confirmingOrderId = order.id)}
			onProduceOrders={(ordersToProduce: OrderWithItems[], periodLabel: string) => {
				producingOrders = ordersToProduce;
				producingPeriodLabel = periodLabel;
			}}
			onOpenAddStockModal={openAddStockForItem}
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
	{:else if currentTab === 'forecast'}
		<OrdersForecastSection
			forecast={data.preorderForecast}
			preserveDisplayStock={data.preserveDisplayStock}
			forecastHorizon={data.forecastHorizon}
			businessId={data.activeBusiness.id}
			recipeSummaries={data.recipeSummaries}
			{rawMaterialAtpMap}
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
</AppShell>
