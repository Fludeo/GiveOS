<script lang="ts">
	import type { Item } from '#lib/features/items/domain/item.entity';
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import type { ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Tag from '@lucide/svelte/icons/tag';
	import Search from '@lucide/svelte/icons/search';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import Plus from '@lucide/svelte/icons/plus';
	import Star from '@lucide/svelte/icons/star';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Archive from '@lucide/svelte/icons/archive';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import ProductsCardsGrid from './products-cards-grid.svelte';
	import ProductsTable from './products-table.svelte';

	interface Props {
		salesProducts: SalesProductWithItems[];
		items: Item[];
		businessId: string;
		hideNewButton?: boolean;
		onOpenNewProduct: () => void;
		onOpenEditProduct: (p: SalesProductWithItems) => void;
		onSelectCatalogItem: (itemId: string) => void;
	}

	let {
		salesProducts,
		items,
		businessId,
		hideNewButton = false,
		onOpenNewProduct,
		onOpenEditProduct,
		onSelectCatalogItem
	}: Props = $props();

	let salesProductSearch = $state(readUrlParam('q') ?? '');
	let salesStatusFilter = $state<'active' | 'archived'>(
		readUrlParam('status') === 'archived' ? 'archived' : 'active'
	);
	const initialSalesPage = Number(readUrlParam('page') ?? '1');
	let salesProductPage = $state(
		Number.isFinite(initialSalesPage) && initialSalesPage >= 1 ? Math.floor(initialSalesPage) : 1
	);
	let salesProductPageSize = $state(10);
	let salesViewMode = $state<'cards' | 'table'>('cards');
	let filtersInitialized = false;

	function toggleSalesView(mode: 'cards' | 'table') {
		salesViewMode = mode;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem('giveos-sales-view-mode', mode);
			} catch {}
		}
	}

	function buildProductActions(sp: SalesProductWithItems): ActionMenuItem[] {
		if (!sp.isActive) {
			return [
				{
					label: 'Editar / Reactivar producto',
					icon: Pencil,
					variant: 'primary',
					onclick: () => onOpenEditProduct(sp)
				}
			];
		}
		return [
			{
				label: 'Editar producto',
				icon: Pencil,
				variant: 'primary',
				onclick: () => onOpenEditProduct(sp)
			},
			{
				label: sp.isShortcut ? 'Quitar de atajos rápidos' : 'Destacar en mostrador',
				icon: Star,
				form: {
					action: '?/toggleSalesProductShortcut',
					fields: { businessId, id: sp.id }
				}
			},
			{
				label: 'Eliminar producto',
				icon: Trash2,
				variant: 'destructive',
				holdToConfirm: true,
				separatorBefore: true,
				form: {
					action: '?/deleteSalesProduct',
					fields: { businessId, id: sp.id }
				}
			}
		];
	}

	$effect(() => {
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem('giveos-sales-view-mode');
				if (saved === 'cards' || saved === 'table') {
					salesViewMode = saved;
				}
			} catch {}
		}
	});

	const activeCount = $derived(salesProducts.filter((p) => p.isActive).length);
	const archivedCount = $derived(salesProducts.filter((p) => !p.isActive).length);

	const filteredSalesProducts = $derived(
		salesProducts.filter((p) => {
			if (salesStatusFilter === 'active' && !p.isActive) return false;
			if (salesStatusFilter === 'archived' && p.isActive) return false;
			if (!salesProductSearch.trim()) return true;
			const q = salesProductSearch.toLowerCase().trim();
			return (
				p.name.toLowerCase().includes(q) ||
				p.code.toLowerCase().includes(q) ||
				p.components.some(
					(c) =>
						(c.item?.name.toLowerCase().includes(q) ?? false) ||
						(c.item?.code.toLowerCase().includes(q) ?? false)
				)
			);
		})
	);

	$effect(() => {
		void salesProductSearch;
		void salesStatusFilter;
		if (filtersInitialized) {
			salesProductPage = 1;
		} else {
			filtersInitialized = true;
		}
	});

	$effect(() => {
		syncUrlParams(
			{
				q: salesProductSearch.trim() || null,
				status: salesStatusFilter,
				page: salesProductPage > 1 ? String(salesProductPage) : null
			},
			{ status: 'active' }
		);
	});

	const paginatedSalesProducts = $derived(
		filteredSalesProducts.slice(
			(salesProductPage - 1) * salesProductPageSize,
			salesProductPage * salesProductPageSize
		)
	);
</script>

