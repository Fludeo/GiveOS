<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type {
		ForecastHorizon,
		PreorderForecastSummary,
		PreorderForecastLine
	} from '#lib/features/orders/domain/order.entity';
	import { toast } from '#lib/components/ui/toast';
	import type { ReplenishmentMode, ShelfLifePolicy } from '#lib/features/items/domain/item.entity';
	import { convertQuantity, formatShelfLifeLabel } from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '#lib/components/ui/card';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import Boxes from '@lucide/svelte/icons/boxes';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Package from '@lucide/svelte/icons/package';
	import Layers from '@lucide/svelte/icons/layers';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Clock from '@lucide/svelte/icons/clock';
	import Timer from '@lucide/svelte/icons/timer';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
import Factory from '@lucide/svelte/icons/factory';
	import Flame from '@lucide/svelte/icons/flame';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import Wheat from '@lucide/svelte/icons/wheat';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Store from '@lucide/svelte/icons/store';
	import Shield from '@lucide/svelte/icons/shield';
	import type { RecipeTreeNode } from '#lib/features/recipes/domain/recipe.entity';

	interface RawMaterialAtpInfo {
		activeStock: number;
		committedQty: number;
		availableToPromise: number;
	}

	interface Props {
		forecast: PreorderForecastSummary;
		preserveDisplayStock?: boolean;
		forecastHorizon?: ForecastHorizon;
		businessId?: string;
		rawMaterialAtpMap?: Record<string, RawMaterialAtpInfo>;
		recipeSummaries?: Record<
			string,
			{
				directComponentsCount: number;
				estimatedTotalCost: number;
				estimatedUnitCost: number;
				nodes: RecipeTreeNode[];
			}
		>;
	}

	let {
		forecast,
		preserveDisplayStock = false,
		forecastHorizon = 'all',
		businessId = '',
		rawMaterialAtpMap = {},
		recipeSummaries = {}
	}: Props = $props();

	function togglePreserveDisplayStock() {
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (preserveDisplayStock) {
				url.searchParams.delete('preserveDisplay');
			} else {
				url.searchParams.set('preserveDisplay', '1');
			}
			goto(url.toString(), { replaceState: true });
		}
	}

	function setHorizon(next: ForecastHorizon) {
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (next === 'all') {
				url.searchParams.delete('horizon');
			} else {
				url.searchParams.set('horizon', next);
			}
			goto(url.toString(), { replaceState: true });
		}
	}

	type CategoryTab = 'all' | 'subassemblies' | 'rawmaterials' | 'products';
	let selectedCategory = $state<CategoryTab>('all');
	let filterOnlyShortages = $state(false);
	let viewStyle = $state<'cards' | 'table'>('cards');

	const subAssemblyShortages = $derived(
		forecast.subAssemblyForecast.filter((i) => i.isShortage)
	);
	const rawMaterialShortages = $derived(
		forecast.rawMaterialForecast.filter((i) => i.isShortage)
	);
	const productShortages = $derived(
		forecast.productDemands.filter((p) => p.isShortage)
	);

	const totalShortagesCount = $derived(
		subAssemblyShortages.length + rawMaterialShortages.length + productShortages.length
	);

	function formatUnit(u: string): string {
		return u === 'unit' ? 'un' : u;
	}

	function formatNum(n: number | undefined | null): string {
		const val = typeof n === 'number' && !Number.isNaN(n) ? n : 0;
		return new Intl.NumberFormat('es-AR', {
			maximumFractionDigits: 2,
			minimumFractionDigits: 0
		}).format(val);
	}

	function formatHoursAndMinutes(minutes: number | undefined | null): string {
		const val = typeof minutes === 'number' && !Number.isNaN(minutes) ? Math.max(0, minutes) : 0;
		if (val <= 0) return '0 min';
		const hours = Math.floor(val / 60);
		const mins = Math.round(val % 60);
		if (hours === 0) return `${mins} min`;
		if (mins === 0) return `${hours} hs`;
		return `${hours} hs ${mins} min`;
	}

	interface SubIngredientBreakdown {
		id: string;
		code: string;
		name: string;
		baseUnit: string;
		consumedQuantity: number;
		currentStock: number;
	}

	// Normalizamos todos los ítems para poder filtrarlos y mostrarlos homogéneamente
	interface DisplayItem {
		id: string;
		code: string;
		name: string;
		replenishmentMode: ReplenishmentMode;
		category: 'subassembly' | 'rawmaterial' | 'product';
		categoryLabel: string;
		baseUnit: string;
		currentStock: number;
		minStock: number;
		requiredQuantity: number;
		projectedBalance: number;
		deficitQuantity: number;
		isShortage: boolean;
		isBelowMinStock?: boolean;
		shelfLifePolicy?: ShelfLifePolicy;
		shelfLifeValue?: number | null;
		isImmediate?: boolean;
		subIngredients?: SubIngredientBreakdown[];
		prepTimeMinutes?: number;
		passiveTimeMinutes?: number;
		isPrepTimeScalable?: boolean;
		yieldQuantity?: number;
		batchesNeededForDeficit?: number;
		laborMinutesForDeficit?: number;
		laborMinutesTotalDemand?: number;
		laborCostForDeficit?: number;
		laborCostTotalDemand?: number;
		committedQty?: number;
		availableToPromise?: number;
	}

	const allDisplayItems = $derived.by<DisplayItem[]>(() => {
		const items: DisplayItem[] = [];

		// 1. Ensambles / Elaboraciones intermedias
		for (const sub of forecast.subAssemblyForecast ?? []) {
			const req = sub.requiredQuantity ?? 0;
			const stock = sub.currentStock ?? 0;
			const projBalance =
				sub.projectedBalance !== undefined && !Number.isNaN(sub.projectedBalance)
					? sub.projectedBalance
					: Number((stock - req).toFixed(3));
			const defQty =
				sub.deficitQuantity !== undefined && !Number.isNaN(sub.deficitQuantity)
					? sub.deficitQuantity
					: projBalance < 0
						? Math.abs(projBalance)
						: 0;
			const shortage = Boolean(sub.isShortage);
			const isImmediate = sub.shelfLifePolicy === 'immediate';

			// Si es de uso inmediato, precalculamos el desglose de sus insumos
			let subIngredients: SubIngredientBreakdown[] | undefined;
			if (isImmediate && req > 0) {
				const summary = recipeSummaries[sub.itemId];
				const nodes = summary?.nodes ?? [];
				const yieldQty = sub.yieldQuantity && sub.yieldQuantity > 0 ? sub.yieldQuantity : 1;
				const batches = req / yieldQty;

				subIngredients = nodes.map((node) => {
					const comp = node.component;
					const consumedInCompBase = convertQuantity(
						node.quantity * batches,
						node.unit,
						comp.baseUnit
					);
					return {
						id: comp.id,
						code: comp.code,
						name: comp.name,
						baseUnit: comp.baseUnit,
						consumedQuantity: Number(consumedInCompBase.toFixed(2)),
						currentStock: comp.currentStock
					};
				});
			}

			items.push({
				id: sub.itemId,
				code: sub.code,
				name: sub.name,
				replenishmentMode: 'make',
				category: 'subassembly',
				categoryLabel: 'Elaboración / Ensamble',
				baseUnit: sub.baseUnit,
				currentStock: stock,
				minStock: sub.minStock ?? 0,
				requiredQuantity: req,
				projectedBalance: projBalance,
				deficitQuantity: defQty,
				isShortage: shortage,
				isBelowMinStock: sub.isBelowMinStock,
				shelfLifePolicy: sub.shelfLifePolicy,
				shelfLifeValue: sub.shelfLifeValue,
				isImmediate,
				subIngredients,
				prepTimeMinutes: sub.prepTimeMinutes ?? 0,
				passiveTimeMinutes: sub.passiveTimeMinutes ?? 0,
				isPrepTimeScalable: sub.isPrepTimeScalable,
				yieldQuantity: sub.yieldQuantity ?? 1,
				batchesNeededForDeficit:
					sub.batchesNeededForDeficit ??
					(defQty > 0 ? Math.ceil(defQty / (sub.yieldQuantity || 1)) : 0),
				laborMinutesForDeficit: sub.laborMinutesForDeficit ?? 0,
				laborMinutesTotalDemand: sub.laborMinutesTotalDemand ?? 0,
				laborCostForDeficit: sub.laborCostForDeficit ?? 0,
				laborCostTotalDemand: sub.laborCostTotalDemand ?? 0
			});
		}

		// 2. Materias Primas / Insumos
		type ForecastLineWithAtp = PreorderForecastLine & {
			committedQty?: number;
			availableToPromise?: number;
		};
		for (const raw of forecast.rawMaterialForecast ?? []) {
			const rawWithAtp = raw as ForecastLineWithAtp;
			const atpFallback = rawMaterialAtpMap[raw.itemId];
			const req = raw.requiredQuantity ?? 0;
			const stock = raw.currentStock ?? 0;
			const projBalance =
				raw.projectedBalance !== undefined && !Number.isNaN(raw.projectedBalance)
					? raw.projectedBalance
					: Number((stock - req).toFixed(3));
			const defQty =
				raw.deficitQuantity !== undefined && !Number.isNaN(raw.deficitQuantity)
					? raw.deficitQuantity
					: projBalance < 0
						? Math.abs(projBalance)
						: 0;
			const shortage = Boolean(raw.isShortage);
			const committedQty = rawWithAtp.committedQty ?? atpFallback?.committedQty;
			const availableToPromise =
				rawWithAtp.availableToPromise ?? atpFallback?.availableToPromise;

			items.push({
				id: raw.itemId,
				code: raw.code,
				name: raw.name,
				replenishmentMode: 'buy',
				category: 'rawmaterial',
				categoryLabel: 'Compra',
				baseUnit: raw.baseUnit,
				currentStock: stock,
				minStock: raw.minStock ?? 0,
				requiredQuantity: req,
				projectedBalance: projBalance,
				deficitQuantity: defQty,
				isShortage: shortage,
				isBelowMinStock: raw.isBelowMinStock,
				committedQty,
				availableToPromise,
				prepTimeMinutes: 0,
				laborMinutesForDeficit: 0,
				laborMinutesTotalDemand: 0
			});
		}

		// 3. Productos Finales elaborados para venta
		for (const prod of forecast.productDemands ?? []) {
			const req = prod.totalOrderedQty ?? 0;
			const stock = prod.currentProductStock ?? 0;
			const projBalance =
				prod.projectedBalance !== undefined && !Number.isNaN(prod.projectedBalance)
					? prod.projectedBalance
					: Number((stock - req).toFixed(3));
			const defQty =
				prod.deficitQuantity !== undefined && !Number.isNaN(prod.deficitQuantity)
					? prod.deficitQuantity
					: projBalance < 0
						? Math.abs(projBalance)
						: 0;
			const shortage = Boolean(prod.isShortage);
			const isImmediate = prod.shelfLifePolicy === 'immediate';

			items.push({
				id: prod.itemId,
				code: prod.code,
				name: prod.name,
				replenishmentMode: 'make',
				category: 'product',
				categoryLabel: 'Producción',
				baseUnit: prod.baseUnit,
				currentStock: stock,
				minStock: 0,
				requiredQuantity: req,
				projectedBalance: projBalance,
				deficitQuantity: defQty,
				isShortage: shortage,
				shelfLifePolicy: prod.shelfLifePolicy,
				shelfLifeValue: prod.shelfLifeValue,
				isImmediate,
				prepTimeMinutes: prod.prepTimeMinutes ?? 0,
				passiveTimeMinutes: prod.passiveTimeMinutes ?? 0,
				isPrepTimeScalable: prod.isPrepTimeScalable,
				yieldQuantity: prod.yieldQuantity ?? 1,
				batchesNeededForDeficit:
					prod.batchesNeededForDeficit ??
					(defQty > 0 ? Math.ceil(defQty / (prod.yieldQuantity || 1)) : 0),
				laborMinutesForDeficit: prod.laborMinutesForDeficit ?? 0,
				laborMinutesTotalDemand: prod.laborMinutesTotalDemand ?? 0,
				laborCostForDeficit: prod.laborCostForDeficit ?? 0,
				laborCostTotalDemand: prod.laborCostTotalDemand ?? 0
			});
		}

		return items;
	});

	const totalLaborDeficit = $derived.by(() => {
		if (
			typeof forecast.totalLaborMinutesForDeficit === 'number' &&
			!Number.isNaN(forecast.totalLaborMinutesForDeficit)
		) {
			return forecast.totalLaborMinutesForDeficit;
		}
		return allDisplayItems.reduce((acc, i) => acc + (i.laborMinutesForDeficit ?? 0), 0);
	});

	const filteredItems = $derived.by(() => {
		return allDisplayItems.filter((item) => {
			if (selectedCategory === 'subassemblies' && item.category !== 'subassembly') return false;
			if (selectedCategory === 'rawmaterials' && item.category !== 'rawmaterial') return false;
			if (selectedCategory === 'products' && item.category !== 'product') return false;
			if (filterOnlyShortages && !item.isShortage) return false;
			return true;
		});
	});

	const totalCoveredCount = $derived(allDisplayItems.filter((i) => !i.isShortage).length);
	const overallCoverageRate = $derived(
		allDisplayItems.length > 0 ? Math.round((totalCoveredCount / allDisplayItems.length) * 100) : 100
	);
