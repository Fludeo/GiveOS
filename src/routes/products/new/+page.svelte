<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import SalesProductWizard from '../_components/sales-product-wizard.svelte';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Nuevo Producto — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="products"
	title="Nuevo Producto"
	description="Crea un producto de venta paso a paso con precios, escalas y variantes."
>
	<SalesProductWizard
		mode="create"
		formData={data.form}
		businessId={data.activeBusiness.id}
		linkableItems={data.items}
		recipeSummaries={data.recipeSummaries}
		productCode={data.nextCode}
	/>
</AppShell>
