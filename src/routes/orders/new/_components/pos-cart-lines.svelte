<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatCurrency, formatDateTime, type DraftOrderLine } from '../../_components/utils';

	let {
		draftLines,
		isMobileDrawer,
		canToggleLineFulfillment,
		onToggleLineFulfillment,
		canIncrementLine,
		onChangeLineQuantity,
		onRemoveLine
	}: {
		draftLines: DraftOrderLine[];
		isMobileDrawer: boolean;
		canToggleLineFulfillment?: (index: number) => boolean;
		onToggleLineFulfillment?: (index: number) => void;
		canIncrementLine?: (index: number) => boolean;
		onChangeLineQuantity: (index: number, delta: number) => void;
		onRemoveLine: (index: number) => void;
	} = $props();
</script>

<!-- Lista de Ítems en la Comanda -->
{#if draftLines.length === 0}
	<div class="rounded-xl border border-dashed border-border/80 bg-muted/5 p-8 text-center">
		<ShoppingCart class="mx-auto size-8 text-muted-foreground/30" />
		<p class="mt-2 text-sm font-semibold text-foreground">
			La orden está vacía
		</p>
		<p class="text-xs text-muted-foreground">
			Toca un producto a la izquierda para comenzar a cargar la orden.
		</p>
	</div>
{:else}
	<div class="{isMobileDrawer ? 'space-y-2.5' : 'max-h-72 overflow-y-auto space-y-2.5 pr-1'}">
		{#each draftLines as line, idx (line.key)}
			<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2 transition-all hover:border-primary/40">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="font-mono text-xs font-bold text-foreground">
								{line.quantity}×
							</span>
							<h5 class="text-xs font-bold text-foreground truncate">
								{line.productName}
							</h5>
							{#if canToggleLineFulfillment?.(idx) && onToggleLineFulfillment}
								<button
									type="button"
									onclick={() => onToggleLineFulfillment(idx)}
									title="Cambiar entre Stock disponible y JIT (a pedido)"
									class="inline-flex items-center gap-1 rounded border px-2 py-1 sm:px-1.5 sm:py-0.5 text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer {line.fulfillmentType === 'immediate'
										? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
										: 'border-amber-500/30 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'}"
								>
									<span>{line.fulfillmentType === 'immediate' ? 'Stock' : 'JIT'}</span>
									<span class="opacity-60">⇄</span>
								</button>
							{:else if line.fulfillmentType === 'immediate'}
								<span class="rounded bg-emerald-500/15 px-1.5 py-0.2 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
									Venta
								</span>
							{:else}
								<span class="rounded bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-bold text-amber-700 dark:text-amber-300">
									Encargo
								</span>
							{/if}
						</div>

						{#if line.notes}
							<div class="mt-1 flex items-start gap-1 rounded bg-amber-500/15 px-2 py-1 text-[11px] text-amber-900 dark:text-amber-200">
								<span class="font-semibold shrink-0">Nota:</span>
								<span class="italic font-medium">{line.notes}</span>
							</div>
						{/if}

						{#if line.fulfillmentType === 'preorder' && line.deliveryDate}
							<div class="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground font-mono">
								<Calendar class="size-3 text-amber-600 dark:text-amber-400" />
								<span>Entrega: {formatDateTime(line.deliveryDate)}</span>
							</div>
						{/if}
					</div>

					<span class="font-mono text-xs font-bold text-foreground">
						{formatCurrency(line.quantity * line.unitPrice)}
					</span>
				</div>

				<!-- Controles de Cantidad y Eliminar (Área táctil cómoda en mobile) -->
				<div class="flex items-center justify-between border-t border-border/50 pt-2.5">
					<div class="flex items-center">
						<Button
							type="button"
							variant="outline"
							size="icon"
							onclick={() => onChangeLineQuantity(idx, -1)}
							aria-label="Restar 1 unidad"
							class="size-10 sm:size-8 rounded-r-none border-r-0 p-0 text-foreground cursor-pointer"
						>
							<Minus class="size-3.5" />
						</Button>
						<span class="flex h-10 sm:h-8 min-w-10 items-center justify-center border border-input bg-background px-2 font-mono text-xs font-bold">
							{line.quantity}
						</span>
						<Button
							type="button"
							variant="outline"
							size="icon"
							disabled={canIncrementLine ? !canIncrementLine(idx) : false}
							onclick={() => onChangeLineQuantity(idx, 1)}
							aria-label="Sumar 1 unidad"
							title={canIncrementLine && !canIncrementLine(idx) ? 'Stock máximo en mostrador alcanzado' : 'Sumar 1 unidad'}
							class="size-10 sm:size-8 rounded-l-none border-l-0 p-0 text-foreground cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
						>
							<Plus class="size-3.5" />
						</Button>
					</div>

					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="Quitar producto de la orden"
						class="size-10 sm:size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
						onclick={() => onRemoveLine(idx)}
					>
						<Trash2 class="size-4" />
					</Button>
				</div>
			</div>
		{/each}
	</div>
{/if}
