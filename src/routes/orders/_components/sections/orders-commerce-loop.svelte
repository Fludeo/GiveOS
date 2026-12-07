<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		formatShelfLifeLabel,
		type Item,
		type ShelfLifePolicy
	} from '#lib/features/items/domain/item.entity';
	import {
		doesOrderMatchHorizon,
		isOrderReadyToDeliver,
		type ForecastHorizon,
		type OrderWithItems,
		type PreorderForecastSummary
	} from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Wrench from '@lucide/svelte/icons/wrench';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';
	import Store from '@lucide/svelte/icons/store';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import Eye from '@lucide/svelte/icons/eye';
	import Clock from '@lucide/svelte/icons/clock';
	import Timer from '@lucide/svelte/icons/timer';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Layers from '@lucide/svelte/icons/layers';

	interface Props {
		items: Item[];
		orders: OrderWithItems[];
		forecast: PreorderForecastSummary;
		forecastHorizon: ForecastHorizon;
		preserveDisplayStock: boolean;
		onViewOrder: (order: OrderWithItems) => void;
		onConfirmOrder: (order: OrderWithItems) => void;
		onProduceOrders: (orders: OrderWithItems[], periodLabel: string) => void;
		onOpenAddStockModal: (item: Item, suggestedQty?: number) => void;
		onSwitchToDetailedTabs: () => void;
	}

	let {
		items = [],
		orders,
		forecast,
		forecastHorizon = 'all',
		preserveDisplayStock = false,
		onViewOrder,
		onConfirmOrder,
		onProduceOrders,
		onOpenAddStockModal,
		onSwitchToDetailedTabs
	}: Props = $props();

	// Paso activo en mobile (1 = Insumos, 2 = Producción, 3 = Pedidos)
	let mobileStep = $state<1 | 2 | 3>(2);

	// Multiplicadores personalizados por ítem elaborado (en unidades de tanda: 1x, 2x, 3x...)
	let customMultipliers = $state<Record<string, number>>({});

	const HORIZON_OPTIONS: Array<{ id: ForecastHorizon; label: string }> = [
		{ id: 'today', label: 'Hoy' },
		{ id: '2d', label: 'Mañana' },
		{ id: 'week', label: '7 días' },
		{ id: 'all', label: 'Todo' }
	];

	const activeHorizonLabel = $derived(
		HORIZON_OPTIONS.find((h) => h.id === forecastHorizon)?.label ?? 'Todo'
	);

	function setHorizon(horizon: ForecastHorizon) {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		url.searchParams.set('tab', 'loop');
		if (horizon === 'all') {
			url.searchParams.delete('horizon');
		} else {
			url.searchParams.set('horizon', horizon);
		}
		goto(`${url.pathname}${url.search}`);
	}

	function setPreserveDisplay(preserve: boolean) {
		if (typeof window === 'undefined' || preserve === preserveDisplayStock) return;
		const url = new URL(window.location.href);
		url.searchParams.set('tab', 'loop');
		if (!preserve) {
			url.searchParams.delete('preserveDisplay');
		} else {
			url.searchParams.set('preserveDisplay', '1');
		}
		goto(`${url.pathname}${url.search}`);
	}

	const itemsById = $derived(new Map(items.map((i) => [i.id, i])));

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

	// Filtrar órdenes según el mismo horizonte seleccionado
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

	// Paso 1: Materias primas del período (faltantes primero, luego el resto)
	const rawMaterialLines = $derived.by(() => {
		const lines = [...(forecast.rawMaterialForecast ?? [])];
		return lines.sort((a, b) => {
			const aShort = (a.deficitQuantity ?? 0) > 0 ? 2 : a.isBelowMinStock ? 1 : 0;
			const bShort = (b.deficitQuantity ?? 0) > 0 ? 2 : b.isBelowMinStock ? 1 : 0;
			return bShort - aShort;
		});
	});

	const missingRawCount = $derived(
		rawMaterialLines.filter((r) => (r.deficitQuantity ?? 0) > 0 || r.isBelowMinStock).length
	);

	// Paso 2: Pedidos por armar y elaboraciones con múltiplos de receta
	const producibleOrders = $derived(
		ordersInHorizon.filter(
			(o) => o.status === 'pending' && o.items.some((i) => i.status === 'pending_delivery')
		)
	);

	const readyOrders = $derived(ordersInHorizon.filter((o) => isOrderReadyToDeliver(o)));
	const pendingProductionOrders = $derived(
		ordersInHorizon.filter((o) => !isOrderReadyToDeliver(o))
	);

	const allFabricableItems = $derived.by(() => {
		const list: Array<{
			id: string;
			code: string;
			name: string;
			baseUnit: string;
			currentStock: number;
			requiredQty: number;
			deficitQty: number;
			yieldQty: number;
			defaultBatches: number;
			shelfLifePolicy: ShelfLifePolicy;
			shelfLifeValue: number | null;
			isImmediate: boolean;
		}> = [];

		for (const sub of forecast.subAssemblyForecast ?? []) {
			const req = sub.requiredQuantity ?? 0;
			const def = sub.deficitQuantity ?? 0;
			if (req <= 0 && def <= 0) continue;
			const fullItem = itemsById.get(sub.itemId);
			const yieldQty =
				fullItem?.yieldQuantity && fullItem.yieldQuantity > 0
					? fullItem.yieldQuantity
					: sub.yieldQuantity && sub.yieldQuantity > 0
						? sub.yieldQuantity
						: 1;
			const baseTarget = def > 0 ? def : req;
			const defaultBatches = Math.max(1, Math.ceil(baseTarget / yieldQty));
			const policy: ShelfLifePolicy = sub.shelfLifePolicy ?? 'none';
			list.push({
				id: sub.itemId,
				code: sub.code,
				name: sub.name,
				baseUnit: sub.baseUnit,
				currentStock: sub.currentStock ?? 0,
				requiredQty: req,
				deficitQty: def,
				yieldQty,
				defaultBatches,
				shelfLifePolicy: policy,
				shelfLifeValue: sub.shelfLifeValue ?? null,
				isImmediate: policy === 'immediate'
			});
		}

		for (const prod of forecast.productDemands ?? []) {
			const req = prod.totalOrderedQty ?? 0;
			const def = prod.deficitQuantity ?? 0;
			if (req <= 0 && def <= 0) continue;
			if (list.some((x) => x.id === prod.itemId)) continue;
			const fullItem = itemsById.get(prod.itemId);
			const yieldQty =
				fullItem?.yieldQuantity && fullItem.yieldQuantity > 0
					? fullItem.yieldQuantity
					: prod.yieldQuantity && prod.yieldQuantity > 0
						? prod.yieldQuantity
						: 1;
			const baseTarget = def > 0 ? def : req;
			const defaultBatches = Math.max(1, Math.ceil(baseTarget / yieldQty));
			const policy: ShelfLifePolicy = prod.shelfLifePolicy ?? 'none';
			list.push({
				id: prod.itemId,
				code: prod.code,
				name: prod.name,
				baseUnit: prod.baseUnit,
				currentStock: prod.currentProductStock ?? 0,
				requiredQty: req,
				deficitQty: def,
				yieldQty,
				defaultBatches,
				shelfLifePolicy: policy,
				shelfLifeValue: prod.shelfLifeValue ?? null,
				isImmediate: policy === 'immediate'
			});
		}

		return list;
	});

	const fabricableItems = $derived(allFabricableItems.filter((i) => !i.isImmediate));
	const immediateItems = $derived(allFabricableItems.filter((i) => i.isImmediate));

	function getBatches(itemId: string, defaultBatches: number): number {
		const custom = customMultipliers[itemId];
		if (custom === undefined || Number.isNaN(custom) || custom < 1) {
			return defaultBatches;
		}
		return custom;
	}

	function setBatches(itemId: string, nextBatches: number) {
		customMultipliers = {
			...customMultipliers,
			[itemId]: Math.max(1, Math.round(nextBatches))
		};
	}

	function handleOpenRawStockModal(itemId: string, deficitQty: number, requiredQty: number) {
		const found = itemsById.get(itemId);
		if (!found) return;
		const suggested = deficitQty > 0 ? deficitQty : requiredQty > 0 ? requiredQty : undefined;
		onOpenAddStockModal(found, suggested);
	}

	function handleOpenPreparedStockModal(itemId: string, totalQtyToProduce: number) {
		const found = itemsById.get(itemId);
		if (!found) return;
		onOpenAddStockModal(found, totalQtyToProduce);
	}

	function formatNum(n: number): string {
		if (!Number.isFinite(n)) return '0';
		return Number(n.toFixed(2)).toString();
	}

	function formatUnit(u: string): string {
		const map: Record<string, string> = { unit: 'u.', g: 'g', kg: 'kg', ml: 'ml', l: 'L' };
		return map[u] ?? u;
	}

	function formatDeliveryShort(dateVal: Date | string | null): string {
		if (!dateVal) return 'Inmediata';
		const d = new Date(dateVal);
		const today = new Date();
		const isToday =
			d.getDate() === today.getDate() &&
			d.getMonth() === today.getMonth() &&
			d.getFullYear() === today.getFullYear();
		const timeStr = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
		if (isToday) return `Hoy ${timeStr}`;
		const dayStr = d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' });
		return `${dayStr} ${timeStr}`;
	}
