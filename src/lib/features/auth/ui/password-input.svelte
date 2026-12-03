<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import { cn } from '#lib/utils';

	interface Props extends Omit<HTMLInputAttributes, 'type' | 'value'> {
		value?: string;
		class?: string;
	}

	let {
		value = $bindable(''),
		class: className = '',
		...restProps
	}: Props = $props();

	let visible = $state(false);
</script>

<div class="relative flex items-center">
	<input
		type={visible ? 'text' : 'password'}
		bind:value
		class={cn(
			'flex h-11 sm:h-10 w-full rounded-md border border-input bg-transparent px-3 pr-11 py-1 text-base sm:text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
			className
		)}
		{...restProps}
	/>
	<button
		type="button"
		tabindex={-1}
		onclick={() => (visible = !visible)}
		aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
		title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
		class="absolute right-1 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground cursor-pointer"
	>
		{#if visible}
			<EyeOff class="size-4.5" />
		{:else}
			<Eye class="size-4.5" />
		{/if}
	</button>
</div>
