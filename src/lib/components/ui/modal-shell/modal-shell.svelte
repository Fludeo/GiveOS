<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade, fly } from 'svelte/transition';

	type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';

	const SIZE_CLASSES: Record<ModalSize, string> = {
		sm: 'sm:max-w-sm',
		md: 'sm:max-w-md',
		lg: 'sm:max-w-lg',
		xl: 'sm:max-w-xl',
		'2xl': 'sm:max-w-2xl',
		'3xl': 'sm:max-w-3xl'
	};

	const FOCUSABLE_SELECTOR =
		'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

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

	let panelEl = $state<HTMLDivElement | null>(null);

	function getFocusableElements(container: HTMLElement): HTMLElement[] {
		return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
			(el) => el.offsetParent !== null || el.getClientRects().length > 0
		);
	}

	$effect(() => {
		if (!open || typeof document === 'undefined') return;
		const previousActive =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;

		queueMicrotask(() => {
			if (!panelEl || panelEl.contains(document.activeElement)) return;
			const autofocusTarget = panelEl.querySelector<HTMLElement>('[autofocus]');
			if (autofocusTarget) {
				autofocusTarget.focus({ preventScroll: true });
			} else {
				panelEl.focus({ preventScroll: true });
			}
		});

		return () => {
			if (previousActive && previousActive.isConnected) {
				previousActive.focus({ preventScroll: true });
			}
		};
	});

	function handleClose() {
		if (!closeDisabled) {
			onClose?.();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape' && !closeDisabled && onClose) {
			e.preventDefault();
			onClose();
			return;
		}
		if (e.key === 'Tab' && panelEl) {
			const focusable = getFocusableElements(panelEl);
			if (focusable.length === 0) {
				e.preventDefault();
				panelEl.focus({ preventScroll: true });
				return;
			}
			const first = focusable[0];
			const last = focusable[focusable.length - 1];
			const active = document.activeElement as HTMLElement | null;
			if (e.shiftKey) {
				if (!active || active === first || active === panelEl || !panelEl.contains(active)) {
					e.preventDefault();
					last.focus();
				}
			} else if (!active || active === last || !panelEl.contains(active)) {
				e.preventDefault();
				first.focus();
			}
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		transition:fade={{ duration: 150 }}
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
			bind:this={panelEl}
			tabindex="-1"
			transition:fly={{ y: 12, duration: 180 }}
			class="relative z-10 flex max-h-[92dvh] w-full max-w-full {SIZE_CLASSES[size]} flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl focus:outline-none {panelClass}"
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
