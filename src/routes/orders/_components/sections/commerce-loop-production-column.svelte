<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams } from '#lib/utils/url-params';
	import {
		canItemBeBought,
		canItemBeMade,
		formatUnit,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { OperationalCapabilities } from '#lib/features/businesses/domain/permissions';
	import type {
		MrpOverride,
		MrpProductionRow
	} from '#lib/features/production/domain/mrp-engine';
	import {
		PRODUCTION_ORDER_SOURCE_LABELS,
		PRODUCTION_ORDER_STATUS_LABELS,
		type ProductionOrderWithDetails
	} from '#lib/features/production/domain/production-order.entity';
	import { Button } from '#lib/components/ui/button';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Factory from '@lucide/svelte/icons/factory';
	import PackagePlus from '@lucide/svelte/icons/package-plus';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import { formatQuantity } from '../../../inventory/_components/utils';

	interface Props {
		visibleOnMobile: boolean;
		businessId: string;
		targetDateStr: string;
		includeZeroDemandMinStock: boolean;
		ephemeralForecast: Record<string, number>;
		overrides: Record<string, MrpOverride>;
		pendingPlanRows: MrpProductionRow[];
		countToCreateInPlan: number;
		immediatePlanRows: MrpProductionRow[];
		openOrdersAll: ProductionOrderWithDetails[];
		itemsById: Map<string, Item>;
		ordersById: Map<string, ProductionOrderWithDetails>;
		capabilities: OperationalCapabilities;
		onSetOverrideQty: (itemId: string, qty: number) => void;
		onClearOverride: (itemId: string) => void;
		onResetOverrides: () => void;
		onOpenManualModal: (preselectItemId?: string, preselectQty?: number) => void;
		onOpenAddStockModal: (item: Item, suggestedQty?: number) => void;
		onCompleteOrder: (order: ProductionOrderWithDetails) => void;
		onViewRecipe: (itemId: string) => void;
	}

	let {
		visibleOnMobile,
		businessId,
		targetDateStr,
		includeZeroDemandMinStock,
		ephemeralForecast,
		overrides,
		pendingPlanRows,
		countToCreateInPlan,
		immediatePlanRows,
		openOrdersAll,
		itemsById,
		ordersById,
		capabilities,
		onSetOverrideQty,
		onClearOverride,
		onResetOverrides,
		onOpenManualModal,
		onOpenAddStockModal,
		onCompleteOrder,
		onViewRecipe
	}: Props = $props();

	function getParentItemName(order: ProductionOrderWithDetails): string | null {
		if (!order.parentProductionOrderId) return null;
		return ordersById.get(order.parentProductionOrderId)?.item?.name ?? null;
	}
</script>

<div
	class="space-y-3 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-4 lg:shadow-xs lg:overflow-hidden {visibleOnMobile
		? 'block'
		: 'hidden lg:block'}"
