<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		getDirectUnitCost,
		getBatchedInventoryValue,
		getNextExpiringBatch,
		isBatchExpiringSoon,
		formatExpirationCountdown,
		getShelfLifePolicy,
		getShelfLifeValue,
		isImmediateShelfLife,
		isPhantomItem,
		formatShelfLifeLabel,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Card, CardHeader, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import Package from '@lucide/svelte/icons/package';
	import Layers from '@lucide/svelte/icons/layers';
	import Boxes from '@lucide/svelte/icons/boxes';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Search from '@lucide/svelte/icons/search';
	import Wheat from '@lucide/svelte/icons/wheat';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import Repeat from '@lucide/svelte/icons/repeat';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import Plus from '@lucide/svelte/icons/plus';
	import Clock from '@lucide/svelte/icons/clock';
	import Timer from '@lucide/svelte/icons/timer';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import PackageX from '@lucide/svelte/icons/package-x';
	import Flame from '@lucide/svelte/icons/flame';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Pencil from '@lucide/svelte/icons/pencil';
	import History from '@lucide/svelte/icons/history';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import FilterX from '@lucide/svelte/icons/filter-x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { formatCurrency, formatDate, formatQuantity, getDaysAgo } from '../utils';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';

	interface RawMaterialAtpInfo {
		activeStock: number;
		committedQty: number;
		availableToPromise: number;
	}

	interface Props {
		items: Item[];
		recipeSummaries: Record<string, { directComponentsCount: number; estimatedUnitCost: number }>;
		restockItemId?: string | null;
		monthlyLossSummary?: { totalLossCost: number; count: number; periodKey: string };
		rawMaterialAtpMap?: Record<string, RawMaterialAtpInfo>;
		canCreateProductionOrder?: boolean;
		onOpenNewItem: () => void;
		onOpenAddStock: (item: Item) => void;
		onOpenDiscard?: (item: Item) => void;
		onOpenAdjust: (item: Item) => void;
		onSelectCatalogItem: (itemId: string) => void;
		onViewRecipe: (itemId: string) => void;
		onOpenLosses?: () => void;
	}

	let {
		items,
		recipeSummaries,
		restockItemId,
		monthlyLossSummary = { totalLossCost: 0, count: 0, periodKey: '' },
		rawMaterialAtpMap = {},
		canCreateProductionOrder = false,
		onOpenNewItem,
		onOpenAddStock,
		onOpenDiscard,
		onOpenAdjust,
		onSelectCatalogItem,
		onViewRecipe,
		onOpenLosses
	}: Props = $props();

	function parseInitialType(): 'all' | 'buy' | 'make' | 'both' {
		const raw = readUrlParam('type');
		return raw === 'buy' || raw === 'make' || raw === 'both' ? raw : 'all';
	}

	let searchQuery = $state(readUrlParam('q') ?? '');
	let filterType = $state<'all' | 'buy' | 'make' | 'both'>(parseInitialType());
	let onlyLowStock = $state(readUrlParam('low') === '1');
	let onlyExpiringSoon = $state(readUrlParam('expiring') === '1');
	let stockViewMode = $state<'cards' | 'table'>('cards');
	let showMobileSummary = $state(false);
	let currentPage = $state(Math.max(1, Number(readUrlParam('page') ?? '1') || 1));
	let pageSize = $state(12);
	let initializedStockFilters = $state(false);

	function toggleStockView(mode: 'cards' | 'table') {
		stockViewMode = mode;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem('giveos-stock-view-mode', mode);
			} catch {}
		}
	}

	function buildStockActions(item: Item, isImmediate: boolean): ActionMenuItem[] {
		const actions: ActionMenuItem[] = [];
		const phantom = isPhantomItem(item);
		if (phantom) {
			actions.push({
				label: 'Sub-receta al vuelo',
				icon: Sparkles,
				disabled: true,
				title: 'No almacena stock físico'
			});
		} else if (!isImmediate) {
			actions.push({
				label: item.replenishmentMode === 'make' ? 'Elaboración rápida' : 'Cargar compra',
				icon: PackagePlus,
				variant: 'primary',
				onclick: () => onOpenAddStock(item)
			});
		} else {
			actions.push({
				label: 'Se produce al momento',
				icon: Sparkles,
				disabled: true,
				title: 'No requiere carga manual de stock'
			});
		}

		if (
			(item.replenishmentMode === 'make' || item.replenishmentMode === 'both') &&
			!phantom &&
			canCreateProductionOrder
		) {
			actions.push({
				label: 'Nueva orden de producción',
				icon: Boxes,
				onclick: () => goto(`/production?newItem=${encodeURIComponent(item.id)}`)
			});
		}

		if (item.replenishmentMode === 'make' || item.replenishmentMode === 'both') {
			actions.push({
				label: 'Ver receta',
				icon: BookOpen,
				onclick: () => onViewRecipe(item.id)
			});
		}

		if (!isImmediate && !phantom && onOpenDiscard) {
			actions.push({
				label: 'Descartar stock',
				icon: PackageX,
				variant: 'warning',
				disabled: item.currentStock <= 0,
				title:
					item.currentStock > 0
						? 'Descartar stock como merma'
						: 'Sin stock disponible para descartar',
				onclick: () => onOpenDiscard?.(item)
			});
		}

		actions.push({
			label: 'Ajustar ítem',
			icon: Pencil,
			separatorBefore: true,
			onclick: () => onOpenAdjust(item)
		});

		return actions;
	}

	$effect(() => {
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem('giveos-stock-view-mode');
				if (saved === 'cards' || saved === 'table') {
					stockViewMode = saved;
				}
			} catch {}
		}
	});

	function isLowStockItem(item: Item): boolean {
		if (isImmediateShelfLife(item) || isPhantomItem(item)) return false;
		return item.minStock > 0 && item.currentStock <= item.minStock;
	}

	function isExpiringSoonItem(item: Item): boolean {
		if (isImmediateShelfLife(item) || isPhantomItem(item)) return false;
		const next = getNextExpiringBatch(item);
		if (!next) return false;
		return isBatchExpiringSoon(next.batch.expiresAt) || next.hoursRemaining <= 0;
	}

	const lowStockCount = $derived(items.filter((i) => isLowStockItem(i)).length);
	const expiringSoonCount = $derived(items.filter((i) => isExpiringSoonItem(i)).length);

	const totalInventoryValue = $derived(
		items.reduce((sum, item) => {
			if (isImmediateShelfLife(item)) return sum;
			const fallbackUnitCost =
				recipeSummaries[item.id]?.estimatedUnitCost ?? getDirectUnitCost(item);
			return sum + getBatchedInventoryValue(item, fallbackUnitCost);
		}, 0)
	);

	const filteredItems = $derived(
		items.filter((item) => {
			if (filterType !== 'all' && item.replenishmentMode !== filterType) return false;
			if (onlyLowStock && !isLowStockItem(item)) {
				return false;
			}
			if (onlyExpiringSoon && !isExpiringSoonItem(item)) {
				return false;
			}
			if (searchQuery.trim()) {
				const q = searchQuery.toLowerCase().trim();
				return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
			}
			return true;
		})
	);

	$effect(() => {
		void searchQuery;
		void filterType;
		void onlyLowStock;
		void onlyExpiringSoon;
		if (initializedStockFilters) {
			currentPage = 1;
		} else {
			initializedStockFilters = true;
		}
	});

	$effect(() => {
		syncUrlParams(
			{
				q: searchQuery.trim() || null,
				type: filterType,
				low: onlyLowStock ? '1' : null,
				expiring: onlyExpiringSoon ? '1' : null,
				page: currentPage > 1 ? currentPage : null
			},
			{ type: 'all', page: '1' }
		);
	});

	$effect(() => {
		if (restockItemId) {
			const idx = filteredItems.findIndex((i) => i.id === restockItemId);
			if (idx !== -1) {
				currentPage = Math.floor(idx / pageSize) + 1;
				const target = filteredItems[idx];
				if (target.replenishmentMode !== 'make') {
					onOpenAddStock(target);
				} else {
					onOpenAdjust(target);
				}
			}
		}
	});

	const paginatedItems = $derived(
		filteredItems.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);
