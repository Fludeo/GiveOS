<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageProps } from './$types';
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import Plus from '@lucide/svelte/icons/plus';
	import ProductsSection from '../inventory/_components/sections/products-section.svelte';

	let { data }: PageProps = $props();

	function openEditSalesProduct(product: SalesProductWithItems) {
		void goto(`/products/${encodeURIComponent(product.id)}/edit`);
	}

	function selectCatalogItem(itemId: string) {
		void goto(`/inventory/recipes?item=${encodeURIComponent(itemId)}`);
	}
</script>

<svelte:head>
	<title>Catálogo de Productos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="products"
	title="Catálogo de Productos"
	description="Administra tus productos de venta, precios y combos (con o sin receta vinculada)"
>
	{#snippet headerActions()}
		<Button
			href="/products/new"
			size="sm"
			class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
		>
			<Plus class="size-3.5" />
			<span>Nuevo Producto</span>
		</Button>
	{/snippet}

	<ProductsSection
		salesProducts={data.salesProducts}
		items={data.items}
		businessId={data.activeBusiness.id}
		hideNewButton={true}
		onOpenNewProduct={() => void goto('/products/new')}
		onOpenEditProduct={openEditSalesProduct}
		onSelectCatalogItem={selectCatalogItem}
	/>
</AppShell>
