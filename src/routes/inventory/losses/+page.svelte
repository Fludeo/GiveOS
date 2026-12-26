<script lang="ts">
	import type { PageData } from './$types';
	import LossesSection from '../_components/sections/losses-section.svelte';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Mermas — {data.activeBusiness.name}</title>
</svelte:head>

<LossesSection
	stockLosses={data.stockLosses}
	monthlyLossSummary={data.monthlyLossSummary}
/>
