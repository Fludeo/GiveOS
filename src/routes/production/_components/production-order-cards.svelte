<script lang="ts">
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import {
		PRODUCTION_ORDER_SOURCE_LABELS,
		PRODUCTION_ORDER_STATUS_LABELS,
		type ProductionOrderWithDetails
	} from '#lib/features/production/domain/production-order.entity';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Factory from '@lucide/svelte/icons/factory';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Play from '@lucide/svelte/icons/play';
	import X from '@lucide/svelte/icons/x';
	import { formatDate, formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		businessId: string;
		orders: ProductionOrderWithDetails[];
		itemsById: Map<string, Item>;
		ordersById: Map<string, ProductionOrderWithDetails>;
		capabilities: OperationalCapabilities;
		onCompleteOrder: (order: ProductionOrderWithDetails) => void;
		onViewRecipe: (itemId: string) => void;
		onOpenManualModal: (itemId?: string, qty?: number) => void;
		onOpenAddStock?: (item: Item, suggestedQty: number) => void;
	}

	let {
		businessId,
		orders,
		itemsById,
		ordersById,
		capabilities,
		onCompleteOrder,
		onViewRecipe,
		onOpenManualModal,
		onOpenAddStock
	}: Props = $props();

	function getParentItemName(order: ProductionOrderWithDetails): string | null {
		if (!order.parentProductionOrderId) return null;
		const parent = ordersById.get(order.parentProductionOrderId);
		return parent?.item?.name ?? null;
	}
</script>

