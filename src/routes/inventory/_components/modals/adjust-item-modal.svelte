<script lang="ts">
	import { enhance as nativeEnhance } from '$app/forms';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { UpdateItemSchema } from '#lib/schemas/item.schema';
	import {
		LOT_SIZING_MODES,
		LOT_SIZING_MODE_LABELS,
		REPLENISHMENT_MODES,
		REPLENISHMENT_MODE_LABELS,
		UNITS_OF_MEASURE,
		UNIT_LABELS,
		getLotSizingMode,
		getShelfLifePolicy,
		getShelfLifeValue,
		isImmediateShelfLife,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import X from '@lucide/svelte/icons/x';
	import Check from '@lucide/svelte/icons/check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';

	interface Props {
		open: boolean;
		formData: SuperValidated<Infer<UpdateItemSchema>>;
		item: Item | null;
		businessId: string;
		onClose: () => void;
	}

	let { open = $bindable(), formData, item, businessId, onClose }: Props = $props();

	let isDeleting = $state(false);

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, submitting, message, reset } = superForm(formData, {
		onResult({ result }) {
			if (result.type === 'success') {
				handleClose();
			}
		}
	});

	$effect(() => {
		if (open && item) {
			reset();
			isDeleting = false;
			$form.id = item.id;
			$form.businessId = businessId;
			$form.name = item.name;
			$form.replenishmentMode = item.replenishmentMode;
			$form.baseUnit = item.baseUnit;
			$form.referenceCost = item.referenceCost;
			$form.purchaseQuantity = item.purchaseQuantity;
			$form.yieldQuantity = item.yieldQuantity;
			$form.minStock = item.minStock;
			$form.prepTimeMinutes = item.prepTimeMinutes ?? 0;
			$form.passiveTimeMinutes = item.passiveTimeMinutes ?? 0;
			$form.lotSizingMode = getLotSizingMode(item);
			$form.batchStep = item.recipeConfig?.batchStep ?? null;
			$form.minBatchQuantity = item.recipeConfig?.minBatchQuantity ?? null;
			$form.isPhantom = isPhantomItem(item);
			$form.isPrepTimeScalable = getLotSizingMode(item) === 'exact';
			$form.shelfLifePolicy = getShelfLifePolicy(item);
			$form.shelfLifeValue = getShelfLifeValue(item);
			$form.notes = item.notes ?? '';
		}
	});

	function handleClose() {
		isDeleting = false;
		open = false;
		onClose();
	}
</script>

