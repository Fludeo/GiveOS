<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		getActiveUsableStock,
		getDirectUnitCost,
		isImmediateShelfLife,
		isPhantomItem,
		roundStockQty,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import {
		STOCK_LOSS_REASONS,
		STOCK_LOSS_REASON_LABELS,
		type StockLossReason
	} from '#lib/features/items/domain/stock-loss.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import {
		calculateMrp,
		consolidateOpenOrderRequirements,
		flattenDirectConsumption
	} from '#lib/features/production/domain/mrp-engine';
	import {
		PRODUCTION_ORDER_SOURCE_LABELS,
		PRODUCTION_ORDER_STATUS_LABELS,
		type ProductionOrderWithDetails
	} from '#lib/features/production/domain/production-order.entity';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Plus from '@lucide/svelte/icons/plus';
	import Play from '@lucide/svelte/icons/play';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import X from '@lucide/svelte/icons/x';
	import Factory from '@lucide/svelte/icons/factory';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Search from '@lucide/svelte/icons/search';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Boxes from '@lucide/svelte/icons/boxes';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Layers from '@lucide/svelte/icons/layers';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Copy from '@lucide/svelte/icons/copy';
	import Package from '@lucide/svelte/icons/package';
	import { formatCurrency, formatDate, formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		businessId: string;
		items: Item[];
		recipeLines: RecipeLine[];
		productionOrders: ProductionOrderWithDetails[];
		capabilities: OperationalCapabilities;
		initialBatchFilter?: string | null;
		initialNewItemId?: string | null;
		onViewRecipe: (itemId: string) => void;
		onOpenAddStock?: (item: Item, suggestedQty: number) => void;
	}

	let {
		businessId,
		items,
		recipeLines,
		productionOrders,
		capabilities,
		initialBatchFilter = null,
		initialNewItemId = null,
		onViewRecipe,
		onOpenAddStock
	}: Props = $props();

	const makableItems = $derived(items.filter((i) => canItemBeMade(i) && !isPhantomItem(i)));
	const itemsById = $derived(new Map(items.map((i) => [i.id, i])));
	const ordersById = $derived(new Map(productionOrders.map((o) => [o.id, o])));
	const linesByParent = $derived.by(() => {
		const map = new Map<string, RecipeLine[]>();
		for (const l of recipeLines) {
			const list = map.get(l.parentItemId) ?? [];
			list.push(l);
			map.set(l.parentItemId, list);
		}
		return map;
	});

	// Estado de navegación y filtros
	let activeTab = $state<'queue' | 'components' | 'history'>('queue');
	let searchQuery = $state('');
	let statusFilter = $state<'all' | 'ready' | 'in_progress' | 'waiting'>('all');
	let groupByBatch = $state(false);
	let batchFilter = $state<string | null>(null);
	let lastInitializedBatch = $state<string | null>(null);
	let panelMode = $state<'required' | 'quick_stock'>('required');
	let quickStockQuery = $state('');
	let quickStockFilter = $state<'all' | 'low' | 'buy' | 'make'>('all');
	$effect(() => {
		if (initialBatchFilter && initialBatchFilter !== lastInitializedBatch) {
			lastInitializedBatch = initialBatchFilter;
			batchFilter = initialBatchFilter;
		}
	});

	const openOrdersAll = $derived(
		productionOrders.filter((o) => o.status === 'planned' || o.status === 'in_progress')
	);
	const closedOrdersAll = $derived(
		productionOrders.filter((o) => o.status === 'completed' || o.status === 'cancelled')
	);

	// KPIs
	const readyCount = $derived(
		openOrdersAll.filter((o) => o.readiness.status === 'ready').length
	);
	const inProgressCount = $derived(
		openOrdersAll.filter((o) => o.status === 'in_progress').length
	);
	const waitingCount = $derived(
		openOrdersAll.filter((o) => o.readiness.status === 'waiting_components').length
	);
	const completedTodayCount = $derived.by(() => {
		const todayKey = new Date().toISOString().slice(0, 10);
		return closedOrdersAll.filter((o) => {
			if (o.status !== 'completed' || !o.completedAt) return false;
			return new Date(o.completedAt).toISOString().slice(0, 10) === todayKey;
		}).length;
	});

	// Filtros aplicados
	const filteredOpenOrders = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return openOrdersAll.filter((o) => {
			if (batchFilter && o.planningBatchId !== batchFilter) return false;
			if (statusFilter === 'ready' && o.readiness.status !== 'ready') return false;
			if (statusFilter === 'in_progress' && o.status !== 'in_progress') return false;
			if (statusFilter === 'waiting' && o.readiness.status !== 'waiting_components') return false;
			if (q) {
				const name = (o.item?.name ?? '').toLowerCase();
				const code = (o.item?.code ?? '').toLowerCase();
				const notes = (o.notes ?? '').toLowerCase();
				if (!name.includes(q) && !code.includes(q) && !notes.includes(q)) return false;
			}
			return true;
		});
	});

	const groupedOpenOrders = $derived.by(() => {
		if (!groupByBatch) return null;
		const groups = new Map<string, ProductionOrderWithDetails[]>();
		for (const o of filteredOpenOrders) {
			const key = o.planningBatchId || o.parentProductionOrderId || 'manual';
			const list = groups.get(key) ?? [];
			list.push(o);
			groups.set(key, list);
		}
		return Array.from(groups.entries()).map(([key, list]) => ({
			key,
			label:
				key === 'manual'
					? 'Órdenes individuales'
					: `Lote ${key.slice(-6).toUpperCase()}`,
			orders: list
		}));
	});

	const filteredClosedOrders = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return closedOrdersAll.filter((o) => {
			if (batchFilter && o.planningBatchId !== batchFilter) return false;
			if (q) {
				const name = (o.item?.name ?? '').toLowerCase();
				const code = (o.item?.code ?? '').toLowerCase();
				if (!name.includes(q) && !code.includes(q)) return false;
			}
			return true;
		});
	});

	// Consolidado de componentes para el panel izquierdo
	const scopedOpenOrdersForComponents = $derived(
		batchFilter ? openOrdersAll.filter((o) => o.planningBatchId === batchFilter) : openOrdersAll
	);

	const consolidatedComponents = $derived(
		consolidateOpenOrderRequirements({
			items,
			recipeLines,
			scopedOpenOrders: scopedOpenOrdersForComponents,
			allOpenOrders: openOrdersAll
		})
	);

	const uncoveredShortageCount = $derived(
		consolidatedComponents.filter((r) => r.status === 'shortage').length
	);
	const inQueueComponentsCount = $derived(
		consolidatedComponents.filter((r) => r.status === 'in_queue').length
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
		const missing = consolidatedComponents.filter((r) => r.status === 'shortage');
		if (missing.length === 0) return;
		const header = batchFilter
			? `Faltantes para Lote ${batchFilter.slice(-6).toUpperCase()}:`
			: 'Faltantes para producción abierta:';
		const lines = missing.map(
			(m) => `- ${m.item.name}: faltan ${formatQuantity(m.uncoveredShortage)} ${formatUnit(m.item.baseUnit)}`
		);
		const text = [header, ...lines].join('\n');
		try {
			await navigator.clipboard.writeText(text);
			toast.success('Lista de faltantes copiada');
		} catch {
			toast.error('No se pudo copiar', 'Copiá manualmente los faltantes desde la lista.');
		}
	}

	function getParentItemName(order: ProductionOrderWithDetails): string | null {
		if (!order.parentProductionOrderId) return null;
		const parent = ordersById.get(order.parentProductionOrderId);
		return parent?.item?.name ?? null;
	}

	function toggleKpiFilter(next: 'ready' | 'in_progress' | 'waiting') {
		activeTab = 'queue';
		statusFilter = statusFilter === next ? 'all' : next;
	}

	// Modal: Nueva orden manual
	let showManualModal = $state(false);
	let manualItemId = $state('');
	let manualQty = $state(1);
	let manualScheduledFor = $state(new Date().toISOString().slice(0, 10));
	let manualNotes = $state('');
	let generateSubOrders = $state(true);
	let handledInitialNewItem = $state<string | null>(null);

	function openManualModal(preselectItemId?: string, preselectQty?: number) {
		const target =
			(preselectItemId ? makableItems.find((i) => i.id === preselectItemId) : null) ??
			makableItems[0] ??
			null;
		manualItemId = target?.id ?? '';
		manualQty =
			preselectQty !== undefined && preselectQty > 0
				? roundStockQty(preselectQty)
				: (target?.yieldQuantity ?? 1);
		manualScheduledFor = new Date().toISOString().slice(0, 10);
		manualNotes = '';
		generateSubOrders = true;
		showManualModal = true;
	}

	$effect(() => {
		if (
			initialNewItemId &&
			initialNewItemId !== handledInitialNewItem &&
			capabilities.canCreateManualProductionOrder &&
			makableItems.some((i) => i.id === initialNewItemId)
		) {
			handledInitialNewItem = initialNewItemId;
			openManualModal(initialNewItemId);
		}
	});

	const selectedManualItem = $derived(
		manualItemId ? (makableItems.find((i) => i.id === manualItemId) ?? null) : null
	);

	const manualPreview = $derived.by(() => {
		if (!showManualModal || !manualItemId || !manualQty || manualQty <= 0) {
			return null;
		}
		const targetDate = manualScheduledFor
			? new Date(`${manualScheduledFor}T23:59:59`)
			: new Date();
		const plan = calculateMrp({
			items,
			recipeLines,
			salesProducts: [],
			preorderItems: [],
			ephemeralForecast: {},
			manualItemDemands: [{ itemId: manualItemId, quantity: Number(manualQty) }],
			openProductionOrders: openOrdersAll,
			targetDate: Number.isNaN(targetDate.getTime()) ? new Date() : targetDate,
			overrides: {
				[manualItemId]: { quantity: Number(manualQty), mode: 'make' }
			}
		});
		return {
			subOrders: plan.productionRows.filter(
				(r) => r.itemId !== manualItemId && r.plannedQuantity > 0
			),
			shoppingList: plan.shoppingList
		};
	});

	// Modal: Completar orden
	let completingOrder = $state<ProductionOrderWithDetails | null>(null);
	let producedQty = $state(0);
	let completeNotes = $state('');
	let editedConsumptions = $state<Record<string, number>>({});
	let scraps = $state<
		Array<{ itemId: string; quantity: number; reason: StockLossReason; notes: string }>
	>([]);

	function openCompleteModal(order: ProductionOrderWithDetails) {
		completingOrder = order;
		const rem = Math.max(0.0001, order.plannedQuantity - order.producedQuantity);
		producedQty = rem;
		completeNotes = '';
		editedConsumptions = {};
		scraps = [];
	}

	const theoreticalLines = $derived.by(() => {
		if (!completingOrder || producedQty <= 0) return [];
		const reqMap = flattenDirectConsumption(
			completingOrder.itemId,
			Number(producedQty),
			itemsById,
			linesByParent
		);
		return Array.from(reqMap.entries())
			.map(([itemId, qty]) => {
				const item = itemsById.get(itemId);
				if (!item) return null;
				return {
					itemId,
					code: item.code,
					name: item.name,
					baseUnit: item.baseUnit,
					theoreticalQty: qty,
					availableStock: getActiveUsableStock(item),
					unitCost: getDirectUnitCost(item)
				};
			})
			.filter((x): x is NonNullable<typeof x> => x !== null);
	});

	const hasEditedConsumptions = $derived(Object.keys(editedConsumptions).length > 0);

	const actualConsumptionsPayload = $derived(
		theoreticalLines.map((line) => ({
			itemId: line.itemId,
			quantity:
				editedConsumptions[line.itemId] !== undefined
					? Math.max(0, Number(editedConsumptions[line.itemId]))
					: line.theoreticalQty
		}))
	);

	const estimatedRealUnitCost = $derived.by(() => {
		if (!producedQty || producedQty <= 0) return 0;
		let total = 0;
		for (const line of theoreticalLines) {
			const qty =
				editedConsumptions[line.itemId] !== undefined
					? Math.max(0, Number(editedConsumptions[line.itemId]))
					: line.theoreticalQty;
			total += qty * line.unitCost;
		}
		return total / Number(producedQty);
	});

	function addScrapRow() {
		if (!completingOrder) return;
		scraps = [
			...scraps,
			{ itemId: completingOrder.itemId, quantity: 0, reason: 'production_error', notes: '' }
		];
	}
