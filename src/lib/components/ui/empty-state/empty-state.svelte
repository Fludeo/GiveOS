<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils';

	let {
		title,
		description,
		icon,
		action,
		class: className
	}: {
		title: string;
		description?: string;
		icon?: Snippet;
		action?: Snippet;
		class?: string;
	} = $props();
</script>

<div
	class={cn(
		'flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/50 px-6 py-8 text-center',
		className
	)}
>
	{#if icon}
		<div
			class="mb-2.5 flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"
		>
			{@render icon()}
		</div>
	{/if}
	<p class="text-sm font-semibold text-foreground">{title}</p>
	{#if description}
		<p class="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>
	{/if}
	{#if action}
		<div class="mt-4">
			{@render action()}
		</div>
	{/if}
</div>