<Card class="border-0 bg-transparent shadow-none sm:border sm:bg-card sm:shadow-xs">
	<CardHeader class="space-y-3 px-0 pt-0 pb-3 sm:p-6 sm:pb-4">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="space-y-0.5">
				<CardTitle class="flex items-center gap-2 text-base sm:text-lg">
					<Tag class="size-4.5 sm:size-5 text-primary" />
					Productos para Venta
				</CardTitle>
				<CardDescription class="text-xs sm:text-sm">
					Catálogo comercial disponible para el módulo de Órdenes y la tienda.
				</CardDescription>
			</div>

			<div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
				<div class="flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5 shrink-0">
					<Button
						type="button"
						variant={salesStatusFilter === 'active' ? 'default' : 'ghost'}
						size="sm"
						class="h-9 sm:h-7 px-3 sm:px-2.5 text-xs gap-1.5"
						onclick={() => (salesStatusFilter = 'active')}
					>
						<span>Activos</span>
						<span class="opacity-75">({activeCount})</span>
					</Button>
					<Button
						type="button"
						variant={salesStatusFilter === 'archived' ? 'default' : 'ghost'}
						size="sm"
						class="h-9 sm:h-7 px-3 sm:px-2.5 text-xs gap-1.5"
						onclick={() => (salesStatusFilter = 'archived')}
					>
						<Archive class="size-3.5" />
						<span>Archivados</span>
						<span class="opacity-75">({archivedCount})</span>
					</Button>
				</div>

				<div class="relative flex-1 min-w-[180px] sm:w-64">
					<Search class="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
					<Input
						type="search"
						placeholder="Buscar producto..."
						bind:value={salesProductSearch}
						class="h-10 pl-9 text-base sm:text-sm"
					/>
				</div>

				<div class="hidden sm:flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5 shrink-0">
					<Button
						type="button"
						variant={salesViewMode === 'cards' ? 'default' : 'ghost'}
						size="sm"
						class="h-7 px-2 text-xs gap-1"
						onclick={() => toggleSalesView('cards')}
						title="Vista de Tarjetas"
					>
						<LayoutGrid class="size-3.5" />
						<span>Tarjetas</span>
					</Button>
					<Button
						type="button"
						variant={salesViewMode === 'table' ? 'default' : 'ghost'}
						size="sm"
						class="h-7 px-2 text-xs gap-1"
						onclick={() => toggleSalesView('table')}
						title="Vista de Tabla"
					>
						<List class="size-3.5" />
						<span>Tabla</span>
					</Button>
				</div>

				{#if !hideNewButton}
					<Button
						variant="secondary"
						onclick={onOpenNewProduct}
						class="h-10 shrink-0 gap-1.5 px-3 sm:px-4 font-semibold shadow-xs cursor-pointer"
					>
						<Plus class="size-4" />
						<span class="sm:hidden">Nuevo</span>
						<span class="hidden sm:inline">Nuevo Producto</span>
					</Button>
				{/if}
			</div>
		</div>
	</CardHeader>

	<CardContent class="p-0 sm:p-6 sm:pt-4">
		{#if filteredSalesProducts.length > 0}
			<div class="space-y-4">
				<ProductsCardsGrid
					products={paginatedSalesProducts}
					hiddenOnDesktop={salesViewMode === 'table'}
					{buildProductActions}
					{onOpenEditProduct}
					{onSelectCatalogItem}
				/>

				{#if salesViewMode === 'table'}
					<ProductsTable
						products={paginatedSalesProducts}
						{buildProductActions}
						{onOpenEditProduct}
						{onSelectCatalogItem}
					/>
				{/if}

				<TablePagination
					bind:currentPage={salesProductPage}
					bind:pageSize={salesProductPageSize}
					totalItems={filteredSalesProducts.length}
					itemLabel="productos de venta"
				/>
			</div>
		{:else}
			<div class="rounded-xl border border-dashed border-border p-12 text-center">
				{#if salesStatusFilter === 'archived'}
					<Archive class="mx-auto size-10 text-muted-foreground/60" />
					<p class="mt-3 text-base font-semibold text-foreground">
						Sin productos archivados
					</p>
					<p class="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
						Los productos con órdenes históricas que elimines aparecerán aquí.
					</p>
				{:else}
					<Tag class="mx-auto size-10 text-muted-foreground/60" />
					<p class="mt-3 text-base font-semibold text-foreground">
						Sin productos de venta
					</p>
					<p class="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
						Crea productos o combos comerciales para vender en el mostrador.
					</p>
					<Button variant="secondary" class="mt-4" onclick={onOpenNewProduct}>
						<Plus class="size-4" />
						<span>Nuevo Producto</span>
					</Button>
				{/if}
			</div>
		{/if}
	</CardContent>
</Card>
