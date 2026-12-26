<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams } from '#lib/utils/url-params';
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		getActiveUsableStock,
		isImmediateShelfLife,
		isPhantomItem,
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
	import {
		PRODUCTION_ORDER_SOURCE_LABELS,
		PRODUCTION_ORDER_STATUS_LABELS,
		type ProductionOrderWithDetails
	} from '#lib/features/production/domain/production-order.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import { formatSmartDateTime } from '#lib/utils/format-date';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Boxes from '@lucide/svelte/icons/boxes';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Package from '@lucide/svelte/icons/package';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';
	import Factory from '@lucide/svelte/icons/factory';
	import Eye from '@lucide/svelte/icons/eye';
	import Clock from '@lucide/svelte/icons/clock';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Search from '@lucide/svelte/icons/search';
	import Copy from '@lucide/svelte/icons/copy';
	import History from '@lucide/svelte/icons/history';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Play from '@lucide/svelte/icons/play';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import DollarSign from '@lucide/svelte/icons/dollar-sign';
	import Truck from '@lucide/svelte/icons/truck';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import { formatDate, formatQuantity } from '../../../inventory/_components/utils';
	import ManualProductionOrderModal from '../../../production/_components/manual-production-order-modal.svelte';
	import CompleteProductionOrderModal from '../../../production/_components/complete-production-order-modal.svelte';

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

	function parseInitialStockFilter(): 'all' | 'low' | 'buy' | 'make' {
		const raw = readUrlParam('stockFilter');
		return raw === 'low' || raw === 'buy' || raw === 'make' ? raw : 'all';
	}

	// Navegación mobile (1 = Insumos, 2 = Producción, 3 = Pedidos)
	let mobileStep = $state<1 | 2 | 3>(parseInitialStep());

	// Controles de la barra superior y proyección efímera
	let forecastOpen = $state(false);
	let forecastSearch = $state('');
	let includeZeroDemandMinStock = $state(readUrlParam('minStock') === '1');
	let ephemeralForecast = $state<Record<string, number>>({});
	let overrides = $state<Record<string, MrpOverride>>({});

	// Panel izquierdo (Insumos y Stock)
	let stockPanelMode = $state<'required' | 'quick_stock'>(
		readUrlParam('stockMode') === 'quick_stock' ? 'quick_stock' : 'required'
	);
	let quickStockQuery = $state(readUrlParam('q') ?? '');
	let quickStockFilter = $state<'all' | 'low' | 'buy' | 'make'>(parseInitialStockFilter());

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

	const HORIZON_OPTIONS: Array<{ id: ForecastHorizon; label: string }> = [
		{ id: 'today', label: 'Hoy' },
		{ id: '1d', label: 'Mañana' },
		{ id: 'week', label: '7 días' },
		{ id: 'all', label: 'Todo' }
	];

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
		goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	function toDateKey(d: Date): string {
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	const targetDateStr = $derived.by(() => {
		const base = new Date();
		if (forecastHorizon === 'today') return toDateKey(base);
		if (forecastHorizon === '1d') {
			base.setDate(base.getDate() + 1);
			return toDateKey(base);
		}
		if (forecastHorizon === '2d') {
			base.setDate(base.getDate() + 2);
			return toDateKey(base);
		}
		if (forecastHorizon === '3d') {
			base.setDate(base.getDate() + 3);
			return toDateKey(base);
		}
		if (forecastHorizon === '4d') {
			base.setDate(base.getDate() + 4);
			return toDateKey(base);
		}
		if (forecastHorizon === '5d') {
			base.setDate(base.getDate() + 5);
			return toDateKey(base);
		}
		if (forecastHorizon === '6d') {
			base.setDate(base.getDate() + 6);
			return toDateKey(base);
		}
		if (forecastHorizon === '7d' || forecastHorizon === 'week') {
			base.setDate(base.getDate() + 7);
			return toDateKey(base);
		}
		// 'all': cubrir la fecha real más lejana de preorders pendientes (o hoy si no hay fechas futuras)
		let maxMs = base.getTime();
		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDateMs = order.deliveryDate ? new Date(order.deliveryDate).getTime() : NaN;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const lineDateMs = line.deliveryDate ? new Date(line.deliveryDate).getTime() : orderDateMs;
				if (Number.isFinite(lineDateMs) && lineDateMs > maxMs) {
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
	const filteredTrackableProducts = $derived.by(() => {
		const q = forecastSearch.trim().toLowerCase();
		if (!q) return trackableProducts;
		return trackableProducts.filter(
			(p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
		);
	});
	const activeForecastCount = $derived(
		Object.values(ephemeralForecast).filter((v) => Number(v) > 0).length
	);

	function setForecastQty(productId: string, raw: number) {
		const next = Number.isFinite(raw) ? Math.max(0, roundStockQty(raw)) : 0;
		if (next <= 0) {
			const copy = { ...ephemeralForecast };
			delete copy[productId];
			ephemeralForecast = copy;
		} else {
			ephemeralForecast = { ...ephemeralForecast, [productId]: next };
		}
	}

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
		const targetMs = targetDate.getTime();
		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDate = order.deliveryDate ? new Date(order.deliveryDate) : null;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const effDate = line.deliveryDate ? new Date(line.deliveryDate) : orderDate;
				if (effDate && effDate.getTime() > targetMs) continue;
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

	// Bloque 2A: items fabricables que faltan mandar a cola
	const pendingPlanRows = $derived(
		mrpPlan.productionRows.filter(
			(r) => !r.isImmediate && (r.plannedQuantity > 0 || r.hasOverride)
		)
	);
	const countToCreateInPlan = $derived(
		pendingPlanRows.filter((r) => r.plannedQuantity > 0).length
	);
	// Bloque 2C: items de uso inmediato (no generan orden propia)
	const immediatePlanRows = $derived(mrpPlan.productionRows.filter((r) => r.isImmediate));

	// Columna 1: Consolidado SIN DOBLE CONTEO (cola abierta + nueva demanda proyectada del plan)
	type CombinedRequirementRow = {
		itemId: string;
		item: Item;
		queueRequired: number;
		planRequired: number;
		totalRequired: number;
		usableStock: number;
		inProgressQuantity: number;
		uncoveredShortage: number;
		purchaseSuggested: number;
		afterStock: number;
		status: 'shortage' | 'in_queue' | 'low_stock' | 'ok';
		source: 'queue' | 'plan' | 'both';
		usedByOrderCount: number;
	};

	const queueRequirements = $derived(
		consolidateOpenOrderRequirements({
			items,
			recipeLines,
			scopedOpenOrders: openOrdersAll,
			allOpenOrders: openOrdersAll
		})
	);

	const combinedRequirements = $derived.by<CombinedRequirementRow[]>(() => {
		const map = new Map<string, CombinedRequirementRow>();

		for (const q of queueRequirements) {
			map.set(q.itemId, {
				itemId: q.itemId,
				item: q.item,
				queueRequired: q.requiredQuantity,
				planRequired: 0,
				totalRequired: q.requiredQuantity,
				usableStock: q.usableStock,
				inProgressQuantity: q.inProgressQuantity,
				uncoveredShortage: q.uncoveredShortage,
				purchaseSuggested: q.uncoveredShortage,
				afterStock: q.afterStock,
				status: q.status,
				source: 'queue',
				usedByOrderCount: q.usedByOrderCount
			});
		}

		for (const buy of mrpPlan.shoppingList) {
			const item = itemsById.get(buy.itemId);
			if (!item) continue;
			const existing = map.get(buy.itemId);
			const planReq = roundStockQty(Math.max(0, buy.grossDemand));

			if (existing) {
				const totalReq = roundStockQty(existing.queueRequired + planReq);
				const effectiveTarget = roundStockQty(
					Math.max(totalReq, buy.grossDemand + buy.effectiveMinStock)
				);
				const uncovered = roundStockQty(
					Math.max(0, effectiveTarget - (existing.usableStock + existing.inProgressQuantity))
				);
				const purchaseSuggested =
					uncovered <= 0
						? 0
						: item.baseUnit === 'unit'
							? Math.ceil(uncovered - 1e-9)
							: uncovered;
				const afterStock = roundStockQty(existing.usableStock - totalReq);
				const status: CombinedRequirementRow['status'] =
					uncovered > 1e-6
						? 'shortage'
						: existing.usableStock < totalReq && existing.inProgressQuantity > 1e-6
							? 'in_queue'
							: item.minStock > 0 && afterStock < item.minStock
								? 'low_stock'
								: 'ok';

				map.set(buy.itemId, {
					...existing,
					planRequired: planReq,
					totalRequired: totalReq,
					uncoveredShortage: uncovered,
					purchaseSuggested: Math.max(purchaseSuggested, buy.purchaseQuantity),
					afterStock,
					status,
					source: 'both'
				});
			} else {
				const usableStock = roundStockQty(getActiveUsableStock(item));
				const uncovered = roundStockQty(Math.max(0, buy.purchaseQuantity));
				const afterStock = roundStockQty(usableStock - planReq);
				const status: CombinedRequirementRow['status'] =
					uncovered > 1e-6
						? 'shortage'
						: item.minStock > 0 && afterStock < item.minStock
							? 'low_stock'
							: 'ok';

				map.set(buy.itemId, {
					itemId: buy.itemId,
					item,
					queueRequired: 0,
					planRequired: planReq,
					totalRequired: planReq,
					usableStock,
					inProgressQuantity: roundStockQty(buy.inProgress),
					uncoveredShortage: uncovered,
					purchaseSuggested: buy.purchaseQuantity,
					afterStock,
					status,
					source: 'plan',
					usedByOrderCount: 0
				});
			}
		}

		const prio: Record<CombinedRequirementRow['status'], number> = {
			shortage: 0,
			in_queue: 1,
			low_stock: 2,
			ok: 3
		};
		return Array.from(map.values()).sort((a, b) => {
			const diff = prio[a.status] - prio[b.status];
			if (diff !== 0) return diff;
			return a.item.name.localeCompare(b.item.name, 'es');
		});
	});

	const missingCount = $derived(
		combinedRequirements.filter((r) => r.status === 'shortage').length
	);
	const inQueueComponentsCount = $derived(
		combinedRequirements.filter((r) => r.status === 'in_queue').length
	);

	const quickStockItems = $derived.by(() => {
		const q = quickStockQuery.trim().toLowerCase();
		return items
			.filter((i) => !isPhantomItem(i) && !isImmediateShelfLife(i))
			.filter((i) => {
				if (quickStockFilter === 'buy' && !canItemBeBought(i)) return false;
				if (quickStockFilter === 'make' && !canItemBeMade(i)) return false;
				if (quickStockFilter === 'low') {
					const usable = getActiveUsableStock(i);
					if (!(i.minStock > 0 && usable <= i.minStock)) return false;
				}
				if (q) {
					return i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q);
				}
				return true;
			})
			.sort((a, b) => {
				const aLow = a.minStock > 0 && getActiveUsableStock(a) <= a.minStock ? 0 : 1;
				const bLow = b.minStock > 0 && getActiveUsableStock(b) <= b.minStock ? 0 : 1;
				if (aLow !== bLow) return aLow - bLow;
				return a.name.localeCompare(b.name, 'es');
			});
	});

	async function copyMissingComponents() {
		const missing = combinedRequirements.filter((r) => r.status === 'shortage');
		if (missing.length === 0) return;
		const lines = missing.map(
			(m) =>
				`- ${m.item.name}: faltan ${formatQuantity(m.purchaseSuggested || m.uncoveredShortage)} ${formatUnit(m.item.baseUnit)}`
		);
		const text = [`Faltantes (${activeHorizonLabel}):`, ...lines].join('\n');
		try {
			await navigator.clipboard.writeText(text);
			toast.success('Lista de faltantes copiada');
		} catch {
			toast.error('No se pudo copiar', 'Copiá manualmente los faltantes desde la lista.');
		}
	}

	function getParentItemName(order: ProductionOrderWithDetails): string | null {
		if (!order.parentProductionOrderId) return null;
		return ordersById.get(order.parentProductionOrderId)?.item?.name ?? null;
	}

	function formatDeliveryShort(dateVal: Date | string | null): string {
		if (!dateVal) return 'Inmediata';
		return formatSmartDateTime(dateVal, { fallback: 'Inmediata' });
	}
</script>

<div class="space-y-4 pb-24 lg:pb-4">
	<!-- Barra Superior Compacta del Flujo Operativo 3-en-1 -->
	<div class="rounded-2xl border border-border bg-card shadow-xs overflow-hidden">
		<div class="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 sm:px-4">
			<div class="flex items-center gap-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={onSwitchToDetailedTabs}
					class="h-8 gap-1.5 px-2.5 text-xs font-semibold cursor-pointer"
					title="Salir de Flujo Operativo y volver a Órdenes"
				>
					<ArrowLeft class="size-3.5" />
					<span>Órdenes</span>
				</Button>
				<div class="flex size-8 shrink-0 items-center justify-center rounded-xl bg-tertiary text-tertiary-foreground shadow-2xs">
					<Repeat class="size-4" />
				</div>
				<h2 class="text-sm sm:text-base font-bold text-foreground">Flujo Operativo</h2>
			</div>

			<div class="flex items-center gap-1.5 flex-wrap">
				<!-- Horizonte -->
				<div class="inline-flex items-center rounded-xl border border-border bg-muted/40 p-0.5">
					{#each HORIZON_OPTIONS as h (h.id)}
						<button
							type="button"
							onclick={() => setHorizon(h.id)}
							class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap {forecastHorizon === h.id
								? 'bg-background text-foreground shadow-2xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<span>{h.label}</span>
							{#if horizonCounts[h.id] > 0}
								<span class="font-mono text-[10px] opacity-70">{horizonCounts[h.id]}</span>
							{/if}
						</button>
					{/each}
				</div>

				<!-- Toggle Mínimos / Vidriera -->
				<button
					type="button"
					onclick={() => (includeZeroDemandMinStock = !includeZeroDemandMinStock)}
					class="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer {includeZeroDemandMinStock
						? 'border-primary/40 bg-primary/10 text-primary'
						: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
					title="Incluir reposición de artículos con stock mínimo aunque no tengan pedidos en este horizonte"
				>
					<span>Mínimos</span>
				</button>

				<!-- Toggle Proyección efímera -->
				<button
					type="button"
					onclick={() => (forecastOpen = !forecastOpen)}
					class="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer {forecastOpen || activeForecastCount > 0
						? 'border-secondary/40 bg-secondary/10 text-secondary'
						: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
				>
					<Sparkles class="size-3.5" />
					<span>Proyección</span>
					{#if activeForecastCount > 0}
						<span class="rounded-full bg-secondary px-1.5 py-0.2 font-mono text-[10px] font-bold text-secondary-foreground">
							{activeForecastCount}
						</span>
					{/if}
					{#if forecastOpen}
						<ChevronUp class="size-3.5" />
					{:else}
						<ChevronDown class="size-3.5" />
					{/if}
				</button>
			</div>
		</div>

		<!-- Panel colapsable de Proyección / Forecast efímero -->
		{#if forecastOpen}
			<div class="border-t border-border bg-muted/20 px-3.5 py-3 sm:px-4 space-y-2.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="text-[11px] text-muted-foreground">
						Proyección rápida para sumar producción extra / vidriera a los pedidos de <strong>{activeHorizonLabel}</strong>. No se guarda en base de datos.
					</p>
					<div class="flex items-center gap-1.5">
						<div class="relative w-44">
							<Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground" />
							<Input
								bind:value={forecastSearch}
								placeholder="Filtrar producto..."
								class="h-7 pl-7 text-xs bg-background"
							/>
						</div>
						{#if capabilities.canConfirmMrpPlan}
							<form
								method="POST"
								action="?/prefillHistoricalForecast"
								use:enhance={() => {
									return async ({ result }) => {
										if (result.type === 'success') {
											const data = (result.data as any)?.prefillForecast;
											if (data && typeof data === 'object') {
												ephemeralForecast = { ...data };
											}
											toast.success(
												String((result.data as any)?.message ?? 'Proyección cargada')
											);
										} else if (result.type === 'failure') {
											toast.error(
												'Error',
												String((result.data as any)?.error ?? 'No se pudo consultar historial')
											);
										}
									};
								}}
							>
								<input type="hidden" name="businessId" value={businessId} />
								<input type="hidden" name="targetDate" value={targetDateStr} />
								<Button type="submit" size="sm" variant="outline" class="h-8 sm:h-7 gap-1 text-xs sm:text-[11px] cursor-pointer">
									<History class="size-3" />
									<span>Pre-llenar historial</span>
								</Button>
							</form>
						{/if}
						{#if activeForecastCount > 0}
							<Button
								type="button"
								size="sm"
								variant="ghost"
								class="h-7 gap-1 text-[11px] cursor-pointer"
								onclick={() => (ephemeralForecast = {})}
							>
								<RotateCcw class="size-3" />
								<span>Limpiar</span>
							</Button>
						{/if}
					</div>
				</div>

				{#if filteredTrackableProducts.length === 0}
					<p class="text-xs text-muted-foreground py-2">
						No hay productos activos con receta/artículos vinculados.
					</p>
				{:else}
					<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-0.5">
						{#each filteredTrackableProducts as prod (prod.id)}
							{@const val = ephemeralForecast[prod.id] ?? 0}
							<div
								class="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs bg-background {val > 0
									? 'border-secondary/50 ring-1 ring-secondary/15'
									: 'border-border'}"
							>
								<span class="truncate font-medium text-foreground" title={prod.name}>
									{prod.name}
								</span>
								<div class="inline-flex items-center gap-0.5 shrink-0">
									<button
										type="button"
										onclick={() => setForecastQty(prod.id, val - 1)}
										disabled={val <= 0}
										class="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
									>
										<Minus class="size-3" />
									</button>
									<input
										type="number"
										min="0"
										step="1"
										value={val}
										oninput={(e) => setForecastQty(prod.id, Number((e.currentTarget as HTMLInputElement).value))}
										class="h-6 w-10 rounded-md border border-input bg-background text-center font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
									/>
									<button
										type="button"
										onclick={() => setForecastQty(prod.id, val + 1)}
										class="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground cursor-pointer"
									>
										<Plus class="size-3" />
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Las 3 Columnas del Cockpit Diario -->
	<div class="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
		<!-- ========================================================= -->
		<!-- COLUMNA 1: INSUMOS Y STOCK (COLA + PLAN SIN DOBLE CONTEO) -->
		<!-- ========================================================= -->
		<div
			class="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 overflow-hidden {mobileStep === 1
				? 'block'
				: 'hidden lg:block'}"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<div class="flex items-center gap-2 min-w-0">
					<span class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
						1
					</span>
					<Boxes class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
					<h3 class="text-sm font-bold text-foreground truncate">Insumos y Stock</h3>
				</div>

				<div class="flex items-center gap-1.5 shrink-0">
					{#if missingCount > 0}
						<span class="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
							<AlertTriangle class="size-3" />
							{missingCount}
						</span>
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-7 px-2 gap-1 text-[11px] cursor-pointer"
							onclick={copyMissingComponents}
							title="Copiar faltantes"
						>
							<Copy class="size-3" />
						</Button>
					{:else if inQueueComponentsCount > 0}
						<span class="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
							{inQueueComponentsCount} en cola
						</span>
					{:else}
						<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
							<CheckCircle2 class="size-3" />
							OK
						</span>
					{/if}
				</div>
			</div>

			{#if capabilities.canManageStock}
				<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/40 p-0.5">
					<button
						type="button"
						onclick={() => (stockPanelMode = 'required')}
						class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {stockPanelMode === 'required'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Requeridos ({combinedRequirements.length})
					</button>
					<button
						type="button"
						onclick={() => (stockPanelMode = 'quick_stock')}
						class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {stockPanelMode === 'quick_stock'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Stock rápido
					</button>
				</div>
			{/if}

			{#if stockPanelMode === 'required' || !capabilities.canManageStock}
				{#if combinedRequirements.length === 0}
					<div class="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-8 px-3 text-center text-muted-foreground">
						<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
						<span class="text-xs font-bold text-foreground">Stock cubierto</span>
						<span class="text-[11px]">No hay insumos faltantes para este horizonte.</span>
					</div>
				{:else}
					<div class="space-y-2 lg:max-h-[540px] lg:overflow-y-auto pr-0.5">
						{#each combinedRequirements as row (row.itemId)}
							{@const unit = formatUnit(row.item.baseUnit)}
							{@const isShort = row.status === 'shortage'}
							{@const isQueued = row.status === 'in_queue'}
							{@const isLow = row.status === 'low_stock'}
							{@const canLoad = canItemBeBought(row.item) && capabilities.canManageStock}
							{@const canCreateSub =
								canItemBeMade(row.item) &&
								!isPhantomItem(row.item) &&
								capabilities.canCreateManualProductionOrder &&
								isShort}
							<div
								class="rounded-xl border px-3 py-2.5 text-xs space-y-2 transition-colors {isShort
									? 'border-red-500/35 bg-red-500/5'
									: isQueued
										? 'border-sky-500/35 bg-sky-500/5'
										: isLow
											? 'border-amber-500/35 bg-amber-500/5'
											: 'border-border bg-background'}"
							>
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0 flex-1 space-y-0.5">
										<div class="flex items-center gap-1.5 min-w-0">
											<span
												class="size-2 shrink-0 rounded-full {isShort
													? 'bg-red-500 animate-pulse'
													: isQueued
														? 'bg-sky-500'
														: isLow
															? 'bg-amber-500'
															: 'bg-emerald-500'}"
											></span>
											<span class="font-bold text-foreground truncate" title={row.item.name}>
												{row.item.name}
											</span>
										</div>
										<div class="flex items-center gap-1.5">
											<Badge variant="outline" class="text-[9px] py-0 px-1 font-semibold">
												{row.source === 'both'
													? 'Cola + Plan'
													: row.source === 'queue'
														? 'En cola'
														: 'Plan'}
											</Badge>
											{#if row.usedByOrderCount > 0}
												<span class="text-[10px] text-muted-foreground">
													{row.usedByOrderCount} {row.usedByOrderCount === 1 ? 'orden' : 'órdenes'}
												</span>
											{/if}
										</div>
									</div>

									<div class="flex items-center gap-1 shrink-0">
										{#if canCreateSub}
											<Button
												type="button"
												size="sm"
												variant="outline"
												class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
												onclick={() => openManualModal(row.item.id, row.uncoveredShortage)}
												title="Crear sub-orden de producción"
											>
												<Plus class="size-3" />
												<span>Orden</span>
											</Button>
										{/if}
										{#if canLoad}
											<Button
												type="button"
												size="sm"
												variant={isShort ? 'default' : 'outline'}
												class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
												onclick={() =>
													onOpenAddStockModal(
														row.item,
														row.purchaseSuggested > 0 ? row.purchaseSuggested : row.totalRequired
													)}
												title="Cargar compra / stock"
											>
												<PackagePlus class="size-3" />
												<span>Cargar</span>
											</Button>
										{/if}
									</div>
								</div>

								<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
									<span class="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-foreground">
										{formatQuantity(row.usableStock)} {unit}
									</span>
									{#if row.inProgressQuantity > 0}
										<span class="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
											+{formatQuantity(row.inProgressQuantity)} en cola
										</span>
									{/if}
									<ArrowRight class="size-3 text-muted-foreground shrink-0" />
									{#if isShort}
										<span class="rounded bg-red-500/15 px-1.5 py-0.5 font-mono font-bold text-red-700 dark:text-red-400">
											Faltan {formatQuantity(row.purchaseSuggested || row.uncoveredShortage)} {unit}
										</span>
									{:else if isQueued}
										<span class="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono font-semibold text-sky-700 dark:text-sky-300">
											Cubierto en cola
										</span>
									{:else}
										<span
											class="rounded px-1.5 py-0.5 font-mono font-semibold {isLow
												? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
												: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}"
										>
											{formatQuantity(row.afterStock)} {unit}
										</span>
									{/if}
									<span class="text-[10px] text-muted-foreground">
										(usa {formatQuantity(row.totalRequired)} {unit})
									</span>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			{:else}
				<div class="space-y-2.5">
					<div class="relative">
						<Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
						<Input
							bind:value={quickStockQuery}
							placeholder="Buscar artículo o código..."
							class="h-8 pl-8 text-xs"
						/>
					</div>
					<div class="flex flex-wrap gap-1">
						{#each [
							{ id: 'all', label: 'Todos' },
							{ id: 'low', label: 'Bajo stock' },
							{ id: 'buy', label: 'Compra' },
							{ id: 'make', label: 'Producción' }
						] as f (f.id)}
							<button
								type="button"
								onclick={() => (quickStockFilter = f.id as typeof quickStockFilter)}
								class="rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer {quickStockFilter === f.id
									? 'border-primary bg-primary text-primary-foreground'
									: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
							>
								{f.label}
							</button>
						{/each}
					</div>

					{#if quickStockItems.length === 0}
						<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 px-3 text-center">
							<Package class="size-6 text-muted-foreground/60" />
							<p class="mt-2 text-xs font-semibold text-foreground">Sin artículos coincidentes</p>
						</div>
					{:else}
						<div class="space-y-1.5 lg:max-h-[480px] lg:overflow-y-auto pr-0.5">
							{#each quickStockItems as stockItem (stockItem.id)}
								{@const usable = getActiveUsableStock(stockItem)}
								{@const unit = formatUnit(stockItem.baseUnit)}
								{@const isBelowMin = stockItem.minStock > 0 && usable <= stockItem.minStock}
								<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-2.5 py-2 text-xs">
									<div class="min-w-0 flex-1">
										<p class="font-semibold text-foreground truncate">{stockItem.name}</p>
										<div class="flex items-center gap-1.5 mt-0.5">
											<span class="font-mono text-[10px] text-muted-foreground">{stockItem.code}</span>
											<span
												class="rounded px-1.5 py-0.2 font-mono text-[10px] font-semibold {isBelowMin
													? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
													: 'bg-muted text-foreground'}"
											>
												{formatQuantity(usable)} {unit}
											</span>
										</div>
									</div>
									<div class="flex items-center gap-1 shrink-0">
										{#if canItemBeMade(stockItem) && capabilities.canCreateManualProductionOrder}
											<Button
												type="button"
												size="sm"
												variant="ghost"
												class="h-7 px-1.5 cursor-pointer"
												onclick={() => openManualModal(stockItem.id)}
												title="Crear orden de producción"
											>
												<Factory class="size-3.5 text-secondary" />
											</Button>
										{/if}
										{#if canItemBeBought(stockItem)}
											<Button
												type="button"
												size="sm"
												variant={isBelowMin ? 'default' : 'outline'}
												class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
												onclick={() => onOpenAddStockModal(stockItem)}
											>
												<PackagePlus class="size-3" />
												<span>Cargar</span>
											</Button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- ========================================================= -->
		<!-- COLUMNA 2: PRODUCCIÓN (PLAN MRP + COLA BOTTOM-UP)         -->
		<!-- ========================================================= -->
		<div
			class="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 overflow-hidden {mobileStep === 2
				? 'block'
				: 'hidden lg:block'}"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<div class="flex items-center gap-2 min-w-0">
					<span class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-secondary/15 font-mono text-xs font-bold text-secondary">
						2
					</span>
					<Factory class="size-4 shrink-0 text-secondary" />
					<h3 class="text-sm font-bold text-foreground truncate">Producción</h3>
				</div>

				<div class="flex items-center gap-1.5 shrink-0">
					<span class="rounded-full bg-secondary/15 px-2 py-0.5 font-mono text-[11px] font-bold text-secondary">
						{openOrdersAll.length}
					</span>
					{#if capabilities.canCreateManualProductionOrder}
						<Button
							type="button"
							size="sm"
							variant="outline"
							class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
							onclick={() => openManualModal()}
						>
							<Plus class="size-3" />
							<span>Manual</span>
						</Button>
					{/if}
				</div>
			</div>

			<div class="space-y-4 lg:max-h-[580px] lg:overflow-y-auto pr-0.5">
				<!-- Bloque 2A: Por mandar a cola (MRP) -->
				{#if pendingPlanRows.length > 0}
					<div class="space-y-2 rounded-xl border border-secondary/35 bg-secondary/5 p-3">
						<div class="flex items-center justify-between gap-2">
							<span class="text-[11px] font-bold uppercase tracking-wider text-secondary">
								Por mandar a cola ({countToCreateInPlan})
							</span>
							{#if capabilities.canConfirmMrpPlan && countToCreateInPlan > 0}
								<form
									method="POST"
									action="?/confirmMrpPlan"
									use:enhance={({ action }) => {
										preserveActionSearchParams(action);
										return async ({ result }) => {
											if (result.type === 'redirect') {
												await goto(result.location);
												return;
											}
											if (result.type === 'success') {
												overrides = {};
												toast.success(
													String((result.data as any)?.message ?? 'Órdenes enviadas a cola')
												);
												await invalidateAll();
											} else if (result.type === 'failure') {
												toast.error(
													'Error',
													String((result.data as any)?.error ?? 'No se pudo confirmar el plan')
												);
											}
										};
									}}
								>
									<input type="hidden" name="businessId" value={businessId} />
									<input type="hidden" name="targetDate" value={targetDateStr} />
									<input
										type="hidden"
										name="includeZeroDemandMinStock"
										value={includeZeroDemandMinStock ? 'true' : 'false'}
									/>
									<input
										type="hidden"
										name="ephemeralForecastJson"
										value={JSON.stringify(ephemeralForecast)}
									/>
									<input type="hidden" name="overridesJson" value={JSON.stringify(overrides)} />
									<Button type="submit" size="sm" variant="secondary" class="h-7 px-2.5 gap-1 text-[11px] font-semibold cursor-pointer">
										<Factory class="size-3" />
										<span>Mandar ({countToCreateInPlan})</span>
									</Button>
								</form>
							{/if}
						</div>

						<div class="space-y-1.5">
							{#each pendingPlanRows as row (row.itemId)}
								{@const unit = formatUnit(row.baseUnit)}
								<div class="rounded-lg border border-border bg-background px-2.5 py-2 text-xs space-y-1.5">
									<div class="flex items-start justify-between gap-2">
										<div class="min-w-0">
											<div class="flex items-center gap-1.5">
												<Badge variant="outline" class="font-mono text-[9px] py-0 px-1">
													N{row.bomDepth}
												</Badge>
												<span class="font-bold text-foreground truncate">{row.name}</span>
											</div>
											<p class="text-[10px] text-muted-foreground font-mono mt-0.5">
												Stock {formatQuantity(row.usableStock)} · Cola {formatQuantity(row.inProgress)} · Falta {formatQuantity(row.rawShortage)}
											</p>
										</div>

										<div class="flex items-center gap-1 shrink-0">
											<input
												type="number"
												step="any"
												min="0"
												value={row.plannedQuantity}
												oninput={(e) => setOverrideQty(row.itemId, Number((e.currentTarget as HTMLInputElement).value))}
												class="h-7 w-16 rounded-md border border-input bg-background px-1.5 text-right font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
											/>
											<span class="text-[10px] text-muted-foreground font-mono">{unit}</span>
										</div>
									</div>

									{#if row.suggestedQuantity !== row.rawShortage || row.hasOverride}
										<div class="flex items-center gap-1.5 pt-1 border-t border-border/50">
											{#if row.rawShortage > 0}
												<button
													type="button"
													onclick={() => setOverrideQty(row.itemId, row.rawShortage)}
													class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
												>
													Exacto ({formatQuantity(row.rawShortage)})
												</button>
											{/if}
											{#if row.suggestedQuantity !== row.rawShortage}
												<button
													type="button"
													onclick={() => clearOverride(row.itemId)}
													class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
												>
													Tanda ({formatQuantity(row.suggestedQuantity)})
												</button>
											{/if}
										</div>
									{/if}
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Bloque 2B: Cola activa Bottom-Up -->
				<div class="space-y-2">
					<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-0.5">
						Cola activa Bottom-Up ({openOrdersAll.length})
					</span>
					{#if openOrdersAll.length === 0}
						<div class="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border py-6 px-3 text-center text-muted-foreground">
							<CheckCircle2 class="size-5 text-emerald-500/80" />
							<span class="text-xs font-semibold text-foreground">Sin órdenes en cola</span>
							<span class="text-[11px]">Mandá el plan arriba o creá una orden manual.</span>
						</div>
					{:else}
						{#each openOrdersAll as order (order.id)}
							{@const unit = formatUnit(order.item?.baseUnit)}
							{@const parentName = getParentItemName(order)}
							<div class="rounded-xl border border-border bg-background p-3 space-y-2 text-xs">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-1 mb-0.5">
											<Badge variant="outline" class="font-mono text-[9px] py-0 px-1">
												N{order.bomDepth}
											</Badge>
											<Badge
												variant={order.status === 'in_progress' ? 'secondary' : 'outline'}
												class="text-[9px] py-0 px-1"
											>
												{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
											</Badge>
											<span class="text-[10px] text-muted-foreground">
												{PRODUCTION_ORDER_SOURCE_LABELS[order.source]}
											</span>
										</div>
										<p class="font-bold text-foreground truncate">
											{order.item?.name ?? 'Artículo eliminado'}
										</p>
										{#if parentName}
											<p class="text-[10px] text-muted-foreground truncate">
												Sub-orden de <span class="font-semibold text-foreground">{parentName}</span>
											</p>
										{/if}
									</div>
									<p class="font-mono text-sm font-bold shrink-0">
										{formatQuantity(order.plannedQuantity)} {unit}
									</p>
								</div>

								{#if order.readiness.status === 'ready'}
									<span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
										<CheckCircle2 class="size-3" />
										Lista para producir
									</span>
								{:else}
									<div class="flex flex-wrap items-center gap-1">
										{#each order.readiness.missingComponents as missing (missing.itemId)}
											{@const missingItem = itemsById.get(missing.itemId)}
											{#if missingItem && canItemBeBought(missingItem) && capabilities.canManageStock}
												<button
													type="button"
													onclick={() => onOpenAddStockModal(missingItem, missing.shortageQuantity)}
													class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 hover:border-primary hover:text-primary cursor-pointer"
													title="Cargar stock faltante"
												>
													<PackagePlus class="size-2.5" />
													<span>{missing.itemName} -{formatQuantity(missing.shortageQuantity)}</span>
												</button>
											{:else if missingItem && canItemBeMade(missingItem) && !isPhantomItem(missingItem) && capabilities.canCreateManualProductionOrder}
												<button
													type="button"
													onclick={() => openManualModal(missingItem.id, missing.shortageQuantity)}
													class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 hover:border-secondary hover:text-secondary cursor-pointer"
													title="Crear sub-orden"
												>
													<Factory class="size-2.5" />
													<span>{missing.itemName} -{formatQuantity(missing.shortageQuantity)}</span>
												</button>
											{:else}
												<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-800 dark:text-amber-300">
													{missing.itemName} -{formatQuantity(missing.shortageQuantity)}
												</span>
											{/if}
										{/each}
									</div>
								{/if}

								<div class="flex flex-wrap items-center justify-end gap-1 pt-1.5 border-t border-border/50">
									{#if order.item}
										<Button
											type="button"
											size="sm"
											variant="ghost"
											class="h-7 px-1.5 text-[11px] cursor-pointer"
											onclick={() => onViewRecipe(order.itemId)}
											title="Ver receta"
										>
											<BookOpen class="size-3.5" />
										</Button>
									{/if}
									{#if capabilities.canExecuteProduction && order.status === 'planned'}
										<form
											method="POST"
											action="?/startProductionOrder"
											use:enhance={({ action }) => {
												preserveActionSearchParams(action);
												return async ({ result }) => {
													if (result.type === 'redirect') {
														await goto(result.location);
														return;
													}
													if (result.type === 'success') {
														toast.success('Orden iniciada');
														await invalidateAll();
													} else if (result.type === 'failure') {
														toast.error(
															'Error',
															String((result.data as any)?.error ?? 'No se pudo iniciar')
														);
													}
												};
											}}
										>
											<input type="hidden" name="businessId" value={businessId} />
											<input type="hidden" name="id" value={order.id} />
											<Button type="submit" size="sm" variant="outline" class="h-7 px-2 gap-1 text-[11px] cursor-pointer">
												<Play class="size-3" />
												<span>Iniciar</span>
											</Button>
										</form>
									{/if}
									{#if capabilities.canExecuteProduction}
										<Button
											type="button"
											size="sm"
											class="h-7 px-2 gap-1 text-[11px] cursor-pointer"
											onclick={() => (completingOrder = order)}
										>
											<CheckCircle2 class="size-3" />
											<span>Completar</span>
										</Button>
									{/if}
									{#if capabilities.canCancelProductionOrder}
										<form
											method="POST"
											action="?/cancelProductionOrder"
											use:enhance={({ action }) => {
												preserveActionSearchParams(action);
												return async ({ result }) => {
													if (result.type === 'redirect') {
														await goto(result.location);
														return;
													}
													if (result.type === 'success') {
														toast.info('Orden cancelada');
														await invalidateAll();
													} else if (result.type === 'failure') {
														toast.error(
															'Error',
															String((result.data as any)?.error ?? 'No se pudo cancelar')
														);
													}
												};
											}}
										>
											<input type="hidden" name="businessId" value={businessId} />
											<input type="hidden" name="id" value={order.id} />
											<HoldConfirmButton
												submit
												variant="ghost"
												size="sm"
												durationMs={1100}
												hintLabel="Mantené..."
												class="h-7 px-2 text-[11px]"
												title="Mantené presionado para cancelar esta orden"
											>
												Cancelar
											</HoldConfirmButton>
										</form>
									{/if}
								</div>
							</div>
						{/each}
					{/if}
				</div>

				<!-- Bloque 2C: Al momento / Uso inmediato -->
				{#if immediatePlanRows.length > 0}
					<div class="space-y-1.5 pt-2 border-t border-border/60">
						<span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
							<Sparkles class="size-3" />
							Al momento / Sin stock previo ({immediatePlanRows.length})
						</span>
						{#each immediatePlanRows as imm (imm.itemId)}
							<div class="flex items-center justify-between gap-2 rounded-lg border border-secondary/30 bg-secondary/5 px-2.5 py-1.5 text-[11px]">
								<span class="font-semibold text-foreground truncate">{imm.name}</span>
								<span class="font-mono font-bold text-secondary shrink-0">
									{formatQuantity(imm.grossDemand)} {formatUnit(imm.baseUnit)}
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<!-- ========================================================= -->
		<!-- COLUMNA 3: PEDIDOS, COBROS Y ENTREGAS                     -->
		<!-- ========================================================= -->
		<div
			class="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 overflow-hidden {mobileStep === 3
				? 'block'
				: 'hidden lg:block'}"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<div class="flex items-center gap-2">
					<span class="flex size-6 items-center justify-center rounded-lg bg-emerald-500/15 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
						3
					</span>
					<PackageCheck class="size-4 text-emerald-600 dark:text-emerald-400" />
					<h3 class="text-sm font-bold text-foreground">Pedidos y Entregas</h3>
				</div>

				<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
					{readyOrders.length}/{ordersInHorizon.length} listos
				</span>
			</div>

			{#if producibleOrders.length > 0}
				<Button
					type="button"
					variant="secondary"
					size="sm"
					class="w-full h-9 justify-between px-3 font-semibold shadow-2xs cursor-pointer"
					onclick={() => onProduceOrders(producibleOrders, activeHorizonLabel)}
				>
					<span class="inline-flex items-center gap-1.5">
						<ClipboardList class="size-4" />
						<span>Hoja de Producción</span>
					</span>
					<span class="rounded-md bg-secondary-foreground/20 px-2 py-0.5 font-mono text-xs font-bold">
						{producibleOrders.length}
					</span>
				</Button>
			{/if}

			{#if ordersInHorizon.length === 0}
				<div class="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border py-8 px-3 text-center text-muted-foreground">
					<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
					<span class="text-xs font-bold text-foreground">Sin pedidos pendientes</span>
				</div>
			{:else}
				<div class="space-y-3 lg:max-h-[540px] lg:overflow-y-auto pr-0.5">
					{#if unconfirmedOrders.length > 0}
						<div class="space-y-2">
							<span class="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-400 block px-0.5">
								Sin confirmar ({unconfirmedOrders.length})
							</span>
							{#each unconfirmedOrders as order (order.id)}
								<div class="rounded-xl border border-violet-500/35 bg-violet-500/5 p-3 space-y-2 text-xs">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<button
												type="button"
												onclick={() => onViewOrder(order)}
												class="font-mono font-bold text-foreground hover:underline shrink-0 cursor-pointer"
											>
												{order.orderNumber}
											</button>
											<span class="font-bold text-foreground truncate">{order.customerName}</span>
										</div>
										<button
											type="button"
											onclick={() => onViewOrder(order)}
											class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground cursor-pointer shrink-0"
										>
											<Eye class="size-3.5" />
										</button>
									</div>
									<p class="text-[11px] text-muted-foreground truncate">
										{formatDeliveryShort(order.deliveryDate)} · {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
									</p>
									<div class="flex justify-end gap-1.5 pt-1.5 border-t border-violet-500/20">
										<Button
											type="button"
											size="sm"
											variant="secondary"
											class="h-7 px-2.5 text-[11px] font-semibold gap-1 cursor-pointer"
											onclick={() => onConfirmOrder(order)}
										>
											<Check class="size-3.5" />
											<span>Confirmar</span>
										</Button>
									</div>
								</div>
							{/each}
						</div>
					{/if}

					{#if pendingAssemblyOrders.length > 0}
						<div class="space-y-2">
							<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-0.5">
								Por preparar ({pendingAssemblyOrders.length})
							</span>
							{#each pendingAssemblyOrders as order (order.id)}
								{@const canProduceSingle =
									order.status === 'pending' &&
									order.items.some((i) => i.status === 'pending_delivery')}
								{@const isUnpaid = order.paymentStatus !== 'paid'}
								<div class="rounded-xl border border-border bg-background p-3 space-y-2 text-xs">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
												<Clock class="size-3" />
											</span>
											<button
												type="button"
												onclick={() => onViewOrder(order)}
												class="font-mono font-bold text-foreground hover:underline shrink-0 cursor-pointer"
											>
												{order.orderNumber}
											</button>
											<span class="font-bold text-foreground truncate">{order.customerName}</span>
										</div>
										<button
											type="button"
											onclick={() => onViewOrder(order)}
											class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer shrink-0"
										>
											<Eye class="size-3.5" />
										</button>
									</div>
									<p class="text-[11px] text-muted-foreground truncate">
										{formatDeliveryShort(order.deliveryDate)} · {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
									</p>
									<div class="flex flex-wrap justify-end gap-1.5 pt-1.5 border-t border-border/50">
										{#if isUnpaid}
											<Button
												type="button"
												size="sm"
												variant="outline"
												class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
												onclick={() => onPayOrder(order)}
											>
												<DollarSign class="size-3" />
												<span>Cobrar</span>
											</Button>
										{/if}
										{#if canProduceSingle}
											<Button
												type="button"
												size="sm"
												class="h-7 px-2.5 text-[11px] font-semibold gap-1 cursor-pointer"
												onclick={() => onProduceOrders([order], order.orderNumber)}
											>
												<CheckCircle2 class="size-3.5" />
												<span>Marcar listo</span>
											</Button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}

					{#if readyOrders.length > 0}
						<div class="space-y-2 {pendingAssemblyOrders.length > 0 || unconfirmedOrders.length > 0 ? 'pt-2 border-t border-border/60' : ''}">
							<span class="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block px-0.5">
								Listos para entregar ({readyOrders.length})
							</span>
							{#each readyOrders as order (order.id)}
								{@const isUnpaid = order.paymentStatus !== 'paid'}
								<div class="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-2 text-xs">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
												<PackageCheck class="size-3.5" />
											</span>
											<button
												type="button"
												onclick={() => onViewOrder(order)}
												class="font-mono font-bold text-foreground hover:underline shrink-0 cursor-pointer"
											>
												{order.orderNumber}
											</button>
											<span class="font-bold text-foreground truncate">{order.customerName}</span>
										</div>
										<button
											type="button"
											onclick={() => onViewOrder(order)}
											class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground cursor-pointer shrink-0"
										>
											<Eye class="size-3.5" />
										</button>
									</div>
									<p class="text-[11px] text-muted-foreground truncate">
										{formatDeliveryShort(order.deliveryDate)} · {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
									</p>
									<div class="flex flex-wrap justify-end gap-1.5 pt-1.5 border-t border-emerald-500/20">
										{#if isUnpaid}
											<Button
												type="button"
												size="sm"
												variant="outline"
												class="h-7 px-2 text-[11px] gap-1 cursor-pointer bg-background"
												onclick={() => onPayOrder(order)}
											>
												<DollarSign class="size-3" />
												<span>Cobrar</span>
											</Button>
										{/if}
										<Button
											type="button"
											size="sm"
											variant="default"
											class="h-7 px-2.5 text-[11px] font-semibold gap-1 cursor-pointer"
											onclick={() => onDeliverOrder(order)}
										>
											<Truck class="size-3.5" />
											<span>Entregar</span>
										</Button>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>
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