</script>

<div class="space-y-6">
	<!-- 1. Tarjetas Superiores de Métricas y Tiempo de Elaboración (Grilla 2x2 en mobile) -->
	<div class="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
		<!-- KPI 1: Pedidos en Demanda -->
		<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Pedidos Confirmados
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/10 text-primary">
					<ShoppingBag class="size-4 sm:size-6" />
				</div>
				<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground">
					{forecast.pendingOrdersCount}
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
				{forecast.pendingPreorderLinesCount} ítems en agenda
			</p>
		</div>

		<!-- KPI 2: TIEMPO ESTIMADO DE PRODUCCIÓN (CON TAREAS EN PARALELO) -->
		<div
			class="rounded-2xl border {totalLaborDeficit > 0
				? 'border-amber-500/30 bg-amber-500/5'
				: 'border-emerald-500/30 bg-emerald-500/5'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2.5"
		>
			<div class="flex items-center justify-between gap-1">
				<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
					Tiempo Estimado
				</span>
				{#if (forecast.totalPassiveMinutesForDeficit ?? 0) > 0}
					<span class="hidden sm:inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.2 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
						En paralelo
					</span>
				{/if}
			</div>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {totalLaborDeficit > 0
						? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
						: 'bg-emerald-500/15 text-emerald-600 dark:text-success/90'}"
				>
					<CalendarClock class="size-4 sm:size-6" />
				</div>
				<div class="min-w-0">
					<div
						class="font-mono text-base sm:text-2xl font-bold tracking-tight truncate {totalLaborDeficit > 0
							? 'text-amber-600 dark:text-amber-400'
							: 'text-emerald-600 dark:text-success/90'}"
					>
						{formatHoursAndMinutes(forecast.criticalPathMinutesForDeficit ?? totalLaborDeficit)}
					</div>
					{#if (forecast.totalPassiveMinutesForDeficit ?? 0) > 0}
						<span class="hidden sm:block text-[10px] text-muted-foreground">
							(Horas-hombre totales: {formatHoursAndMinutes(totalLaborDeficit)})
						</span>
					{/if}
				</div>
			</div>
			<div class="flex items-center justify-between text-[10px] sm:text-[11px] text-muted-foreground pt-0.5 border-t border-border/40 font-mono truncate">
				<div class="flex items-center gap-2 sm:gap-3 truncate">
					<span class="inline-flex items-center gap-1" title="Mano de obra directa (amasar, batir, armar)">
						<ChefHat class="size-3 text-secondary shrink-0" />
						<span>{formatHoursAndMinutes(forecast.totalActiveMinutesForDeficit ?? totalLaborDeficit)}</span>
					</span>
					{#if (forecast.totalPassiveMinutesForDeficit ?? 0) > 0}
						<span class="hidden sm:inline-flex items-center gap-1" title="Tiempo pasivo / máquina / espera en paralelo">
							<Flame class="size-3 text-amber-500" />
							<span>{formatHoursAndMinutes(forecast.totalPassiveMinutesForDeficit)} pasivo</span>
						</span>
					{/if}
				</div>
				{#if (forecast.totalLaborCostForDeficit ?? 0) > 0}
					<span class="font-bold text-foreground" title="Costo estimado operativo para cubrir faltantes">
						${(forecast.totalLaborCostForDeficit ?? 0).toFixed(2)}
					</span>
				{/if}
			</div>
		</div>

		<!-- KPI 3: Cobertura de la Demanda -->
		<div
			class="rounded-2xl border {overallCoverageRate < 100
				? 'border-amber-500/30 bg-amber-500/5'
				: 'border-emerald-500/30 bg-emerald-500/5'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Cobertura Demanda
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {overallCoverageRate < 100
						? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
						: 'bg-emerald-500/15 text-emerald-600 dark:text-success/90'}"
				>
					<Boxes class="size-4 sm:size-6" />
				</div>
				<div
					class="font-mono text-lg sm:text-3xl font-bold tracking-tight {overallCoverageRate < 100
						? 'text-amber-600 dark:text-amber-400'
						: 'text-emerald-600 dark:text-success/90'}"
				>
					{overallCoverageRate}%
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
				{totalCoveredCount} de {allDisplayItems.length} cubiertos
			</p>
		</div>

		<!-- KPI 4: Faltantes Críticos (Déficit) -->
		<div
			class="rounded-2xl border {totalShortagesCount > 0
				? 'border-red-500/30 bg-red-500/5'
				: 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2"
		>
			<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
				Faltantes a Cubrir
			</span>
			<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
				<div
					class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {totalShortagesCount > 0
						? 'bg-red-500/15 text-red-600 dark:text-red-400'
						: 'bg-emerald-500/15 text-emerald-600 dark:text-success/90'}"
				>
					<AlertTriangle class="size-4 sm:size-6" />
				</div>
				<div
					class="font-mono text-lg sm:text-3xl font-bold tracking-tight {totalShortagesCount > 0
						? 'text-red-600 dark:text-red-400'
						: 'text-emerald-600 dark:text-success/90'}"
				>
					{totalShortagesCount}
				</div>
			</div>
			<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
				{subAssemblyShortages.length + productShortages.length} fabricar • {rawMaterialShortages.length} comprar
			</p>
		</div>
	</div>

	<!-- 2. Comparador Visual de Demanda con Barras de Cobertura -->
	<Card>
		<CardHeader class="p-6 sm:p-8 sm:pb-4 space-y-4">
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="space-y-1">
					<CardTitle class="flex items-center gap-2 text-lg">
						<Boxes class="size-5 text-primary" />
						Comparador de Demanda vs. Stock Actual
					</CardTitle>
					<CardDescription>
						Visualiza con barras si cubres la demanda de insumos y ensambles, en cuánto vas a quedar o cuánto te falta, y el tiempo de trabajo necesario.
					</CardDescription>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<!-- Selector de Horizonte Temporal -->
					<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5 shadow-2xs max-w-full overflow-x-auto scrollbar-none">
						{#each [
							{ id: 'today', label: 'Hoy' },
							{ id: '2d', label: 'Mañana' },
							{ id: 'week', label: '7 días' },
							{ id: 'all', label: 'Todo' }
						] as h}
							<button
								type="button"
								onclick={() => setHorizon(h.id as ForecastHorizon)}
								class="rounded-md px-2 sm:px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap {forecastHorizon ===
								h.id
									? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
								title="Filtrar horizonte temporal de los encargos"
							>
								{h.label}
							</button>
						{/each}
					</div>

					<!-- Toggle Conservar Stock -->
					<button
						type="button"
						onclick={togglePreserveDisplayStock}
						class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer shadow-2xs {preserveDisplayStock
							? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 ring-1 ring-amber-500/30'
							: 'border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted/50'}"
						title="Al activar, el cálculo de faltantes no consumirá el stock ya disponible, planificando la producción completa para los pedidos."
					>
						<span class="relative inline-flex size-3.5 items-center justify-center">
							<Shield class="size-3.5" />
							<Package class="absolute size-1.5" />
						</span>
						<span>Conservar Stock</span>
						<span
							class="ml-0.5 rounded px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wider {preserveDisplayStock
								? 'bg-amber-500 text-white'
								: 'bg-muted text-muted-foreground'}"
						>
							{preserveDisplayStock ? 'ON' : 'OFF'}
						</span>
					</button>

					<!-- Switch de Vista -->
					<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5 shadow-2xs">
						<button
							type="button"
							onclick={() => (viewStyle = 'cards')}
							class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {viewStyle ===
							'cards'
								? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
								: 'text-muted-foreground hover:text-foreground'}"
							title="Vista de Barras Visuales"
						>
							<LayoutGrid class="size-3.5" />
							<span class="hidden sm:inline">Barras Visuales</span>
						</button>
						<button
							type="button"
							onclick={() => (viewStyle = 'table')}
							class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {viewStyle ===
							'table'
								? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
								: 'text-muted-foreground hover:text-foreground'}"
							title="Vista de Tabla Comparativa"
						>
							<List class="size-3.5" />
							<span class="hidden sm:inline">Tabla</span>
						</button>
					</div>

					<!-- Filtro de solo faltantes -->
					<Button
						type="button"
						variant={filterOnlyShortages ? 'default' : 'outline'}
						size="sm"
						class={filterOnlyShortages
							? ''
							: totalShortagesCount > 0
								? 'border-red-500/40 text-red-700 dark:text-red-400 bg-red-500/10'
								: ''}
						onclick={() => (filterOnlyShortages = !filterOnlyShortages)}
					>
						<AlertTriangle class="size-3.5 mr-1" />
						<span>Solo Faltantes ({totalShortagesCount})</span>
					</Button>
				</div>
			</div>

			<div class="flex items-center gap-1.5 overflow-x-auto pb-1 pt-2 border-t border-border/60 sm:flex-wrap sm:pb-0">
				<button
					type="button"
					onclick={() => (selectedCategory = 'all')}
					class="shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {selectedCategory ===
					'all'
						? 'bg-primary text-primary-foreground shadow-2xs'
						: 'bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted'}"
				>
					Todos ({allDisplayItems.length})
				</button>

				<button
					type="button"
					onclick={() => (selectedCategory = 'subassemblies')}
					class="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {selectedCategory ===
					'subassemblies'
						? 'bg-secondary text-secondary-foreground shadow-2xs'
						: 'bg-secondary/10 text-secondary border border-secondary/30 hover:bg-secondary/20'}"
				>
					<GraphHub class="size-3.5" />
					<span>Ensambles & Elaboraciones ({forecast.subAssemblyForecast.length})</span>
					{#if subAssemblyShortages.length > 0}
						<span class="rounded-full bg-secondary/20 px-1.5 py-0.2 text-[10px] text-secondary font-bold">
							{subAssemblyShortages.length}
						</span>
					{/if}
				</button>

				<button
					type="button"
					onclick={() => (selectedCategory = 'rawmaterials')}
					class="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {selectedCategory ===
					'rawmaterials'
						? 'bg-tertiary text-yellow-950 shadow-2xs font-bold'
						: 'bg-tertiary/20 text-yellow-900 dark:text-yellow-300 border border-tertiary/40 hover:bg-tertiary/30'}"
				>
					<Wheat class="size-3.5" />
					<span>Insumos & Materias Primas ({forecast.rawMaterialForecast.length})</span>
					{#if rawMaterialShortages.length > 0}
						<span class="rounded-full bg-red-500/20 px-1.5 py-0.2 text-[10px] text-red-700 dark:text-red-400 font-bold">
							{rawMaterialShortages.length}
						</span>
					{/if}
				</button>

				<button
					type="button"
					onclick={() => (selectedCategory = 'products')}
					class="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer {selectedCategory ===
					'products'
						? 'bg-primary text-primary-foreground shadow-2xs'
						: 'bg-muted/60 text-muted-foreground border border-border hover:text-foreground hover:bg-muted'}"
				>
					<ShoppingBag class="size-3.5" />
					<span>Productos Finales ({forecast.productDemands.length})</span>
					{#if productShortages.length > 0}
						<span class="rounded-full bg-secondary/20 px-1.5 py-0.2 text-[10px] text-secondary font-bold">
							{productShortages.length}
						</span>
					{/if}
				</button>
			</div>
		</CardHeader>

		<CardContent class="p-4 pt-2 sm:p-6 sm:pt-4">
			{#if filteredItems.length === 0}
				<div class="rounded-2xl border border-dashed border-border py-12 px-4 text-center space-y-2">
					<div class="flex size-12 mx-auto items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
						<CheckCircle2 class="size-6" />
					</div>
					<h3 class="text-base font-bold text-foreground">
						{#if filterOnlyShortages}
							¡No hay ítems con faltantes en este filtro!
						{:else}
							No se encontraron ítems en esta categoría
						{/if}
					</h3>
					<p class="text-xs text-muted-foreground max-w-sm mx-auto">
						{#if filterOnlyShortages}
							Todo el stock necesario está cubierto para cumplir con los pedidos confirmados.
						{:else}
							No hay pedidos confirmados que consuman ítems bajo los filtros seleccionados.
						{/if}
					</p>
				</div>
			{:else if viewStyle === 'cards'}
				<!-- VISTA DE TARJETAS CON BARRAS VERTICALES (IDEAL PARA MOBILE & RESPONSIVE) -->
				<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
					{#each filteredItems as item (item.id)}
						{@const isFabricable = item.category === 'subassembly' || item.category === 'product'}
						{@const maxVal = Math.max(item.currentStock || 0, item.requiredQuantity || 0, 0.0001)}
						{@const stockHeightPct = Math.min(100, Math.round(((item.currentStock || 0) / maxVal) * 100))}
						{@const demandHeightPct = Math.min(100, Math.round(((item.requiredQuantity || 0) / maxVal) * 100))}

						<div
							class="rounded-xl border p-4 transition-all flex flex-col justify-between gap-3.5 overflow-hidden {item.isShortage
								? 'border-red-500/30 bg-red-500/5 hover:border-red-500/40'
								: 'border-border bg-card hover:border-primary/40 hover:shadow-2xs'}"
						>
							<!-- Cabecera de la Tarjeta -->
							<div class="space-y-1.5">
								<div class="flex items-center justify-between gap-2 flex-wrap">
									<div class="flex items-center gap-1.5">
										<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
											{item.code}
										</span>
										<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
										{#if item.category === 'product'}
											<span class="rounded border border-secondary/30 bg-secondary/10 px-1.5 py-0.2 text-[10px] font-semibold text-secondary">
												Venta
											</span>
										{/if}
										{#if item.isImmediate}
											<span class="rounded border border-secondary/40 bg-secondary/15 px-1.5 py-0.2 text-[10px] font-bold text-secondary">
												{formatShelfLifeLabel(item.shelfLifePolicy ?? 'immediate', item.shelfLifeValue)}
											</span>
										{:else if item.shelfLifePolicy && item.shelfLifePolicy !== 'none'}
											<span class="inline-flex items-center gap-0.5 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.2 text-[10px] font-bold text-amber-700 dark:text-amber-400">
												<Timer class="size-2.5" />
												{formatShelfLifeLabel(item.shelfLifePolicy, item.shelfLifeValue)}
											</span>
										{/if}
									</div>

									<!-- Píldora de Estado / Faltante -->
									{#if item.isImmediate}
										<span class="inline-flex items-center gap-1 rounded-md bg-secondary/15 border border-secondary/30 px-2 py-0.5 font-mono text-[11px] font-bold text-secondary dark:text-secondary-foreground">
											<Sparkles class="size-3" />
											Al momento {formatNum(item.requiredQuantity)} {formatUnit(item.baseUnit)}
										</span>
									{:else if preserveDisplayStock && isFabricable}
										<span class="inline-flex items-center gap-1 rounded-md bg-red-500/15 border border-red-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
											<Store class="size-3" />
											Fabricar {formatNum(item.deficitQuantity)} {formatUnit(item.baseUnit)}
										</span>
									{:else if item.isShortage}
										<span class="inline-flex items-center gap-1 rounded-md bg-red-500/15 border border-red-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
											<AlertTriangle class="size-3" />
											Faltan {formatNum(item.deficitQuantity)} {formatUnit(item.baseUnit)}
										</span>
									{:else if item.isBelowMinStock}
										<span class="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400" title="Quedará por debajo del stock mínimo ({formatNum(item.minStock)} {formatUnit(item.baseUnit)})">
											<AlertTriangle class="size-3" />
											Bajo mín. (+{formatNum(item.projectedBalance)} {formatUnit(item.baseUnit)})
										</span>
									{:else}
										<span class="inline-flex items-center gap-1 rounded-md bg-muted/60 border border-border px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
											+{formatNum(item.projectedBalance)} {formatUnit(item.baseUnit)}
										</span>
									{/if}
								</div>

								<h4 class="text-sm font-bold text-foreground truncate" title={item.name}>
									{item.name}
								</h4>
							</div>

							<!-- BARRAS VERTICALES COMPARATIVAS (BAR CHART) -->
							{#if item.isImmediate && item.subIngredients && item.subIngredients.length > 0}
								<!-- Desglose de Insumos para ítems de uso inmediato -->
								<div class="rounded-lg border border-secondary/30 bg-secondary/5 p-3 space-y-2">
									<div class="flex items-center justify-between text-[11px] font-bold text-secondary uppercase tracking-wider">
										<span class="flex items-center gap-1">
											<Sparkles class="size-3.5" />
											Insumos requeridos para preparar:
										</span>
										<span class="font-mono text-[10px] lowercase text-muted-foreground">({item.subIngredients.length} componentes)</span>
									</div>
									<div class="space-y-1.5 pt-1">
										{#each item.subIngredients as sub (sub.id)}
											{@const subDeficit = sub.consumedQuantity > sub.currentStock}
											<div class="flex items-center justify-between gap-2 text-xs font-mono py-1 px-1.5 rounded bg-background/60 border border-border/40">
												<div class="flex items-center gap-1.5 min-w-0">
													<span class="size-1.5 rounded-full {subDeficit ? 'bg-red-500 animate-pulse' : 'bg-emerald-500'}"></span>
													<span class="text-muted-foreground font-semibold text-[10px]">{sub.code}</span>
													<span class="text-foreground truncate max-w-[110px] sm:max-w-[140px]" title={sub.name}>{sub.name}</span>
												</div>
												<div class="flex items-center gap-1.5 shrink-0 text-[11px]">
													<span class="font-bold text-red-600 dark:text-red-400">-{formatNum(sub.consumedQuantity)} {formatUnit(sub.baseUnit)}</span>
													<span class="text-muted-foreground/30">|</span>
													<span class="text-blue-600 dark:text-blue-400 font-medium">Stk {formatNum(sub.currentStock)} {formatUnit(sub.baseUnit)}</span>
												</div>
											</div>
										{/each}
									</div>
								</div>
							{:else}
								<div class="rounded-lg border border-border/60 bg-muted/20 p-3">
									<div class="flex items-end justify-center gap-6 sm:gap-8 h-28 pt-2">
										<!-- Columna 1: Stock (Siempre Azul) -->
										<div class="flex flex-col items-center gap-1.5 h-full justify-end w-16 sm:w-20">
											<span class="font-mono text-[11px] font-bold text-blue-600 dark:text-blue-400">
												{formatNum(item.currentStock)} {formatUnit(item.baseUnit)}
											</span>
											<div class="relative w-full rounded bg-muted/60 overflow-hidden flex flex-col justify-end h-20 border border-border/40">
												<div
													class="w-full rounded-sm bg-blue-500 text-white transition-all duration-300"
													style="height: {Math.max(8, stockHeightPct)}%"
												></div>
											</div>
											<span class="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 tracking-wider">
												Stock
											</span>
										</div>

										<!-- Columna 2: Demanda (Siempre Rojo) -->
										<div class="flex flex-col items-center gap-1.5 h-full justify-end w-16 sm:w-20">
											<span class="font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
												{formatNum(item.requiredQuantity)} {formatUnit(item.baseUnit)}
											</span>
											<div class="relative w-full rounded bg-muted/60 overflow-hidden flex flex-col justify-end h-20 border border-border/40">
												<div
													class="w-full rounded-sm bg-red-500 transition-all duration-300"
													style="height: {Math.max(8, demandHeightPct)}%"
												></div>
											</div>
											<span class="text-[10px] uppercase font-bold text-red-600 dark:text-red-400 tracking-wider">
												Demanda
											</span>
										</div>
									</div>
								</div>
							{/if}

							{#if item.category === 'rawmaterial' && (item.committedQty !== undefined || item.availableToPromise !== undefined)}
								{@const committed = item.committedQty ?? item.requiredQuantity}
								{@const freeAtp = item.availableToPromise ?? Math.max(0, Number((item.currentStock - committed).toFixed(3)))}
								{@const isAtpTight = freeAtp <= 0 || (item.minStock > 0 && freeAtp <= item.minStock)}
								<div
									class="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] {isAtpTight
										? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold'
										: 'border-border/60 bg-muted/30 text-muted-foreground'}"
									title="Stock comprometido por pedidos confirmados y saldo libre disponible (ATP)"
								>
									<span>
										Comprometido: <strong class="text-foreground">{formatNum(committed)} {formatUnit(item.baseUnit)}</strong>
									</span>
									<span>
										Libre: <strong class="{isAtpTight ? 'text-amber-800 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-400'}">{formatNum(freeAtp)} {formatUnit(item.baseUnit)}</strong>
									</span>
								</div>
							{/if}

							<!-- Pie: Tiempo de trabajo o estado -->
							<div class="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5 font-mono">
								{#if isFabricable && (item.isShortage || item.isImmediate || preserveDisplayStock) && (item.laborMinutesForDeficit ?? 0) > 0}
									<div class="inline-flex items-center gap-2">
										{#if (item.passiveTimeMinutes ?? 0) > 0}
											<span class="inline-flex items-center gap-0.5 text-secondary font-semibold" title="Mano de obra activa">
												<ChefHat class="size-3" />
												{formatHoursAndMinutes(item.prepTimeMinutes ?? 0)}
											</span>
											<span class="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold" title="Tiempo pasivo en paralelo">
												<Flame class="size-3" />
												{formatHoursAndMinutes(item.passiveTimeMinutes ?? 0)}
											</span>
										{:else}
											<span class="inline-flex items-center gap-1 font-semibold text-secondary">
												<Clock class="size-3" />
												{formatHoursAndMinutes(item.laborMinutesForDeficit ?? 0)}
											</span>
										{/if}
										{#if (item.batchesNeededForDeficit ?? 0) > 0}
											<span class="text-muted-foreground font-normal">
												({item.batchesNeededForDeficit} {item.batchesNeededForDeficit === 1 ? 'tda' : 'tdas'})
											</span>
										{/if}
									</div>
								{:else if isFabricable}
									<span class="text-muted-foreground">Producción:</span>
									<span class="text-emerald-600 dark:text-success/90 font-medium">0 min (listo)</span>
								{:else}
									<span class="text-muted-foreground">Artículo:</span>
									<span class="{item.isShortage ? 'text-red-600 dark:text-red-400 font-bold' : item.isBelowMinStock ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-success/90 font-medium'}">
										{item.isShortage ? 'Requiere compra' : item.isBelowMinStock ? 'Reponer stock mín.' : 'Stock suficiente'}
									</span>
								{/if}

								{#if isFabricable && !item.isImmediate && businessId}
									<form
										method="POST"
										action="?/produceForecastItem"
										class="inline-flex items-center gap-1 ml-auto"
										use:enhance={({ action }) => {
											if (typeof window !== 'undefined') {
												const currentUrl = new URL(window.location.href);
												for (const [k, v] of currentUrl.searchParams.entries()) {
													if (!action.searchParams.has(k)) {
														action.searchParams.set(k, v);
													}
												}
											}
											return async ({ result, update }) => {
												await update({ reset: false });
												if (result.type === 'success') {
													const msg = (result.data as { message?: string })?.message ?? 'Lote producido.';
													toast.success('¡Lote producido!', msg);
												} else if (result.type === 'failure') {
													const err = (result.data as { error?: string })?.error ?? 'Error al producir.';
													toast.error('Error', err);
												}
											};
										}}
									>
										<input type="hidden" name="businessId" value={businessId} />
										<input type="hidden" name="itemId" value={item.id} />
										<input
											type="number"
											name="quantity"
											min="0"
											step="any"
											value={Number((item.deficitQuantity > 0 ? item.deficitQuantity : item.requiredQuantity || 1).toFixed(2))}
											class="w-14 rounded-lg border border-border bg-background px-1 py-1 text-center font-mono text-[11px] font-bold text-foreground focus:border-primary focus:outline-none"
											title="Cantidad a producir (por defecto lo que falta o la demanda; puedes cambiarlo para producir más)"
										/>
										<button
											type="submit"
											class="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 font-sans text-[11px] font-semibold text-primary-foreground shadow-2xs hover:bg-primary/90 cursor-pointer"
											title="Producir la cantidad indicada descontando sus insumos"
										>
											<Factory class="size-3" />
											<span class="hidden sm:inline">Producir</span>
											<span class="sm:hidden">+</span>
										</button>
									</form>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<!-- VISTA DE TABLA CON DOS BARRAS HORIZONTALES COMPACTAS -->
				<div class="overflow-x-auto rounded-xl border border-border">
					<table class="w-full text-left text-xs border-collapse">
						<thead class="border-b border-border bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
							<tr>
								<th class="py-3 px-3">Código & Ítem</th>
								<th class="py-3 px-3">Tipo</th>
								<th class="py-3 px-3 text-right">Stock</th>
								<th class="py-3 px-3 text-right">Demanda</th>
								<th class="py-3 px-3 min-w-[170px]">Comparativa</th>
								<th class="py-3 px-3 text-right">Balance</th>
								<th class="py-3 px-3 text-right">Trabajo / Acción</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border/60">
							{#each filteredItems as item (item.id)}
								{@const isFabricable = item.category === 'subassembly' || item.category === 'product'}
								{@const maxVal = Math.max(item.currentStock || 0, item.requiredQuantity || 0, 0.0001)}
								{@const stockWidthPct = Math.min(100, Math.round(((item.currentStock || 0) / maxVal) * 100))}
								{@const demandWidthPct = Math.min(100, Math.round(((item.requiredQuantity || 0) / maxVal) * 100))}

								<tr class="transition-colors hover:bg-muted/20 {item.isShortage ? 'bg-red-500/5' : ''}">
									<!-- Código & Ítem -->
									<td class="py-3 px-3 align-middle font-medium">
										<div class="flex items-center gap-2">
											<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
												{item.code}
											</span>
											<span class="font-bold text-foreground text-xs">{item.name}</span>
										</div>
									</td>

									<!-- Tipo -->
									<td class="py-3 px-3 align-middle whitespace-nowrap">
										<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
									</td>

									<!-- Stock Actual -->
									<td class="py-3 px-3 align-middle text-right font-mono font-medium whitespace-nowrap">
										{#if item.isImmediate}
											<span class="text-secondary/90 italic text-[11px]">Al momento</span>
										{:else}
											<span class="text-blue-600 dark:text-blue-400 font-bold">{formatNum(item.currentStock)} {formatUnit(item.baseUnit)}</span>
										{/if}
									</td>

									<!-- Demanda -->
									<td class="py-3 px-3 align-middle text-right font-mono font-bold text-red-600 dark:text-red-400 whitespace-nowrap">
										{formatNum(item.requiredQuantity)} {formatUnit(item.baseUnit)}
									</td>

									<!-- Dos Barras Horizontales Comparativas (Stock vs Demanda) o Desglose de Insumos -->
									<td class="py-3 px-3 align-middle min-w-[200px]">
										{#if item.isImmediate && item.subIngredients && item.subIngredients.length > 0}
											<div class="space-y-1 font-mono text-[10px]">
												<div class="flex items-center gap-1 text-[9px] font-bold text-secondary uppercase">
													<Sparkles class="size-2.5" />
													<span>Insumos a preparar:</span>
												</div>
												<div class="space-y-1">
													{#each item.subIngredients as sub (sub.id)}
														{@const subDef = sub.consumedQuantity > sub.currentStock}
														<div class="flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded bg-muted/40 border border-border/40 text-[10px]">
															<div class="flex items-center gap-1 truncate max-w-[110px]">
																<span class="size-1 rounded-full {subDef ? 'bg-red-500' : 'bg-emerald-500'}"></span>
																<span class="text-muted-foreground font-semibold">{sub.code}</span>
																<span class="truncate">{sub.name}</span>
															</div>
															<div class="flex items-center gap-1 shrink-0">
																<span class="text-red-600 dark:text-red-400 font-bold">-{formatNum(sub.consumedQuantity)}</span>
																<span class="text-muted-foreground/30">|</span>
																<span class="text-blue-600 dark:text-blue-400 font-medium">Stk {formatNum(sub.currentStock)} {formatUnit(sub.baseUnit)}</span>
															</div>
														</div>
													{/each}
												</div>
											</div>
										{:else}
											<div class="space-y-1 font-mono text-[10px]">
												<!-- Barra Stock (Azul) -->
												<div class="flex items-center gap-1.5">
													<span class="w-8 shrink-0 text-blue-600 dark:text-blue-400 font-bold text-right">Stk</span>
													<div class="h-2 flex-1 rounded bg-muted/60 overflow-hidden">
														<div
															class="h-full rounded-xs bg-blue-500"
															style="width: {Math.max(6, stockWidthPct)}%"
														></div>
													</div>
												</div>
												<!-- Barra Demanda (Rojo) -->
												<div class="flex items-center gap-1.5">
													<span class="w-8 shrink-0 text-red-600 dark:text-red-400 font-bold text-right">Dem</span>
													<div class="h-2 flex-1 rounded bg-muted/60 overflow-hidden">
														<div
															class="h-full rounded-xs bg-red-500"
															style="width: {Math.max(6, demandWidthPct)}%"
														></div>
													</div>
												</div>
											</div>
										{/if}
									</td>

									<!-- Balance -->
									<td class="py-3 px-3 align-middle text-right font-mono font-bold whitespace-nowrap">
										{#if item.isImmediate}
											<span class="text-secondary dark:text-secondary-foreground font-semibold text-xs">
												Al momento ({formatNum(item.requiredQuantity)} {formatUnit(item.baseUnit)})
											</span>
										{:else if preserveDisplayStock && isFabricable}
											<span class="text-red-600 dark:text-red-400">
												Fabricar {formatNum(item.deficitQuantity)} {formatUnit(item.baseUnit)}
											</span>
										{:else if item.isShortage}
											<span class="text-red-600 dark:text-red-400">
												-{formatNum(item.deficitQuantity)} {formatUnit(item.baseUnit)}
											</span>
										{:else}
											<span class="text-muted-foreground font-normal">
												+{formatNum(item.projectedBalance)} {formatUnit(item.baseUnit)}
											</span>
										{/if}
										{#if item.category === 'rawmaterial' && (item.committedQty !== undefined || item.availableToPromise !== undefined)}
											{@const committed = item.committedQty ?? item.requiredQuantity}
											{@const freeAtp = item.availableToPromise ?? Math.max(0, Number((item.currentStock - committed).toFixed(3)))}
											{@const isAtpTight = freeAtp <= 0 || (item.minStock > 0 && freeAtp <= item.minStock)}
											<div
												class="mt-0.5 text-[10px] font-medium {isAtpTight
													? 'text-amber-700 dark:text-amber-400'
													: 'text-muted-foreground'}"
												title="Comprometido: {formatNum(committed)} {formatUnit(item.baseUnit)} · Libre (ATP): {formatNum(freeAtp)} {formatUnit(item.baseUnit)}"
											>
												Comp: {formatNum(committed)} · Libre: {formatNum(freeAtp)} {formatUnit(item.baseUnit)}
											</div>
										{/if}
									</td>

									<!-- Tiempo de Trabajo / Acción -->
									<td class="py-3 px-3 align-middle text-right whitespace-nowrap font-mono">
										{#if isFabricable}
											<div class="inline-flex items-center justify-end gap-2">
												{#if item.isShortage || item.isImmediate || preserveDisplayStock}
													{#if (item.laborMinutesForDeficit ?? 0) > 0}
														<span class="inline-flex items-center gap-1 rounded bg-secondary/15 px-2 py-0.5 text-[11px] font-bold text-secondary dark:text-secondary-foreground">
															<Clock class="size-3" />
															{formatHoursAndMinutes(item.laborMinutesForDeficit ?? 0)}
														</span>
													{:else}
														<span class="text-[10px] text-muted-foreground italic">0 min</span>
													{/if}
												{:else}
													<span class="text-[11px] text-emerald-600 dark:text-success/90 font-medium">0 min</span>
												{/if}

												{#if !item.isImmediate && businessId}
													<form
														method="POST"
														action="?/produceForecastItem"
														class="inline-flex items-center gap-1"
														use:enhance={({ action }) => {
															if (typeof window !== 'undefined') {
																const currentUrl = new URL(window.location.href);
																for (const [k, v] of currentUrl.searchParams.entries()) {
																	if (!action.searchParams.has(k)) {
																		action.searchParams.set(k, v);
																	}
																}
															}
															return async ({ result, update }) => {
																await update({ reset: false });
																if (result.type === 'success') {
																	const msg = (result.data as { message?: string })?.message ?? 'Lote producido.';
																	toast.success('¡Lote producido!', msg);
																} else if (result.type === 'failure') {
																	const err = (result.data as { error?: string })?.error ?? 'Error al producir.';
																	toast.error('Error', err);
																}
															};
														}}
													>
														<input type="hidden" name="businessId" value={businessId} />
														<input type="hidden" name="itemId" value={item.id} />
														<input
															type="number"
															name="quantity"
															min="0"
															step="any"
															value={Number((item.deficitQuantity > 0 ? item.deficitQuantity : item.requiredQuantity || 1).toFixed(2))}
															class="w-14 rounded-lg border border-border bg-background px-1.5 py-0.5 text-center font-mono text-[11px] font-bold text-foreground focus:border-primary focus:outline-none"
															title="Cantidad a producir (por defecto lo que falta o la demanda)"
														/>
														<button
															type="submit"
															class="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-0.5 font-sans text-[11px] font-semibold text-primary-foreground shadow-2xs hover:bg-primary/90 cursor-pointer"
														>
															<Factory class="size-3" />
															<span>+ Producir</span>
														</button>
													</form>
												{/if}
											</div>
										{:else}
											{#if item.isShortage}
												<span class="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:text-red-400">
													Falta stock
												</span>
											{:else}
												<span class="text-[11px] text-emerald-600 dark:text-success/90 font-medium">Cubierto</span>
											{/if}
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</CardContent>
	</Card>
</div>
