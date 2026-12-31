<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import type { WithElementRef } from '#lib/utils';
	import { cn } from '#lib/utils';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		...restProps
	}: WithElementRef<HTMLTextareaAttributes, HTMLTextAreaElement> = $props();
</script>

<textarea
	bind:this={ref}
	bind:value
	class={cn(
		'flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base sm:text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
		className
	)}
	{...restProps}
></textarea>
