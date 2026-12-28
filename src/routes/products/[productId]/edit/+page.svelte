<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import SalesProductWizard from '../../_components/sales-product-wizard.svelte';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Editar {data.product.name} — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="products"
	title={`Editar "${data.product.name}"`}
	description="Actualiza los datos, precios, escalas y variantes del producto."
>
	<SalesProductWizard
		mode="edit"
		formData={data.form}
		businessId={data.activeBusiness.id}
		linkableItems={data.items}
		recipeSummaries={data.recipeSummaries}
		productCode={data.product.code}
		product={data.product}
	/>
</AppShell>