>
	<div class="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
		<div class="flex items-center gap-2 min-w-0">
			<span class="flex size-6 shrink-0 items-center justify-center rounded-lg bg-secondary/15 font-mono text-xs font-bold text-secondary">
				2
			</span>
			<Factory class="size-4 shrink-0 text-secondary" />
			<h3 class="text-sm font-bold text-foreground truncate">Producción</h3>
		</div>

		<div class="flex items-center gap-1.5 shrink-0">
			<span class="rounded-full bg-secondary/15 px-2 py-0.5 font-mono text-[11px] font-bold text-secondary">
				{openOrdersAll.length}
			</span>
			{#if capabilities.canCreateManualProductionOrder}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class="h-7 px-2 gap-1 text-[11px] font-semibold cursor-pointer"
					onclick={() => onOpenManualModal()}
				>
					<Plus class="size-3" />
					<span>Manual</span>
				</Button>
			{/if}
		</div>
	</div>

	<div class="space-y-4 lg:max-h-[580px] lg:overflow-y-auto pr-0.5">
		<!-- Bloque 2A: Por mandar a cola (MRP) -->
		{#if pendingPlanRows.length > 0}
			<div class="space-y-2 rounded-xl border border-secondary/35 bg-secondary/5 p-3">
				<div class="flex items-center justify-between gap-2">
					<span class="text-[11px] font-bold uppercase tracking-wider text-secondary">
						Por mandar a cola ({countToCreateInPlan})
					</span>
					{#if capabilities.canConfirmMrpPlan && countToCreateInPlan > 0}
						<form
							method="POST"
							action="?/confirmMrpPlan"
							use:enhance={({ action }) => {
								preserveActionSearchParams(action);
								return async ({ result }) => {
									if (result.type === 'redirect') {
										await goto(result.location);
										return;
									}
									if (result.type === 'success') {
										onResetOverrides();
										toast.success(
											String((result.data as any)?.message ?? 'Órdenes enviadas a cola')
										);
										await invalidateAll();
									} else if (result.type === 'failure') {
										toast.error(
											'Error',
											String((result.data as any)?.error ?? 'No se pudo confirmar el plan')
										);
									}
								};
							}}
						>
							<input type="hidden" name="businessId" value={businessId} />
							<input type="hidden" name="targetDate" value={targetDateStr} />
							<input
								type="hidden"
								name="includeZeroDemandMinStock"
								value={includeZeroDemandMinStock ? 'true' : 'false'}
							/>
							<input
								type="hidden"
								name="ephemeralForecastJson"
								value={JSON.stringify(ephemeralForecast)}
							/>
							<input type="hidden" name="overridesJson" value={JSON.stringify(overrides)} />
							<Button type="submit" size="sm" variant="secondary" class="h-7 px-2.5 gap-1 text-[11px] font-semibold cursor-pointer">
								<Factory class="size-3" />
								<span>Mandar ({countToCreateInPlan})</span>
							</Button>
						</form>
					{/if}
				</div>

				<div class="space-y-1.5">
					{#each pendingPlanRows as row (row.itemId)}
						{@const unit = formatUnit(row.baseUnit)}
						<div class="rounded-lg border border-border bg-background px-2.5 py-2 text-xs space-y-1.5">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0">
									<div class="flex items-center gap-1.5">
										<Badge variant="outline" class="font-mono text-[9px] py-0 px-1">
											N{row.bomDepth}
										</Badge>
										<span class="font-bold text-foreground truncate">{row.name}</span>
									</div>
									<p class="text-[10px] text-muted-foreground font-mono mt-0.5">
										Stock {formatQuantity(row.usableStock)} · Cola {formatQuantity(row.inProgress)} · Falta {formatQuantity(row.rawShortage)}
									</p>
								</div>

								<div class="flex items-center gap-1 shrink-0">
									<input
										type="number"
										step="any"
										min="0"
										value={row.plannedQuantity}
										oninput={(e) => onSetOverrideQty(row.itemId, Number((e.currentTarget as HTMLInputElement).value))}
										class="h-7 w-16 rounded-md border border-input bg-background px-1.5 text-right font-mono text-xs font-bold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
									/>
									<span class="text-[10px] text-muted-foreground font-mono">{unit}</span>
								</div>
							</div>

							{#if row.suggestedQuantity !== row.rawShortage || row.hasOverride}
								<div class="flex items-center gap-1.5 pt-1 border-t border-border/50">
									{#if row.rawShortage > 0}
										<button
											type="button"
											onclick={() => onSetOverrideQty(row.itemId, row.rawShortage)}
											class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
										>
											Exacto ({formatQuantity(row.rawShortage)})
										</button>
									{/if}
									{#if row.suggestedQuantity !== row.rawShortage}
										<button
											type="button"
											onclick={() => onClearOverride(row.itemId)}
											class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
										>
											Tanda ({formatQuantity(row.suggestedQuantity)})
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Bloque 2B: Cola activa Bottom-Up -->
		<div class="space-y-2">
			<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-0.5">
				Cola activa Bottom-Up ({openOrdersAll.length})
			</span>
			{#if openOrdersAll.length === 0}
				<div class="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border py-6 px-3 text-center text-muted-foreground">
					<CheckCircle2 class="size-5 text-emerald-500/80" />
					<span class="text-xs font-semibold text-foreground">Sin órdenes en cola</span>
					<span class="text-[11px]">Mandá el plan arriba o creá una orden manual.</span>
				</div>
			{:else}
				{#each openOrdersAll as order (order.id)}
					{@const unit = formatUnit(order.item?.baseUnit)}
					{@const parentName = getParentItemName(order)}
					{@const orderMenuItems: ActionMenuItem[] = [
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
					<div class="rounded-2xl lg:rounded-xl border border-border bg-card lg:bg-background p-4 lg:p-3 space-y-2.5 lg:space-y-2 text-sm lg:text-xs shadow-2xs lg:shadow-none">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-1 mb-1 lg:mb-0.5">
									<Badge variant="outline" class="hidden sm:inline-flex font-mono text-[9px] py-0 px-1">
										N{order.bomDepth}
									</Badge>
									<Badge
										variant={order.status === 'in_progress' ? 'secondary' : 'outline'}
										class="text-[10px] lg:text-[9px] py-0 px-1.5 lg:px-1"
									>
										{PRODUCTION_ORDER_STATUS_LABELS[order.status]}
									</Badge>
									<span class="hidden sm:inline text-[10px] text-muted-foreground">
										{PRODUCTION_ORDER_SOURCE_LABELS[order.source]}
									</span>
								</div>
								<p class="text-base lg:text-xs font-bold text-foreground truncate">
									{order.item?.name ?? 'Artículo eliminado'}
								</p>
								{#if parentName}
									<p class="text-xs lg:text-[10px] text-muted-foreground truncate">
										Para <span class="font-semibold text-foreground">{parentName}</span>
									</p>
								{/if}
							</div>
							<p class="font-mono text-base lg:text-sm font-bold shrink-0">
								{formatQuantity(order.plannedQuantity)} {unit}
							</p>
						</div>

						{#if order.readiness.status === 'ready'}
							<span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-xs lg:text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
								<CheckCircle2 class="size-3.5 lg:size-3" />
								Lista
							</span>
						{:else}
							<div class="flex flex-wrap items-center gap-1.5 lg:gap-1">
								{#each order.readiness.missingComponents as missing (missing.itemId)}
									{@const missingItem = itemsById.get(missing.itemId)}
									{#if missingItem && canItemBeBought(missingItem) && capabilities.canManageStock}
										<button
											type="button"
											onclick={() => onOpenAddStockModal(missingItem, missing.shortageQuantity)}
											class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs lg:text-[10px] font-medium text-amber-800 dark:text-amber-300 hover:border-primary hover:text-primary cursor-pointer"
											title="Cargar stock faltante"
										>
											<PackagePlus class="size-3 lg:size-2.5" />
											<span>{missing.itemName} -{formatQuantity(missing.shortageQuantity)}</span>
										</button>
									{:else if missingItem && canItemBeMade(missingItem) && !isPhantomItem(missingItem) && capabilities.canCreateManualProductionOrder}
										<button
											type="button"
											onclick={() => onOpenManualModal(missingItem.id, missing.shortageQuantity)}
											class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs lg:text-[10px] font-medium text-amber-800 dark:text-amber-300 hover:border-secondary hover:text-secondary cursor-pointer"
											title="Crear sub-orden"
										>
											<Factory class="size-3 lg:size-2.5" />
											<span>{missing.itemName} -{formatQuantity(missing.shortageQuantity)}</span>
										</button>
									{:else}
										<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs lg:text-[10px] text-amber-800 dark:text-amber-300">
											{missing.itemName} -{formatQuantity(missing.shortageQuantity)}
										</span>
									{/if}
								{/each}
							</div>
						{/if}

						<div class="flex items-center justify-end gap-1.5 pt-2 lg:pt-1.5 border-t border-border/50">
							{#if capabilities.canExecuteProduction}
								<Button
									type="button"
									size="sm"
									class="h-9 lg:h-7 flex-1 lg:flex-none px-3 lg:px-2 gap-1.5 lg:gap-1 text-xs lg:text-[11px] font-semibold cursor-pointer"
									onclick={() => onCompleteOrder(order)}
								>
									<CheckCircle2 class="size-4 lg:size-3" />
									<span>Completar</span>
								</Button>
							{/if}
							{#if orderMenuItems.length > 0}
								<ActionMenu items={orderMenuItems} />
							{/if}
						</div>
					</div>
				{/each}
			{/if}
		</div>

		<!-- Bloque 2C: Al momento / Uso inmediato -->
		{#if immediatePlanRows.length > 0}
			<div class="space-y-1.5 pt-2 border-t border-border/60">
				<span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
					<Sparkles class="size-3" />
					Al momento / Sin stock previo ({immediatePlanRows.length})
				</span>
				{#each immediatePlanRows as imm (imm.itemId)}
					<div class="flex items-center justify-between gap-2 rounded-lg border border-secondary/30 bg-secondary/5 px-2.5 py-1.5 text-[11px]">
						<span class="font-semibold text-foreground truncate">{imm.name}</span>
						<span class="font-mono font-bold text-secondary shrink-0">
							{formatQuantity(imm.grossDemand)} {formatUnit(imm.baseUnit)}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
