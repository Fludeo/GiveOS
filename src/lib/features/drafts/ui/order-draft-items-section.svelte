<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { ChatOrderDraftItem } from '#lib/features/messaging/domain/chat.entity';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';

	interface CatalogProductOption {
		id: string;
		code: string;
		name: string;
		salePrice: number;
	}

	interface Props {
		items: ChatOrderDraftItem[];
		catalogProducts: CatalogProductOption[];
		currencySymbol: string;
		selectedProductToAdd: string;
		onUpdateQty: (index: number, delta: number) => void;
		onRemoveItem: (index: number) => void;
		onUpdateNotes: (index: number, notes: string) => void;
		onAddProduct: () => void;
	}

	let {
		items,
		catalogProducts,
		currencySymbol,
		selectedProductToAdd = $bindable(''),
		onUpdateQty,
		onRemoveItem,
		onUpdateNotes,
		onAddProduct
	}: Props = $props();
</script>

<!-- Productos editables -->
<div class="rounded-xl border border-border bg-background p-3 space-y-2.5">
	<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
		Productos ({items.length})
	</span>

	{#if items.length > 0}
		<div class="divide-y divide-border/40">
			{#each items as item, idx (item.salesProductId + '_' + idx)}
				{@const lineDisplay = extractDraftLineDisplay(item)}
				<div class="py-2.5 space-y-1.5">
					<div class="flex items-center justify-between gap-2">
						<div class="min-w-0 flex-1">
							<span class="font-semibold text-foreground block truncate">
								{lineDisplay.productName}
							</span>
							<span class="text-[10px] text-muted-foreground">
								{currencySymbol}{item.unitPrice.toLocaleString('es-AR')} c/u · Subtotal:
								{currencySymbol}{(item.unitPrice * item.quantity).toLocaleString('es-AR')}
							</span>
						</div>
						<div class="flex items-center gap-1 shrink-0">
							<button
								type="button"
								class="size-8 sm:size-6 flex items-center justify-center rounded border border-border hover:bg-muted cursor-pointer"
								onclick={() => onUpdateQty(idx, -1)}
								aria-label="Restar cantidad"
							>
								<Minus class="size-3.5 sm:size-3" />
							</button>
							<span class="w-6 text-center font-mono font-bold text-xs">{item.quantity}</span>
							<button
								type="button"
								class="size-8 sm:size-6 flex items-center justify-center rounded border border-border hover:bg-muted cursor-pointer"
								onclick={() => onUpdateQty(idx, 1)}
								aria-label="Sumar cantidad"
							>
								<Plus class="size-3.5 sm:size-3" />
							</button>
							<button
								type="button"
								class="size-8 sm:size-6 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer ml-0.5"
								onclick={() => onRemoveItem(idx)}
								aria-label="Quitar producto"
							>
								<Trash2 class="size-3.5 sm:size-3" />
							</button>
						</div>
					</div>

					{#if lineDisplay.optionsSummary}
						<p class="text-[10px] text-primary/90 leading-snug">
							{lineDisplay.optionsSummary}
						</p>
					{/if}

					{#if lineDisplay.missingOptions.length > 0}
						<span class="inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
							Falta: {lineDisplay.missingOptions.join(', ')}
						</span>
					{/if}

					<Input
						type="text"
						value={item.notes ?? ''}
						oninput={(e) => onUpdateNotes(idx, e.currentTarget.value)}
						placeholder="Nota del producto..."
						class="h-8 sm:h-7 text-xs bg-muted/20"
					/>
				</div>
			{/each}
		</div>
	{:else}
		<p class="text-[11px] text-muted-foreground italic">Sin productos agregados aún.</p>
	{/if}

	{#if catalogProducts.length > 0}
		<div class="pt-2 border-t border-border/40 flex items-center gap-1.5">
			<select
				bind:value={selectedProductToAdd}
				class="flex-1 min-w-0 h-10 sm:h-8 rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
			>
				<option value="">+ Agregar producto...</option>
				{#each catalogProducts as prod (prod.id)}
					<option value={prod.id}>
						{prod.name} ({currencySymbol}{prod.salePrice.toLocaleString('es-AR')})
					</option>
				{/each}
			</select>
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-10 sm:h-8 px-3 sm:px-2.5 text-xs shrink-0"
				disabled={!selectedProductToAdd}
				onclick={onAddProduct}
			>
				<Plus class="size-4 sm:size-3.5" />
			</Button>
		</div>
	{/if}
</div>
