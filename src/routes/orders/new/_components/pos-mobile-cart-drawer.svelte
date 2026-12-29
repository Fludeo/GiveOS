<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { formatCurrency } from '../../_components/utils';

	let {
		open = $bindable(false),
		lineCount,
		totalUnits,
		totalAmount,
		errorMessage = null,
		onClearOrder,
		children
	}: {
		open?: boolean;
		lineCount: number;
		totalUnits: number;
		totalAmount: number;
		errorMessage?: string | null;
		onClearOrder: () => void;
		children: Snippet;
	} = $props();
</script>

<!-- Versión Mobile: Barra Inferior Fija de Carrito (sin colisión con Dock) -->
{#if lineCount > 0}
	<div
		class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-6px_24px_-6px_rgba(0,0,0,0.15)] lg:hidden"
	>
		<button
			type="button"
			onclick={() => (open = true)}
			class="flex w-full items-center justify-between rounded-2xl bg-primary p-3.5 text-primary-foreground shadow-md transition-all active:scale-[0.98] cursor-pointer"
		>
			<div class="flex items-center gap-3">
				<div class="relative flex size-10 items-center justify-center rounded-xl bg-white/20">
					<ShoppingCart class="size-5" />
					<span class="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-destructive text-[11px] font-bold text-white shadow-xs">
						{totalUnits}
					</span>
				</div>
				<div class="text-left">
					<p class="text-[11px] font-medium text-primary-foreground/85">
						{lineCount} {lineCount === 1 ? 'producto' : 'productos'} en la orden
					</p>
					<p class="font-mono text-base font-bold leading-none">{formatCurrency(totalAmount)}</p>
				</div>
			</div>
			<div class="flex items-center gap-1.5 font-bold text-xs bg-white/20 px-3 py-2 rounded-xl">
				<span>Ver Orden</span>
				<ChevronUp class="size-4" />
			</div>
		</button>
	</div>
{/if}

<!-- Versión Mobile: Drawer / Modal Deslizable de la Comanda -->
{#if open}
	<div class="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
		<!-- Backdrop -->
		<button
			type="button"
			class="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity cursor-default"
			onclick={() => (open = false)}
			aria-label="Cerrar carrito"
		></button>

		<!-- Panel Drawer -->
		<div class="relative z-10 max-h-[92dvh] flex flex-col rounded-t-3xl border-t border-border bg-card px-5 pt-5 pb-0 shadow-2xl overflow-hidden">
			<div class="flex items-center justify-between pb-3 border-b border-border">
				<div class="flex items-center gap-2">
					<ShoppingCart class="size-5 text-primary" />
					<h3 class="text-base font-bold text-foreground">Orden de Compra</h3>
					<div class="flex items-center gap-1.5">
						<span class="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
							{lineCount} {lineCount === 1 ? 'producto' : 'productos'}
						</span>
						{#if lineCount > 0}
							<button
								type="button"
								onclick={onClearOrder}
								class="inline-flex items-center gap-1 rounded-lg border border-destructive/20 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition-all cursor-pointer active:scale-95"
								title="Vaciar comanda completa"
							>
								<Trash2 class="size-3" />
								<span>Vaciar</span>
							</button>
						{/if}
					</div>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 cursor-pointer"
					onclick={() => (open = false)}
				>
					<X class="size-5" />
				</Button>
			</div>

			{#if errorMessage}
				<div class="mt-3 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
					<AlertTriangle class="size-4 shrink-0" />
					<p class="text-xs font-semibold">{errorMessage}</p>
				</div>
			{/if}

			{@render children()}
		</div>
	</div>
{/if}
