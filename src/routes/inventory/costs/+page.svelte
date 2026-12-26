<script lang="ts">
	import type { PageData } from './$types';
	import OperationalCostsSection from '../_components/sections/operational-costs-section.svelte';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Costos Operativos — {data.activeBusiness.name}</title>
</svelte:head>

<OperationalCostsSection
	businessId={data.activeBusiness.id}
	businessName={data.activeBusiness.name}
	savedCosts={data.activeBusiness.settings?.operationalCosts}
/>
