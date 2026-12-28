<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams, readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import { formatUnit, type Item } from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import type {
		OrderWithItems,
		SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import type { ProductionOrder } from '#lib/features/production/domain/production-order.entity';
	import {
		calculateMrp,
		type MrpOverride
	} from '#lib/features/production/domain/mrp-engine';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Coins from '@lucide/svelte/icons/coins';
	import Copy from '@lucide/svelte/icons/copy';
	import Factory from '@lucide/svelte/icons/factory';
	import History from '@lucide/svelte/icons/history';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import {
		formatMoney,
		formatNum,
		formatShortDate,
		type MrpPreorderDisplayRow
	} from './mrp-format';
	import MrpForecastCard from './mrp-forecast-card.svelte';
	import MrpProductionPlanTab from './mrp-production-plan-tab.svelte';
	import MrpShoppingListTab from './mrp-shopping-list-tab.svelte';
	import MrpPreordersTab from './mrp-preorders-tab.svelte';

	interface Props {
		businessId: string;
		items: Item[];
		recipeLines: RecipeLine[];
		salesProducts: SalesProductWithItems[];
		orders: OrderWithItems[];
		openProductionOrders: ProductionOrder[];
		capabilities: OperationalCapabilities;
		onOpenAddStock?: (item: Item, suggestedQty: number) => void;
	}

	let {
		businessId,
		items,
		recipeLines,
		salesProducts,
		orders,
		openProductionOrders,
		capabilities,
		onOpenAddStock
	}: Props = $props();

	function toDateInput(daysFromNow: number): string {
		const d = new Date();
		d.setDate(d.getDate() + daysFromNow);
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	function parseInitialTab(): 'production' | 'shopping' | 'preorders' {
		const raw = readUrlParam('tab');
		return raw === 'shopping' || raw === 'preorders' ? raw : 'production';
	}

	function parseInitialDate(): string {
		const raw = readUrlParam('date');
		return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : toDateInput(0);
	}

	let targetDateStr = $state(parseInitialDate());
	let includeZeroDemandMinStock = $state(readUrlParam('minStock') === '1');
	let ephemeralForecast = $state<Record<string, number>>({});
	let overrides = $state<Record<string, MrpOverride>>({});
	let lastConfirmedBatchId = $state<string | null>(null);
	let planNotes = $state('');
	let activeTab = $state<'production' | 'shopping' | 'preorders'>(parseInitialTab());
	let forecastOpen = $state(false);
	let forecastSearch = $state(readUrlParam('q') ?? '');

	$effect(() => {
		const todayStr = toDateInput(0);
		syncUrlParams(
			{
				tab: activeTab,
				date: targetDateStr,
				minStock: includeZeroDemandMinStock ? '1' : null,
				q: forecastSearch.trim() || null
			},
			{ tab: 'production', date: todayStr }
		);
	});

	const itemsById = $derived(new Map(items.map((i) => [i.id, i])));
	const productsById = $derived(new Map(salesProducts.map((p) => [p.id, p])));

	const trackableProducts = $derived(
		salesProducts.filter((p) => p.isActive && p.components && p.components.length > 0)
	);

	const targetDate = $derived.by(() => {
		const d = new Date(`${targetDateStr}T23:59:59`);
		return Number.isNaN(d.getTime()) ? new Date() : d;
	});

	const preorderItems = $derived.by<MrpPreorderDisplayRow[]>(() => {
		const result: MrpPreorderDisplayRow[] = [];
		const targetMs = targetDate.getTime();
		for (const order of orders) {
			if (order.status !== 'pending') continue;
			const orderDate = order.deliveryDate ? new Date(order.deliveryDate) : null;
			for (const line of order.items) {
				if (line.fulfillmentType !== 'preorder' || line.status !== 'pending_delivery') continue;
				const effDate = line.deliveryDate ? new Date(line.deliveryDate) : orderDate;
				if (effDate && effDate.getTime() > targetMs) continue;
				const prod = productsById.get(line.salesProductId);
				result.push({
					orderItemId: line.id,
					salesProductId: line.salesProductId,
					productName: line.productName || prod?.name || 'Producto',
					orderNumber: order.orderNumber,
					quantity: line.quantity,
					deliveryDate: effDate,
					configuration: line.configuration ?? null
				});
			}
		}
		return result;
	});

	const pendingQtyByProduct = $derived.by(() => {
		const map = new Map<string, number>();
		for (const line of preorderItems) {
			map.set(line.salesProductId, (map.get(line.salesProductId) ?? 0) + line.quantity);
		}
		return map;
	});

	const mrpPlan = $derived(
		calculateMrp({
			items,
			recipeLines,
			salesProducts,
			preorderItems,
			ephemeralForecast,
			openProductionOrders,
			targetDate,
			includeZeroDemandMinStock,
			overrides
		})
	);

	const ordersToCreateCount = $derived(
		mrpPlan.productionRows.filter((r) => r.plannedQuantity > 0).length
	);

	function setQtyOverride(itemId: string, qty: number | null) {
		const prev = overrides[itemId] ?? {};
		overrides = {
			...overrides,
			[itemId]: { ...prev, quantity: qty }
		};
	}

	function toggleModeOverride(itemId: string, nextMode: 'buy' | 'make') {
		const prev = overrides[itemId] ?? {};
		overrides = {
			...overrides,
			[itemId]: { ...prev, mode: nextMode, quantity: undefined }
		};
	}

	function clearOverride(itemId: string) {
		const next = { ...overrides };
		delete next[itemId];
		overrides = next;
	}

	async function copyShoppingList() {
		if (mrpPlan.shoppingList.length === 0) return;
		const lines = mrpPlan.shoppingList.map((r) => {
			const base = `• ${r.name}: ${formatNum(r.purchaseQuantity)} ${formatUnit(r.baseUnit)}`;
			return capabilities.canViewCosts ? `${base} (est. ${formatMoney(r.estimatedCost)})` : base;
		});
		const header = `Lista de compras MRP (hasta ${formatShortDate(targetDateStr)}):`;
		const footer = capabilities.canViewCosts
			? `\nTotal estimado: ${formatMoney(mrpPlan.totalEstimatedPurchaseCost)}`
			: '';
		try {
			await navigator.clipboard.writeText(`${header}\n${lines.join('\n')}${footer}`);
			toast.success('Lista copiada', 'Lista de compras copiada al portapapeles.');
		} catch {
			toast.error('Error', 'No se pudo copiar al portapapeles.');
		}
	}
</script>

<div class="space-y-5 pb-20 lg:pb-0">
	<!-- Controles de Horizonte -->
	<Card>
		<CardHeader class="pb-3">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div>
					<CardTitle class="text-base">Horizonte y parámetros</CardTitle>
					<CardDescription>
						Forecast efímero + encargos confirmados − stock útil − producción en curso.
					</CardDescription>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					<form
						method="POST"
						action="?/prefillHistoricalForecast"
						use:enhance={() => {
							return async ({ result }) => {
								if (result.type === 'success') {
									const data = result.data as any;
									if (data?.prefillForecast) {
										ephemeralForecast = { ...data.prefillForecast };
										forecastOpen = true;
									}
									toast.info(String(data?.message ?? 'Promedio histórico cargado'));
								}
							};
						}}
					>
						<input type="hidden" name="businessId" value={businessId} />
						<input type="hidden" name="targetDate" value={targetDateStr} />
						<Button type="submit" variant="outline" size="sm" class="h-9 gap-1.5 text-xs cursor-pointer">
							<History class="size-3.5" />
							<span class="sm:hidden">Historial</span>
							<span class="hidden sm:inline">Pre-llenar promedio histórico</span>
						</Button>
					</form>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-9 gap-1 text-xs cursor-pointer"
						onclick={() => {
							ephemeralForecast = {};
							overrides = {};
						}}
					>
						<RotateCcw class="size-3.5" />
						Limpiar
					</Button>
				</div>
			</div>
		</CardHeader>
		<CardContent class="space-y-3">
			<div class="flex flex-wrap items-end gap-4">
				<div class="space-y-1.5">
					<Label for="mrp-target-date" class="text-xs font-semibold">Fecha objetivo</Label>
					<div class="flex flex-wrap items-center gap-1.5">
						<Input
							id="mrp-target-date"
							type="date"
							bind:value={targetDateStr}
							class="h-10 sm:h-9 w-40 text-base sm:text-xs"
						/>
						{#each [
							{ label: 'Hoy', days: 0 },
							{ label: 'Mañana', days: 1 },
							{ label: '3 días', days: 3 },
							{ label: '7 días', days: 7 }
						] as preset (preset.days)}
							{@const presetDate = toDateInput(preset.days)}
							<button
								type="button"
								onclick={() => (targetDateStr = presetDate)}
								class="h-10 sm:h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer {targetDateStr === presetDate
									? 'border-primary bg-primary text-primary-foreground'
									: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
							>
								{preset.label}
							</button>
						{/each}
					</div>
				</div>

				<label
					class="flex items-center gap-2 pb-2 text-xs font-medium cursor-pointer"
					title="Repone artículos bajo su stock mínimo aunque hoy no tengan encargos ni forecast"
				>
					<input
						type="checkbox"
						bind:checked={includeZeroDemandMinStock}
						class="size-4 accent-primary"
					/>
					<span>Incluir reposición de stock mínimo sin demanda</span>
				</label>
			</div>
			<p class="text-[11px] text-muted-foreground border-t border-border/60 pt-2.5">
				<strong class="text-foreground">1.</strong> Elegí fecha y forecast → <strong class="text-foreground">2.</strong> Ajustá cantidades o alterná Compra/Producción → <strong class="text-foreground">3.</strong> Confirmá el plan hacia Producción.
			</p>
		</CardContent>
	</Card>

	<!-- KPI Strip -->
	<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<button
			type="button"
			onclick={() => (activeTab = 'preorders')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {activeTab === 'preorders'
				? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/30'
				: 'border-border bg-card hover:border-amber-500/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Encargos en rango
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
					<CalendarClock class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{preorderItems.length}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Líneas confirmadas hasta la fecha</p>
		</button>

		<button
			type="button"
			onclick={() => (activeTab = 'production')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {activeTab === 'production'
				? 'border-secondary bg-secondary/10 ring-1 ring-secondary/30'
				: 'border-border bg-card hover:border-secondary/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Órdenes a generar
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
					<Factory class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{ordersToCreateCount}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Lotes listos para enviar a cocina</p>
		</button>

		<button
			type="button"
			onclick={() => (activeTab = 'shopping')}
			class="text-left rounded-2xl border p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 transition-all cursor-pointer {activeTab === 'shopping'
				? 'border-primary bg-primary/10 ring-1 ring-primary/30'
				: 'border-border bg-card hover:border-primary/40 hover:bg-muted/20'}"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Artículos a comprar
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/15 text-primary">
					<ShoppingCart class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{mrpPlan.shoppingList.length}</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Faltantes de artículos de compra</p>
		</button>

		<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
			{#if capabilities.canViewCosts}
				<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
					Costo est. compras
				</span>
				<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
					<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
						<Coins class="size-4 sm:size-6" />
					</div>
					<div class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight text-foreground truncate">
						{formatMoney(mrpPlan.totalEstimatedPurchaseCost)}
					</div>
				</div>
				<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Según costo de referencia</p>
			{:else}
				<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
					Sub-recetas al vuelo
				</span>
				<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
					<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
						<Sparkles class="size-4 sm:size-6" />
					</div>
					<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">{mrpPlan.phantomRows.length}</div>
				</div>
				<p class="text-[11px] sm:text-xs text-muted-foreground truncate">Explotadas directo al padre</p>
			{/if}
		</div>
	</div>

	<MrpForecastCard
		{trackableProducts}
		{pendingQtyByProduct}
		bind:open={forecastOpen}
		bind:search={forecastSearch}
		bind:ephemeralForecast
	/>

	<!-- Tabs principales del workspace -->
	<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
		<div class="grid w-full grid-cols-3 rounded-xl border border-border bg-card p-1 sm:inline-flex sm:w-auto">
			<button
				type="button"
				onclick={() => (activeTab = 'production')}
				class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'production'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Factory class="size-3.5 shrink-0 hidden sm:inline" />
				<span class="truncate">
					<span class="sm:hidden">Prod. ({mrpPlan.productionRows.length})</span>
					<span class="hidden sm:inline">Plan de Producción ({mrpPlan.productionRows.length})</span>
				</span>
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'shopping')}
				class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'shopping'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<ShoppingCart class="size-3.5 shrink-0 hidden sm:inline" />
				<span class="truncate">
					<span class="sm:hidden">Compras ({mrpPlan.shoppingList.length})</span>
					<span class="hidden sm:inline">Lista de Compras ({mrpPlan.shoppingList.length})</span>
				</span>
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'preorders')}
				class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'preorders'
					? 'bg-primary text-primary-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<CalendarClock class="size-3.5 shrink-0 hidden sm:inline" />
				<span class="truncate">
					<span class="sm:hidden">Encargos ({preorderItems.length})</span>
					<span class="hidden sm:inline">Encargos incluidos ({preorderItems.length})</span>
				</span>
			</button>
		</div>

		{#if activeTab === 'shopping' && mrpPlan.shoppingList.length > 0}
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 gap-1.5 text-xs cursor-pointer self-end sm:self-auto" onclick={copyShoppingList}>
				<Copy class="size-3.5" />
				Copiar lista
			</Button>
		{/if}
	</div>

	{#if activeTab === 'production'}
		<MrpProductionPlanTab
			productionRows={mrpPlan.productionRows}
			phantomRows={mrpPlan.phantomRows}
			onSetQtyOverride={setQtyOverride}
			onToggleModeOverride={toggleModeOverride}
			onClearOverride={clearOverride}
		/>
	{:else if activeTab === 'shopping'}
		<MrpShoppingListTab
			shoppingList={mrpPlan.shoppingList}
			{itemsById}
			canViewCosts={capabilities.canViewCosts}
			canManageStock={capabilities.canManageStock}
			onToggleModeOverride={toggleModeOverride}
			{onOpenAddStock}
		/>
	{:else}
		<MrpPreordersTab
			{preorderItems}
			{targetDateStr}
		/>
	{/if}

	<!-- Barra sticky de confirmación (elevada sobre el Bottom Dock en mobile) -->
	<div class="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-3 z-20 rounded-2xl border border-border bg-card/95 p-3.5 sm:p-4 shadow-lg backdrop-blur-md">
		<div class="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
			<div class="flex flex-1 flex-wrap items-center gap-2.5 min-w-[180px]">
				{#if lastConfirmedBatchId && capabilities.canViewProduction}
					<a
						href={`/production?batch=${encodeURIComponent(lastConfirmedBatchId)}`}
						class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
					>
						<CheckCircle2 class="size-3.5" />
						Ver lote en Producción
						<ArrowRight class="size-3.5" />
					</a>
				{/if}
				<Input
					bind:value={planNotes}
					placeholder="Notas del plan (opcional)..."
					class="h-10 sm:h-9 max-w-xs text-base sm:text-xs"
				/>
			</div>

			{#if capabilities.canConfirmMrpPlan}
				<form
					method="POST"
					action="?/confirmMrpPlan"
					class="w-full sm:w-auto"
					use:enhance={({ action }) => {
						preserveActionSearchParams(action);
						return async ({ result }) => {
							if (result.type === 'redirect') {
								await goto(result.location);
								return;
							}
							if (result.type === 'success') {
								const data = result.data as any;
								lastConfirmedBatchId = data?.planningBatchId ?? null;
								toast.success(String(data?.message ?? 'Plan MRP confirmado'));
								overrides = {};
								await invalidateAll();
							} else if (result.type === 'failure') {
								toast.error('Error', String((result.data as any)?.error ?? 'No se pudo confirmar'));
							}
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="targetDate" value={targetDateStr} />
					<input type="hidden" name="includeZeroDemandMinStock" value={includeZeroDemandMinStock ? 'true' : 'false'} />
					<input type="hidden" name="ephemeralForecastJson" value={JSON.stringify(ephemeralForecast)} />
					<input type="hidden" name="overridesJson" value={JSON.stringify(overrides)} />
					<input type="hidden" name="notes" value={planNotes} />
					<Button
						type="submit"
						class="h-10 sm:h-9 w-full sm:w-auto gap-1.5 cursor-pointer"
						disabled={ordersToCreateCount === 0}
					>
						<CheckCircle2 class="size-4" />
						Confirmar Plan ({ordersToCreateCount} {ordersToCreateCount === 1 ? 'orden' : 'órdenes'})
					</Button>
				</form>
			{/if}
		</div>
	</div>
</div>
