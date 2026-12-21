<script lang="ts">
	import {
		REPLENISHMENT_MODE_CONFIG,
		type ReplenishmentMode
	} from '../domain/item.entity';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Factory from '@lucide/svelte/icons/factory';
	import Repeat from '@lucide/svelte/icons/repeat';

	let {
		mode,
		short = false,
		class: className = ''
	}: {
		mode: ReplenishmentMode;
		short?: boolean;
		class?: string;
	} = $props();

	const config = $derived(REPLENISHMENT_MODE_CONFIG[mode] ?? REPLENISHMENT_MODE_CONFIG.buy);
</script>

<span
	class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap {config.badgeClass} {className}"
>
	{#if mode === 'buy'}
		<ShoppingCart class="size-3.5 shrink-0" />
	{:else if mode === 'make'}
		<Factory class="size-3.5 shrink-0" />
	{:else}
		<Repeat class="size-3.5 shrink-0" />
	{/if}
	<span>{short ? config.shortLabel : config.label}</span>
</span>
