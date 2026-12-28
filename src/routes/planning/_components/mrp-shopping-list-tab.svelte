<script lang="ts">
	import { formatUnit, type Item } from '#lib/features/items/domain/item.entity';
	import type { MrpShoppingRow } from '#lib/features/production/domain/mrp-engine';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import { Card, CardContent } from '#lib/components/ui/card';
	import Factory from '@lucide/svelte/icons/factory';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import { formatMoney, formatNum } from './mrp-format';

	interface Props {
		shoppingList: MrpShoppingRow[];
		itemsById: Map<string, Item>;
		canViewCosts: boolean;
		canManageStock: boolean;
		onToggleModeOverride: (itemId: string, nextMode: 'buy' | 'make') => void;
		onOpenAddStock?: (item: Item, suggestedQty: number) => void;
	}

	let {
		shoppingList,
		itemsById,
		canViewCosts,
		canManageStock,
		onToggleModeOverride,
		onOpenAddStock
	}: Props = $props();
</script>

<Card class="border-0 bg-transparent shadow-none md:border md:bg-card md:shadow-xs">
	<CardContent class="p-0 md:p-6 md:pt-5 space-y-3">
		{#if shoppingList.length === 0}
			<div class="rounded-2xl md:rounded-xl border border-dashed border-border bg-card md:bg-transparent p-10 text-center">
				<ShoppingCart class="mx-auto size-9 text-muted-foreground/50" />
				<p class="mt-2.5 text-sm font-semibold text-foreground">
					No hay artículos para comprar
				</p>
				<p class="mt-1 text-xs text-muted-foreground">
					Tu stock útil cubre toda la demanda proyectada para el rango elegido.
				</p>
			</div>
		{:else}
			<!-- Mobile cards -->
			<div class="space-y-3 md:hidden">
				{#each shoppingList as row (row.itemId)}
					{@const unit = formatUnit(row.baseUnit)}
					{@const roundedUp = row.purchaseQuantity > row.plannedQuantity + 0.001}
					{@const fullItem = itemsById.get(row.itemId)}
					{@const shopMenuItems: ActionMenuItem[] = row.canToggleMode
						? [
								{
									label: 'Cambiar a producir',
									icon: Factory,
									onclick: () => onToggleModeOverride(row.itemId, 'make')
								}
							]
						: []}
					<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs space-y-3">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="font-bold text-base text-foreground truncate">{row.name}</p>
								<p class="text-xs font-mono text-muted-foreground">
									Falta {formatNum(row.rawShortage)} {unit}
								</p>
							</div>
							<div class="text-right shrink-0">
								<p class="font-mono text-base font-bold text-foreground">
									{formatNum(row.purchaseQuantity)} {unit}
									{#if roundedUp}
										<Badge variant="outline" class="ml-1 text-[10px] py-0 px-1">↑ un.</Badge>
									{/if}
								</p>
								{#if canViewCosts}
									<p class="font-mono text-xs text-muted-foreground">
										{formatMoney(row.estimatedCost)}
									</p>
								{/if}
							</div>
						</div>
						{#if shopMenuItems.length > 0 || (canManageStock && fullItem && onOpenAddStock)}
							<div class="flex items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
								{#if canManageStock && fullItem && onOpenAddStock}
									<Button
										type="button"
										variant="outline"
										size="sm"
										class="h-10 flex-1 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
										onclick={() => onOpenAddStock(fullItem, row.purchaseQuantity)}
									>
										<PackagePlus class="size-4" />
										Cargar compra
									</Button>
								{/if}
								{#if shopMenuItems.length > 0}
									<ActionMenu items={shopMenuItems} />
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>

			<!-- Desktop table -->
			<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
				<table class="w-full text-left text-xs">
					<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
						<tr>
							<th class="py-2.5 px-3">Artículo</th>
							<th class="py-2.5 px-3 text-right">Faltante exacto</th>
							<th class="py-2.5 px-3 text-right">A comprar</th>
							{#if canViewCosts}
								<th class="py-2.5 px-3 text-right">Costo est.</th>
							{/if}
							<th class="py-2.5 px-3 text-right">Acciones</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border/60">
						{#each shoppingList as row (row.itemId)}
							{@const unit = formatUnit(row.baseUnit)}
							{@const roundedUp = row.purchaseQuantity > row.plannedQuantity + 0.001}
							{@const fullItem = itemsById.get(row.itemId)}
							<tr>
								<td class="py-2.5 px-3">
									<p class="font-medium text-foreground">{row.name}</p>
									<p class="text-[10px] font-mono text-muted-foreground">{row.code}</p>
								</td>
								<td class="py-2.5 px-3 text-right font-mono text-muted-foreground">
									{formatNum(row.rawShortage)} {unit}
								</td>
								<td class="py-2.5 px-3 text-right font-mono font-bold">
									{formatNum(row.purchaseQuantity)} {unit}
									{#if roundedUp}
										<Badge
											variant="outline"
											class="ml-1 text-[9px] py-0 px-1"
											title="Redondeado a unidades enteras solo para comprar."
										>↑ un.</Badge>
									{/if}
								</td>
								{#if canViewCosts}
									<td class="py-2.5 px-3 text-right font-mono">
										{formatMoney(row.estimatedCost)}
									</td>
								{/if}
								<td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
									{#if row.canToggleMode}
										<Button
											type="button"
											variant="secondary"
											size="sm"
											class="h-7 px-2 text-[10px] cursor-pointer"
											onclick={() => onToggleModeOverride(row.itemId, 'make')}
										>
											→ Producir
										</Button>
									{/if}
									{#if canManageStock && fullItem && onOpenAddStock}
										<Button
											type="button"
											variant="outline"
											size="sm"
											class="h-7 gap-1 px-2 text-[10px] cursor-pointer"
											onclick={() => onOpenAddStock(fullItem, row.purchaseQuantity)}
										>
											<PackagePlus class="size-3" />
											Cargar compra
										</Button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="text-[11px] text-muted-foreground">
				Las cantidades en unidades (<strong>un</strong>) se redondean hacia arriba recién acá para facilitar la compra sin inflar consumos intermedios.
			</p>
		{/if}
	</CardContent>
</Card>
