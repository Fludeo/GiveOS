<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { preserveActionSearchParams } from '#lib/utils/url-params';
	import {
		formatUnit,
		getActiveUsableStock,
		getDirectUnitCost,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import {
		STOCK_LOSS_REASONS,
		STOCK_LOSS_REASON_LABELS,
		type StockLossReason
	} from '#lib/features/items/domain/stock-loss.entity';
	import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
	import { flattenDirectConsumption } from '#lib/features/production/domain/mrp-engine';
	import type { ProductionOrderWithDetails } from '#lib/features/production/domain/production-order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import { formatCurrency, formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		order: ProductionOrderWithDetails | null;
		businessId: string;
		items: Item[];
		recipeLines: RecipeLine[];
		canViewCosts: boolean;
		onClose?: () => void;
	}

	let {
		order = $bindable(null),
		businessId,
		items,
		recipeLines,
		canViewCosts,
		onClose
	}: Props = $props();

	const itemsById = $derived(new Map(items.map((i) => [i.id, i])));
	const linesByParent = $derived.by(() => {
		const map = new Map<string, RecipeLine[]>();
		for (const l of recipeLines) {
			const list = map.get(l.parentItemId) ?? [];
			list.push(l);
			map.set(l.parentItemId, list);
		}
		return map;
	});

	let producedQty = $state(0);
	let completeNotes = $state('');
	let editedConsumptions = $state<Record<string, number>>({});
	let scraps = $state<
		Array<{ itemId: string; quantity: number; reason: StockLossReason; notes: string }>
	>([]);
	let lastOrderId = $state<string | null>(null);

	$effect(() => {
		if (order && order.id !== lastOrderId) {
			lastOrderId = order.id;
			producedQty = Math.max(0.0001, order.plannedQuantity - order.producedQuantity);
			completeNotes = '';
			editedConsumptions = {};
			scraps = [];
		} else if (!order && lastOrderId !== null) {
			lastOrderId = null;
		}
	});

	function close() {
		order = null;
		onClose?.();
	}

	const theoreticalLines = $derived.by(() => {
		if (!order || producedQty <= 0) return [];
		const reqMap = flattenDirectConsumption(
			order.itemId,
			Number(producedQty),
			itemsById,
			linesByParent
		);
		return Array.from(reqMap.entries())
			.map(([itemId, qty]) => {
				const item = itemsById.get(itemId);
				if (!item) return null;
				return {
					itemId,
					code: item.code,
					name: item.name,
					baseUnit: item.baseUnit,
					theoreticalQty: qty,
					availableStock: getActiveUsableStock(item),
					unitCost: getDirectUnitCost(item)
				};
			})
			.filter((x): x is NonNullable<typeof x> => x !== null);
	});

	const hasEditedConsumptions = $derived(Object.keys(editedConsumptions).length > 0);

	const actualConsumptionsPayload = $derived(
		theoreticalLines.map((line) => ({
			itemId: line.itemId,
			quantity:
				editedConsumptions[line.itemId] !== undefined
					? Math.max(0, Number(editedConsumptions[line.itemId]))
					: line.theoreticalQty
		}))
	);

	const estimatedRealUnitCost = $derived.by(() => {
		if (!producedQty || producedQty <= 0) return 0;
		let total = 0;
		for (const line of theoreticalLines) {
			const qty =
				editedConsumptions[line.itemId] !== undefined
					? Math.max(0, Number(editedConsumptions[line.itemId]))
					: line.theoreticalQty;
			total += qty * line.unitCost;
		}
		return total / Number(producedQty);
	});

	function addScrapRow() {
		if (!order) return;
		scraps = [
			...scraps,
			{ itemId: order.itemId, quantity: 0, reason: 'production_error', notes: '' }
		];
	}
</script>