</script>

<div class="space-y-4 pb-24 lg:pb-4">
	<!-- Barra Superior Compacta del Modo Loop -->
	<div class="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-card px-3.5 py-3 sm:px-4 shadow-xs">
		<div class="flex items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={onSwitchToDetailedTabs}
				class="h-8 gap-1.5 px-2.5 text-xs font-semibold cursor-pointer"
				title="Salir del Modo Loop y volver a Órdenes"
			>
				<ArrowLeft class="size-3.5" />
				<span>Órdenes</span>
			</Button>
			<div class="flex size-8 shrink-0 items-center justify-center rounded-xl bg-tertiary text-tertiary-foreground shadow-2xs">
				<Repeat class="size-4" />
			</div>
			<h2 class="text-sm sm:text-base font-bold text-foreground">Loop</h2>
		</div>

		<div class="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
			<!-- Selector de Ventana Temporal (1..7 días + Todo) con conteo de órdenes -->
			<div class="inline-flex items-center rounded-xl border border-border bg-muted/40 p-0.5 max-w-full overflow-x-auto scrollbar-none">
				{#each HORIZON_OPTIONS as h (h.id)}
					{@const count = horizonCounts[h.id] ?? 0}
					<button
						type="button"
						onclick={() => setHorizon(h.id)}
						class="rounded-lg px-2 sm:px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap {forecastHorizon ===
						h.id
							? 'bg-primary text-primary-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
						title="{h.label}: {count} {count === 1 ? 'orden' : 'órdenes'}"
					>
						<span>{h.label}</span>
						{#if count > 0}
							<span class="ml-0.5 font-mono text-[11px] {forecastHorizon === h.id ? 'text-primary-foreground/90 font-bold' : 'text-muted-foreground'}">
								({count})
							</span>
						{/if}
					</button>
				{/each}
			</div>

			<!-- Selector claro: Usar vidriera vs Fabricar todo -->
			<div
				class="inline-flex items-center rounded-xl border border-border bg-muted/40 p-0.5 shrink-0"
				role="group"
				aria-label="Modo de cobertura de stock"
			>
				<button
					type="button"
					onclick={() => setPreserveDisplay(false)}
					class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap {!preserveDisplayStock
						? 'bg-emerald-600 text-white shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
					title="Usa primero tu stock disponible en vidriera y fabrica solo lo que falte"
					aria-pressed={!preserveDisplayStock}
				>
					<Store class="size-3.5 shrink-0" />
					<span>Usar vidriera</span>
				</button>
				<button
					type="button"
					onclick={() => setPreserveDisplay(true)}
					class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap {preserveDisplayStock
						? 'bg-amber-600 text-white shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
					title="No toca el stock de vidriera: calcula producción desde cero para todos los pedidos"
					aria-pressed={preserveDisplayStock}
				>
					<ChefHat class="size-3.5 shrink-0" />
					<span>Fabricar todo</span>
				</button>
			</div>
		</div>
	</div>

	<!-- Las 3 Columnas del Loop (En mobile se muestra la sección activa seleccionada abajo a la derecha) -->
	<div class="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
		<!-- ========================================================= -->
		<!-- SECCIÓN 1: MATERIALES (ANTES → DESPUÉS)                   -->
		<!-- ========================================================= -->
		<div
			class="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 overflow-hidden {mobileStep === 1
				? 'block'
				: 'hidden lg:block'}"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<div class="flex items-center gap-2">
					<span class="flex size-6 items-center justify-center rounded-lg bg-amber-500/15 font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
						1
					</span>
					<Boxes class="size-4 text-amber-600 dark:text-amber-400" />
					<h3 class="text-sm font-bold text-foreground">Materiales</h3>
				</div>

				{#if missingRawCount === 0}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
						title="Todos los materiales cubiertos"
					>
						<CheckCircle2 class="size-3.5" />
						<span>OK</span>
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-xs font-bold text-red-600 dark:text-red-400"
						title="{missingRawCount} materiales con faltante o stock bajo"
					>
						<AlertTriangle class="size-3.5" />
						{missingRawCount}
					</span>
				{/if}
			</div>

			{#if rawMaterialLines.length === 0}
				<div class="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-6 px-3 text-muted-foreground">
					<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
					<span class="text-xs font-bold text-foreground">Stock cubierto</span>
				</div>
			{:else}
				<div class="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
					{#each rawMaterialLines as raw (raw.itemId)}
						{@const isShort = (raw.deficitQuantity ?? 0) > 0}
						{@const isLow = !isShort && raw.isBelowMinStock}
						{@const afterStock = Number(((raw.currentStock ?? 0) - (raw.requiredQuantity ?? 0)).toFixed(2))}
						{@const unit = formatUnit(raw.baseUnit)}
						<div
							class="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition-colors overflow-hidden {isShort
								? 'border-red-500/35 bg-red-500/5'
								: isLow
									? 'border-amber-500/35 bg-amber-500/5'
									: 'border-border bg-background'}"
						>
							<div class="min-w-0 flex-1 space-y-1.5">
								<div class="flex items-center gap-1.5 min-w-0">
									<span
										class="size-2 shrink-0 rounded-full {isShort
											? 'bg-red-500 animate-pulse'
											: isLow
												? 'bg-amber-500'
												: 'bg-emerald-500'}"
									></span>
									<span class="font-bold text-foreground truncate" title={raw.name}>
										{raw.name}
									</span>
								</div>

								<!-- Antes → Después claro -->
								<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
									<span class="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-foreground">
										{formatNum(raw.currentStock)} {unit}
									</span>
									<ArrowRight class="size-3 text-muted-foreground shrink-0" />
									{#if isShort}
										<span class="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 font-mono font-bold text-red-700 dark:text-red-400">
											Faltan {formatNum(raw.deficitQuantity)} {unit}
										</span>
									{:else}
										<span
											class="rounded px-1.5 py-0.5 font-mono font-semibold {isLow
												? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
												: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}"
										>
											{formatNum(afterStock)} {unit}
										</span>
									{/if}
									<span class="text-[10px] text-muted-foreground">
										(usa {formatNum(raw.requiredQuantity)} {unit})
									</span>
								</div>
							</div>

							<Button
								type="button"
								size="sm"
								variant={isShort ? 'default' : 'outline'}
								class="h-7 px-2.5 gap-1 text-xs font-semibold shrink-0 cursor-pointer"
								title="Cargar compra / stock de este material"
								onclick={() =>
									handleOpenRawStockModal(
										raw.itemId,
										raw.deficitQuantity ?? 0,
										raw.requiredQuantity ?? 0
									)}
							>
								<PackagePlus class="size-3.5" />
								<span>Cargar</span>
							</Button>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<!-- ========================================================= -->
		<!-- SECCIÓN 2: PRODUCCIÓN (ANTES → DESPUÉS + TANDAS)          -->
		<!-- ========================================================= -->
		<div
			class="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3 overflow-hidden {mobileStep === 2
				? 'block'
				: 'hidden lg:block'}"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
				<div class="flex items-center gap-2">
					<span class="flex size-6 items-center justify-center rounded-lg bg-secondary/15 font-mono text-xs font-bold text-secondary">
						2
					</span>
					<Wrench class="size-4 text-secondary" />
					<h3 class="text-sm font-bold text-foreground">Producción</h3>
				</div>

				{#if producibleOrders.length > 0 || fabricableItems.some((f) => f.deficitQty > 0) || immediateItems.length > 0}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-secondary/15 px-2 py-0.5 font-mono text-xs font-bold text-secondary"
						title="Pedidos pendientes de producir"
					>
						<ClipboardList class="size-3.5" />
						{producibleOrders.length}
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
						title="Producción al día"
					>
						<CheckCircle2 class="size-3.5" />
						<span>OK</span>
					</span>
				{/if}
			</div>

			<!-- Acción de Lote de Pedidos -->
			{#if producibleOrders.length > 0}
				<Button
					type="button"
					variant="secondary"
					size="sm"
					class="w-full h-9 justify-between px-3 font-semibold shadow-2xs cursor-pointer"
					onclick={() => onProduceOrders(producibleOrders, activeHorizonLabel)}
					title="Abrir Hoja de Producción para marcar pedidos como Listos"
				>
					<span class="inline-flex items-center gap-1.5">
						<ClipboardList class="size-4" />
						<span>Hoja de Producción</span>
					</span>
					<span class="rounded-md bg-secondary-foreground/20 px-2 py-0.5 font-mono text-xs font-bold text-secondary-foreground">
						{producibleOrders.length} {producibleOrders.length === 1 ? 'pedido' : 'pedidos'}
					</span>
				</Button>
			{/if}

			<!-- Lista de Elaboraciones con Antes → Después en tiempo real -->
			{#if fabricableItems.length === 0 && immediateItems.length === 0 && producibleOrders.length === 0}
				<div class="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-6 px-3 text-muted-foreground">
					<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
					<span class="text-xs font-bold text-foreground">Sin pendientes</span>
				</div>
			{:else if fabricableItems.length > 0 || immediateItems.length > 0}
				<div class="space-y-3 max-h-[420px] overflow-y-auto pr-0.5">
					{#if fabricableItems.length > 0}
						<div class="space-y-2">
							{#each fabricableItems as item (item.id)}
								{@const batches = getBatches(item.id, item.defaultBatches)}
								{@const totalProduceQty = Number((batches * item.yieldQty).toFixed(2))}
								{@const isShort = item.deficitQty > 0}
								{@const unit = formatUnit(item.baseUnit)}
								{@const projectedAfterProduce = Number(
									(item.currentStock + totalProduceQty - item.requiredQty).toFixed(2)
								)}

								<div
									class="rounded-xl border p-3 space-y-2.5 text-xs transition-colors overflow-hidden {isShort && !preserveDisplayStock
										? 'border-red-500/35 bg-red-500/5'
										: isShort && preserveDisplayStock
											? 'border-amber-500/35 bg-amber-500/5'
											: 'border-border bg-background'}"
								>
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span
												class="size-2 shrink-0 rounded-full {isShort && !preserveDisplayStock
													? 'bg-red-500 animate-pulse'
													: isShort && preserveDisplayStock
														? 'bg-amber-500'
														: 'bg-emerald-500'}"
											></span>
											<span class="font-bold text-foreground truncate" title={item.name}>
												{item.name}
											</span>
											{#if item.shelfLifePolicy !== 'none'}
												<span class="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-400">
													<Timer class="size-2.5" />
													{formatShelfLifeLabel(item.shelfLifePolicy, item.shelfLifeValue)}
												</span>
											{/if}
										</div>

										<span
											class="inline-flex items-center gap-1 rounded-md bg-secondary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-secondary shrink-0"
											title="1 tanda = {formatNum(item.yieldQty)} {unit}"
										>
											<Layers class="size-2.5" />
											1 tanda = {formatNum(item.yieldQty)} {unit}
										</span>
									</div>

									<!-- Antes → Después claro -->
									<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
										<span class="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-foreground" title="Stock actual">
											Stock: {formatNum(item.currentStock)}
										</span>
										<ArrowRight class="size-3 text-muted-foreground shrink-0" />
										<span
											class="rounded px-1.5 py-0.5 font-mono font-semibold {projectedAfterProduce >= 0
												? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
												: 'bg-red-500/15 text-red-700 dark:text-red-400'}"
											title="Stock proyectado después de producir {formatNum(totalProduceQty)} y entregar los pedidos ({formatNum(item.requiredQty)})"
										>
											Queda: {formatNum(projectedAfterProduce)}
										</span>
										<span class="text-[10px] text-muted-foreground">
											(piden {formatNum(item.requiredQty)}{#if preserveDisplayStock} · sin tocar stock{/if})
										</span>
									</div>

									<div class="flex items-center justify-between gap-2 pt-2 border-t border-border/40">
										<span class="text-[11px] font-medium text-muted-foreground">
											{#if preserveDisplayStock}
												A fabricar: <strong class="font-mono text-foreground">{formatNum(item.deficitQty)}</strong>
											{:else if isShort}
												Faltan: <strong class="font-mono text-red-600 dark:text-red-400">{formatNum(item.deficitQty)}</strong>
											{:else}
												<span class="text-emerald-700 dark:text-emerald-400 font-semibold">Cubierto con stock</span>
											{/if}
										</span>

										<!-- Selector de Tandas + Botón Producir -->
										<div class="flex items-center gap-1.5 shrink-0">
											<div
												class="inline-flex items-center rounded-lg border border-border bg-card"
												title="Elegir cantidad de tandas ({batches}x = {totalProduceQty} {unit})"
											>
												<button
													type="button"
													onclick={() => setBatches(item.id, batches - 1)}
													disabled={batches <= 1}
													class="px-1.5 py-1 font-mono text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
												>
													-
												</button>
												<span class="px-1.5 py-1 font-mono text-[11px] font-bold text-foreground min-w-[3rem] text-center">
													+{totalProduceQty}
													<span class="text-[9px] font-normal text-muted-foreground">({batches}x)</span>
												</span>
												<button
													type="button"
													onclick={() => setBatches(item.id, batches + 1)}
													class="px-1.5 py-1 font-mono text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
												>
													+
												</button>
											</div>

											<Button
												type="button"
												variant="secondary"
												size="sm"
												class="h-7 px-2.5 gap-1 text-xs font-semibold cursor-pointer shrink-0 shadow-2xs"
												title="Registrar producción de {totalProduceQty} {unit}"
												onclick={() => handleOpenPreparedStockModal(item.id, totalProduceQty)}
											>
												<Wrench class="size-3.5" />
												<span>Producir</span>
											</Button>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}

					{#if immediateItems.length > 0}
						<div class="space-y-2 {fabricableItems.length > 0 ? 'pt-2 border-t border-border/60' : ''}">
							<div class="flex items-center justify-between px-0.5">
								<span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
									<Sparkles class="size-3" />
									Al momento / En armado ({immediateItems.length})
								</span>
								<span class="text-[10px] text-muted-foreground">Sin stock previo</span>
							</div>

							{#each immediateItems as item (item.id)}
								{@const unit = formatUnit(item.baseUnit)}
								<div class="rounded-xl border border-secondary/30 bg-secondary/5 p-3 space-y-1.5 text-xs overflow-hidden">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span class="size-2 shrink-0 rounded-full bg-secondary"></span>
											<span class="font-bold text-foreground truncate" title={item.name}>
												{item.name}
											</span>
										</div>
										<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/35 bg-secondary/15 px-2 py-0.5 font-mono text-[10px] font-bold text-secondary">
											<Sparkles class="size-2.5" />
											{formatNum(item.requiredQty)} {unit}
										</span>
									</div>
									<div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
										<span>Uso inmediato · se prepara al armar el pedido</span>
										<span class="font-mono text-[10px] text-secondary font-semibold shrink-0">
											Al momento
										</span>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- ========================================================= -->
		<!-- SECCIÓN 3: PEDIDOS / ARMADO (PRODUCCIÓN → LISTO)          -->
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
					<h3 class="text-sm font-bold text-foreground">Pedidos</h3>
				</div>

				<span
					class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400"
					title="{readyOrders.length} producidos de {ordersInHorizon.length} pedidos"
				>
					<PackageCheck class="size-3.5" />
					{readyOrders.length}/{ordersInHorizon.length} listos
				</span>
			</div>

			{#if ordersInHorizon.length === 0}
				<div class="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-6 px-3 text-muted-foreground">
					<CheckCircle2 class="size-5 text-emerald-500 shrink-0" />
					<span class="text-xs font-bold text-foreground">Sin pedidos pendientes</span>
				</div>
			{:else}
				<div class="space-y-3 max-h-[460px] overflow-y-auto pr-0.5">
					{#if pendingProductionOrders.length > 0}
						<div class="space-y-2">
							<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-0.5">
								Por preparar ({pendingProductionOrders.length})
							</span>
							{#each pendingProductionOrders as order (order.id)}
								{@const canProduceSingle =
									order.status === 'pending' && order.items.some((i) => i.status === 'pending_delivery')}

								<div class="rounded-xl border border-border bg-background p-3 space-y-2.5 transition-all overflow-hidden">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span
												class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400"
												title="Pendiente de producción"
											>
												<Clock class="size-3" />
											</span>

											<button
												type="button"
												onclick={() => onViewOrder(order)}
												class="font-mono text-xs font-bold text-foreground hover:underline shrink-0 cursor-pointer"
											>
												{order.orderNumber}
											</button>
											<span class="font-bold text-xs text-foreground truncate" title={order.customerName}>
												{order.customerName}
											</span>
										</div>

										<button
											type="button"
											onclick={() => onViewOrder(order)}
											class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer shrink-0"
											title="Ver detalle y notas del pedido"
										>
											<Eye class="size-3.5" />
											<span>Ver</span>
										</button>
									</div>

									<div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50">
										<div class="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0 flex-1 truncate">
											<Clock class="size-3 shrink-0" />
											<span class="font-mono shrink-0">{formatDeliveryShort(order.deliveryDate)}</span>
											<span>·</span>
											<span class="truncate" title={order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}>
												{order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
											</span>
										</div>

										<div class="flex items-center gap-1.5 shrink-0">
											{#if order.status === 'unconfirmed'}
												<Button
													type="button"
													size="sm"
													variant="secondary"
													class="h-8 sm:h-7 px-3 sm:px-2.5 text-xs font-semibold cursor-pointer gap-1"
													onclick={() => onConfirmOrder(order)}
												>
													<Check class="size-3.5" />
													<span>Confirmar</span>
												</Button>
											{:else if canProduceSingle}
												<Button
													type="button"
													size="sm"
													variant="default"
													class="h-8 sm:h-7 px-3 sm:px-2.5 text-xs font-semibold gap-1.5 cursor-pointer"
													onclick={() => onProduceOrders([order], order.orderNumber)}
													title="Confirmar producción (vidriera o fabricación) y dejar listo para mostrador"
												>
													<CheckCircle2 class="size-3.5" />
													<span>Marcar producido</span>
												</Button>
											{/if}
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}

					{#if readyOrders.length > 0}
						<div class="space-y-2 {pendingProductionOrders.length > 0 ? 'pt-2 border-t border-border/60' : ''}">
							<span class="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block px-0.5">
								Listos para mostrador ({readyOrders.length})
							</span>
							{#each readyOrders as order (order.id)}
								<div class="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-2 transition-all overflow-hidden">
									<div class="flex items-center justify-between gap-2">
										<div class="flex items-center gap-1.5 min-w-0">
											<span
												class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
												title="Producido y listo para mostrador"
											>
												<PackageCheck class="size-3.5" />
											</span>

											<button
												type="button"
												onclick={() => onViewOrder(order)}
												class="font-mono text-xs font-bold text-foreground hover:underline shrink-0 cursor-pointer"
											>
												{order.orderNumber}
											</button>
											<span class="font-bold text-xs text-foreground truncate" title={order.customerName}>
												{order.customerName}
											</span>
										</div>

										<span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
											<Check class="size-3" />
											<span>Listo</span>
										</span>
									</div>

									<div class="flex items-center justify-between gap-2 pt-1.5 border-t border-emerald-500/20">
										<div class="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0 truncate">
											<Clock class="size-3 shrink-0" />
											<span class="font-mono shrink-0">{formatDeliveryShort(order.deliveryDate)}</span>
											<span>·</span>
											<span class="truncate" title={order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}>
												{order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
											</span>
										</div>

										<button
											type="button"
											onclick={() => onViewOrder(order)}
											class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-background hover:text-foreground cursor-pointer shrink-0"
											title="Ver detalle del pedido"
										>
											<Eye class="size-3.5" />
											<span>Ver</span>
										</button>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	<!-- Barra Inferior Fija Mobile: 3 Etapas claras (Insumos / Producción / Pedidos) -->
	<nav
		aria-label="Etapas del Modo Loop"
		class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-4px_rgba(0,0,0,0.08)] lg:hidden"
	>
		<div class="mx-auto grid h-16 max-w-lg grid-cols-3 items-center px-2">
			<button
				type="button"
				onclick={() => (mobileStep = 1)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep ===
				1
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div
					class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep ===
					1
						? 'bg-primary/12 text-primary'
						: 'group-hover:bg-muted/60'}"
				>
					<Boxes class="size-4.5" />
					{#if missingRawCount > 0}
						<span
							class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background"
						>
							{missingRawCount > 9 ? '9+' : missingRawCount}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 1 ? 'font-bold' : 'font-medium'}">
					Insumos
				</span>
			</button>

			<button
				type="button"
				onclick={() => (mobileStep = 2)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep ===
				2
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div
					class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep ===
					2
						? 'bg-primary/12 text-primary'
						: 'group-hover:bg-muted/60'}"
				>
					<Wrench class="size-4.5" />
					{#if producibleOrders.length > 0}
						<span
							class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 text-[9px] font-bold leading-none text-secondary-foreground ring-2 ring-background"
						>
							{producibleOrders.length > 9 ? '9+' : producibleOrders.length}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 2 ? 'font-bold' : 'font-medium'}">
					Producción
				</span>
			</button>

			<button
				type="button"
				onclick={() => (mobileStep = 3)}
				class="group flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer {mobileStep ===
				3
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div
					class="relative flex h-7 w-12 items-center justify-center rounded-full transition-colors {mobileStep ===
					3
						? 'bg-primary/12 text-primary'
						: 'group-hover:bg-muted/60'}"
				>
					<PackageCheck class="size-4.5" />
					{#if pendingProductionOrders.length > 0}
						<span
							class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground ring-2 ring-background"
						>
							{pendingProductionOrders.length > 9 ? '9+' : pendingProductionOrders.length}
						</span>
					{/if}
				</div>
				<span class="text-[11px] leading-none {mobileStep === 3 ? 'font-bold' : 'font-medium'}">
					Pedidos
				</span>
			</button>
		</div>
	</nav>
</div>
