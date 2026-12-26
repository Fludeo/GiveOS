<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams } from '#lib/utils/url-params';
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
		type MrpOverride,
		type MrpPreorderItemInput
	} from '#lib/features/production/domain/mrp-engine';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import { formatSmartDate } from '#lib/utils/format-date';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import History from '@lucide/svelte/icons/history';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Factory from '@lucide/svelte/icons/factory';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Search from '@lucide/svelte/icons/search';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Copy from '@lucide/svelte/icons/copy';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Coins from '@lucide/svelte/icons/coins';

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
	let phantomsExpanded = $state(false);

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

	const targetDate = $derived.by(() => {
		const d = new Date(`${targetDateStr}T23:59:59`);
		return Number.isNaN(d.getTime()) ? new Date() : d;
	});

	const preorderItems = $derived.by<Array<MrpPreorderItemInput & { productName: string; orderNumber: string }>>(() => {
		const result: Array<MrpPreorderItemInput & { productName: string; orderNumber: string }> = [];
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

	function formatNum(n: number): string {
		return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n);
	}

	function formatMoney(n: number): string {
		return new Intl.NumberFormat('es-AR', {
			style: 'currency',
			currency: 'ARS',
			maximumFractionDigits: 0
		}).format(n);
	}

	function formatShortDate(d: Date | string | null | undefined): string {
		return formatSmartDate(d, { fallback: 'Sin fecha' });
	}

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

	function stepForecast(productId: string, delta: number) {
		const current = ephemeralForecast[productId] ?? 0;
		const next = Math.max(0, current + delta);
		ephemeralForecast = { ...ephemeralForecast, [productId]: next };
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

	<!-- Forecast efímero colapsable (cerrado por defecto para priorizar el plan en mobile) -->
	{#if trackableProducts.length > 0}
		<Card>
			<button
				type="button"
				onclick={() => (forecastOpen = !forecastOpen)}
				class="flex w-full items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 text-left cursor-pointer"
			>
				<div class="min-w-0">
					<div class="flex items-center gap-2">
						<h3 class="text-sm font-bold text-foreground">
							Forecast por Producto (efímero)
						</h3>
						{#if activeForecastCount > 0}
							<Badge variant="secondary" class="font-mono text-[10px]">
								{activeForecastCount} cargados
							</Badge>
						{/if}
					</div>
					<p class="text-xs text-muted-foreground">
						Suma demanda estimada adicional sobre los encargos confirmados.
					</p>
				</div>
				{#if forecastOpen}
					<ChevronUp class="size-4 text-muted-foreground shrink-0" />
				{:else}
					<ChevronDown class="size-4 text-muted-foreground shrink-0" />
				{/if}
			</button>

			{#if forecastOpen}
				<CardContent class="pt-0 space-y-3">
					<div class="relative max-w-xs">
						<Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
						<Input
							bind:value={forecastSearch}
							placeholder="Filtrar productos..."
							class="h-10 sm:h-8 pl-8 text-base sm:text-xs"
						/>
					</div>

					<div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
						{#each filteredTrackableProducts as prod (prod.id)}
							{@const pendingQty = pendingQtyByProduct.get(prod.id) ?? 0}
							{@const qty = ephemeralForecast[prod.id] ?? 0}
							<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2">
								<div class="min-w-0">
									<p class="truncate text-xs font-semibold text-foreground" title={prod.name}>
										{prod.name}
									</p>
									{#if pendingQty > 0}
										<p class="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
											+{formatNum(pendingQty)} en encargos
										</p>
									{:else}
										<p class="text-[10px] text-muted-foreground font-mono">{prod.code}</p>
									{/if}
								</div>
								<div class="inline-flex items-center gap-1 shrink-0">
									<button
										type="button"
										onclick={() => stepForecast(prod.id, -1)}
										class="flex size-9 sm:size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
										aria-label="Restar 1"
									>
										<Minus class="size-3.5 sm:size-3" />
									</button>
									<Input
										type="number"
										min="0"
										step="1"
										value={qty}
										oninput={(e) => {
											const val = Number((e.currentTarget as HTMLInputElement).value);
											ephemeralForecast = {
												...ephemeralForecast,
												[prod.id]: Number.isFinite(val) && val > 0 ? val : 0
											};
										}}
										class="h-9 sm:h-7 w-14 text-center font-mono text-base sm:text-xs px-1"
									/>
									<button
										type="button"
										onclick={() => stepForecast(prod.id, 1)}
										class="flex size-9 sm:size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
										aria-label="Sumar 1"
									>
										<Plus class="size-3.5 sm:size-3" />
									</button>
								</div>
							</div>
						{/each}
					</div>
				</CardContent>
			{/if}
		</Card>
	{/if}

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

	<!-- TAB 1: Plan de Producción -->
	{#if activeTab === 'production'}
		<Card class="border-0 bg-transparent shadow-none lg:border lg:bg-card lg:shadow-xs">
			<CardContent class="p-0 lg:p-6 lg:pt-5 space-y-4">
				{#if mrpPlan.productionRows.length === 0}
					<div class="rounded-2xl lg:rounded-xl border border-dashed border-border bg-card lg:bg-transparent p-10 text-center">
						<Factory class="mx-auto size-9 text-muted-foreground/50" />
						<p class="mt-2.5 text-sm font-semibold text-foreground">
							Sin necesidades de producción
						</p>
						<p class="mt-1 text-xs text-muted-foreground">
							Cargá cantidades en el forecast o ampliá la fecha objetivo para ver sugerencias.
						</p>
					</div>
				{:else}
					<!-- Mobile cards -->
					<div class="space-y-3 lg:hidden">
						{#each mrpPlan.productionRows as row (row.itemId)}
							{@const unit = formatUnit(row.baseUnit)}
							{@const hasBatchToggle = Math.abs(row.suggestedQuantity - row.rawShortage) > 0.001}
							{@const isExactMode = Math.abs(row.plannedQuantity - row.rawShortage) < 0.001}
							{@const rowMenuItems: ActionMenuItem[] = [
								...(hasBatchToggle
									? [
											{
												label: isExactMode ? 'Usar tanda sugerida' : 'Usar faltante exacto',
												onclick: () =>
													setQtyOverride(
														row.itemId,
														isExactMode ? row.suggestedQuantity : row.rawShortage
													)
											}
										]
									: []),
								...(row.canToggleMode
									? [
											{
												label: 'Cambiar a comprar',
												icon: ShoppingCart,
												onclick: () => toggleModeOverride(row.itemId, 'buy')
											}
										]
									: []),
								...(row.hasOverride || row.isOverriddenMode
									? [
											{
												label: 'Restablecer sugerido',
												icon: RotateCcw,
												separatorBefore: true,
												onclick: () => clearOverride(row.itemId)
											}
										]
									: [])
							]}
							<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<p class="font-bold text-base truncate">{row.name}</p>
										{#if row.onlyJitDemand || row.missingRecipeWarning}
											<p class="text-xs font-mono text-muted-foreground">
												{#if row.onlyJitDemand}
													<span class="text-primary font-semibold">JIT</span>
												{/if}
												{#if row.missingRecipeWarning}
													<span class="text-amber-600 font-semibold">{row.onlyJitDemand ? ' · ' : ''}Sin receta</span>
												{/if}
											</p>
										{/if}
									</div>
									<Badge variant="outline" class="font-mono text-xs shrink-0">
										Faltan {formatNum(row.rawShortage)} {unit}
									</Badge>
								</div>
								<div class="grid grid-cols-3 gap-2 text-xs text-muted-foreground font-mono">
									<span>Dem: {formatNum(row.grossDemand)}</span>
									<span>Stock: {formatNum(row.usableStock)}</span>
									<span>Curso: {formatNum(row.inProgress)}</span>
								</div>
								<div class="flex items-center justify-between gap-2 pt-2.5 border-t border-border/60">
									<div class="flex items-center gap-2">
										<span class="text-xs font-medium text-muted-foreground">Plan:</span>
										<Input
											type="number"
											step="any"
											min="0"
											value={row.plannedQuantity}
											oninput={(e) => {
												const v = Number((e.currentTarget as HTMLInputElement).value);
												setQtyOverride(row.itemId, Number.isFinite(v) && v >= 0 ? v : 0);
											}}
											class="h-10 w-24 text-right font-mono text-base font-bold {row.hasOverride ? 'border-primary ring-1 ring-primary/30' : ''}"
										/>
										<span class="font-mono text-xs text-muted-foreground">{unit}</span>
									</div>
									{#if rowMenuItems.length > 0}
										<ActionMenu items={rowMenuItems} />
									{/if}
								</div>
							</div>
						{/each}
					</div>

					<!-- Desktop table -->
					<div class="hidden lg:block overflow-x-auto rounded-xl border border-border">
						<table class="w-full text-left text-xs">
							<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
								<tr>
									<th class="py-2.5 px-3">Artículo</th>
									<th class="py-2.5 px-3 text-right" title="Demanda total (forecast + encargos + sub-recetas)">Demanda</th>
									<th class="py-2.5 px-3 text-right" title="Stock mínimo aplicado; es 0 si toda la demanda viene de productos JIT">Mín. ef.</th>
									<th class="py-2.5 px-3 text-right" title="Stock disponible descontando reservas de órdenes de producción abiertas">Stock útil</th>
									<th class="py-2.5 px-3 text-right" title="Cantidad ya planificada o en curso en órdenes abiertas">En curso</th>
									<th class="py-2.5 px-3 text-right" title="Faltante matemático exacto antes de redondear a tandas">Faltante exacto</th>
									<th class="py-2.5 px-3 text-right" title="Cantidad sugerida aplicando la regla de loteo del artículo">Sugerido</th>
									<th class="py-2.5 px-3 text-right" title="Cantidad final que se enviará a producir al confirmar">A planificar</th>
									<th class="py-2.5 px-3 text-right">Atajos</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-border/60">
								{#each mrpPlan.productionRows as row (row.itemId)}
									{@const unit = formatUnit(row.baseUnit)}
									<tr>
										<td class="py-2.5 px-3">
											<p class="font-semibold text-foreground">{row.name}</p>
											<p class="text-[10px] text-muted-foreground font-mono">
												{row.code} · N{row.bomDepth}
												{#if row.missingRecipeWarning}
													<span class="text-amber-600 font-semibold">· Sin receta</span>
												{/if}
											</p>
										</td>
										<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.grossDemand)} {unit}</td>
										<td class="py-2.5 px-3 text-right font-mono">
											{#if row.onlyJitDemand}
												<Badge variant="outline" class="text-[10px] py-0 px-1.5">JIT</Badge>
											{:else}
												{formatNum(row.effectiveMinStock)} {unit}
											{/if}
										</td>
										<td class="py-2.5 px-3 text-right font-mono">
											<p>{formatNum(row.usableStock)} {unit}</p>
											{#if row.reservedForOpenOrders > 0}
												<p class="text-[10px] text-amber-600 dark:text-amber-400">
													Res: {formatNum(row.reservedForOpenOrders)}
												</p>
											{/if}
										</td>
										<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.inProgress)} {unit}</td>
										<td class="py-2.5 px-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
											{formatNum(row.rawShortage)} {unit}
										</td>
										<td class="py-2.5 px-3 text-right font-mono">{formatNum(row.suggestedQuantity)} {unit}</td>
										<td class="py-2.5 px-3 text-right">
											<Input
												type="number"
												step="any"
												min="0"
												value={row.plannedQuantity}
												oninput={(e) => {
													const v = Number((e.currentTarget as HTMLInputElement).value);
													setQtyOverride(row.itemId, Number.isFinite(v) && v >= 0 ? v : 0);
												}}
												class="ml-auto h-8 w-24 text-right font-mono text-xs font-bold {row.hasOverride ? 'border-primary ring-1 ring-primary/30' : ''}"
											/>
										</td>
										<td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
											{#if Math.abs(row.suggestedQuantity - row.rawShortage) > 0.001}
												<Button
													type="button"
													variant="outline"
													size="sm"
													class="h-7 px-2 text-[10px] cursor-pointer"
													onclick={() =>
														setQtyOverride(
															row.itemId,
															Math.abs(row.plannedQuantity - row.rawShortage) < 0.001
																? row.suggestedQuantity
																: row.rawShortage
														)}
												>
													{Math.abs(row.plannedQuantity - row.rawShortage) < 0.001 ? 'Tanda' : 'Exacto'}
												</Button>
											{/if}
											{#if row.canToggleMode}
												<Button
													type="button"
													variant="secondary"
													size="sm"
													class="h-7 px-2 text-[10px] cursor-pointer"
													onclick={() => toggleModeOverride(row.itemId, 'buy')}
												>
													→ Comprar
												</Button>
											{/if}
											{#if row.hasOverride || row.isOverriddenMode}
												<Button
													type="button"
													variant="ghost"
													size="sm"
													class="h-7 px-1.5 text-[10px] cursor-pointer"
													onclick={() => clearOverride(row.itemId)}
												>
													↺
												</Button>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<p class="text-[11px] text-muted-foreground">
						<strong>Faltante exacto</strong> es lo que falta antes de redondear; <strong>Sugerido</strong> aplica la regla de loteo del artículo. Usá <strong>Exacto ↔ Tanda</strong> para alternar rápido en cada fila.
					</p>
				{/if}

				{#if mrpPlan.phantomRows.length > 0}
					<div class="rounded-xl border border-dashed border-border bg-muted/20 p-3">
						<button
							type="button"
							onclick={() => (phantomsExpanded = !phantomsExpanded)}
							class="flex w-full items-center justify-between text-xs font-semibold text-muted-foreground cursor-pointer"
						>
							<span class="inline-flex items-center gap-1.5">
								<Sparkles class="size-3.5" />
								Sub-recetas al vuelo propagadas ({mrpPlan.phantomRows.length})
							</span>
							{#if phantomsExpanded}
								<ChevronUp class="size-3.5" />
							{:else}
								<ChevronDown class="size-3.5" />
							{/if}
						</button>
						<p class="mt-1 text-[10px] text-muted-foreground">
							No generan orden propia: sus ingredientes ya se sumaron arriba.
						</p>
						{#if phantomsExpanded}
							<ul class="mt-2 space-y-1 text-[11px] font-mono text-muted-foreground">
								{#each mrpPlan.phantomRows as p (p.itemId)}
									<li class="flex justify-between">
										<span>{p.name} ({p.code})</span>
										<span>{formatNum(p.propagatedQuantity)} {formatUnit(p.baseUnit)}</span>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
			</CardContent>
		</Card>

	<!-- TAB 2: Lista de Compras -->
	{:else if activeTab === 'shopping'}
		<Card class="border-0 bg-transparent shadow-none md:border md:bg-card md:shadow-xs">
			<CardContent class="p-0 md:p-6 md:pt-5 space-y-3">
				{#if mrpPlan.shoppingList.length === 0}
					<div class="rounded-2xl md:rounded-xl border border-dashed border-border bg-card md:bg-transparent p-10 text-center">
						<ShoppingCart class="mx-auto size-9 text-muted-foreground/50" />
						<p class="mt-2.5 text-sm font-semibold text-foreground">
							No hay artículos para comprar
						</p>
						<p class="mt-1 text-xs text-muted-foreground">
							Tu stock útil cubre toda la demanda proyectada para el rango elegido.
						</p>
					</div>
				{:else}
					<!-- Mobile cards -->
					<div class="space-y-3 md:hidden">
						{#each mrpPlan.shoppingList as row (row.itemId)}
							{@const unit = formatUnit(row.baseUnit)}
							{@const roundedUp = row.purchaseQuantity > row.plannedQuantity + 0.001}
							{@const fullItem = itemsById.get(row.itemId)}
							{@const shopMenuItems: ActionMenuItem[] = row.canToggleMode
								? [
										{
											label: 'Cambiar a producir',
											icon: Factory,
											onclick: () => toggleModeOverride(row.itemId, 'make')
										}
									]
								: []}
							<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<p class="font-bold text-base text-foreground truncate">{row.name}</p>
										<p class="text-xs font-mono text-muted-foreground">
											Falta {formatNum(row.rawShortage)} {unit}
										</p>
									</div>
									<div class="text-right shrink-0">
										<p class="font-mono text-base font-bold text-foreground">
											{formatNum(row.purchaseQuantity)} {unit}
											{#if roundedUp}
												<Badge variant="outline" class="ml-1 text-[10px] py-0 px-1">↑ un.</Badge>
											{/if}
										</p>
										{#if capabilities.canViewCosts}
											<p class="font-mono text-xs text-muted-foreground">
												{formatMoney(row.estimatedCost)}
											</p>
										{/if}
									</div>
								</div>
								{#if shopMenuItems.length > 0 || (capabilities.canManageStock && fullItem && onOpenAddStock)}
									<div class="flex items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
										{#if capabilities.canManageStock && fullItem && onOpenAddStock}
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="h-10 flex-1 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
												onclick={() => onOpenAddStock(fullItem, row.purchaseQuantity)}
											>
												<PackagePlus class="size-4" />
												Cargar compra
											</Button>
										{/if}
										{#if shopMenuItems.length > 0}
											<ActionMenu items={shopMenuItems} />
										{/if}
									</div>
								{/if}
							</div>
						{/each}
					</div>

					<!-- Desktop table -->
					<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
						<table class="w-full text-left text-xs">
							<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
								<tr>
									<th class="py-2.5 px-3">Artículo</th>
									<th class="py-2.5 px-3 text-right">Faltante exacto</th>
									<th class="py-2.5 px-3 text-right">A comprar</th>
									{#if capabilities.canViewCosts}
										<th class="py-2.5 px-3 text-right">Costo est.</th>
									{/if}
									<th class="py-2.5 px-3 text-right">Acciones</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-border/60">
								{#each mrpPlan.shoppingList as row (row.itemId)}
									{@const unit = formatUnit(row.baseUnit)}
									{@const roundedUp = row.purchaseQuantity > row.plannedQuantity + 0.001}
									{@const fullItem = itemsById.get(row.itemId)}
									<tr>
										<td class="py-2.5 px-3">
											<p class="font-medium text-foreground">{row.name}</p>
											<p class="text-[10px] font-mono text-muted-foreground">{row.code}</p>
										</td>
										<td class="py-2.5 px-3 text-right font-mono text-muted-foreground">
											{formatNum(row.rawShortage)} {unit}
										</td>
										<td class="py-2.5 px-3 text-right font-mono font-bold">
											{formatNum(row.purchaseQuantity)} {unit}
											{#if roundedUp}
												<Badge
													variant="outline"
													class="ml-1 text-[9px] py-0 px-1"
													title="Redondeado a unidades enteras solo para comprar."
												>↑ un.</Badge>
											{/if}
										</td>
										{#if capabilities.canViewCosts}
											<td class="py-2.5 px-3 text-right font-mono">
												{formatMoney(row.estimatedCost)}
											</td>
										{/if}
										<td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
											{#if row.canToggleMode}
												<Button
													type="button"
													variant="secondary"
													size="sm"
													class="h-7 px-2 text-[10px] cursor-pointer"
													onclick={() => toggleModeOverride(row.itemId, 'make')}
												>
													→ Producir
												</Button>
											{/if}
											{#if capabilities.canManageStock && fullItem && onOpenAddStock}
												<Button
													type="button"
													variant="outline"
													size="sm"
													class="h-7 gap-1 px-2 text-[10px] cursor-pointer"
													onclick={() => onOpenAddStock(fullItem, row.purchaseQuantity)}
												>
													<PackagePlus class="size-3" />
													Cargar compra
												</Button>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<p class="text-[11px] text-muted-foreground">
						Las cantidades en unidades (<strong>un</strong>) se redondean hacia arriba recién acá para facilitar la compra sin inflar consumos intermedios.
					</p>
				{/if}
			</CardContent>
		</Card>

	<!-- TAB 3: Encargos incluidos -->
	{:else}
		<Card>
			<CardContent class="pt-5">
				{#if preorderItems.length === 0}
					<div class="rounded-xl border border-dashed border-border p-10 text-center">
						<CalendarClock class="mx-auto size-9 text-muted-foreground/50" />
						<p class="mt-2.5 text-sm font-semibold text-foreground">
							Sin encargos confirmados en este rango
						</p>
						<p class="mt-1 text-xs text-muted-foreground">
							No hay pedidos con entrega programada hasta el {formatShortDate(targetDateStr)}.
						</p>
					</div>
				{:else}
					<!-- Mobile cards -->
					<div class="space-y-2 md:hidden">
						{#each preorderItems as line (line.orderItemId)}
							<div class="flex items-center justify-between gap-2 rounded-xl border border-border px-3.5 py-2.5">
								<div class="min-w-0">
									<p class="text-sm font-semibold text-foreground truncate">{line.productName}</p>
									<p class="text-[11px] font-mono text-muted-foreground">
										{line.orderNumber} · {formatShortDate(line.deliveryDate)}
									</p>
								</div>
								<Badge variant="outline" class="font-mono text-xs font-bold shrink-0">
									{formatNum(line.quantity)} u
								</Badge>
							</div>
						{/each}
					</div>

					<!-- Desktop table -->
					<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
						<table class="w-full text-left text-xs">
							<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
								<tr>
									<th class="py-2.5 px-3">Orden</th>
									<th class="py-2.5 px-3">Producto</th>
									<th class="py-2.5 px-3 text-right">Cantidad</th>
									<th class="py-2.5 px-3 text-right">Entrega</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-border/60">
								{#each preorderItems as line (line.orderItemId)}
									<tr>
										<td class="py-2.5 px-3 font-mono text-muted-foreground">{line.orderNumber}</td>
										<td class="py-2.5 px-3 font-medium">{line.productName}</td>
										<td class="py-2.5 px-3 text-right font-mono font-bold">{formatNum(line.quantity)}</td>
										<td class="py-2.5 px-3 text-right font-mono text-muted-foreground">
											{formatShortDate(line.deliveryDate)}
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
