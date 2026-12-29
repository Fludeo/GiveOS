<script lang="ts">
	import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	let {
		orders,
		selectedIds,
		selectedCount,
		totalUnits,
		showOrdersList = $bindable(false),
		onToggleOrder,
		onToggleAll
	}: {
		orders: OrderWithItems[];
		selectedIds: string[];
		selectedCount: number;
		totalUnits: number;
		showOrdersList?: boolean;
		onToggleOrder: (id: string) => void;
		onToggleAll: () => void;
	} = $props();
</script>

<!-- Selección de Pedidos (solo muestra checkboxes si son varios pedidos) -->
{#if orders.length === 1}
	{@const singleOrder = orders[0]}
	{@const pendingItems = singleOrder.items.filter((i) => i.status === 'pending_delivery')}
	<div class="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 text-xs">
		<div class="flex items-center gap-2.5 min-w-0">
			<span class="rounded bg-primary/10 px-2 py-0.5 font-mono font-bold text-primary shrink-0">
				{singleOrder.orderNumber}
			</span>
			<span class="font-semibold text-foreground truncate">
				{singleOrder.customerName}
			</span>
		</div>
		<span class="font-mono text-xs font-medium text-muted-foreground shrink-0">
			{pendingItems.reduce((acc, i) => acc + i.quantity, 0)} u. en total
		</span>
	</div>
{:else}
	<div class="rounded-xl border border-border bg-muted/20">
		<div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
			<div class="flex items-center gap-2 min-w-0">
				<span class="font-semibold text-foreground">
					{selectedCount} de {orders.length} pedidos seleccionados
				</span>
				<span class="font-mono text-[11px] text-muted-foreground hidden sm:inline">
					· {totalUnits} u.
				</span>
			</div>
			<button
				type="button"
				onclick={() => (showOrdersList = !showOrdersList)}
				class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
			>
				<span>{showOrdersList ? 'Ocultar' : 'Cambiar'}</span>
				<ChevronDown class="size-3.5 transition-transform {showOrdersList ? 'rotate-180' : ''}" />
			</button>
		</div>

		{#if showOrdersList}
			<div class="border-t border-border/70 p-2.5 space-y-1.5">
				<div class="flex justify-end px-1">
					<button
						type="button"
						onclick={onToggleAll}
						class="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
					>
						{selectedIds.length === orders.length ? 'Desmarcar todos' : 'Seleccionar todos'}
					</button>
				</div>
				<div class="max-h-36 space-y-1 overflow-y-auto">
					{#each orders as order (order.id)}
						{@const isChecked = selectedIds.includes(order.id)}
						{@const pendingItems = order.items.filter((i) => i.status === 'pending_delivery')}
						<label
							class="flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer {isChecked
								? 'border-primary/40 bg-card shadow-2xs'
								: 'border-transparent bg-transparent opacity-60 hover:bg-card/50'}"
						>
							<div class="flex items-center gap-2 min-w-0">
								<input
									type="checkbox"
									checked={isChecked}
									onchange={() => onToggleOrder(order.id)}
									class="size-3.5 rounded border-border text-primary focus:ring-primary cursor-pointer"
								/>
								<span class="font-mono font-bold text-foreground shrink-0">
									{order.orderNumber}
								</span>
								<span class="font-medium text-foreground truncate">
									{order.customerName}
								</span>
							</div>
							<span class="font-mono text-[11px] text-muted-foreground shrink-0">
								{pendingItems.reduce((acc, i) => acc + i.quantity, 0)} u.
							</span>
						</label>
					{/each}
				</div>
			</div>
		{/if}
	</div>
{/if}