{#snippet orderRowActions(order: ProductionOrderWithDetails)}
	{@const menuItems: ActionMenuItem[] = [
		...(order.item
			? [
					{
						label: 'Ver receta',
						icon: BookOpen,
						onclick: () => onViewRecipe(order.itemId)
					}
				]
			: []),
		...(capabilities.canExecuteProduction && order.status === 'planned'
			? [
					{
						label: 'Iniciar producción',
						icon: Play,
						form: {
							action: '?/startProductionOrder',
							fields: { businessId, id: order.id }
						}
					}
				]
			: []),
		...(capabilities.canCancelProductionOrder
			? [
					{
						label: 'Cancelar orden',
						icon: X,
						variant: 'destructive' as const,
						separatorBefore: true,
						holdToConfirm: true,
						holdDurationMs: 1100,
						holdHintLabel: 'Mantené...',
						form: {
							action: '?/cancelProductionOrder',
							fields: { businessId, id: order.id }
						}
					}
				]
			: [])
	]}
	<div class="flex w-full sm:w-auto items-center justify-end gap-1.5">
		{#if capabilities.canExecuteProduction}
			<Button
				type="button"
				size="sm"
				class="h-10 sm:h-8 flex-1 sm:flex-none gap-1.5 sm:gap-1 px-3.5 sm:px-3 text-xs font-semibold cursor-pointer"
				onclick={() => onCompleteOrder(order)}
			>
				<CheckCircle2 class="size-4 sm:size-3.5" />
				Completar
			</Button>
		{/if}
		{#if menuItems.length > 0}
			<ActionMenu items={menuItems} />
		{/if}
	</div>
{/snippet}

<div class="space-y-3">
	{#each orders as order (order.id)}
		{@const unit = formatUnit(order.item?.baseUnit)}
		{@const parentName = getParentItemName(order)}
		<div class="rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-border/90 space-y-3">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0 space-y-1">
					<div class="flex flex-wrap items-center gap-1.5">
						<Badge variant="outline" class="hidden sm:inline-flex font-mono text-[10px] py-0 px-1.5">N{order.bomDepth}</Badge>
						<Badge
							variant={order.status === 'in_progress' ? 'secondary' : 'outline'}
							class="text-[11px] sm:text-[10px] py-0 px-1.5"
						>
							{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
						</Badge>
						<span class="hidden sm:inline text-[11px] text-muted-foreground">
							{PRODUCTION_ORDER_SOURCE_LABELS[order.source]}
						</span>
						{#if parentName}
							<Badge variant="outline" class="text-[10px] py-0 px-1.5">
								Para {parentName}
							</Badge>
						{:else if order.parentProductionOrderId}
							<Badge variant="outline" class="text-[10px] py-0 px-1.5">Sub-orden</Badge>
						{/if}
					</div>
					<p class="font-bold text-base text-foreground truncate">
						{order.item?.name ?? 'Artículo eliminado'}
					</p>
					<p class="text-xs sm:text-[11px] text-muted-foreground font-mono">
						<span class="hidden sm:inline">{order.item?.code ?? ''} · </span>{#if order.scheduledFor}{formatDate(new Date(order.scheduledFor).toISOString())}{/if}{#if order.notes} · <span class="font-sans">{order.notes}</span>{/if}
					</p>
				</div>

				<div class="flex flex-col items-end gap-1 shrink-0">
					<p class="font-mono text-base sm:text-lg font-bold text-foreground">
						{formatQuantity(order.plannedQuantity)} {unit}
					</p>
					{#if order.readiness.status === 'ready'}
						<span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] sm:text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
							<CheckCircle2 class="size-3" />
							Lista
						</span>
					{:else}
						<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] sm:text-[10px] font-semibold text-amber-800 dark:text-amber-300">
							<AlertTriangle class="size-3" />
							Faltan insumos
						</span>
					{/if}
				</div>
			</div>

			{#if order.readiness.status !== 'ready' && order.readiness.missingComponents.length > 0}
				<div class="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2">
					<span class="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 mr-1">
						Faltan:
					</span>
					{#each order.readiness.missingComponents as missing (missing.itemId)}
						{@const missingItem = itemsById.get(missing.itemId)}
						{@const canLoadMissing =
							Boolean(missingItem && canItemBeBought(missingItem) && capabilities.canManageStock && onOpenAddStock)}
						{@const canMakeMissing =
							Boolean(
								missingItem &&
									canItemBeMade(missingItem) &&
									!isPhantomItem(missingItem) &&
									capabilities.canCreateManualProductionOrder
							)}
						{#if canLoadMissing && missingItem}
							<button
								type="button"
								onclick={() => onOpenAddStock?.(missingItem, missing.shortageQuantity)}
								class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-background px-2.5 py-1 text-xs sm:text-[11px] font-medium text-foreground hover:border-primary hover:bg-primary/5 hover:text-primary transition-colors cursor-pointer"
								title="Cargar stock de este componente"
							>
								<PackagePlus class="size-3 text-primary" />
								<span>{missing.itemName}</span>
								<span class="font-mono font-bold text-amber-700 dark:text-amber-300">
									-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
								</span>
							</button>
						{:else if canMakeMissing && missingItem}
							<button
								type="button"
								onclick={() => onOpenManualModal(missingItem.id, missing.shortageQuantity)}
								class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-background px-2.5 py-1 text-xs sm:text-[11px] font-medium text-foreground hover:border-secondary hover:bg-secondary/5 hover:text-secondary transition-colors cursor-pointer"
								title="Crear orden de producción para este sub-ensamble"
							>
								<Factory class="size-3 text-secondary" />
								<span>{missing.itemName}</span>
								<span class="font-mono font-bold text-amber-700 dark:text-amber-300">
									-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
								</span>
							</button>
						{:else}
							<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-background/80 px-2 py-0.5 text-xs sm:text-[11px] text-muted-foreground">
								<span>{missing.itemName}</span>
								<span class="font-mono font-semibold text-amber-700 dark:text-amber-300">
									-{formatQuantity(missing.shortageQuantity)} {formatUnit(missing.baseUnit)}
								</span>
							</span>
						{/if}
					{/each}
				</div>
			{/if}

			<div class="flex items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
				{@render orderRowActions(order)}
			</div>
		</div>
	{/each}
</div>