</script>

<div class="space-y-5">
	<!-- KPIs interactivos -->
	<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<button
			type="button"
			onclick={() => toggleKpiFilter('ready')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {statusFilter === 'ready' && activeTab === 'queue'
				? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
				: 'border-border bg-card hover:border-emerald-500/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Listas para producir
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
					<CheckCircle2 class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{readyCount}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Con componentes disponibles</p>
		</button>

		<button
			type="button"
			onclick={() => toggleKpiFilter('in_progress')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {statusFilter === 'in_progress' && activeTab === 'queue'
				? 'border-secondary bg-secondary/10 ring-1 ring-secondary/30'
				: 'border-border bg-card hover:border-secondary/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				En curso
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
					<Play class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{inProgressCount}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Actualmente en elaboración</p>
		</button>

		<button
			type="button"
			onclick={() => toggleKpiFilter('waiting')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {statusFilter === 'waiting' && activeTab === 'queue'
				? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/30'
				: 'border-border bg-card hover:border-amber-500/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Esperando componentes
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
					<AlertTriangle class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{waitingCount}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Aviso informativo (no bloquea)</p>
		</button>

		<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Completadas hoy
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/15 text-primary">
					<Factory class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{completedTodayCount}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Lotes cerrados en el día</p>
		</div>
	</div>

	<!-- Toolbar -->
	<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div class="inline-flex flex-wrap rounded-xl border border-border bg-card p-1 w-fit">
			<button
				type="button"
				onclick={() => (activeTab = 'queue')}
				class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'queue'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Cola activa ({openOrdersAll.length})
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'components')}
				class="xl:hidden inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'components'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<span>Componentes</span>
				{#if uncoveredShortageCount > 0}
					<span
						class="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold {activeTab === 'components'
							? 'bg-white/25 text-white'
							: 'bg-red-500/15 text-red-600 dark:text-red-400'}"
					>
						{uncoveredShortageCount}
					</span>
				{/if}
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'history')}
				class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'history'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Historial ({closedOrdersAll.length})
			</button>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if capabilities.canPlanMrp}
				<Button href="/planning" variant="outline" size="sm" class="h-9 gap-1.5 text-xs cursor-pointer">
					<Boxes class="size-3.5" />
					Planificación MRP
				</Button>
			{/if}
			{#if capabilities.canCreateManualProductionOrder}
				<Button
					onclick={() => openManualModal()}
					size="sm"
					class="h-9 gap-1.5 text-xs cursor-pointer"
					disabled={makableItems.length === 0}
				>
					<Plus class="size-4" />
					<span>Nueva orden manual</span>
				</Button>
			{/if}
		</div>
	</div>

	{#snippet orderRowActions(order: ProductionOrderWithDetails)}
		<div class="inline-flex flex-wrap items-center justify-end gap-1.5">
			{#if order.item}
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="h-8 gap-1 text-xs cursor-pointer"
					onclick={() => onViewRecipe(order.itemId)}
					title="Ver receta"
				>
					<BookOpen class="size-3.5" />
					<span class="sm:hidden">Receta</span>
				</Button>
			{/if}
			{#if capabilities.canExecuteProduction && order.status === 'planned'}
				<form
					method="POST"
					action="?/startProductionOrder"
					use:enhance={() => {
						return async ({ result, update }) => {
							if (result.type === 'success') {
								toast.success('Orden iniciada');
							} else if (result.type === 'failure') {
								toast.error('Error', String((result.data as any)?.error ?? 'No se pudo iniciar'));
							}
							await update();
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="id" value={order.id} />
					<Button type="submit" size="sm" variant="outline" class="h-8 gap-1 text-xs cursor-pointer">
						<Play class="size-3" />
						Iniciar
					</Button>
				</form>
			{/if}
			{#if capabilities.canExecuteProduction}
				<Button
					type="button"
					size="sm"
					class="h-8 gap-1 text-xs cursor-pointer"
					onclick={() => openCompleteModal(order)}
				>
					<CheckCircle2 class="size-3" />
					Completar
				</Button>
			{/if}
			{#if capabilities.canCancelProductionOrder}
				<form
					method="POST"
					action="?/cancelProductionOrder"
					use:enhance={() => {
						return async ({ result, update }) => {
							if (result.type === 'success') {
								toast.info('Orden cancelada');
							} else if (result.type === 'failure') {
								toast.error('Error', String((result.data as any)?.error ?? 'No se pudo cancelar'));
							}
							await update();
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="id" value={order.id} />
					<Button
						type="submit"
						size="sm"
						variant="ghost"
						class="h-8 text-xs text-destructive hover:text-destructive cursor-pointer"
					>
						Cancelar
					</Button>
				</form>
			{/if}
		</div>
	{/snippet}

	{#snippet ordersTable(list: ProductionOrderWithDetails[])}
		<div class="space-y-3">
			{#each list as order (order.id)}
				{@const unit = formatUnit(order.item?.baseUnit)}
				{@const parentName = getParentItemName(order)}
				<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-border/90 space-y-3">
					<div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
						<div class="min-w-0 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
								<Badge variant="outline" class="font-mono text-[10px] py-0 px-1.5">N{order.bomDepth}</Badge>
								<Badge
									variant={order.status === 'in_progress' ? 'secondary' : 'outline'}
									class="text-[10px] py-0 px-1.5"
								>
									{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
								</Badge>
								<span class="text-[11px] text-muted-foreground">
									{PRODUCTION_ORDER_SOURCE_LABELS[order.source]}
								</span>
								{#if parentName}
									<Badge variant="outline" class="text-[10px] py-0 px-1.5">
										Sub-orden de {parentName}
									</Badge>
								{:else if order.parentProductionOrderId}
									<Badge variant="outline" class="text-[10px] py-0 px-1.5">Sub-orden</Badge>
								{/if}
							</div>
							<p class="font-bold text-sm sm:text-base text-foreground truncate">
								{order.item?.name ?? 'Artículo eliminado'}
							</p>
							<p class="text-[11px] text-muted-foreground font-mono">
								{order.item?.code ?? ''}
								{#if order.scheduledFor}
									· Prog: {formatDate(new Date(order.scheduledFor).toISOString())}
								{/if}
								{#if order.notes}
									· <span class="font-sans">{order.notes}</span>
								{/if}
							</p>
						</div>

						<div class="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
							<p class="font-mono text-base sm:text-lg font-bold text-foreground">
								{formatQuantity(order.plannedQuantity)} {unit}
							</p>
							{#if order.readiness.status === 'ready'}
								<span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
									<CheckCircle2 class="size-3" />
									Lista para producir
								</span>
							{:else}
								<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
									<AlertTriangle class="size-3" />
									Esperando componentes
								</span>
							{/if}
						</div>
					</div>

					{#if order.readiness.status !== 'ready' && order.readiness.missingComponents.length > 0}
						<div class="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2">
							<span class="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 mr-1">
								Faltan:
							</span>
							{#each order.readiness.missingComponents as missing (missing.itemId)}
								{@const missingItem = itemsById.get(missing.itemId)}
								{@const canLoadMissing =
									Boolean(missingItem && canItemBeBought(missingItem) && capabilities.canManageStock && onOpenAddStock)}
								{@const canMakeMissing =
									Boolean(
										missingItem &&
											canItemBeMade(missingItem) &&
											!isPhantomItem(missingItem) &&
											capabilities.canCreateManualProductionOrder
									)}
								{#if canLoadMissing && missingItem}
									<button
										type="button"
										onclick={() => onOpenAddStock?.(missingItem, missing.shortageQuantity)}
										class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:border-primary hover:bg-primary/5 hover:text-primary transition-colors cursor-pointer"
										title="Cargar stock de este componente"
									>
										<PackagePlus class="size-3 text-primary" />
										<span>{missing.itemName}</span>
										<span class="font-mono font-bold text-amber-700 dark:text-amber-300">
											-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
										</span>
									</button>
								{:else if canMakeMissing && missingItem}
									<button
										type="button"
										onclick={() => openManualModal(missingItem.id, missing.shortageQuantity)}
										class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:border-secondary hover:bg-secondary/5 hover:text-secondary transition-colors cursor-pointer"
										title="Crear orden de producción para este sub-ensamble"
									>
										<Factory class="size-3 text-secondary" />
										<span>{missing.itemName}</span>
										<span class="font-mono font-bold text-amber-700 dark:text-amber-300">
											-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
										</span>
									</button>
								{:else}
									<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground">
										<span>{missing.itemName}</span>
										<span class="font-mono font-semibold text-amber-700 dark:text-amber-300">
											-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
										</span>
									</span>
								{/if}
							{/each}
						</div>
					{/if}

					<div class="flex flex-wrap items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
						{@render orderRowActions(order)}
					</div>
				</div>
			{/each}
		</div>
	{/snippet}

	{#if activeTab !== 'history'}
		<div class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
			<!-- Columna izquierda: Componentes consolidados y Stock rápido -->
			<aside
				class="xl:col-span-4 xl:sticky xl:top-4 rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 {activeTab === 'components'
					? 'block'
					: 'hidden xl:block'}"
			>
				<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
					<div class="flex items-center gap-2 min-w-0">
						<div class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
							<Boxes class="size-4" />
						</div>
						<h3 class="text-sm font-bold text-foreground truncate">Componentes y Stock</h3>
					</div>

					<div class="flex items-center gap-1.5 shrink-0">
						{#if uncoveredShortageCount > 0}
							<span class="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
								<AlertTriangle class="size-3" />
								{uncoveredShortageCount}
							</span>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-7 px-2 gap-1 text-[11px] cursor-pointer"
								onclick={copyMissingComponents}
								title="Copiar lista de componentes faltantes"
							>
								<Copy class="size-3" />
								<span>Copiar</span>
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

				{#if capabilities.canManageStock && onOpenAddStock}
					<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/40 p-0.5">
						<button
							type="button"
							onclick={() => (panelMode = 'required')}
							class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {panelMode === 'required'
								? 'bg-background text-foreground shadow-2xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Requeridos ({consolidatedComponents.length})
						</button>
						<button
							type="button"
							onclick={() => (panelMode = 'quick_stock')}
							class="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {panelMode === 'quick_stock'
								? 'bg-background text-foreground shadow-2xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Stock rápido
						</button>
					</div>
				{/if}

				{#if panelMode === 'required' || !(capabilities.canManageStock && onOpenAddStock)}
					<p class="text-[11px] text-muted-foreground leading-relaxed">
						Consolidado de las órdenes abiertas. Cargá compras o creá sub-órdenes directo sin salir de esta vista.
					</p>

					{#if consolidatedComponents.length === 0}
						<div class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 px-3 text-center">
							<CheckCircle2 class="size-6 text-emerald-500/80" />
							<p class="mt-2 text-xs font-semibold text-foreground">Sin requerimientos abiertos</p>
							<p class="text-[11px] text-muted-foreground mt-0.5">
								Cuando haya órdenes activas verás acá el total de componentes necesarios.
							</p>
						</div>
					{:else}
						<div class="space-y-2 max-h-[560px] overflow-y-auto pr-0.5">
							{#each consolidatedComponents as row (row.itemId)}
								{@const unit = formatUnit(row.item.baseUnit)}
								{@const isShort = row.status === 'shortage'}
								{@const isQueued = row.status === 'in_queue'}
								{@const isLow = row.status === 'low_stock'}
								{@const canLoad = canItemBeBought(row.item) && capabilities.canManageStock && Boolean(onOpenAddStock)}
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
											<p class="text-[10px] text-muted-foreground truncate" title={row.usedByItemNames.join(', ')}>
												Usado en {row.usedByOrderCount} {row.usedByOrderCount === 1 ? 'orden' : 'órdenes'}
											</p>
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
														onOpenAddStock?.(
															row.item,
															row.uncoveredShortage > 0 ? row.uncoveredShortage : row.requiredQuantity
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
												Faltan {formatQuantity(row.uncoveredShortage)} {unit}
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
											(usa {formatQuantity(row.requiredQuantity)} {unit})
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
							<div class="space-y-1.5 max-h-[500px] overflow-y-auto pr-0.5">
								{#each quickStockItems as stockItem (stockItem.id)}
									{@const usable = getActiveUsableStock(stockItem)}
									{@const unit = formatUnit(stockItem.baseUnit)}
									{@const isBelowMin = stockItem.minStock > 0 && usable <= stockItem.minStock}
									<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-2.5 py-2 text-xs">
										<div class="min-w-0 flex-1">
											<p class="font-semibold text-foreground truncate" title={stockItem.name}>
												{stockItem.name}
											</p>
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
													class="h-7 px-1.5 text-[10px] gap-0.5 cursor-pointer"
													onclick={() => openManualModal(stockItem.id)}
													title="Crear orden de producción"
												>
													<Factory class="size-3 text-secondary" />
												</Button>
											{/if}
											{#if canItemBeBought(stockItem)}
												<Button
													type="button"
													size="sm"
													variant={isBelowMin ? 'default' : 'outline'}
													class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
													onclick={() => onOpenAddStock?.(stockItem, 0)}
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
			</aside>

			<!-- Columna derecha: Cola de órdenes Bottom-Up -->
			<div class="xl:col-span-8 space-y-3 {activeTab === 'queue' ? 'block' : 'hidden xl:block'}">
				<!-- Buscador y filtros de la cola -->
				<div class="flex flex-wrap items-center justify-between gap-2.5">
					<div class="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
						<div class="relative flex-1 max-w-xs">
							<Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
							<Input
								bind:value={searchQuery}
								placeholder="Buscar orden o código..."
								class="h-9 pl-8 text-xs"
							/>
						</div>

						<div class="flex flex-wrap items-center gap-1">
							{#each [
								{ id: 'all', label: 'Todas' },
								{ id: 'ready', label: 'Listas' },
								{ id: 'in_progress', label: 'En curso' },
								{ id: 'waiting', label: 'Esperando' }
							] as chip (chip.id)}
								<button
									type="button"
									onclick={() => (statusFilter = chip.id as typeof statusFilter)}
									class="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {statusFilter === chip.id
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
								>
									{chip.label}
								</button>
							{/each}
						</div>

						{#if batchFilter}
							<button
								type="button"
								onclick={() => (batchFilter = null)}
								class="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary cursor-pointer"
							>
								<span>Lote: {batchFilter.slice(-6).toUpperCase()}</span>
								<X class="size-3" />
							</button>
						{/if}
					</div>

					<Button
						type="button"
						variant={groupByBatch ? 'secondary' : 'outline'}
						size="sm"
						class="h-8 gap-1.5 text-xs cursor-pointer"
						onclick={() => (groupByBatch = !groupByBatch)}
					>
						<Layers class="size-3.5" />
						{groupByBatch ? 'Agrupado por lote' : 'Orden Bottom-Up'}
					</Button>
				</div>

				<p class="text-[11px] text-muted-foreground">
					Ordenado de bases/sub-ensambles (<strong>N1</strong>) a productos finales (<strong>N2+</strong>). El semáforo es informativo: podés iniciar o completar aunque figure falta de stock.
				</p>

				{#if filteredOpenOrders.length === 0}
					<Card>
						<CardContent class="py-12 text-center">
							<Factory class="mx-auto size-9 text-muted-foreground/50" />
							<p class="mt-2 text-sm font-semibold text-foreground">Sin órdenes en la cola actual</p>
							<p class="text-xs text-muted-foreground mt-1">
								{#if statusFilter !== 'all' || searchQuery || batchFilter}
									Prueba limpiando los filtros activos.
								{:else}
									Genera órdenes desde Planificación MRP o crea una orden manual.
								{/if}
							</p>
						</CardContent>
					</Card>
				{:else if groupByBatch && groupedOpenOrders}
					<div class="space-y-4">
						{#each groupedOpenOrders as group (group.key)}
							<div class="space-y-2">
								<div class="flex items-center justify-between px-1">
									<h3 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
										{group.label} ({group.orders.length})
									</h3>
								</div>
								{@render ordersTable(group.orders)}
							</div>
						{/each}
					</div>
				{:else}
					{@render ordersTable(filteredOpenOrders)}
				{/if}
			</div>
		</div>
	{:else}
		<div class="relative max-w-xs">
			<Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
			<Input
				bind:value={searchQuery}
				placeholder="Buscar en el historial..."
				class="h-9 pl-8 text-xs"
			/>
		</div>
		<Card>
			<CardHeader class="pb-3">
				<CardTitle class="text-base">Historial ({filteredClosedOrders.length})</CardTitle>
			</CardHeader>
			<CardContent>
				{#if filteredClosedOrders.length === 0}
					<p class="py-8 text-center text-xs text-muted-foreground">
						Sin órdenes completadas o canceladas para los filtros actuales.
					</p>
				{:else}
					<div class="overflow-x-auto rounded-xl border border-border">
						<table class="w-full text-left text-xs">
							<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
								<tr>
									<th class="py-2.5 px-4 font-semibold">Fecha</th>
									<th class="py-2.5 px-4 font-semibold">Artículo</th>
									<th class="py-2.5 px-4 font-semibold">Plan / Real</th>
									<th class="py-2.5 px-4 font-semibold">Consumos reales</th>
									<th class="py-2.5 px-4 font-semibold">Estado</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-border/60">
								{#each filteredClosedOrders.slice(0, 50) as order (order.id)}
									{@const unit = formatUnit(order.item?.baseUnit)}
									<tr>
										<td class="py-2.5 px-4 font-mono text-muted-foreground whitespace-nowrap">
											{formatDate(new Date(order.completedAt ?? order.updatedAt).toISOString())}
										</td>
										<td class="py-2.5 px-4 font-semibold">{order.item?.name ?? 'Artículo'}</td>
										<td class="py-2.5 px-4 font-mono">
											{formatQuantity(order.plannedQuantity)} / <strong>{formatQuantity(order.producedQuantity)}</strong> {unit}
										</td>
										<td class="py-2.5 px-4 text-muted-foreground">
											{#if order.consumedSnapshot && order.consumedSnapshot.length > 0}
												{order.consumedSnapshot
													.map((c) => {
														const base = `${c.itemName}: ${formatQuantity(c.actualQuantity)} ${formatUnit(c.baseUnit)}`;
														return capabilities.canViewCosts ? `${base} (${formatCurrency(c.totalCost)})` : base;
													})
													.join(' · ')}
											{:else}
												—
											{/if}
										</td>
										<td class="py-2.5 px-4">
											<Badge variant={order.status === 'completed' ? 'default' : 'outline'}>
												{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
											</Badge>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</CardContent>
		</Card>
	{/if}
</div>

<!-- Modal Nueva Orden Manual -->
{#if showManualModal && capabilities.canCreateManualProductionOrder}
	<div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]" role="dialog" aria-modal="true">
		<div class="flex max-h-[92vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl">
			<div class="flex items-start justify-between gap-3 border-b border-border p-5">
				<div class="flex items-start gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
						<Factory class="size-5" />
					</div>
					<div>
						<h3 class="text-lg font-bold leading-tight">Nueva orden de producción manual</h3>
						<p class="text-xs text-muted-foreground mt-0.5">
							Calcula automáticamente sub-ensambles y compras faltantes según stock y órdenes abiertas.
						</p>
					</div>
				</div>
				<Button type="button" variant="ghost" size="icon" class="size-8 shrink-0" onclick={() => (showManualModal = false)}>
					<X class="size-4" />
				</Button>
			</div>
			<form
				method="POST"
				action="?/createManualProductionOrder"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'success') {
							toast.success(String((result.data as any)?.message ?? 'Orden creada'));
							showManualModal = false;
						} else if (result.type === 'failure') {
							toast.error('Error', String((result.data as any)?.error ?? 'No se pudo crear la orden'));
						}
						await update();
					};
				}}
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" value={businessId} />
				<div class="flex-1 overflow-y-auto p-5 space-y-4">
					<div class="space-y-1.5">
						<Label for="manual-po-item">Artículo a producir</Label>
						<select
							id="manual-po-item"
							name="itemId"
							bind:value={manualItemId}
							class="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							required
						>
							{#each makableItems as it (it.id)}
								<option value={it.id}>[{it.code}] {it.name} ({formatUnit(it.baseUnit)})</option>
							{/each}
						</select>
					</div>

					<div class="grid grid-cols-2 gap-3">
						<div class="space-y-1.5">
							<Label for="manual-po-qty">Cantidad</Label>
							<Input
								id="manual-po-qty"
								name="quantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={manualQty}
								class="font-mono"
								required
							/>
							{#if selectedManualItem && selectedManualItem.yieldQuantity > 0}
								<div class="flex items-center gap-1 pt-0.5">
									{#each [1, 2, 3] as mult (mult)}
										<button
											type="button"
											onclick={() => (manualQty = selectedManualItem.yieldQuantity * mult)}
											class="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
										>
											{mult}× ({formatQuantity(selectedManualItem.yieldQuantity * mult)})
										</button>
									{/each}
								</div>
							{/if}
						</div>
						<div class="space-y-1.5">
							<Label for="manual-po-date">Fecha programada</Label>
							<Input
								id="manual-po-date"
								name="scheduledFor"
								type="date"
								bind:value={manualScheduledFor}
							/>
						</div>
					</div>

					{#if manualPreview && manualPreview.subOrders.length > 0}
						<div class="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-2">
							<p class="text-xs font-bold text-amber-900 dark:text-amber-300">
								Sub-ensambles faltantes detectados ({manualPreview.subOrders.length})
							</p>
							<ul class="space-y-1 text-xs">
								{#each manualPreview.subOrders as sub (sub.itemId)}
									<li class="flex justify-between font-mono">
										<span>{sub.name}</span>
										<span class="font-bold">
											{formatQuantity(sub.plannedQuantity)} {formatUnit(sub.baseUnit)}
										</span>
									</li>
								{/each}
							</ul>
							<label class="flex items-start gap-2 pt-2 border-t border-amber-500/20 text-xs cursor-pointer">
								<input
									type="checkbox"
									name="generateSubOrders"
									bind:checked={generateSubOrders}
									class="mt-0.5 size-4 accent-primary"
								/>
								<div>
									<span class="font-semibold block">Generar también las sub-órdenes faltantes</span>
									<span class="text-[11px] text-muted-foreground">
										Las sub-órdenes se encolan antes que esta orden (Bottom-Up) para preparar las bases primero.
									</span>
								</div>
							</label>
						</div>
					{:else}
						<input type="hidden" name="generateSubOrders" value="false" />
					{/if}

					{#if manualPreview && manualPreview.shoppingList.length > 0}
						<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5">
							<p class="text-xs font-semibold text-foreground">
								Artículos a comprar faltantes (informativo)
							</p>
							<ul class="space-y-1 text-[11px] text-muted-foreground">
								{#each manualPreview.shoppingList as buy (buy.itemId)}
									<li class="flex justify-between font-mono">
										<span>{buy.name}</span>
										<span>{formatQuantity(buy.purchaseQuantity)} {formatUnit(buy.baseUnit)}</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}

					<div class="space-y-1.5">
						<Label for="manual-po-notes">Notas (opcional)</Label>
						<Input id="manual-po-notes" name="notes" bind:value={manualNotes} placeholder="Observaciones..." />
					</div>
				</div>
				<div class="flex justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button type="button" variant="outline" onclick={() => (showManualModal = false)}>Cancelar</Button>
					<Button type="submit" class="cursor-pointer">Crear orden</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Modal Completar Orden -->
{#if completingOrder && capabilities.canExecuteProduction}
	<div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]" role="dialog" aria-modal="true">
		<div class="flex max-h-[92vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl">
			<div class="flex items-start justify-between gap-3 border-b border-border p-5">
				<div class="flex items-start gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
						<CheckCircle2 class="size-5" />
					</div>
					<div class="min-w-0 space-y-1">
						<div class="flex flex-wrap items-center gap-1.5">
							{#if completingOrder.item?.code}
								<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
									{completingOrder.item.code}
								</span>
							{/if}
							<Badge variant="outline" class="font-mono text-[10px] py-0 px-1.5">N{completingOrder.bomDepth}</Badge>
							<span class="text-[10px] font-mono text-muted-foreground">
								Plan: {formatQuantity(completingOrder.plannedQuantity)} {formatUnit(completingOrder.item?.baseUnit)}
							</span>
						</div>
						<h3 class="text-lg font-bold leading-tight truncate">Completar: {completingOrder.item?.name}</h3>
						<p class="text-xs text-muted-foreground">
							Descuenta los consumos reales (FEFO/FIFO) y suma el nuevo lote al stock con su costo real calculado.
						</p>
					</div>
				</div>
				<Button type="button" variant="ghost" size="icon" class="size-8 shrink-0" onclick={() => (completingOrder = null)}>
					<X class="size-4" />
				</Button>
			</div>
			<form
				method="POST"
				action="?/completeProductionOrder"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'success') {
							toast.success(String((result.data as any)?.message ?? 'Orden completada'));
							completingOrder = null;
						} else if (result.type === 'failure') {
							toast.error('Error', String((result.data as any)?.error ?? 'No se pudo completar'));
						}
						await update();
					};
				}}
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" value={businessId} />
				<input type="hidden" name="productionOrderId" value={completingOrder.id} />
				<input type="hidden" name="actualConsumptionsJson" value={JSON.stringify(actualConsumptionsPayload)} />
				<input type="hidden" name="scrapsJson" value={JSON.stringify(scraps.filter((s) => s.quantity > 0))} />

				<div class="flex-1 overflow-y-auto p-5 space-y-5">
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div class="space-y-1">
							<Label for="comp-produced-qty">
								Cantidad producida real ({formatUnit(completingOrder.item?.baseUnit)})
							</Label>
							<Input
								id="comp-produced-qty"
								name="producedQuantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={producedQty}
								class="font-mono font-bold"
								required
							/>
						</div>
						<div class="space-y-1">
							<Label for="comp-notes">Notas de cierre (opcional)</Label>
							<Input id="comp-notes" name="notes" bind:value={completeNotes} />
						</div>
					</div>

					<div class="space-y-2">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<p class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
								Consumos reales de componentes
							</p>
							<div class="flex items-center gap-2">
								{#if capabilities.canViewCosts && estimatedRealUnitCost > 0}
									<Badge variant="outline" class="font-mono text-[11px]">
										Costo real est.: {formatCurrency(estimatedRealUnitCost)} / {formatUnit(completingOrder.item?.baseUnit)}
									</Badge>
								{/if}
								{#if hasEditedConsumptions}
									<Button
										type="button"
										variant="ghost"
										size="sm"
										class="h-7 gap-1 text-[11px] cursor-pointer"
										onclick={() => (editedConsumptions = {})}
									>
										<RotateCcw class="size-3" />
										Recalcular teóricos
									</Button>
								{/if}
							</div>
						</div>
						<p class="text-[11px] text-muted-foreground">
							Ajustá lo realmente usado antes de cerrar (por ejemplo, si al fraccionar una tanda usaste una unidad entera).
						</p>
						<div class="rounded-xl border border-border overflow-x-auto">
							<table class="w-full text-left text-xs">
								<thead class="bg-muted/50 border-b border-border">
									<tr>
										<th class="py-2 px-3">Componente</th>
										<th class="py-2 px-3">Teórico</th>
										<th class="py-2 px-3">Stock actual</th>
										<th class="py-2 px-3 text-right">Consumo real</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-border/50">
									{#each theoreticalLines as line (line.itemId)}
										{@const val = editedConsumptions[line.itemId] ?? line.theoreticalQty}
										{@const delta = val - line.theoreticalQty}
										<tr>
											<td class="py-2 px-3 font-medium">
												{line.name}
												{#if Math.abs(delta) > 0.001}
													<span class="ml-1 font-mono text-[10px] {delta > 0 ? 'text-amber-600' : 'text-emerald-600'}">
														({delta > 0 ? '+' : ''}{formatQuantity(delta)} {formatUnit(line.baseUnit)})
													</span>
												{/if}
											</td>
											<td class="py-2 px-3 font-mono text-muted-foreground">
												{formatQuantity(line.theoreticalQty)} {formatUnit(line.baseUnit)}
											</td>
											<td class="py-2 px-3 font-mono {line.availableStock < val ? 'text-amber-600 font-semibold' : 'text-muted-foreground'}">
												{formatQuantity(line.availableStock)} {formatUnit(line.baseUnit)}
											</td>
											<td class="py-2 px-3 text-right">
												<Input
													type="number"
													step="any"
													min="0"
													value={val}
													oninput={(e) => {
														editedConsumptions = {
															...editedConsumptions,
															[line.itemId]: Number((e.currentTarget as HTMLInputElement).value)
														};
													}}
													class="ml-auto h-8 w-28 text-right font-mono text-xs"
												/>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</div>

					<div class="space-y-2">
						<div class="flex items-center justify-between">
							<div>
								<p class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
									Descartes / Mermas (opcional)
								</p>
								<p class="text-[11px] text-muted-foreground">
									Registrá acá recortes, roturas o sobrantes perdidos durante esta elaboración.
								</p>
							</div>
							<Button type="button" size="sm" variant="outline" class="h-7 text-xs gap-1 cursor-pointer shrink-0" onclick={addScrapRow}>
								<Plus class="size-3" /> Agregar descarte
							</Button>
						</div>
						{#each scraps as scrap, idx (idx)}
							<div class="grid grid-cols-12 gap-2 items-center">
								<select
									bind:value={scrap.itemId}
									class="col-span-5 h-8 rounded-md border border-input bg-background px-2 text-xs"
								>
									{#each items as it (it.id)}
										<option value={it.id}>{it.name}</option>
									{/each}
								</select>
								<Input
									type="number"
									step="any"
									min="0"
									bind:value={scrap.quantity}
									class="col-span-2 h-8 font-mono text-xs"
									placeholder="Cant."
								/>
								<select
									bind:value={scrap.reason}
									class="col-span-4 h-8 rounded-md border border-input bg-background px-2 text-xs"
								>
									{#each STOCK_LOSS_REASONS as r}
										<option value={r}>{STOCK_LOSS_REASON_LABELS[r]}</option>
									{/each}
								</select>
								<Button
									type="button"
									size="icon"
									variant="ghost"
									class="col-span-1 h-8 w-8 text-destructive cursor-pointer"
									onclick={() => (scraps = scraps.filter((_, i) => i !== idx))}
								>
									<Trash2 class="size-3.5" />
								</Button>
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button type="button" variant="outline" onclick={() => (completingOrder = null)}>Cancelar</Button>
					<Button type="submit" class="gap-1.5 cursor-pointer">
						<CheckCircle2 class="size-4" />
						Confirmar cierre
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
