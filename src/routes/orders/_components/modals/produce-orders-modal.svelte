<script lang="ts">
	import { enhance } from '$app/forms';
	import type {
		OrderWithItems,
		SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import {
		getActiveUsableStock,
		isImmediateShelfLife,
		getShelfLifePolicy,
		getShelfLifeValue,
		formatShelfLifeLabel,
		type ShelfLifePolicy
	} from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import Factory from '@lucide/svelte/icons/factory';
	import Store from '@lucide/svelte/icons/store';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Layers from '@lucide/svelte/icons/layers';
	import X from '@lucide/svelte/icons/x';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { toast } from '#lib/components/ui/toast';

	interface Props {
		orders: OrderWithItems[];
		salesProducts?: SalesProductWithItems[];
		businessId: string;
		periodLabel?: string;
		defaultUseDisplayStock?: boolean;
		onClose: () => void;
	}

	let {
		orders,
		salesProducts = [],
		businessId,
		periodLabel = 'Seleccionados',
		defaultUseDisplayStock = true,
		onClose
	}: Props = $props();

	let selectedIds = $state<string[]>([]);
	let useDisplayStock = $state(true);
	let isSubmitting = $state(false);
	let customProducedByProduct = $state<Record<string, number>>({});
	let customProducedByComponent = $state<Record<string, number>>({});
	let showOrdersList = $state(false);
	let expandedCombos = $state<Record<string, boolean>>({});

	$effect(() => {
		if (orders && orders.length > 0) {
			selectedIds = orders.map((o) => o.id);
			useDisplayStock = defaultUseDisplayStock;
			isSubmitting = false;
			customProducedByProduct = {};
			customProducedByComponent = {};
			showOrdersList = false;
			expandedCombos = {};
		}
	});

	function toggleOrder(id: string) {
		if (selectedIds.includes(id)) {
			selectedIds = selectedIds.filter((i) => i !== id);
		} else {
			selectedIds = [...selectedIds, id];
		}
	}

	function toggleAll() {
		if (selectedIds.length === orders.length) {
			selectedIds = [];
		} else {
			selectedIds = orders.map((o) => o.id);
		}
	}

	function formatQty(val: number): string {
		return new Intl.NumberFormat('es-AR', {
			maximumFractionDigits: 2,
			minimumFractionDigits: 0
		}).format(val);
	}

	function formatUnit(unit: string | null | undefined): string {
		if (!unit || unit === 'unit') return 'u.';
		return unit;
	}

	interface ComponentBreakdown {
		itemId: string;
		itemName: string;
		itemCode: string;
		replenishmentMode: 'buy' | 'make' | 'both';
		baseUnit: string;
		perUnitQty: number;
		requiredTotalQty: number;
		usableStock: number;
		coverableProductUnits: number;
		isImmediate: boolean;
		shelfLifePolicy: ShelfLifePolicy;
		shelfLifeValue: number | null;
		recipeStep: number;
	}

	interface ConsolidatedProduct {
		salesProductId: string;
		productName: string;
		totalQty: number;
		ordersCount: number;
		isCombo: boolean;
		availableDisplayStock: number | null;
		itemId: string | null;
		componentMultiplier: number;
		recipeStep: number;
		isImmediate: boolean;
		shelfLifePolicy: ShelfLifePolicy;
		shelfLifeValue: number | null;
		components: ComponentBreakdown[];
	}

	const selectedOrders = $derived(orders.filter((o) => selectedIds.includes(o.id)));

	const consolidatedProducts = $derived.by<ConsolidatedProduct[]>(() => {
		const map = new Map<string, ConsolidatedProduct>();
		const spMap = new Map(salesProducts.map((sp) => [sp.id, sp]));
		const now = new Date();

		for (const order of selectedOrders) {
			for (const line of order.items) {
				if (line.status !== 'pending_delivery') continue;
				const existing = map.get(line.salesProductId);
				if (existing) {
					existing.totalQty += line.quantity;
					existing.ordersCount += 1;
					for (const comp of existing.components) {
						comp.requiredTotalQty = Number((existing.totalQty * comp.perUnitQty).toFixed(4));
					}
				} else {
					const sp = spMap.get(line.salesProductId);
					const components: ComponentBreakdown[] = [];

					if (sp && sp.components.length > 0) {
						for (const comp of sp.components) {
							if (comp.quantity <= 0 || !comp.item) continue;
							const compItem = comp.item;
							const compImmediate =
								compItem.replenishmentMode !== 'buy' && isImmediateShelfLife(compItem);
							const compShelfPolicy: ShelfLifePolicy =
								compItem.replenishmentMode !== 'buy' ? getShelfLifePolicy(compItem) : 'none';
							const compShelfValue: number | null =
								compItem.replenishmentMode !== 'buy' ? getShelfLifeValue(compItem) : null;
							const usableStock = compImmediate ? 0 : getActiveUsableStock(compItem, now);
							const coverableProductUnits = compImmediate
								? 0
								: Math.floor((usableStock + 1e-9) / comp.quantity);
							const rawYield =
								compItem.yieldQuantity && compItem.yieldQuantity > 0
									? compItem.yieldQuantity
									: 1;

							components.push({
								itemId: compItem.id,
								itemName: compItem.name,
								itemCode: compItem.code,
								replenishmentMode: compItem.replenishmentMode,
								baseUnit: compItem.baseUnit,
								perUnitQty: comp.quantity,
								requiredTotalQty: Number((line.quantity * comp.quantity).toFixed(4)),
								usableStock,
								coverableProductUnits,
								isImmediate: compImmediate,
								shelfLifePolicy: compShelfPolicy,
								shelfLifeValue: compShelfValue,
								recipeStep:
									compItem.replenishmentMode !== 'buy'
										? Math.max(1, Number(rawYield.toFixed(2)))
										: 1
							});
						}
					}

					const isCombo = components.length > 1;
					const availableDisplayStock: number | null =
						components.length > 0
							? Math.max(0, Math.min(...components.map((c) => c.coverableProductUnits)))
							: null;

					let itemId: string | null = null;
					let componentMultiplier = 1;
					let recipeStep = 1;
					let isImmediate = false;
					let shelfLifePolicy: ShelfLifePolicy = 'none';
					let shelfLifeValue: number | null = null;

					if (components.length === 1) {
						const only = components[0];
						isImmediate = only.isImmediate;
						shelfLifePolicy = only.shelfLifePolicy;
						shelfLifeValue = only.shelfLifeValue;
						componentMultiplier = only.perUnitQty || 1;
						if (only.replenishmentMode !== 'buy') {
							itemId = only.itemId;
							recipeStep = Math.max(
								1,
								Number((only.recipeStep / componentMultiplier).toFixed(2))
							);
						}
					}

					map.set(line.salesProductId, {
						salesProductId: line.salesProductId,
						productName: line.productName,
						totalQty: line.quantity,
						ordersCount: 1,
						isCombo,
						availableDisplayStock,
						itemId,
						componentMultiplier,
						recipeStep,
						isImmediate,
						shelfLifePolicy,
						shelfLifeValue,
						components
					});
				}
			}
		}

		return Array.from(map.values());
	});

	function getTakenFromDisplay(prod: ConsolidatedProduct): number {
		if (!useDisplayStock || !prod.availableDisplayStock || prod.availableDisplayStock <= 0) {
			return 0;
		}
		return Math.min(prod.totalQty, prod.availableDisplayStock);
	}

	function getMinKitchenQty(prod: ConsolidatedProduct): number {
		return Math.max(0, prod.totalQty - getTakenFromDisplay(prod));
	}

	function getSuggestedBatchQty(minQty: number, step: number): number {
		if (minQty <= 0 || step <= 1) return minQty;
		return Math.max(step, Math.ceil(minQty / step) * step);
	}

	function getProducedQty(prod: ConsolidatedProduct): number {
		const minQty = getMinKitchenQty(prod);
		if (prod.isImmediate) {
			return minQty;
		}
		const custom = customProducedByProduct[prod.salesProductId];
		if (custom === undefined || Number.isNaN(custom) || custom < minQty) {
			return minQty;
		}
		return custom;
	}

	function setProducedQty(salesProductId: string, minQty: number, val: number) {
		const clamped = Math.max(minQty, Number.isFinite(val) ? val : minQty);
		customProducedByProduct = {
			...customProducedByProduct,
			[salesProductId]: clamped
		};
	}

	function getCompKey(salesProductId: string, itemId: string): string {
		return `${salesProductId}:${itemId}`;
	}

	function getCompTakenFromDisplay(comp: ComponentBreakdown): number {
		if (!useDisplayStock || comp.isImmediate || comp.usableStock <= 0) return 0;
		return Number(Math.min(comp.requiredTotalQty, comp.usableStock).toFixed(4));
	}

	function getCompMinKitchenQty(comp: ComponentBreakdown): number {
		return Number(Math.max(0, comp.requiredTotalQty - getCompTakenFromDisplay(comp)).toFixed(4));
	}

	function getCompProducedQty(salesProductId: string, comp: ComponentBreakdown): number {
		const minQty = getCompMinKitchenQty(comp);
		if (comp.isImmediate || comp.replenishmentMode === 'buy') return minQty;
		const key = getCompKey(salesProductId, comp.itemId);
		const custom = customProducedByComponent[key];
		if (custom === undefined || Number.isNaN(custom) || custom < minQty) {
			return minQty;
		}
		return custom;
	}

	function setCompProducedQty(
		salesProductId: string,
		itemId: string,
		minQty: number,
		val: number
	) {
		const clamped = Math.max(minQty, Number.isFinite(val) ? Number(val.toFixed(4)) : minQty);
		const key = getCompKey(salesProductId, itemId);
		customProducedByComponent = {
			...customProducedByComponent,
			[key]: clamped
		};
	}

	const hasAnyDisplayStock = $derived(
		consolidatedProducts.some(
			(p) =>
				(p.availableDisplayStock ?? 0) > 0 ||
				p.components.some((c) => !c.isImmediate && c.usableStock > 0)
		)
	);

	const extraStockMap = $derived.by(() => {
		const extra: Record<string, number> = {};
		for (const prod of consolidatedProducts) {
			if (prod.isCombo) {
				for (const comp of prod.components) {
					if (comp.replenishmentMode === 'buy' || comp.isImmediate) continue;
					const minQty = getCompMinKitchenQty(comp);
					const actual = getCompProducedQty(prod.salesProductId, comp);
					const diff = Number((actual - minQty).toFixed(4));
					if (diff > 0) {
						extra[comp.itemId] = Number(((extra[comp.itemId] ?? 0) + diff).toFixed(4));
					}
				}
			} else {
				if (!prod.itemId || prod.isImmediate) continue;
				const minQty = getMinKitchenQty(prod);
				const actual = getProducedQty(prod);
				const diff = Number((actual - minQty).toFixed(4));
				if (diff > 0) {
					extra[prod.itemId] = Number(
						((extra[prod.itemId] ?? 0) + diff * prod.componentMultiplier).toFixed(4)
					);
				}
			}
		}
		return extra;
	});
</script>

{#if orders.length > 0}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div
			class="flex max-h-[92vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
		>
			<!-- Header -->
			<div class="flex items-start justify-between gap-4 border-b border-border bg-muted/20 p-5 sm:p-6">
				<div class="flex items-start gap-3">
					<div
						class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
					>
						<Factory class="size-5" />
					</div>
					<div class="space-y-1">
						<div class="flex items-center gap-2">
							<h2 class="text-base sm:text-lg font-bold text-foreground">
								Producir y Marcar como Listo
							</h2>
							<Badge variant="outline" class="text-[10px] border-primary/30 bg-primary/10 text-primary">
								{periodLabel}
							</Badge>
						</div>
						<p class="text-xs text-muted-foreground">
							Descuenta los insumos de la receta y deja el pedido <strong>Listo para entregar</strong>.
						</p>
					</div>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground"
					onclick={onClose}
				>
					<X class="size-4" />
				</Button>
			</div>

			<!-- Body -->
			<div class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
				<!-- Selección de Pedidos (solo muestra checkboxes si son varios pedidos) -->
				{#if orders.length === 1}
					{@const singleOrder = orders[0]}
					{@const pendingItems = singleOrder.items.filter((i) => i.status === 'pending_delivery')}
					<div class="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 text-xs">
						<div class="flex items-center gap-2.5 min-w-0">
							<span class="rounded bg-primary/10 px-2 py-0.5 font-mono font-bold text-primary shrink-0">
								{singleOrder.orderNumber}
							</span>
							<span class="font-semibold text-foreground truncate">
								{singleOrder.customerName}
							</span>
						</div>
						<span class="font-mono text-xs font-medium text-muted-foreground shrink-0">
							{pendingItems.reduce((acc, i) => acc + i.quantity, 0)} u. en total
						</span>
					</div>
				{:else}
					<div class="rounded-xl border border-border bg-muted/20">
						<div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
							<div class="flex items-center gap-2 min-w-0">
								<span class="font-semibold text-foreground">
									{selectedOrders.length} de {orders.length} pedidos seleccionados
								</span>
								<span class="font-mono text-[11px] text-muted-foreground hidden sm:inline">
									· {consolidatedProducts.reduce((acc, p) => acc + p.totalQty, 0)} u.
								</span>
							</div>
							<button
								type="button"
								onclick={() => (showOrdersList = !showOrdersList)}
								class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
							>
								<span>{showOrdersList ? 'Ocultar' : 'Cambiar'}</span>
								<ChevronDown class="size-3.5 transition-transform {showOrdersList ? 'rotate-180' : ''}" />
							</button>
						</div>

						{#if showOrdersList}
							<div class="border-t border-border/70 p-2.5 space-y-1.5">
								<div class="flex justify-end px-1">
									<button
										type="button"
										onclick={toggleAll}
										class="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
									>
										{selectedIds.length === orders.length ? 'Desmarcar todos' : 'Seleccionar todos'}
									</button>
								</div>
								<div class="max-h-36 space-y-1 overflow-y-auto">
									{#each orders as order (order.id)}
										{@const isChecked = selectedIds.includes(order.id)}
										{@const pendingItems = order.items.filter((i) => i.status === 'pending_delivery')}
										<label
											class="flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer {isChecked
												? 'border-primary/40 bg-card shadow-2xs'
												: 'border-transparent bg-transparent opacity-60 hover:bg-card/50'}"
										>
											<div class="flex items-center gap-2 min-w-0">
												<input
													type="checkbox"
													checked={isChecked}
													onchange={() => toggleOrder(order.id)}
													class="size-3.5 rounded border-border text-primary focus:ring-primary cursor-pointer"
												/>
												<span class="font-mono font-bold text-foreground shrink-0">
													{order.orderNumber}
												</span>
												<span class="font-medium text-foreground truncate">
													{order.customerName}
												</span>
											</div>
											<span class="font-mono text-[11px] text-muted-foreground shrink-0">
												{pendingItems.reduce((acc, i) => acc + i.quantity, 0)} u.
											</span>
										</label>
									{/each}
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Elección rápida: Cubrir con stock vs Fabricar desde cero -->
				{#if hasAnyDisplayStock}
					<div class="space-y-1.5">
						<div class="grid grid-cols-2 rounded-xl border border-border bg-muted/30 p-1 gap-1" role="radiogroup" aria-label="Origen del stock para producción">
							<button
								type="button"
								role="radio"
								aria-checked={useDisplayStock}
								onclick={() => {
									useDisplayStock = true;
									customProducedByProduct = {};
									customProducedByComponent = {};
								}}
								class="flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer {useDisplayStock
									? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/40 shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Store class="size-3.5 shrink-0" />
								<span>Cubrir con stock</span>
							</button>

							<button
								type="button"
								role="radio"
								aria-checked={!useDisplayStock}
								onclick={() => {
									useDisplayStock = false;
									customProducedByProduct = {};
									customProducedByComponent = {};
								}}
								class="flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer {!useDisplayStock
									? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-amber-500/40 shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Factory class="size-3.5 shrink-0" />
								<span>Fabricar desde cero</span>
							</button>
						</div>
						<p class="text-[11px] text-muted-foreground px-1">
							{useDisplayStock
								? 'Usa stock disponible primero y fabrica solo el faltante.'
								: 'Deja el stock intacto y fabrica el 100% para pedidos.'}
						</p>
					</div>
				{/if}

				<!-- Detalle de productos a preparar -->
				<div class="space-y-2">
					<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
						Detalle de Producción
					</span>

					{#if consolidatedProducts.length === 0}
						<div class="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
							Selecciona al menos un pedido para ver los productos a producir.
						</div>
					{:else}
						<div class="divide-y divide-border/60 rounded-xl border border-border bg-card">
							{#each consolidatedProducts as prod (prod.salesProductId)}
								{@const takenFromDisplay = getTakenFromDisplay(prod)}
								{@const minKitchenQty = getMinKitchenQty(prod)}
								{@const actualQty = getProducedQty(prod)}
								{@const extraQty = Number((actualQty - minKitchenQty).toFixed(2))}
								{@const suggestedBatchQty = getSuggestedBatchQty(minKitchenQty, prod.recipeStep)}
								{@const batchesCount = prod.recipeStep > 1 ? Math.round((suggestedBatchQty / prod.recipeStep) * 10) / 10 : 1}

								<div class="p-3.5 space-y-3 text-xs">
									<div class="flex items-start justify-between gap-3">
										<div class="space-y-1 min-w-0">
											<div class="flex flex-wrap items-center gap-1.5">
												<p class="font-bold text-sm text-foreground truncate">
													{prod.productName}
												</p>
												{#if prod.isCombo}
													<Badge variant="secondary" class="gap-1 text-[10px] shrink-0">
														<Layers class="size-2.5" />
														Combo ({prod.components.length})
													</Badge>
												{/if}
												{#if prod.isImmediate}
													<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/35 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
														<Sparkles class="size-2.5" />
														{formatShelfLifeLabel(prod.shelfLifePolicy, prod.shelfLifeValue)}
													</span>
												{/if}
											</div>
											<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
												<span>
													Pedido: <strong class="font-mono text-foreground">{formatQty(prod.totalQty)} u.</strong>
												</span>
												{#if prod.availableDisplayStock !== null && prod.availableDisplayStock > 0}
													<span>
														En stock: <strong class="font-mono text-foreground">{formatQty(prod.availableDisplayStock)} u.</strong>
													</span>
												{/if}
												{#if !prod.isCombo && !prod.isImmediate && prod.recipeStep > 1}
													<span>
														1 tanda = <strong class="font-mono text-foreground">{formatQty(prod.recipeStep)} u.</strong>
													</span>
												{/if}
											</div>
										</div>

										<!-- Control de cantidad a producir (solo producto simple; en combos va por componente) -->
										{#if prod.isCombo}
											<span class="font-mono text-sm font-bold text-foreground shrink-0">
												{formatQty(prod.totalQty)} u.
											</span>
										{:else if prod.itemId && !prod.isImmediate}
											<div class="flex flex-col items-end gap-1 shrink-0">
												<span class="text-[10px] font-medium text-muted-foreground">
													A producir:
												</span>
												<div class="inline-flex items-center rounded-lg border border-border bg-background">
													<button
														type="button"
														onclick={() => setProducedQty(prod.salesProductId, minKitchenQty, actualQty - 1)}
														disabled={actualQty <= minKitchenQty}
														class="h-9 sm:h-7 px-3 sm:px-2.5 text-sm sm:text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
														title="Restar 1 unidad"
													>
														-
													</button>
													<input
														type="number"
														min={minKitchenQty}
														step="1"
														value={actualQty}
														oninput={(e) =>
															setProducedQty(
																prod.salesProductId,
																minKitchenQty,
																Number((e.currentTarget as HTMLInputElement).value)
															)}
														class="h-9 sm:h-7 w-14 sm:w-12 border-x border-border bg-transparent text-center font-mono text-base sm:text-xs font-bold text-foreground focus:outline-none"
													/>
													<button
														type="button"
														onclick={() => setProducedQty(prod.salesProductId, minKitchenQty, actualQty + 1)}
														class="h-9 sm:h-7 px-3 sm:px-2.5 text-sm sm:text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
														title="Sumar 1 unidad (el excedente va a stock)"
													>
														+
													</button>
												</div>
											</div>
										{:else if prod.isImmediate}
											<div class="flex flex-col items-end gap-0.5 shrink-0">
												<span class="font-mono text-sm font-bold text-foreground">{formatQty(prod.totalQty)} u.</span>
												<span class="text-[10px] text-secondary font-medium">Exacto (sin stock)</span>
											</div>
										{:else}
											<span class="font-mono font-bold text-foreground">{formatQty(prod.totalQty)} u.</span>
										{/if}
									</div>

									{#if prod.isCombo}
										{@const isComboExpanded = Boolean(expandedCombos[prod.salesProductId])}
										<!-- Desglose compacto colapsable por componente para combos -->
										<div class="rounded-lg border border-border/70 bg-muted/20">
											<button
												type="button"
												onclick={() =>
													(expandedCombos = {
														...expandedCombos,
														[prod.salesProductId]: !isComboExpanded
													})}
												class="flex w-full items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
											>
												<span>Ver/ajustar {prod.components.length} componentes del combo</span>
												<ChevronDown class="size-3.5 transition-transform {isComboExpanded ? 'rotate-180' : ''}" />
											</button>

											{#if isComboExpanded}
												<div class="border-t border-border/50 px-2.5 pb-2 divide-y divide-border/50">
												{#each prod.components as comp (comp.itemId)}
													{@const compTaken = getCompTakenFromDisplay(comp)}
													{@const compMinKitchen = getCompMinKitchenQty(comp)}
													{@const compActual = getCompProducedQty(prod.salesProductId, comp)}
													{@const compExtra = Number((compActual - compMinKitchen).toFixed(2))}
													{@const unitLbl = formatUnit(comp.baseUnit)}
													<div class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0.5">
														<div class="min-w-0 flex-1 space-y-0.5">
															<div class="flex flex-wrap items-center gap-1.5">
																<span class="font-semibold text-xs text-foreground truncate">
																	{comp.itemName}
																</span>
																{#if comp.isImmediate}
																	<span class="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-secondary/35 bg-secondary/15 px-1.5 py-0.2 text-[9px] font-bold text-secondary">
																		<Sparkles class="size-2.5" />
																		Al momento
																	</span>
																{/if}
															</div>
															<div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
																<span>
																	Req: <strong class="font-mono text-foreground">{formatQty(comp.requiredTotalQty)} {unitLbl}</strong>
																</span>
																{#if comp.isImmediate}
																	<span class="text-secondary font-medium">Se prepara exacto</span>
																{:else if compTaken > 0}
																	<span class="text-emerald-700 dark:text-emerald-400">
																		Stock: <strong class="font-mono">{formatQty(compTaken)}/{formatQty(comp.requiredTotalQty)} {unitLbl}</strong>
																	</span>
																{:else if comp.usableStock > 0}
																	<span>
																		Stock libre: <strong class="font-mono text-foreground">{formatQty(comp.usableStock)} {unitLbl}</strong>
																	</span>
																{:else}
																	<span>Sin stock disponible</span>
																{/if}
																{#if !comp.isImmediate && compExtra > 0}
																	<span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
																		+{formatQty(compExtra)} {unitLbl} a stock
																	</span>
																{/if}
															</div>
														</div>

														{#if comp.replenishmentMode !== 'buy' && !comp.isImmediate}
															<div class="flex items-center gap-1.5 shrink-0">
																<span class="text-[10px] text-muted-foreground hidden sm:inline">Producir:</span>
																<div class="inline-flex items-center rounded-lg border border-border bg-background">
																	<button
																		type="button"
																		onclick={() =>
																			setCompProducedQty(
																				prod.salesProductId,
																				comp.itemId,
																				compMinKitchen,
																				compActual - 1
																			)}
																		disabled={compActual <= compMinKitchen}
																		class="h-7 px-2 text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
																		title="Restar 1"
																	>
																		-
																	</button>
																	<input
																		type="number"
																		min={compMinKitchen}
																		step="any"
																		value={compActual}
																		oninput={(e) =>
																			setCompProducedQty(
																				prod.salesProductId,
																				comp.itemId,
																				compMinKitchen,
																				Number((e.currentTarget as HTMLInputElement).value)
																			)}
																		class="h-7 w-12 border-x border-border bg-transparent text-center font-mono text-xs font-bold text-foreground focus:outline-none"
																	/>
																	<button
																		type="button"
																		onclick={() =>
																			setCompProducedQty(
																				prod.salesProductId,
																				comp.itemId,
																				compMinKitchen,
																				compActual + 1
																			)}
																		class="h-7 px-2 text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
																		title="Sumar 1 (el excedente va a stock)"
																	>
																		+
																	</button>
																</div>
															</div>
														{:else if comp.isImmediate}
															<span class="font-mono text-[11px] font-semibold text-secondary shrink-0">
																{formatQty(comp.requiredTotalQty)} {unitLbl}
															</span>
														{:else}
															<span class="font-mono text-[11px] font-medium text-muted-foreground shrink-0">
																{compMinKitchen === 0 ? 'Cubierto' : `${formatQty(compMinKitchen)} ${unitLbl}`}
															</span>
														{/if}
													</div>
												{/each}
												</div>
											{/if}
										</div>
									{:else}
										<!-- Resumen compacto de qué ocurre con este producto simple -->
										<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/25 px-3 py-2 text-[11px]">
											<p class="text-foreground">
												{#if takenFromDisplay >= prod.totalQty && actualQty === 0}
													<span class="text-emerald-700 dark:text-emerald-400 font-medium">✓ Cubierto 100% con stock ({formatQty(takenFromDisplay)} u.)</span>
												{:else}
													{#if takenFromDisplay > 0}
														<span>Stock: <strong class="font-mono">{formatQty(takenFromDisplay)} u.</strong> · </span>
													{/if}
													{#if prod.isImmediate}
														<span>Producir al momento: <strong class="font-mono">{formatQty(actualQty)} u.</strong> (sin stock)</span>
													{:else if actualQty > 0}
														<span>Producir: <strong class="font-mono">{formatQty(actualQty)} u.</strong>{#if extraQty > 0} (<strong class="font-mono text-emerald-600 dark:text-emerald-400">+{formatQty(extraQty)} a stock</strong>){/if}</span>
													{/if}
												{/if}
											</p>

											<!-- Botón opcional para redondear a tandas completas de receta -->
											{#if prod.itemId && !prod.isImmediate && prod.recipeStep > 1 && suggestedBatchQty > minKitchenQty}
												{#if actualQty !== suggestedBatchQty}
													<button
														type="button"
														onclick={() => setProducedQty(prod.salesProductId, minKitchenQty, suggestedBatchQty)}
														class="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 font-medium text-[11px] text-primary hover:bg-primary/15 transition-colors cursor-pointer shrink-0"
													>
														Redondear a {batchesCount} {batchesCount === 1 ? 'tanda' : 'tandas'} ({formatQty(suggestedBatchQty)} u.)
													</button>
												{:else}
													<button
														type="button"
														onclick={() => setProducedQty(prod.salesProductId, minKitchenQty, minKitchenQty)}
														class="rounded-md border border-border bg-background px-2 py-1 font-medium text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
													>
														Producir solo lo justo ({formatQty(minKitchenQty)} u.)
													</button>
												{/if}
											{/if}
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<!-- Footer -->
			<div
				class="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4"
			>
				<Button type="button" variant="outline" size="sm" class="h-10 sm:h-9" onclick={onClose} disabled={isSubmitting}>
					Cancelar
				</Button>

				<form
					method="POST"
					action="?/produceOrdersBatch"
					use:enhance={({ action }) => {
						if (typeof window !== 'undefined') {
							const currentUrl = new URL(window.location.href);
							for (const [k, v] of currentUrl.searchParams.entries()) {
								if (!action.searchParams.has(k)) {
									action.searchParams.set(k, v);
								}
							}
						}
						isSubmitting = true;
						return async ({ result, update }) => {
							await update({ reset: false });
							isSubmitting = false;
							if (result.type === 'success') {
								const msg =
									(result.data as { message?: string })?.message ??
									'Producción registrada con éxito.';
								toast.success('¡Producción completada!', msg);
								onClose();
							} else if (result.type === 'failure') {
								const err =
									(result.data as { error?: string })?.error ??
									'No se pudo registrar la producción.';
								toast.error('Error al producir', err);
							}
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="orderIdsJson" value={JSON.stringify(selectedIds)} />
					<input type="hidden" name="extraStockJson" value={JSON.stringify(extraStockMap)} />
					<input type="hidden" name="useDisplayStock" value={useDisplayStock ? 'true' : 'false'} />

					<Button
						type="submit"
						size="sm"
						class="h-10 sm:h-9 gap-1.5 font-semibold"
						disabled={isSubmitting || selectedIds.length === 0}
					>
						<PackageCheck class="size-4" />
						<span>
							{isSubmitting
								? 'Procesando...'
								: orders.length === 1
									? 'Confirmar y Marcar Listo'
									: `Confirmar (${selectedIds.length} ${selectedIds.length === 1 ? 'pedido' : 'pedidos'})`}
						</span>
					</Button>
				</form>
			</div>
		</div>
	</div>
{/if}
