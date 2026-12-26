<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams } from '#lib/utils/url-params';
	import {
		canItemBeMade,
		formatUnit,
		isPhantomItem,
		roundStockQty,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import { calculateMrp } from '#lib/features/production/domain/mrp-engine';
	import type { ProductionOrderWithDetails } from '#lib/features/production/domain/production-order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import Factory from '@lucide/svelte/icons/factory';
	import X from '@lucide/svelte/icons/x';
	import { formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		open: boolean;
		businessId: string;
		items: Item[];
		recipeLines: RecipeLine[];
		openProductionOrders: ProductionOrderWithDetails[];
		initialItemId?: string | null;
		initialQty?: number | null;
		onClose?: () => void;
	}

	let {
		open = $bindable(false),
		businessId,
		items,
		recipeLines,
		openProductionOrders,
		initialItemId = null,
		initialQty = null,
		onClose
	}: Props = $props();

	const makableItems = $derived(items.filter((i) => canItemBeMade(i) && !isPhantomItem(i)));

	let manualItemId = $state('');
	let manualQty = $state(1);
	let manualScheduledFor = $state(new Date().toISOString().slice(0, 10));
	let manualNotes = $state('');
	let generateSubOrders = $state(true);
	let wasOpen = $state(false);

	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			const target =
				(initialItemId ? makableItems.find((i) => i.id === initialItemId) : null) ??
				makableItems[0] ??
				null;
			manualItemId = target?.id ?? '';
			manualQty =
				initialQty !== null && initialQty !== undefined && initialQty > 0
					? roundStockQty(initialQty)
					: (target?.yieldQuantity ?? 1);
			manualScheduledFor = new Date().toISOString().slice(0, 10);
			manualNotes = '';
			generateSubOrders = true;
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	function close() {
		open = false;
		onClose?.();
	}

	const selectedManualItem = $derived(
		manualItemId ? (makableItems.find((i) => i.id === manualItemId) ?? null) : null
	);

	const manualPreview = $derived.by(() => {
		if (!open || !manualItemId || !manualQty || manualQty <= 0) {
			return null;
		}
		const targetDate = manualScheduledFor
			? new Date(`${manualScheduledFor}T23:59:59`)
			: new Date();
		const plan = calculateMrp({
			items,
			recipeLines,
			salesProducts: [],
			preorderItems: [],
			ephemeralForecast: {},
			manualItemDemands: [{ itemId: manualItemId, quantity: Number(manualQty) }],
			openProductionOrders,
			targetDate: Number.isNaN(targetDate.getTime()) ? new Date() : targetDate,
			overrides: {
				[manualItemId]: { quantity: Number(manualQty), mode: 'make' }
			}
		});
		return {
			subOrders: plan.productionRows.filter(
				(r) => r.itemId !== manualItemId && r.plannedQuantity > 0
			),
			shoppingList: plan.shoppingList
		};
	});
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div class="flex max-h-[92vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl">
			<div class="flex items-start justify-between gap-3 border-b border-border p-5">
				<div class="flex items-start gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
						<Factory class="size-5" />
					</div>
					<div>
						<h3 class="text-lg font-bold leading-tight">Nueva orden de producción manual</h3>
						<p class="text-xs text-muted-foreground mt-0.5">
							Calcula automáticamente sub-ensambles y compras faltantes según stock y órdenes abiertas.
						</p>
					</div>
				</div>
				<Button type="button" variant="ghost" size="icon" class="size-8 shrink-0" onclick={close}>
					<X class="size-4" />
				</Button>
			</div>
			<form
				method="POST"
				action="?/createManualProductionOrder"
				use:enhance={({ action }) => {
					preserveActionSearchParams(action);
					return async ({ result }) => {
						if (result.type === 'redirect') {
							await goto(result.location);
							return;
						}
						if (result.type === 'success') {
							toast.success(String((result.data as any)?.message ?? 'Orden creada'));
							await invalidateAll();
							close();
						} else if (result.type === 'failure') {
							toast.error(
								'Error',
								String((result.data as any)?.error ?? 'No se pudo crear la orden')
							);
						} else if (result.type === 'error') {
							toast.error('Error', 'Ocurrió un error inesperado al crear la orden');
						}
					};
				}}
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" value={businessId} />
				<div class="flex-1 overflow-y-auto p-5 space-y-4">
					<div class="space-y-1.5">
						<Label for="manual-po-item">Artículo a producir</Label>
						<select
							id="manual-po-item"
							name="itemId"
							bind:value={manualItemId}
							class="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							required
						>
							{#each makableItems as it (it.id)}
								<option value={it.id}>[{it.code}] {it.name} ({formatUnit(it.baseUnit)})</option>
							{/each}
						</select>
					</div>

					<div class="grid grid-cols-2 gap-3">
						<div class="space-y-1.5">
							<Label for="manual-po-qty">Cantidad</Label>
							<Input
								id="manual-po-qty"
								name="quantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={manualQty}
								class="font-mono"
								required
							/>
							{#if selectedManualItem && selectedManualItem.yieldQuantity > 0}
								<div class="flex items-center gap-1 pt-0.5">
									{#each [1, 2, 3] as mult (mult)}
										<button
											type="button"
											onclick={() => (manualQty = selectedManualItem.yieldQuantity * mult)}
											class="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
										>
											{mult}× ({formatQuantity(selectedManualItem.yieldQuantity * mult)})
										</button>
									{/each}
								</div>
							{/if}
						</div>
						<div class="space-y-1.5">
							<Label for="manual-po-date">Fecha programada</Label>
							<Input
								id="manual-po-date"
								name="scheduledFor"
								type="date"
								bind:value={manualScheduledFor}
							/>
						</div>
					</div>

					{#if manualPreview && manualPreview.subOrders.length > 0}
						<div class="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-2">
							<p class="text-xs font-bold text-amber-900 dark:text-amber-300">
								Sub-ensambles faltantes detectados ({manualPreview.subOrders.length})
							</p>
							<ul class="space-y-1 text-xs">
								{#each manualPreview.subOrders as sub (sub.itemId)}
									<li class="flex justify-between font-mono">
										<span>{sub.name}</span>
										<span class="font-bold">
											{formatQuantity(sub.plannedQuantity)} {formatUnit(sub.baseUnit)}
										</span>
									</li>
								{/each}
							</ul>
							<label class="flex items-start gap-2 pt-2 border-t border-amber-500/20 text-xs cursor-pointer">
								<input
									type="checkbox"
									name="generateSubOrders"
									bind:checked={generateSubOrders}
									class="mt-0.5 size-4 accent-primary"
								/>
								<div>
									<span class="font-semibold block">Generar también las sub-órdenes faltantes</span>
									<span class="text-[11px] text-muted-foreground">
										Las sub-órdenes se encolan antes que esta orden (Bottom-Up) para preparar las bases primero.
									</span>
								</div>
							</label>
						</div>
					{:else}
						<input type="hidden" name="generateSubOrders" value="false" />
					{/if}

					{#if manualPreview && manualPreview.shoppingList.length > 0}
						<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5">
							<p class="text-xs font-semibold text-foreground">
								Artículos a comprar faltantes (informativo)
							</p>
							<ul class="space-y-1 text-[11px] text-muted-foreground">
								{#each manualPreview.shoppingList as buy (buy.itemId)}
									<li class="flex justify-between font-mono">
										<span>{buy.name}</span>
										<span>{formatQuantity(buy.purchaseQuantity)} {formatUnit(buy.baseUnit)}</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}

					<div class="space-y-1.5">
						<Label for="manual-po-notes">Notas (opcional)</Label>
						<Input
							id="manual-po-notes"
							name="notes"
							bind:value={manualNotes}
							placeholder="Observaciones..."
						/>
					</div>
				</div>
				<div class="flex justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button type="button" variant="outline" onclick={close}>Cancelar</Button>
					<Button type="submit" class="cursor-pointer">Crear orden</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