</script>

<!-- Barra resumen compacta en mobile (< md): KPIs colapsables con filtro rápido de stock bajo -->
<div class="md:hidden">
	<div class="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 shadow-xs">
		<div class="flex items-center gap-2 min-w-0 flex-wrap text-xs">
			<span class="font-mono font-bold text-foreground">{items.length} ítems</span>
			<span class="text-muted-foreground/50">·</span>
			{#if lowStockCount > 0}
				<button
					type="button"
					onclick={() => (onlyLowStock = !onlyLowStock)}
					class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer {onlyLowStock
						? 'bg-destructive text-destructive-foreground'
						: 'bg-destructive/15 text-destructive'}"
					title="Filtrar ítems con stock bajo"
				>
					<AlertTriangle class="size-3 shrink-0" />
					<span>{lowStockCount} {lowStockCount === 1 ? 'bajo' : 'bajos'}</span>
				</button>
			{:else}
				<span class="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Stock OK</span>
			{/if}
			{#if expiringSoonCount > 0}
				<span class="text-muted-foreground/50">·</span>
				<button
					type="button"
					onclick={() => (onlyExpiringSoon = !onlyExpiringSoon)}
					class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer {onlyExpiringSoon
						? 'bg-amber-600 text-white'
						: 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}"
					title="Filtrar ítems próximos a vencer"
				>
					<Clock class="size-3 shrink-0" />
					<span>{expiringSoonCount} por vencer</span>
				</button>
			{/if}
			<span class="text-muted-foreground/50">·</span>
			<span class="font-mono font-semibold text-muted-foreground truncate">
				{formatCurrency(totalInventoryValue)}
			</span>
			{#if monthlyLossSummary.count > 0}
				<span class="text-muted-foreground/50">·</span>
				<button
					type="button"
					onclick={() => onOpenLosses?.()}
					class="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400 cursor-pointer"
					title="Ver historial de mermas del mes"
				>
					<Flame class="size-3 shrink-0" />
					<span>-{formatCurrency(monthlyLossSummary.totalLossCost)}</span>
				</button>
			{/if}
		</div>

		<button
			type="button"
			onclick={() => (showMobileSummary = !showMobileSummary)}
			class="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
			aria-expanded={showMobileSummary}
		>
			<span>Resumen</span>
			<ChevronDown class="size-3.5 transition-transform {showMobileSummary ? 'rotate-180' : ''}" />
		</button>
	</div>
</div>

<div class="{showMobileSummary ? 'grid' : 'hidden md:grid'} grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
	<!-- KPI 1: Catálogo (Primary / Blue) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Catálogo
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/10 text-primary">
				<Package class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight text-foreground truncate">
				{items.length} <span class="text-xs sm:text-sm font-semibold text-muted-foreground font-sans">ítems</span>
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{items.filter((i) => i.replenishmentMode === 'buy').length} compra ·
			{items.filter((i) => i.replenishmentMode === 'make').length} prod. ·
			{items.filter((i) => i.replenishmentMode === 'both').length} ambos
		</p>
	</div>

	<!-- KPI 2: Stock Bajo (Destructive / Warning) -->
	<div class="rounded-2xl border {lowStockCount > 0 ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-card'} p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Stock Bajo
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div
				class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {lowStockCount > 0
					? 'bg-destructive/15 text-destructive'
					: 'bg-muted text-muted-foreground'}"
			>
				<AlertTriangle class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-lg sm:text-3xl font-bold tracking-tight {lowStockCount > 0 ? 'text-destructive' : 'text-foreground'}">
				{lowStockCount}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{lowStockCount > 0 ? 'Bajo mínimo de alerta' : 'Sobre el mínimo'}
		</p>
	</div>

	<!-- KPI 3: Valor en Stock (Secondary / Indigo) -->
	<div class="rounded-2xl border border-border bg-card p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2">
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Valor en Stock
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-secondary/15 text-secondary">
				<Boxes class="size-4 sm:size-6" />
			</div>
			<div class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight text-foreground truncate">
				{formatCurrency(totalInventoryValue)}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			Costo valorizado total
		</p>
	</div>

	<!-- KPI 4: Mermas del Mes (Clickable → Pestaña Mermas) -->
	<button
		type="button"
		onclick={() => onOpenLosses?.()}
		class="text-left rounded-2xl border transition-all p-3 sm:p-5 shadow-xs space-y-1.5 sm:space-y-2 cursor-pointer {monthlyLossSummary.totalLossCost > 0
			? 'border-amber-500/35 bg-amber-500/5 hover:border-amber-500/60 hover:bg-amber-500/10'
			: 'border-border bg-card hover:border-primary/40 hover:bg-muted/20'}"
		title="Ver detalle e historial de mermas"
	>
		<span class="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground block truncate">
			Mermas del Mes
		</span>
		<div class="flex items-center gap-2 sm:gap-3 pt-0.5">
			<div
				class="flex size-8 sm:size-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl {monthlyLossSummary.totalLossCost > 0
					? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
					: 'bg-muted text-muted-foreground'}"
			>
				<Flame class="size-4 sm:size-6" />
			</div>
			<div
				class="font-mono text-base sm:text-2xl xl:text-3xl font-bold tracking-tight truncate {monthlyLossSummary.totalLossCost > 0
					? 'text-destructive'
					: 'text-foreground'}"
			>
				{monthlyLossSummary.totalLossCost > 0 ? '-' : ''}{formatCurrency(monthlyLossSummary.totalLossCost)}
			</div>
		</div>
		<p class="text-[11px] sm:text-xs text-muted-foreground truncate">
			{#if monthlyLossSummary.count > 0}
				{monthlyLossSummary.count} {monthlyLossSummary.count === 1 ? 'evento' : 'eventos'} · Ver mermas →
			{:else}
				Sin mermas · Ver historial →
			{/if}
		</p>
	</button>
</div>

<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
	<CardHeader class="space-y-3 px-0 pt-0 pb-3 sm:p-6 sm:pb-4">
		<!-- Fila 1: Buscador + Nuevo Ítem siempre visible sin scroll horizontal -->
		<div class="flex items-center gap-2 sm:gap-3">
			<div class="relative flex-1 sm:max-w-sm">
				<Search class="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
				<Input
					type="search"
					placeholder="Buscar por SKU o nombre..."
					bind:value={searchQuery}
					class="h-10 pl-9 text-base sm:text-sm"
				/>
			</div>

			<Button
				variant="tertiary"
				onclick={onOpenNewItem}
				class="h-10 shrink-0 gap-1.5 px-3 sm:px-4 shadow-xs font-semibold cursor-pointer sm:ml-auto"
			>
				<Plus class="size-4" />
				<span class="sm:hidden">Nuevo</span>
				<span class="hidden sm:inline">Nuevo Ítem</span>
			</Button>
		</div>

		<!-- Fila 2: Filtros rápidos + Selector de vista (sm+) -->
		<div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0 scrollbar-none">
			<Button
				size="sm"
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap"
				variant={filterType === 'all' ? 'default' : 'outline'}
				onclick={() => (filterType = 'all')}
			>
				Todos
			</Button>
			<Button
				size="sm"
				variant={filterType === 'buy' ? 'default' : 'outline'}
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap gap-1.5"
				onclick={() => (filterType = 'buy')}
			>
				<Wheat class="size-3.5 {filterType === 'buy' ? 'text-primary-foreground' : 'text-yellow-600 dark:text-yellow-400'}" />
				<span>Compra</span>
			</Button>
			<Button
				size="sm"
				variant={filterType === 'make' ? 'default' : 'outline'}
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap gap-1.5"
				onclick={() => (filterType = 'make')}
			>
				<GraphHub class="size-3.5 {filterType === 'make' ? 'text-primary-foreground' : 'text-secondary'}" />
				<span>Producción</span>
			</Button>
			<Button
				size="sm"
				variant={filterType === 'both' ? 'default' : 'outline'}
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap gap-1.5"
				onclick={() => (filterType = 'both')}
			>
				<Repeat class="size-3.5 {filterType === 'both' ? 'text-primary-foreground' : 'text-primary'}" />
				<span>Ambos</span>
			</Button>
			<Button
				size="sm"
				variant={onlyLowStock ? 'destructive' : 'outline'}
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap gap-1.5"
				onclick={() => (onlyLowStock = !onlyLowStock)}
			>
				<AlertTriangle class="size-3.5 {onlyLowStock ? 'text-destructive-foreground' : 'text-destructive'}" />
				<span>Stock Bajo</span>
				{#if lowStockCount > 0}
					<span class="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold {onlyLowStock ? 'bg-destructive-foreground/20 text-destructive-foreground' : 'bg-destructive/15 text-destructive'}">
						{lowStockCount}
					</span>
				{/if}
			</Button>
			<Button
				size="sm"
				variant={onlyExpiringSoon ? 'default' : 'outline'}
				class="h-9 sm:h-8 shrink-0 whitespace-nowrap gap-1.5 cursor-pointer {onlyExpiringSoon
					? 'border-amber-600 bg-amber-600 text-white hover:bg-amber-600/90 dark:bg-amber-500 dark:text-slate-950'
					: expiringSoonCount > 0
						? 'border-amber-500/40 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300'
						: ''}"
				onclick={() => (onlyExpiringSoon = !onlyExpiringSoon)}
			>
				<Clock class="size-3.5 {onlyExpiringSoon ? 'text-white dark:text-slate-950' : 'text-amber-600 dark:text-amber-400'}" />
				<span>Por vencer</span>
				{#if expiringSoonCount > 0}
					<span class="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold {onlyExpiringSoon ? 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}">
						{expiringSoonCount}
					</span>
				{/if}
			</Button>

			<div class="ml-auto hidden sm:flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5">
				<Button
					type="button"
					variant={stockViewMode === 'cards' ? 'default' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs gap-1"
					onclick={() => toggleStockView('cards')}
					title="Vista de Tarjetas"
				>
					<LayoutGrid class="size-3.5" />
					<span>Tarjetas</span>
				</Button>
				<Button
					type="button"
					variant={stockViewMode === 'table' ? 'default' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs gap-1"
					onclick={() => toggleStockView('table')}
					title="Vista de Tabla"
				>
					<List class="size-3.5" />
					<span>Tabla</span>
				</Button>
			</div>
		</div>
	</CardHeader>

	<CardContent class="p-0 sm:p-6 sm:pt-4">
		{#if filteredItems.length > 0}
			<div class="space-y-4">
				<!-- VISTA DE TARJETAS (Siempre activa en mobile < sm, o en desktop si stockViewMode === 'cards') -->
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 {stockViewMode === 'table' ? 'sm:hidden' : ''}">
					{#each paginatedItems as item (item.id)}
						{@const isPhantom = isPhantomItem(item)}
						{@const isImmediate = isImmediateShelfLife(item)}
						{@const shelfPolicy = item.replenishmentMode !== 'buy' ? getShelfLifePolicy(item) : 'none'}
						{@const shelfValue = item.replenishmentMode !== 'buy' ? getShelfLifeValue(item) : null}
						{@const isLow = isLowStockItem(item)}
						{@const nextExpiring = !isImmediate && !isPhantom ? getNextExpiringBatch(item) : null}
						{@const isPastExpiry = Boolean(nextExpiring && nextExpiring.hoursRemaining <= 0)}
						{@const isExpiringSoon = Boolean(nextExpiring && !isPastExpiry && isBatchExpiringSoon(nextExpiring.batch.expiresAt))}
						{@const expirationCountdown = nextExpiring ? formatExpirationCountdown(nextExpiring.batch.expiresAt) : null}
						{@const recipeSummary = recipeSummaries[item.id]}
						{@const latestBatch = item.batches && item.batches.length > 0 ? item.batches[item.batches.length - 1] : null}
						{@const rawAtp = item.replenishmentMode !== 'make' ? rawMaterialAtpMap[item.id] : undefined}
						{@const hasCommittedAtp = Boolean(rawAtp && rawAtp.committedQty > 0)}
						{@const isAtpLow = Boolean(
							rawAtp &&
								(rawAtp.availableToPromise <= 0 ||
									(item.minStock > 0 && rawAtp.availableToPromise <= item.minStock))
						)}
						<div
							class="flex flex-col justify-between rounded-2xl border p-4 transition-all shadow-2xs {isLow
								? 'border-destructive/40 bg-card hover:border-destructive/60'
								: isExpiringSoon || isPastExpiry
									? 'border-amber-500/45 bg-card hover:border-amber-500/70'
									: 'border-border bg-card hover:border-border/80'}"
						>
							<div>
								<div class="flex items-center justify-between gap-2">
									<span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
										{item.code}
									</span>
									<div class="flex flex-wrap items-center justify-end gap-1.5">
										{#if isLow}
											<Badge variant="destructive" class="text-[10px] px-1.5 py-0">Reponer</Badge>
										{/if}
										{#if isPhantom}
											<span class="inline-flex items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
												<Sparkles class="size-2.5" />
												<span>Al vuelo</span>
											</span>
										{:else if shelfPolicy === 'immediate'}
											<span class="inline-flex items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
												<Sparkles class="size-2.5" />
												<span>{formatShelfLifeLabel(shelfPolicy, shelfValue)}</span>
											</span>
										{:else if shelfPolicy !== 'none'}
											<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
												<Timer class="size-2.5" />
												<span>{formatShelfLifeLabel(shelfPolicy, shelfValue)}</span>
											</span>
										{/if}
										<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
										<ActionMenu
											items={buildStockActions(item, isImmediate)}
											size="sm"
											triggerVariant="outline"
										/>
									</div>
								</div>

								<div class="mt-2.5">
									<button
										type="button"
										onclick={() => (item.replenishmentMode !== 'buy' ? onSelectCatalogItem(item.id) : onOpenAdjust(item))}
										class="text-left font-bold text-base text-foreground hover:text-primary transition-colors line-clamp-1 cursor-pointer"
										title={item.replenishmentMode !== 'buy' ? 'Abrir receta' : 'Ajustar artículo'}
									>
										{item.name}
									</button>
									{#if item.notes}
										<p class="mt-0.5 text-xs text-muted-foreground line-clamp-1">{item.notes}</p>
									{/if}
									{#if nextExpiring && expirationCountdown}
										<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
											{#if isPastExpiry}
												<span
													class="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
													title={`Lote vencido: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
												>
													<AlertTriangle class="size-2.5 shrink-0" />
													<span>{expirationCountdown}</span>
												</span>
											{:else if isExpiringSoon}
												<span
													class="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
													title={`Próximo lote vence: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
												>
													<Clock class="size-2.5 shrink-0" />
													<span>{expirationCountdown}</span>
												</span>
											{:else}
												<span
													class="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
													title={`Próximo lote vence: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
												>
													<Clock class="size-2.5 shrink-0 opacity-75" />
													<span>{expirationCountdown}</span>
												</span>
											{/if}
										</div>
									{/if}
								</div>

								<!-- HERO: Stock Actual Protagonista Grande -->
								{#if isPhantom}
									<div class="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-secondary/30 bg-secondary/5 p-3">
										<div>
											<span class="text-[10px] font-semibold uppercase tracking-wider text-secondary block">
												Sub-receta al vuelo
											</span>
											<p class="mt-0.5 text-xs font-semibold text-foreground">
												Sus ingredientes pasan directo al producto padre
											</p>
										</div>
										<div class="text-right shrink-0">
											<span class="inline-flex items-center gap-1 rounded-md border border-secondary/30 bg-secondary/10 px-2 py-1 text-[10px] font-semibold text-secondary">
												<Sparkles class="size-3" />
												Sin stock físico
											</span>
										</div>
									</div>
								{:else if isImmediate}
									<div class="mt-3.5 flex items-center justify-between rounded-xl border border-secondary/30 bg-secondary/5 p-3">
										<div>
											<span class="text-[10px] font-semibold uppercase tracking-wider text-secondary block">
												Producción al Momento
											</span>
											<p class="mt-0.5 text-sm font-bold text-foreground">
												Se produce al momento
											</p>
										</div>
										<div class="text-right">
											<span class="inline-flex items-center gap-1 rounded-md border border-secondary/30 bg-secondary/10 px-2 py-1 text-[10px] font-semibold text-secondary">
												<Sparkles class="size-3" />
												Sin stock físico
											</span>
										</div>
									</div>
								{:else}
									<div class="mt-3.5 rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2">
										<div class="flex items-center justify-between">
											<div>
												<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
													Stock Disponible
												</span>
												<div class="flex items-baseline gap-1.5 font-mono">
													<span class="text-2xl sm:text-3xl font-black tracking-tight {isLow ? 'text-destructive' : 'text-foreground'}">
														{formatQuantity(item.currentStock)}
													</span>
													<span class="text-xs font-semibold text-muted-foreground uppercase font-sans">
														{item.baseUnit === 'unit' ? 'un' : item.baseUnit}
													</span>
												</div>
											</div>

											<div class="text-right">
												<div class="flex items-center justify-end gap-1 font-mono text-[11px] {isLow ? 'text-destructive font-bold' : 'text-muted-foreground'}">
													<AlertTriangle class="size-3.5 {isLow ? 'text-destructive' : 'text-muted-foreground/70'}" />
													<span>Mín: {formatQuantity(item.minStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
												</div>
												{#if isLow}
													<span class="text-[10px] text-destructive font-semibold">Stock Crítico</span>
												{:else}
													<span class="text-[10px] text-muted-foreground/70">Al día</span>
												{/if}
											</div>
										</div>
										{#if hasCommittedAtp && rawAtp}
											<div
												class="flex flex-wrap items-center justify-between gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] {isAtpLow
													? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
													: 'border-border/60 bg-background/70 text-muted-foreground'}"
												title="Cantidad reservada por pedidos confirmados y saldo libre disponible"
											>
												<span>
													Comprometido: <strong>{formatQuantity(rawAtp.committedQty)}</strong> {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
												</span>
												<span>·</span>
												<span>
													Libre: <strong>{formatQuantity(rawAtp.availableToPromise)}</strong> {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
												</span>
											</div>
										{/if}
									</div>
								{/if}

								<!-- Metadata Secundaria: Costo Unitario y Última Carga -->
								<div class="mt-2.5 flex items-center justify-between gap-2 px-1 text-xs">
									<div class="flex items-center gap-1.5 text-muted-foreground text-[11px] truncate">
										<History class="size-3.5 shrink-0 text-muted-foreground/70" />
										{#if latestBatch}
											<span class="truncate">Últ: <strong class="text-foreground/90 font-medium">{getDaysAgo(latestBatch.createdAt)}</strong> <span class="{item.replenishmentMode === 'make' ? 'text-secondary' : 'text-primary'} font-bold">(+{formatQuantity(latestBatch.initialQuantity)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit})</span></span>
										{:else}
											<span class="text-muted-foreground/60">Sin cargas</span>
										{/if}
									</div>

									<div class="shrink-0 text-right">
										{#if item.replenishmentMode !== 'make'}
											<span class="font-mono text-xs font-bold text-foreground">
												{formatCurrency(getDirectUnitCost(item))}
											</span>
											<span class="text-[10px] text-muted-foreground">/{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
										{:else if recipeSummary && recipeSummary.directComponentsCount > 0}
											<span class="font-mono text-xs font-bold text-foreground">
												{formatCurrency(recipeSummary.estimatedUnitCost)}
											</span>
											<span class="text-[10px] text-muted-foreground">/{item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
										{:else}
											<button
												type="button"
												onclick={() => onSelectCatalogItem(item.id)}
												class="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
											>
												+ Armar Receta
											</button>
										{/if}
									</div>
								</div>
							</div>

							{#if !isPhantom && !isImmediate}
								<div class="mt-3 pt-2.5 border-t border-border/60 flex items-center gap-2">
									<Button
										type="button"
										size="sm"
										variant={isLow ? 'default' : 'outline'}
										class="h-9 sm:h-8 flex-1 gap-1.5 text-xs font-semibold cursor-pointer"
										onclick={() => onOpenAddStock(item)}
									>
										<PackagePlus class="size-3.5" />
										<span>{item.replenishmentMode === 'make' ? 'Elaborar' : 'Cargar compra'}</span>
									</Button>
									{#if item.replenishmentMode !== 'buy'}
										<Button
											type="button"
											size="sm"
											variant="ghost"
											class="h-9 sm:h-8 px-2.5 gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
											onclick={() => onViewRecipe(item.id)}
											title="Ver receta"
										>
											<BookOpen class="size-3.5" />
											<span>Receta</span>
										</Button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>

				{#if stockViewMode === 'table'}
					<!-- VISTA DE TABLA (Solo sm+ para no atrapar a usuarios mobile) -->
					<div class="hidden sm:block overflow-x-auto rounded-xl border border-border">
						<table class="w-full text-left text-sm">
							<thead class="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
								<tr>
									<th class="py-3.5 pr-4 pl-5 font-semibold whitespace-nowrap">Artículo</th>
									<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Obtención</th>
									<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Stock / Alerta</th>
									<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Últ. Carga</th>
									<th class="px-4 py-3.5 font-semibold whitespace-nowrap">Costo Unit.</th>
									<th class="py-3.5 pr-5 pl-4 text-right font-semibold whitespace-nowrap">Acciones</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-border/60">
								{#each paginatedItems as item (item.id)}
									{@const isPhantom = isPhantomItem(item)}
									{@const isImmediate = isImmediateShelfLife(item)}
									{@const shelfPolicy = item.replenishmentMode !== 'buy' ? getShelfLifePolicy(item) : 'none'}
									{@const shelfValue = item.replenishmentMode !== 'buy' ? getShelfLifeValue(item) : null}
									{@const isLow = isLowStockItem(item)}
									{@const nextExpiring = !isImmediate && !isPhantom ? getNextExpiringBatch(item) : null}
									{@const isPastExpiry = Boolean(nextExpiring && nextExpiring.hoursRemaining <= 0)}
									{@const isExpiringSoon = Boolean(nextExpiring && !isPastExpiry && isBatchExpiringSoon(nextExpiring.batch.expiresAt))}
									{@const expirationCountdown = nextExpiring ? formatExpirationCountdown(nextExpiring.batch.expiresAt) : null}
									{@const recipeSummary = recipeSummaries[item.id]}
									{@const latestBatch = item.batches && item.batches.length > 0 ? item.batches[item.batches.length - 1] : null}
									{@const rawAtp = item.replenishmentMode !== 'make' ? rawMaterialAtpMap[item.id] : undefined}
									{@const hasCommittedAtp = Boolean(rawAtp && rawAtp.committedQty > 0)}
									{@const isAtpLow = Boolean(
										rawAtp &&
											(rawAtp.availableToPromise <= 0 ||
												(item.minStock > 0 && rawAtp.availableToPromise <= item.minStock))
									)}
									<tr class="transition-colors hover:bg-muted/20">
										<td class="py-4 pr-4 pl-5 align-middle">
											<div class="flex flex-wrap items-center gap-2">
												<span class="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
													{item.code}
												</span>
												<button
													type="button"
													onclick={() => (item.replenishmentMode !== 'buy' ? onSelectCatalogItem(item.id) : onOpenAdjust(item))}
													class="text-left font-medium text-foreground hover:text-primary hover:underline cursor-pointer"
												>
													{item.name}
												</button>
												{#if isLow}
													<Badge variant="destructive" class="shrink-0 text-[10px]">Reponer</Badge>
												{/if}
												{#if nextExpiring && expirationCountdown}
													{#if isPastExpiry}
														<span
															class="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
															title={`Lote vencido: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
														>
															<AlertTriangle class="size-2.5 shrink-0" />
															<span>{expirationCountdown}</span>
														</span>
													{:else if isExpiringSoon}
														<span
															class="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
															title={`Próximo lote vence: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
														>
															<Clock class="size-2.5 shrink-0" />
															<span>{expirationCountdown}</span>
														</span>
													{:else}
														<span
															class="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
															title={`Próximo lote vence: ${formatDate(nextExpiring.batch.expiresAt ?? '')}`}
														>
															<Clock class="size-2.5 shrink-0 opacity-75" />
															<span>{expirationCountdown}</span>
														</span>
													{/if}
												{/if}
												{#if isPhantom}
													<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
														<Sparkles class="size-2.5" />
														<span>Al vuelo</span>
													</span>
												{:else if shelfPolicy === 'immediate'}
													<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/15 px-2 py-0.5 text-[10px] font-bold text-secondary">
														<Sparkles class="size-2.5" />
														<span>{formatShelfLifeLabel(shelfPolicy, shelfValue)}</span>
													</span>
												{:else if shelfPolicy !== 'none'}
													<span class="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
														<Timer class="size-2.5" />
														<span>{formatShelfLifeLabel(shelfPolicy, shelfValue)}</span>
													</span>
												{/if}
											</div>
											{#if item.notes}
												<p class="mt-1 text-xs text-muted-foreground">{item.notes}</p>
											{/if}
										</td>

										<td class="px-4 py-4 align-middle whitespace-nowrap">
											<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
										</td>

										<td class="px-4 py-4 align-middle whitespace-nowrap">
											{#if isPhantom}
												<div class="space-y-0.5">
													<p class="text-xs font-semibold text-secondary">Sub-receta al vuelo</p>
													<p class="text-[10px] text-muted-foreground">Sin stock físico</p>
												</div>
											{:else if isImmediate}
												<div class="space-y-0.5">
													<p class="text-xs font-semibold text-secondary">Se produce al momento</p>
													<p class="text-[10px] text-muted-foreground">Sin stock físico</p>
												</div>
											{:else}
												<div class="space-y-0.5">
													<p class="font-mono text-xs font-semibold {isLow ? 'text-destructive' : 'text-foreground'}">
														{formatQuantity(item.currentStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
													</p>
													<div class="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
														<AlertTriangle class="size-3 text-muted-foreground/70" />
														<span>{formatQuantity(item.minStock)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}</span>
													</div>
													{#if hasCommittedAtp && rawAtp}
														<span
															class="mt-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] {isAtpLow
																? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
																: 'border-border/60 bg-muted/40 text-muted-foreground'}"
															title="Cantidad reservada por pedidos confirmados y saldo libre disponible"
														>
															Comprometido: {formatQuantity(rawAtp.committedQty)} · Libre: {formatQuantity(rawAtp.availableToPromise)}
														</span>
													{/if}
												</div>
											{/if}
										</td>

										<td class="px-4 py-4 align-middle whitespace-nowrap">
											<div class="space-y-0.5 text-xs">
												{#if isImmediate || isPhantom}
													<span class="text-muted-foreground/70 italic text-[11px]">No aplica</span>
												{:else if latestBatch}
													<div class="flex items-center gap-1.5 text-foreground font-medium">
														<History class="size-3 text-muted-foreground shrink-0" />
														<span>{getDaysAgo(latestBatch.createdAt)}</span>
													</div>
													<p class="font-mono text-[11px] {item.replenishmentMode === 'make' ? 'text-secondary' : 'text-primary'} font-bold">
														+{formatQuantity(latestBatch.initialQuantity)} {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
													</p>
												{:else}
													<div class="flex items-center gap-1.5 text-muted-foreground">
														<History class="size-3 shrink-0" />
														<span>Sin cargas</span>
													</div>
												{/if}
											</div>
										</td>

										<td class="px-4 py-4 align-middle whitespace-nowrap">
											{#if item.replenishmentMode !== 'make'}
												<div class="space-y-0.5">
													<p class="font-mono text-xs font-semibold text-foreground">
														{formatCurrency(getDirectUnitCost(item))}
														<span class="font-sans font-normal text-muted-foreground">
															/ {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
														</span>
													</p>
												</div>
											{:else if recipeSummary && recipeSummary.directComponentsCount > 0}
												<div class="space-y-0.5">
													<p class="font-mono text-xs font-semibold text-foreground">
														{formatCurrency(recipeSummary.estimatedUnitCost)} / {item.baseUnit === 'unit' ? 'un' : item.baseUnit}
													</p>
												</div>
											{:else}
												<button
													type="button"
													onclick={() => onSelectCatalogItem(item.id)}
													class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
												>
													<span>Armar Receta →</span>
												</button>
											{/if}
										</td>

										<td class="py-4 pr-5 pl-4 text-right align-middle whitespace-nowrap">
											<div class="inline-flex justify-end">
												<ActionMenu items={buildStockActions(item, isImmediate)} />
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<TablePagination
					bind:currentPage
					bind:pageSize
					totalItems={filteredItems.length}
					itemLabel="ítems"
				/>
			</div>
		{:else}
			{@const hasActiveFilters = searchQuery.trim() !== '' || filterType !== 'all' || onlyLowStock || onlyExpiringSoon}
			<div class="rounded-xl border border-dashed border-border p-12 text-center">
				{#if hasActiveFilters}
					<FilterX class="mx-auto size-10 text-muted-foreground/60" />
					<p class="mt-3 text-base font-semibold text-foreground">
						No se encontraron ítems con los filtros aplicados
					</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Prueba restablecer los filtros o cambiar el término de búsqueda.
					</p>
					<Button
						variant="outline"
						class="mt-4 gap-1.5 cursor-pointer"
						onclick={() => {
							searchQuery = '';
							filterType = 'all';
							onlyLowStock = false;
							onlyExpiringSoon = false;
						}}
					>
						<FilterX class="size-4" />
						<span>Quitar Filtros</span>
					</Button>
				{:else}
					<Package class="mx-auto size-10 text-muted-foreground/60" />
					<p class="mt-3 text-base font-semibold text-foreground">
						No hay artículos registrados en el inventario
					</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Registra artículos de compra o producción para comenzar el control de stock.
					</p>
					<Button variant="tertiary" class="mt-4 gap-1.5 cursor-pointer" onclick={onOpenNewItem}>
						<Plus class="size-4" />
						<span>Nuevo Artículo</span>
					</Button>
				{/if}
			</div>
		{/if}
	</CardContent>
</Card>
