<script lang="ts">
	import type { Snippet } from 'svelte';

	type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';

	const SIZE_CLASSES: Record<ModalSize, string> = {
		sm: 'sm:max-w-sm',
		md: 'sm:max-w-md',
		lg: 'sm:max-w-lg',
		xl: 'sm:max-w-xl',
		'2xl': 'sm:max-w-2xl',
		'3xl': 'sm:max-w-3xl'
	};

	let {
		open,
		onClose,
		closeDisabled = false,
		size = 'md',
		zIndexClass = 'z-50',
		labelledBy,
		ariaLabel,
		closeLabel = 'Cerrar',
		panelClass = '',
		header,
		footer,
		children
	}: {
		open: boolean;
		onClose?: () => void;
		closeDisabled?: boolean;
		size?: ModalSize;
		zIndexClass?: string;
		labelledBy?: string;
		ariaLabel?: string;
		closeLabel?: string;
		panelClass?: string;
		header?: Snippet;
		footer?: Snippet;
		children: Snippet;
	} = $props();

	function handleClose() {
		if (!closeDisabled) {
			onClose?.();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !closeDisabled && onClose) {
			e.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 {zIndexClass} flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby={labelledBy}
		aria-label={ariaLabel}
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label={closeLabel}
			onclick={handleClose}
		></button>

		<div
			class="relative z-10 flex max-h-[92dvh] w-full max-w-full {SIZE_CLASSES[size]} flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl {panelClass}"
		>
			{#if header}
				{@render header()}
			{/if}

			{@render children()}

			{#if footer}
				{@render footer()}
			{/if}
		</div>
	</div>
{/if}
