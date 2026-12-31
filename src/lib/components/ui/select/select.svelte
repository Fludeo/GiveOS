<script lang="ts">
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import type { WithElementRef } from '#lib/utils';
	import { cn } from '#lib/utils';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLSelectAttributes, HTMLSelectElement> = $props();
</script>

<select
	bind:this={ref}
	bind:value
	class={cn(
		'flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</select>
