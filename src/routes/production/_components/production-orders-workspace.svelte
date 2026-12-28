<script lang="ts">
	import {
		canItemBeMade,
		isPhantomItem,
		roundStockQty,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import { consolidateOpenOrderRequirements } from '#lib/features/production/domain/mrp-engine';
	import type { ProductionOrderWithDetails } from '#lib/features/production/domain/production-order.entity';
	import type { QuickStockFilter } from '#lib/features/production/ui/quick-stock-list.svelte';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Factory from '@lucide/svelte/icons/factory';
	import Layers from '@lucide/svelte/icons/layers';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import ManualProductionOrderModal from './manual-production-order-modal.svelte';
	import CompleteProductionOrderModal from './complete-production-order-modal.svelte';
	import ProductionComponentsPanel from './production-components-panel.svelte';
	import ProductionOrderCards from './production-order-cards.svelte';
	import ProductionHistoryPanel from './production-history-panel.svelte';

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

	function parseInitialTab(): 'queue' | 'components' | 'history' {
		const raw = readUrlParam('tab');
		return raw === 'components' || raw === 'history' ? raw : 'queue';
	}

	function parseInitialStatus(): 'all' | 'ready' | 'in_progress' | 'waiting' {
		const raw = readUrlParam('status');
		return raw === 'ready' || raw === 'in_progress' || raw === 'waiting' ? raw : 'all';
	}

	// Estado de navegación y filtros (sincronizados con URL)
	let activeTab = $state<'queue' | 'components' | 'history'>(parseInitialTab());
	let searchQuery = $state(readUrlParam('q') ?? '');
	let statusFilter = $state<'all' | 'ready' | 'in_progress' | 'waiting'>(parseInitialStatus());
	let groupByBatch = $state(readUrlParam('grouped') === '1');
	let batchFilter = $state<string | null>(readUrlParam('batch'));
	let lastInitializedBatch = $state<string | null>(null);
	let panelMode = $state<'required' | 'quick_stock'>('required');
	let quickStockQuery = $state('');
	let quickStockFilter = $state<QuickStockFilter>('all');

	$effect(() => {
		if (initialBatchFilter && initialBatchFilter !== lastInitializedBatch) {
			lastInitializedBatch = initialBatchFilter;
			batchFilter = initialBatchFilter;
		}
	});

	$effect(() => {
		syncUrlParams(
			{
				tab: activeTab,
				status: statusFilter,
				q: searchQuery.trim() || null,
				grouped: groupByBatch ? '1' : null,
				batch: batchFilter || null
			},
			{ tab: 'queue', status: 'all' }
		);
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
		const now = new Date();
		const todayY = now.getFullYear();
		const todayM = now.getMonth();
		const todayD = now.getDate();
		return closedOrdersAll.filter((o) => {
			if (o.status !== 'completed' || !o.completedAt) return false;
			const d = new Date(o.completedAt);
			return d.getFullYear() === todayY && d.getMonth() === todayM && d.getDate() === todayD;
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

	function toggleKpiFilter(next: 'ready' | 'in_progress' | 'waiting') {
		activeTab = 'queue';
		statusFilter = statusFilter === next ? 'all' : next;
	}

	// Modales
	let showManualModal = $state(false);
	let manualInitialItemId = $state<string | null>(null);
	let manualInitialQty = $state<number | null>(null);
	let handledInitialNewItem = $state<string | null>(null);

	function openManualModal(preselectItemId?: string, preselectQty?: number) {
		manualInitialItemId = preselectItemId ?? null;
		manualInitialQty = preselectQty !== undefined && preselectQty > 0 ? roundStockQty(preselectQty) : null;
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

	let completingOrder = $state<ProductionOrderWithDetails | null>(null);

	function openCompleteModal(order: ProductionOrderWithDetails) {
		completingOrder = order;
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
		<div class="inline-flex flex-wrap rounded-xl border border-border bg-card p-1 w-full sm:w-fit">
			<button
				type="button"
				onclick={() => (activeTab = 'queue')}
				class="flex-1 sm:flex-none h-9 sm:h-8 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'queue'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Cola ({openOrdersAll.length})
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'components')}
				class="xl:hidden flex-1 sm:flex-none h-9 sm:h-8 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'components'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<span>Insumos</span>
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
				class="flex-1 sm:flex-none h-9 sm:h-8 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'history'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				Historial ({closedOrdersAll.length})
			</button>
		</div>

		{#if capabilities.canCreateManualProductionOrder}
			<Button
				onclick={() => openManualModal()}
				size="sm"
				class="h-10 sm:h-9 gap-1.5 text-xs cursor-pointer"
				disabled={makableItems.length === 0}
			>
				<Plus class="size-4" />
				<span>Nueva orden manual</span>
			</Button>
		{/if}
	</div>

	{#if activeTab !== 'history'}
		<div class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
			<ProductionComponentsPanel
				visibleOnMobile={activeTab === 'components'}
				{consolidatedComponents}
				{uncoveredShortageCount}
				{inQueueComponentsCount}
				{batchFilter}
				{items}
				{capabilities}
				bind:panelMode
				bind:quickStockQuery
				bind:quickStockFilter
				onOpenManualModal={openManualModal}
				{onOpenAddStock}
			/>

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
								class="h-10 sm:h-9 pl-8 text-base sm:text-xs"
							/>
						</div>

						<div class="flex flex-wrap items-center gap-1.5">
							{#each [
								{ id: 'all', label: 'Todas' },
								{ id: 'ready', label: 'Listas' },
								{ id: 'in_progress', label: 'En curso' },
								{ id: 'waiting', label: 'Esperando' }
							] as chip (chip.id)}
								<button
									type="button"
									onclick={() => (statusFilter = chip.id as typeof statusFilter)}
									class="h-8 sm:h-7 rounded-full border px-3 sm:px-2.5 text-xs sm:text-[11px] font-semibold transition-colors cursor-pointer {statusFilter === chip.id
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
								class="inline-flex h-8 sm:h-7 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 text-[11px] font-semibold text-primary cursor-pointer"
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
						class="h-9 sm:h-8 gap-1.5 text-xs cursor-pointer"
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
								<ProductionOrderCards
									{businessId}
									orders={group.orders}
									{itemsById}
									{ordersById}
									{capabilities}
									onCompleteOrder={openCompleteModal}
									{onViewRecipe}
									onOpenManualModal={openManualModal}
									{onOpenAddStock}
								/>
							</div>
						{/each}
					</div>
				{:else}
					<ProductionOrderCards
						{businessId}
						orders={filteredOpenOrders}
						{itemsById}
						{ordersById}
						{capabilities}
						onCompleteOrder={openCompleteModal}
						{onViewRecipe}
						onOpenManualModal={openManualModal}
						{onOpenAddStock}
					/>
				{/if}
			</div>
		</div>
	{:else}
		<ProductionHistoryPanel
			orders={filteredClosedOrders}
			canViewCosts={capabilities.canViewCosts}
			bind:searchQuery
		/>
	{/if}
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