{#if order}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar cierre de producción"
			onclick={close}
		></button>
		<div class="relative z-10 flex max-h-[92dvh] sm:max-h-[90vh] w-full max-w-full sm:max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl">
			<div class="flex items-start justify-between gap-3 border-b border-border p-4 sm:p-5">
				<div class="flex items-start gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
						<CheckCircle2 class="size-5" />
					</div>
					<div class="min-w-0 space-y-1">
						<div class="flex flex-wrap items-center gap-1.5">
							{#if order.item?.code}
								<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
									{order.item.code}
								</span>
							{/if}
							<Badge variant="outline" class="font-mono text-[10px] py-0 px-1.5">
								N{order.bomDepth}
							</Badge>
							<span class="text-[10px] font-mono text-muted-foreground">
								Plan: {formatQuantity(order.plannedQuantity)} {formatUnit(order.item?.baseUnit)}
							</span>
						</div>
						<h3 class="text-base sm:text-lg font-bold leading-tight truncate">Completar: {order.item?.name}</h3>
						<p class="text-xs text-muted-foreground">
							Descuenta los consumos reales (FEFO/FIFO) y suma el nuevo lote al stock.
						</p>
					</div>
				</div>
				<Button type="button" variant="ghost" size="icon" class="size-9 sm:size-8 shrink-0" onclick={close}>
					<X class="size-4" />
				</Button>
			</div>
			<form
				method="POST"
				action="?/completeProductionOrder"
				use:enhance={({ action }) => {
					preserveActionSearchParams(action);
					return async ({ result }) => {
						if (result.type === 'redirect') {
							await goto(result.location);
							return;
						}
						if (result.type === 'success') {
							toast.success(String((result.data as any)?.message ?? 'Orden completada'));
							await invalidateAll();
							close();
						} else if (result.type === 'failure') {
							toast.error(
								'Error',
								String((result.data as any)?.error ?? 'No se pudo completar')
							);
						} else if (result.type === 'error') {
							toast.error('Error', 'Ocurrió un error inesperado al completar la orden');
						}
					};
				}}
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" value={businessId} />
				<input type="hidden" name="productionOrderId" value={order.id} />
				<input
					type="hidden"
					name="actualConsumptionsJson"
					value={JSON.stringify(actualConsumptionsPayload)}
				/>
				<input
					type="hidden"
					name="scrapsJson"
					value={JSON.stringify(scraps.filter((s) => s.quantity > 0))}
				/>

				<div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div class="space-y-1">
							<Label for="comp-produced-qty">
								Cantidad producida real ({formatUnit(order.item?.baseUnit)})
							</Label>
							<Input
								id="comp-produced-qty"
								name="producedQuantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={producedQty}
								class="font-mono font-bold"
								required
							/>
						</div>
						<div class="space-y-1">
							<Label for="comp-notes">Notas de cierre (opcional)</Label>
							<Input id="comp-notes" name="notes" bind:value={completeNotes} />
						</div>
					</div>

					<div class="space-y-2">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<p class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
								Consumos reales de componentes
							</p>
							<div class="flex items-center gap-2">
								{#if canViewCosts && estimatedRealUnitCost > 0}
									<Badge variant="outline" class="font-mono text-[11px]">
										Costo est.: {formatCurrency(estimatedRealUnitCost)} / {formatUnit(order.item?.baseUnit)}
									</Badge>
								{/if}
								{#if hasEditedConsumptions}
									<Button
										type="button"
										variant="ghost"
										size="sm"
										class="h-8 sm:h-7 gap-1 text-[11px] cursor-pointer"
										onclick={() => (editedConsumptions = {})}
									>
										<RotateCcw class="size-3" />
										Recalcular teóricos
									</Button>
								{/if}
							</div>
						</div>
						<p class="text-[11px] text-muted-foreground">
							Ajustá lo realmente usado antes de cerrar (por ejemplo, si al fraccionar una tanda usaste una unidad entera).
						</p>

						<!-- Mobile cards de consumos -->
						<div class="space-y-2 sm:hidden">
							{#each theoreticalLines as line (line.itemId)}
								{@const val = editedConsumptions[line.itemId] ?? line.theoreticalQty}
								{@const delta = val - line.theoreticalQty}
								{@const unit = formatUnit(line.baseUnit)}
								<div class="rounded-xl border border-border bg-muted/10 p-3 space-y-2">
									<div class="flex items-start justify-between gap-2">
										<div class="min-w-0">
											<p class="text-sm font-semibold text-foreground truncate">{line.name}</p>
											<p class="text-[11px] font-mono text-muted-foreground">
												Teórico: {formatQuantity(line.theoreticalQty)} {unit} ·
												<span class={line.availableStock < val ? 'text-amber-600 font-semibold' : ''}>
													Stock: {formatQuantity(line.availableStock)} {unit}
												</span>
											</p>
										</div>
										{#if Math.abs(delta) > 0.001}
											<span class="shrink-0 font-mono text-[11px] font-semibold {delta > 0 ? 'text-amber-600' : 'text-emerald-600'}">
												{delta > 0 ? '+' : ''}{formatQuantity(delta)} {unit}
											</span>
										{/if}
									</div>
									<div class="flex items-center justify-between gap-2">
										<span class="text-xs text-muted-foreground">Consumo real ({unit}):</span>
										<Input
											type="number"
											step="any"
											min="0"
											value={val}
											oninput={(e) => {
												editedConsumptions = {
													...editedConsumptions,
													[line.itemId]: Number((e.currentTarget as HTMLInputElement).value)
												};
											}}
											class="h-10 w-28 text-right font-mono text-base font-bold"
										/>
									</div>
								</div>
							{/each}
						</div>

						<!-- Desktop table de consumos -->
						<div class="hidden sm:block rounded-xl border border-border overflow-x-auto">
							<table class="w-full text-left text-xs">
								<thead class="bg-muted/50 border-b border-border">
									<tr>
										<th class="py-2 px-3">Componente</th>
										<th class="py-2 px-3">Teórico</th>
										<th class="py-2 px-3">Stock actual</th>
										<th class="py-2 px-3 text-right">Consumo real</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-border/50">
									{#each theoreticalLines as line (line.itemId)}
										{@const val = editedConsumptions[line.itemId] ?? line.theoreticalQty}
										{@const delta = val - line.theoreticalQty}
										<tr>
											<td class="py-2 px-3 font-medium">
												{line.name}
												{#if Math.abs(delta) > 0.001}
													<span class="ml-1 font-mono text-[10px] {delta > 0 ? 'text-amber-600' : 'text-emerald-600'}">
														({delta > 0 ? '+' : ''}{formatQuantity(delta)} {formatUnit(line.baseUnit)})
													</span>
												{/if}
											</td>
											<td class="py-2 px-3 font-mono text-muted-foreground">
												{formatQuantity(line.theoreticalQty)} {formatUnit(line.baseUnit)}
											</td>
											<td class="py-2 px-3 font-mono {line.availableStock < val ? 'text-amber-600 font-semibold' : 'text-muted-foreground'}">
												{formatQuantity(line.availableStock)} {formatUnit(line.baseUnit)}
											</td>
											<td class="py-2 px-3 text-right">
												<Input
													type="number"
													step="any"
													min="0"
													value={val}
													oninput={(e) => {
														editedConsumptions = {
															...editedConsumptions,
															[line.itemId]: Number((e.currentTarget as HTMLInputElement).value)
														};
													}}
													class="ml-auto h-8 w-28 text-right font-mono text-xs"
												/>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</div>

					<div class="space-y-2.5">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div>
								<p class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
									Descartes / Mermas (opcional)
								</p>
								<p class="text-[11px] text-muted-foreground">
									Registrá acá recortes, roturas o sobrantes perdidos durante esta elaboración.
								</p>
							</div>
							<Button
								type="button"
								size="sm"
								variant="outline"
								class="h-9 sm:h-7 text-xs gap-1 cursor-pointer shrink-0"
								onclick={addScrapRow}
							>
								<Plus class="size-3.5 sm:size-3" /> Agregar descarte
							</Button>
						</div>
						{#each scraps as scrap, idx (idx)}
							<div class="rounded-xl border border-border bg-muted/10 p-2.5 sm:border-0 sm:bg-transparent sm:p-0 grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
								<div class="flex items-center gap-2 sm:col-span-5">
									<select
										bind:value={scrap.itemId}
										class="h-10 sm:h-8 flex-1 rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
									>
										{#each items as it (it.id)}
											<option value={it.id}>{it.name}</option>
										{/each}
									</select>
									<Button
										type="button"
										size="icon"
										variant="ghost"
										class="size-10 sm:hidden shrink-0 text-destructive cursor-pointer"
										aria-label="Quitar descarte"
										onclick={() => (scraps = scraps.filter((_, i) => i !== idx))}
									>
										<Trash2 class="size-4" />
									</Button>
								</div>
								<div class="grid grid-cols-2 gap-2 sm:contents">
									<Input
										type="number"
										step="any"
										min="0"
										bind:value={scrap.quantity}
										class="sm:col-span-2 h-10 sm:h-8 font-mono text-base sm:text-xs"
										placeholder="Cant."
									/>
									<select
										bind:value={scrap.reason}
										class="sm:col-span-4 h-10 sm:h-8 rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
									>
										{#each STOCK_LOSS_REASONS as r}
											<option value={r}>{STOCK_LOSS_REASON_LABELS[r]}</option>
										{/each}
									</select>
								</div>
								<Button
									type="button"
									size="icon"
									variant="ghost"
									class="hidden sm:inline-flex sm:col-span-1 h-8 w-8 text-destructive cursor-pointer"
									aria-label="Quitar descarte"
									onclick={() => (scraps = scraps.filter((_, i) => i !== idx))}
								>
									<Trash2 class="size-3.5" />
								</Button>
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end gap-2 border-t border-border bg-muted/20 px-4 sm:px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button type="button" variant="outline" class="h-10 sm:h-9" onclick={close}>Cancelar</Button>
					<Button type="submit" class="h-10 sm:h-9 gap-1.5 cursor-pointer">
						<CheckCircle2 class="size-4" />
						Confirmar cierre
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
