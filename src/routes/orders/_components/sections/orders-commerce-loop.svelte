<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		roundStockQty,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import {
		doesOrderMatchHorizon,
		isOrderReadyToDeliver,
		type ForecastHorizon,
		type OrderWithItems,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import {
		calculateMrp,
		consolidateOpenOrderRequirements,
		type MrpOverride,
		type MrpPreorderItemInput
	} from '#lib/features/production/domain/mrp-engine';
	import type { ProductionOrderWithDetails } from '#lib/features/production/domain/production-order.entity';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Factory from '@lucide/svelte/icons/factory';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import ManualProductionOrderModal from '../../../production/_components/manual-production-order-modal.svelte';
	import CompleteProductionOrderModal from '../../../production/_components/complete-production-order-modal.svelte';
	import {
		HORIZON_OPTIONS,
		buildCombinedRequirements,
		type QuickStockFilter,
		type StockPanelMode
	} from './commerce-loop-types';
	import CommerceLoopHeader from './commerce-loop-header.svelte';
	import CommerceLoopStockColumn from './commerce-loop-stock-column.svelte';
	import CommerceLoopProductionColumn from './commerce-loop-production-column.svelte';
	import CommerceLoopOrdersColumn from './commerce-loop-orders-column.svelte';

	interface Props {
		businessId: string;
		items: Item[];
		recipeLines: RecipeLine[];
		salesProducts: SalesProductWithItems[];
		orders: OrderWithItems[];
		productionOrders: ProductionOrderWithDetails[];
		capabilities: OperationalCapabilities;
		forecastHorizon: ForecastHorizon;
		onViewOrder: (order: OrderWithItems) => void;
		onConfirmOrder: (order: OrderWithItems) => void;
		onProduceOrders: (orders: OrderWithItems[], periodLabel: string) => void;
		onDeliverOrder: (order: OrderWithItems) => void;
		onPayOrder: (order: OrderWithItems) => void;
		onOpenAddStockModal: (item: Item, suggestedQty?: number) => void;
		onViewRecipe: (itemId: string) => void;
		onSwitchToDetailedTabs: () => void;
	}

	let {
		businessId,
		items = [],
		recipeLines = [],
		salesProducts = [],
		orders,
		productionOrders = [],
		capabilities,
		forecastHorizon = 'all',
		onViewOrder,
		onConfirmOrder,
		onProduceOrders,
		onDeliverOrder,
		onPayOrder,
		onOpenAddStockModal,
		onViewRecipe,
		onSwitchToDetailedTabs
	}: Props = $props();

	function parseInitialStep(): 1 | 2 | 3 {
		const raw = readUrlParam('step');
		return raw === '1' ? 1 : raw === '3' ? 3 : 2;
	}

	function parseInitialStockFilter(): QuickStockFilter {
		const raw = readUrlParam('stockFilter');
		return raw === 'low' || raw === 'buy' || raw === 'make' ? raw : 'all';
	}

	// Navegación mobile (1 = Insumos, 2 = Producción, 3 = Pedidos)
	let mobileStep = $state<1 | 2 | 3>(parseInitialStep());

	// Controles de la barra superior y proyección efímera
	let includeZeroDemandMinStock = $state(readUrlParam('minStock') === '1');
	let ephemeralForecast = $state<Record<string, number>>({});
	let overrides = $state<Record<string, MrpOverride>>({});

	// Panel izquierdo (Insumos y Stock)
	let stockPanelMode = $state<StockPanelMode>(
		readUrlParam('stockMode') === 'quick_stock' ? 'quick_stock' : 'required'
	);
	let quickStockQuery = $state(readUrlParam('q') ?? '');
	let quickStockFilter = $state<QuickStockFilter>(parseInitialStockFilter());

	$effect(() => {
		syncUrlParams(
			{
				step: mobileStep,
				minStock: includeZeroDemandMinStock ? '1' : null,
				stockMode: stockPanelMode,
				stockFilter: quickStockFilter,
				q: quickStockQuery.trim() || null
			},
			{ step: '2', stockMode: 'required', stockFilter: 'all' }
		);
	});

	// Modales reutilizables de producción
	let showManualModal = $state(false);
	let manualInitialItemId = $state<string | null>(null);
	let manualInitialQty = $state<number | null>(null);
	let completingOrder = $state<ProductionOrderWithDetails | null>(null);

	function openManualModal(preselectItemId?: string, preselectQty?: number) {
		manualInitialItemId = preselectItemId ?? null;
		manualInitialQty =
			preselectQty !== undefined && preselectQty > 0 ? roundStockQty(preselectQty) : null;
		showManualModal = true;
	}

	const activeHorizonLabel = $derived(
		HORIZON_OPTIONS.find((h) => h.id === forecastHorizon)?.label ?? 'Todo'
	);

	function setHorizon(horizon: ForecastHorizon) {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		if (horizon === 'all') {
			url.searchParams.delete('horizon');
		} else {
			url.searchParams.set('horizon', horizon);
		}
		goto(`${url.pathname}${url.search}`, { replace: true });
	}

	function toDateKey(d: Date): string {
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	// Fecha límite del filtro de horizonte (solo para filtrar qué preorders entran en la vista)
	const horizonCutoffDate = $derived.by<Date | null>(() => {
		const base = new Date();
		const offsetDaysByHorizon: Record<string, number> = {
			today: 0,
			'1d': 1,
			'2d': 2,
			'3d': 3,
			'4d': 4,
			'5d': 5,
			'6d': 6,
			'7d': 7,
			week: 7
		};
		const offset = offsetDaysByHorizon[forecastHorizon];
		if (offset === undefined) return null; // 'all': sin límite superior
		base.setDate(base.getDate() + offset);
		const d = new Date(`${toDateKey(base)}T23:59:59`);
		return Number.isNaN(d.getTime()) ? null : d;
	});

	// Fecha real más lejana de los preorders incluidos en el horizonte (o hoy si no hay fechas futuras).
	// Evita que un filtro de 1d/2d/7d evalúe lotes perecederos recién producidos contra una fecha futura artificial.
	const targetDateStr = $derived.by(() => {
		const base = new Date();
		const cutoffMs = horizonCutoffDate ? horizonCutoffDate.getTime() : Infinity;
		let maxMs = base.getTime();
		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDateMs = order.deliveryDate ? new Date(order.deliveryDate).getTime() : NaN;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const lineDateMs = line.deliveryDate ? new Date(line.deliveryDate).getTime() : orderDateMs;
				if (!Number.isFinite(lineDateMs)) continue;
				if (lineDateMs > cutoffMs) continue;
				if (lineDateMs > maxMs) {
					maxMs = lineDateMs;
				}
			}
		}
		return toDateKey(new Date(maxMs));
	});

	const targetDate = $derived.by(() => {
		const d = new Date(`${targetDateStr}T23:59:59`);
		return Number.isNaN(d.getTime()) ? new Date() : d;
	});

	const itemsById = $derived(new Map(items.map((i) => [i.id, i])));
	const ordersById = $derived(new Map(productionOrders.map((o) => [o.id, o])));

	const trackableProducts = $derived(
		salesProducts.filter((p) => p.isActive && p.components && p.components.length > 0)
	);

	function setOverrideQty(itemId: string, qty: number) {
		const safe = Math.max(0, roundStockQty(Number.isFinite(qty) ? qty : 0));
		const prev = overrides[itemId];
		overrides = {
			...overrides,
			[itemId]: { ...prev, quantity: safe }
		};
	}

	function clearOverride(itemId: string) {
		const copy = { ...overrides };
		delete copy[itemId];
		overrides = copy;
	}

	function getOrdersCountForHorizon(hId: ForecastHorizon): number {
		const now = new Date();
		return orders.filter((o) => {
			if (o.status === 'cancelled' || o.status === 'completed') return false;
			return doesOrderMatchHorizon(o.deliveryDate, hId, now);
		}).length;
	}

	const horizonCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const h of HORIZON_OPTIONS) {
			counts[h.id] = getOrdersCountForHorizon(h.id);
		}
		return counts;
	});

	// Órdenes de venta del horizonte seleccionado
	const ordersInHorizon = $derived.by(() => {
		const now = new Date();
		return orders
			.filter((o) => {
				if (o.status === 'cancelled' || o.status === 'completed') return false;
				return doesOrderMatchHorizon(o.deliveryDate, forecastHorizon, now);
			})
			.sort((a, b) => {
				const tA = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
				const tB = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
				return tA - tB;
			});
	});

	const unconfirmedOrders = $derived(ordersInHorizon.filter((o) => o.status === 'unconfirmed'));
	const pendingAssemblyOrders = $derived(
		ordersInHorizon.filter((o) => o.status !== 'unconfirmed' && !isOrderReadyToDeliver(o))
	);
	const readyOrders = $derived(
		ordersInHorizon.filter((o) => o.status !== 'unconfirmed' && isOrderReadyToDeliver(o))
	);
	const producibleOrders = $derived(
		ordersInHorizon.filter(
			(o) => o.status === 'pending' && o.items.some((i) => i.status === 'pending_delivery')
		)
	);

	// Órdenes de producción abiertas (cola Bottom-Up)
	const openOrdersAll = $derived(
		productionOrders.filter((o) => o.status === 'planned' || o.status === 'in_progress')
	);

	// Preorders para el motor MRP unificado
	const preorderItems = $derived.by<MrpPreorderItemInput[]>(() => {
		const result: MrpPreorderItemInput[] = [];
		const cutoffMs = horizonCutoffDate ? horizonCutoffDate.getTime() : Infinity;
		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDate = order.deliveryDate ? new Date(order.deliveryDate) : null;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const effDate = line.deliveryDate ? new Date(line.deliveryDate) : orderDate;
				if (effDate && effDate.getTime() > cutoffMs) continue;
				result.push({
					orderItemId: line.id,
					salesProductId: line.salesProductId,
					quantity: line.quantity,
					deliveryDate: effDate,
					configuration: line.configuration ?? null
				});
			}
		}
		return result;
	});

	// Motor MRP puro (reactivo a horizonte, forecast y overrides)
	const mrpPlan = $derived(
		calculateMrp({
			items,
			recipeLines,
			salesProducts,
			preorderItems,
			ephemeralForecast,
			openProductionOrders: openOrdersAll,
			targetDate,
			includeZeroDemandMinStock,
			overrides
		})
	);

	const pendingPlanRows = $derived(
		mrpPlan.productionRows.filter(
			(r) => !r.isImmediate && (r.plannedQuantity > 0 || r.hasOverride)
		)
	);
	const countToCreateInPlan = $derived(
		pendingPlanRows.filter((r) => r.plannedQuantity > 0).length
	);
	const immediatePlanRows = $derived(mrpPlan.productionRows.filter((r) => r.isImmediate));

	const queueRequirements = $derived(
		consolidateOpenOrderRequirements({
			items,
			recipeLines,
			scopedOpenOrders: openOrdersAll,
			allOpenOrders: openOrdersAll
		})
	);

	const combinedRequirements = $derived(
		buildCombinedRequirements({
			queueRequirements,
			shoppingList: mrpPlan.shoppingList,
			itemsById
		})
	);

	const missingCount = $derived(
		combinedRequirements.filter((r) => r.status === 'shortage').length
	);
	const inQueueComponentsCount = $derived(
		combinedRequirements.filter((r) => r.status === 'in_queue').length
	);
