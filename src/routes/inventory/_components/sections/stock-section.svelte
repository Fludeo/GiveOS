<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		getBatchedInventoryValue,
		getDirectUnitCost,
		isImmediateShelfLife,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import type { ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Card, CardHeader, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Clock from '@lucide/svelte/icons/clock';
	import FilterX from '@lucide/svelte/icons/filter-x';
	import GraphHub from '@lucide/svelte/icons/graph-hub';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import Package from '@lucide/svelte/icons/package';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import PackageX from '@lucide/svelte/icons/package-x';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Wheat from '@lucide/svelte/icons/wheat';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import {
		isExpiringSoonItem,
		isLowStockItem,
		type RawMaterialAtpInfo,
		type StockFilterType,
		type StockRecipeSummary
	} from './stock-item-helpers';
	import StockKpiStrip from './stock-kpi-strip.svelte';
	import StockItemCards from './stock-item-cards.svelte';
	import StockItemTable from './stock-item-table.svelte';

	interface Props {
		items: Item[];
		recipeSummaries: Record<string, StockRecipeSummary>;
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

	function parseInitialType(): StockFilterType {
		const raw = readUrlParam('type');
		return raw === 'buy' || raw === 'make' || raw === 'both' ? raw : 'all';
	}

	let searchQuery = $state(readUrlParam('q') ?? '');
	let filterType = $state<StockFilterType>(parseInitialType());
	let onlyLowStock = $state(readUrlParam('low') === '1');
	let onlyExpiringSoon = $state(readUrlParam('expiring') === '1');
	let stockViewMode = $state<'cards' | 'table'>('cards');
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
			if (onlyLowStock && !isLowStockItem(item)) return false;
			if (onlyExpiringSoon && !isExpiringSoonItem(item)) return false;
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

<StockKpiStrip
	{items}
	{lowStockCount}
	{expiringSoonCount}
	{totalInventoryValue}
	{monthlyLossSummary}
	bind:onlyLowStock
	bind:onlyExpiringSoon
	{onOpenLosses}
/>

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
				<StockItemCards
					items={paginatedItems}
					{stockViewMode}
					{recipeSummaries}
					{rawMaterialAtpMap}
					{buildStockActions}
					{onOpenAddStock}
					{onOpenAdjust}
					{onSelectCatalogItem}
					{onViewRecipe}
				/>

				{#if stockViewMode === 'table'}
					<StockItemTable
						items={paginatedItems}
						{recipeSummaries}
						{rawMaterialAtpMap}
						{buildStockActions}
						{onOpenAdjust}
						{onSelectCatalogItem}
					/>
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
