<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageProps } from './$types';
	import {
		generateNextSalesProductCode,
		type SalesProductWithItems
	} from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { toast } from '#lib/components/ui/toast';
	import Plus from '@lucide/svelte/icons/plus';

	import ProductsSection from '../inventory/_components/sections/products-section.svelte';
	import NewSalesProductModal from '../inventory/_components/modals/new-sales-product-modal.svelte';
	import EditSalesProductModal from '../inventory/_components/modals/edit-sales-product-modal.svelte';
	import DeleteSalesProductModal from '../inventory/_components/modals/delete-sales-product-modal.svelte';

	let { data, form }: PageProps = $props();

	let lastFormRef = $state<unknown>(null);
	$effect(() => {
		if (form && form !== lastFormRef) {
			lastFormRef = form;
			const f = form as Record<string, any>;
			if (f.error) {
				toast.error('Error', f.error);
			} else if (f.message) {
				toast.success('Listo', f.message);
			}
		}
	});

	let showNewSalesProductModal = $state(false);
	let showEditSalesProductModal = $state(false);
	let editingSalesProduct = $state<SalesProductWithItems | null>(null);
	let showDeleteSalesProductModal = $state(false);
	let deletingSalesProduct = $state<SalesProductWithItems | null>(null);

	function openEditSalesProduct(product: SalesProductWithItems) {
		editingSalesProduct = product;
		showEditSalesProductModal = true;
	}

	function openDeleteSalesProduct(product: SalesProductWithItems) {
		deletingSalesProduct = product;
		showDeleteSalesProductModal = true;
	}

	function selectCatalogItem(itemId: string) {
		goto(`/inventory?tab=recipes&item=${encodeURIComponent(itemId)}`);
	}

	const nextSalesProductCode = $derived(
		generateNextSalesProductCode(data.salesProducts.map((p) => p.code))
	);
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
			size="sm"
			class="h-8 gap-1.5 text-xs font-semibold cursor-pointer"
			onclick={() => (showNewSalesProductModal = true)}
		>
			<Plus class="size-3.5" />
			<span>Nuevo Producto</span>
		</Button>
	{/snippet}

	<ProductsSection
		salesProducts={data.salesProducts}
		items={data.items}
		businessId={data.activeBusiness.id}
		onOpenNewProduct={() => (showNewSalesProductModal = true)}
		onOpenEditProduct={openEditSalesProduct}
		onOpenDeleteProduct={openDeleteSalesProduct}
		onSelectCatalogItem={selectCatalogItem}
	/>

	<NewSalesProductModal
		bind:open={showNewSalesProductModal}
		formData={data.newSalesProductForm}
		businessId={data.activeBusiness.id}
		linkableItems={data.items}
		recipeSummaries={data.recipeSummaries}
		nextCode={nextSalesProductCode}
		onClose={() => {}}
		onOpenNewItem={() => goto('/inventory?tab=stock')}
	/>

	<EditSalesProductModal
		bind:open={showEditSalesProductModal}
		formData={data.editSalesProductForm}
		product={editingSalesProduct}
		businessId={data.activeBusiness.id}
		linkableItems={data.items}
		recipeSummaries={data.recipeSummaries}
		onClose={() => {
			editingSalesProduct = null;
		}}
	/>

	<DeleteSalesProductModal
		bind:open={showDeleteSalesProductModal}
		product={deletingSalesProduct}
		businessId={data.activeBusiness.id}
		onClose={() => {
			deletingSalesProduct = null;
		}}
	/>
</AppShell>