</script>

<div class="space-y-4 pb-24 lg:pb-4">
	<CommerceLoopHeader
		{businessId}
		{forecastHorizon}
		{activeHorizonLabel}
		{horizonCounts}
		{targetDateStr}
		canConfirmMrpPlan={capabilities.canConfirmMrpPlan}
		{trackableProducts}
		bind:includeZeroDemandMinStock
		bind:ephemeralForecast
		onSelectHorizon={setHorizon}
		{onSwitchToDetailedTabs}
	/>

	<!-- Las 3 Columnas del Cockpit Diario -->
	<div class="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
		<CommerceLoopStockColumn
			visibleOnMobile={mobileStep === 1}
			{combinedRequirements}
			{missingCount}
			{inQueueComponentsCount}
			{activeHorizonLabel}
			{items}
			{capabilities}
			bind:stockPanelMode
			bind:quickStockQuery
			bind:quickStockFilter
			onOpenManualModal={openManualModal}
			{onOpenAddStockModal}
		/>

		<CommerceLoopProductionColumn
			visibleOnMobile={mobileStep === 2}
			{businessId}
			{targetDateStr}
			{includeZeroDemandMinStock}
			{ephemeralForecast}
			{overrides}
			{pendingPlanRows}
			{countToCreateInPlan}
			{immediatePlanRows}
			{openOrdersAll}
			{itemsById}
			{ordersById}
			{capabilities}
			onSetOverrideQty={setOverrideQty}
			onClearOverride={clearOverride}
			onResetOverrides={() => (overrides = {})}
			onOpenManualModal={openManualModal}
			{onOpenAddStockModal}
			onCompleteOrder={(order) => (completingOrder = order)}
			{onViewRecipe}
		/>

		<CommerceLoopOrdersColumn
			visibleOnMobile={mobileStep === 3}
			{activeHorizonLabel}
			{ordersInHorizon}
			{unconfirmedOrders}
			{pendingAssemblyOrders}
			{readyOrders}
			{producibleOrders}
			{onViewOrder}
			{onConfirmOrder}
			{onProduceOrders}
			{onDeliverOrder}
			{onPayOrder}
		/>
	</div>

	<!-- Barra Inferior Fija Mobile -->
	<nav
		aria-label="Etapas del Flujo Operativo"
		class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-4px_rgba(0,0,0,0.08)] lg:hidden"
	>
		<div class="mx-auto grid h-16 max-w-lg grid-cols-3 items-center px-2">
			<button
				type="button"
				onclick={() => (mobileStep = 1)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep === 1
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep === 1 ? 'bg-primary/12 text-primary' : 'group-hover:bg-muted/60'}">
					<Boxes class="size-4.5" />
					{#if missingCount > 0}
						<span class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background">
							{missingCount > 9 ? '9+' : missingCount}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 1 ? 'font-bold' : 'font-medium'}">Insumos</span>
			</button>

			<button
				type="button"
				onclick={() => (mobileStep = 2)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep === 2
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep === 2 ? 'bg-primary/12 text-primary' : 'group-hover:bg-muted/60'}">
					<Factory class="size-4.5" />
					{#if openOrdersAll.length + countToCreateInPlan > 0}
						<span class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 text-[9px] font-bold leading-none text-secondary-foreground ring-2 ring-background">
							{openOrdersAll.length + countToCreateInPlan > 9 ? '9+' : openOrdersAll.length + countToCreateInPlan}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 2 ? 'font-bold' : 'font-medium'}">Producción</span>
			</button>

			<button
				type="button"
				onclick={() => (mobileStep = 3)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep === 3
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep === 3 ? 'bg-primary/12 text-primary' : 'group-hover:bg-muted/60'}">
					<PackageCheck class="size-4.5" />
					{#if ordersInHorizon.length > 0}
						<span class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground ring-2 ring-background">
							{ordersInHorizon.length > 9 ? '9+' : ordersInHorizon.length}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 3 ? 'font-bold' : 'font-medium'}">Pedidos</span>
			</button>
		</div>
	</nav>
</div>

{#if capabilities.canCreateManualProductionOrder}
	<ManualProductionOrderModal
		bind:open={showManualModal}
		{businessId}
		{items}
		{recipeLines}
		openProductionOrders={openOrdersAll}
		initialItemId={manualInitialItemId}
		initialQty={manualInitialQty}
		onClose={() => {
			manualInitialItemId = null;
			manualInitialQty = null;
		}}
	/>
{/if}

{#if capabilities.canExecuteProduction}
	<CompleteProductionOrderModal
		bind:order={completingOrder}
		{businessId}
		{items}
		{recipeLines}
		canViewCosts={capabilities.canViewCosts}
	/>
{/if}