{#if open && item}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar ajuste de artículo"
			onclick={handleClose}
		></button>
		<div class="relative z-10 flex max-h-[92dvh] sm:max-h-[90vh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl">
			<!-- Header -->
			<div class="flex items-start justify-between gap-4 border-b border-border p-5 sm:p-6 pb-4">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-tight bg-muted text-muted-foreground">
							{item.code}
						</span>
						<ReplenishmentModeBadge mode={item.replenishmentMode} short={true} />
					</div>
					<h2 class="text-lg sm:text-xl font-bold text-foreground">
						Ajustar Artículo: {item.name}
					</h2>
					<p class="text-xs text-muted-foreground">
						Modifica nombre, unidad base, costo de referencia, notas o alerta de stock mínimo.
					</p>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-9 sm:size-8"
					onclick={handleClose}
				>
					<X class="size-4" />
				</Button>
			</div>

			<!-- Form Body -->
			<form
				id="adjust-item-form"
				method="POST"
				action="?/updateItem"
				class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6"
				use:enhance
			>
				<input type="hidden" name="businessId" value={$form.businessId} />
				<input type="hidden" name="id" value={$form.id} />

				{#if $message}
					<div class="flex items-center gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
						<AlertTriangle class="size-4 shrink-0" />
						<p class="text-xs font-semibold">{$message}</p>
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label for="adjust-item-mode" class="font-semibold text-foreground">¿Cómo se obtiene?</Label>
					<select
						id="adjust-item-mode"
						name="replenishmentMode"
						bind:value={$form.replenishmentMode}
						class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs"
					>
						{#each REPLENISHMENT_MODES as m}
							<option value={m}>{REPLENISHMENT_MODE_LABELS[m]}</option>
						{/each}
					</select>
					<p class="text-[11px] text-muted-foreground leading-snug">
						{#if $form.replenishmentMode === 'make'}
							Se fabrica internamente usando receta, rendimiento y regla de loteo.
						{:else if $form.replenishmentMode === 'both'}
							Puede comprarse hecho o producirse internamente según convenga en cada planificación MRP.
						{:else}
							Se adquiere a proveedores (no requiere receta).
						{/if}
					</p>
				</div>
				<input type="hidden" name="lotSizingMode" value={$form.lotSizingMode ?? 'batch_multiple'} />
				<input type="hidden" name="batchStep" value={$form.batchStep ?? ''} />
				<input type="hidden" name="minBatchQuantity" value={$form.minBatchQuantity ?? ''} />
				<input type="hidden" name="isPhantom" value={$form.isPhantom ? 'true' : ''} />
				{#if $form.replenishmentMode === 'make'}
					<input type="hidden" name="referenceCost" value={$form.referenceCost} />
					<input type="hidden" name="purchaseQuantity" value={$form.purchaseQuantity} />
				{/if}
				<input type="hidden" name="yieldQuantity" value={$form.yieldQuantity} />
				<input type="hidden" name="prepTimeMinutes" value={$form.prepTimeMinutes} />
				<input type="hidden" name="passiveTimeMinutes" value={$form.passiveTimeMinutes} />
				<input type="hidden" name="isPrepTimeScalable" value={$form.isPrepTimeScalable ? 'true' : ''} />
				<input type="hidden" name="shelfLifePolicy" value={$form.shelfLifePolicy ?? 'none'} />
				<input type="hidden" name="shelfLifeValue" value={$form.shelfLifeValue ?? ''} />

				<!-- Nombre -->
				<div class="space-y-1.5">
					<Label for="adjust-item-name" class="font-semibold text-foreground">Nombre del artículo</Label>
					<Input
						id="adjust-item-name"
						name="name"
						bind:value={$form.name}
						placeholder="Nombre del ítem"
						class="h-10 text-base sm:text-sm font-medium"
						required
					/>
					{#if $errors.name}
						<p class="text-xs text-destructive">{$errors.name}</p>
					{/if}
				</div>

				<!-- Unidad de Medida -->
				<div class="space-y-1.5">
					<Label for="adjust-item-unit" class="font-semibold text-foreground">Unidad de Medida Base</Label>
					<select
						id="adjust-item-unit"
						name="baseUnit"
						bind:value={$form.baseUnit}
						class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs"
					>
						{#each UNITS_OF_MEASURE as u}
							<option value={u}>{UNIT_LABELS[u]}</option>
						{/each}
					</select>
					{#if $errors.baseUnit}
						<p class="text-xs text-destructive">{$errors.baseUnit}</p>
					{/if}

					<!-- Alerta de cambio de unidad solicitada por el usuario -->
					{#if item && $form.baseUnit !== item.baseUnit}
						<div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1.5 mt-2">
							<div class="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
								<AlertTriangle class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
								<span>¡Atención al modificar la unidad!</span>
							</div>
							<p class="leading-relaxed">
								Si se ajusta la unidad, se tienen que volver a ajustar todas las elaboraciones que usen este artículo y se tiene que hacer el re-stock para recalcular los costos y proporciones correspondientes.
							</p>
						</div>
					{/if}
				</div>

				{#if $form.replenishmentMode !== 'make'}
					<!-- Costo de referencia editable para artículos de compra / ambos -->
					<div class="grid grid-cols-2 gap-3">
						<div class="space-y-1.5">
							<Label for="adjust-item-ref-cost" class="font-semibold text-foreground">
								Costo ref. ($)
							</Label>
							<Input
								id="adjust-item-ref-cost"
								name="referenceCost"
								type="number"
								step="any"
								min="0"
								bind:value={$form.referenceCost}
								class="h-10 font-mono text-base sm:text-sm"
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="adjust-item-purchase-qty" class="font-semibold text-foreground">
								Cada ({$form.baseUnit === 'unit' ? 'un' : $form.baseUnit})
							</Label>
							<Input
								id="adjust-item-purchase-qty"
								name="purchaseQuantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={$form.purchaseQuantity}
								class="h-10 font-mono text-base sm:text-sm"
							/>
						</div>
					</div>
				{/if}

				<!-- Alerta de Stock Mínimo -->
				{#if isPhantomItem(item)}
					<input type="hidden" name="minStock" value="0" />
					<div class="rounded-xl border border-secondary/30 bg-secondary/5 p-3 text-xs text-muted-foreground">
						<p class="font-semibold text-foreground">Sub-receta al vuelo (sin stock físico)</p>
						<p class="mt-0.5 text-[11px] leading-relaxed">
							Sus ingredientes pasan directo a la orden del producto que la usa, por lo que no guarda existencias ni alertas de stock mínimo.
						</p>
					</div>
				{:else if isImmediateShelfLife(item)}
					<input type="hidden" name="minStock" value="0" />
					<div class="rounded-xl border border-secondary/30 bg-secondary/5 p-3 text-xs text-muted-foreground">
						<p class="font-semibold text-foreground">Elaboración de uso inmediato (sin stock físico)</p>
						<p class="mt-0.5 text-[11px] leading-relaxed">
							Esta elaboración se produce al momento para cada pedido, por lo que no requiere alertas de stock mínimo. Puedes modificar su política de vida útil desde la edición de receta.
						</p>
					</div>
				{:else}
					<div class="space-y-1.5">
						<Label for="adjust-item-min-stock" class="flex items-center gap-1.5 font-semibold text-foreground">
							<AlertTriangle class="size-3.5 text-destructive" />
							<span>Alerta de Stock Mínimo ({$form.baseUnit ?? item.baseUnit})</span>
						</Label>
						<Input
							id="adjust-item-min-stock"
							name="minStock"
							type="number"
							step="any"
							min="0"
							bind:value={$form.minStock}
							placeholder="0 (alerta al bajar de este valor)"
							class="h-10 font-mono text-base sm:text-sm"
						/>
						{#if $errors.minStock}
							<p class="text-xs text-destructive">{$errors.minStock}</p>
						{/if}
						<p class="text-[11px] text-muted-foreground">
							El ítem se marcará con alerta visual cuando las existencias desciendan a este número o menos.
						</p>
					</div>
				{/if}

				<!-- Notas -->
				<div class="space-y-1.5">
					<Label for="adjust-item-notes" class="font-semibold text-foreground">Notas (opcional)</Label>
					<Input
						id="adjust-item-notes"
						name="notes"
						bind:value={$form.notes}
						placeholder="Ej. Proveedor habitual, marca, conservación..."
						class="h-10 text-base sm:text-sm"
					/>
				</div>
			</form>

			<!-- Footer -->
			<div class="flex items-center justify-between border-t border-border bg-muted/20 px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
				<form
					method="POST"
					action="?/deleteItem"
					use:nativeEnhance={({ action }) => {
						isDeleting = true;
						if (typeof window !== 'undefined') {
							const currentUrl = new URL(window.location.href);
							for (const [k, v] of currentUrl.searchParams.entries()) {
								if (!action.searchParams.has(k)) {
									action.searchParams.set(k, v);
								}
							}
						}
						return async ({ result, update }) => {
							await update({ navigate: false, reset: false });
							isDeleting = false;
							if (result.type === 'success') {
								handleClose();
							}
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="id" value={item.id} />
					<HoldConfirmButton
						submit
						variant="ghost"
						size="sm"
						disabled={$submitting || isDeleting}
						loading={isDeleting}
						class="text-xs gap-1.5"
						title="Mantené presionado para eliminar este artículo"
					>
						<Trash2 class="size-3.5" />
						<span>{isDeleting ? 'Eliminando...' : 'Eliminar artículo'}</span>
					</HoldConfirmButton>
				</form>

				<div class="flex items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={handleClose}
						disabled={$submitting}
					>
						Cancelar
					</Button>
					<Button
						type="submit"
						form="adjust-item-form"
						size="sm"
						disabled={$submitting || !$form.name.trim()}
					>
						<Check class="size-3.5 mr-1" />
						<span>{$submitting ? 'Guardando...' : 'Guardar Ajustes'}</span>
					</Button>
				</div>
			</div>
		</div>
	</div>
{/if}
