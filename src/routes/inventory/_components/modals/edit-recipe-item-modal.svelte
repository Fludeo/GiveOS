<script lang="ts">
	import { enhance as nativeEnhance } from '$app/forms';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { UpdateItemSchema } from '#lib/schemas/item.schema';
	import {
		LOT_SIZING_MODES,
		LOT_SIZING_MODE_LABELS,
		getLotSizingMode,
		getShelfLifePolicy,
		getShelfLifeValue,
		isPhantomItem,
		type Item
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import ShelfLifeSelector from '../shelf-life-selector.svelte';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import X from '@lucide/svelte/icons/x';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import Check from '@lucide/svelte/icons/check';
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
			$form.replenishmentMode = item.replenishmentMode;
			$form.baseUnit = item.baseUnit;
			$form.referenceCost = item.referenceCost;
			$form.purchaseQuantity = item.purchaseQuantity;
			$form.minStock = item.minStock;
			$form.name = item.name;
			$form.yieldQuantity = item.yieldQuantity > 0 ? item.yieldQuantity : 1;
			$form.lotSizingMode = getLotSizingMode(item);
			$form.batchStep = item.recipeConfig?.batchStep ?? null;
			$form.minBatchQuantity = item.recipeConfig?.minBatchQuantity ?? null;
			$form.isPhantom = isPhantomItem(item);
			$form.shelfLifePolicy = getShelfLifePolicy(item);
			$form.shelfLifeValue = getShelfLifeValue(item);
			$form.notes = item.notes ?? '';
			$form.prepTimeMinutes = item.prepTimeMinutes ?? 0;
			$form.passiveTimeMinutes = item.passiveTimeMinutes ?? 0;
			$form.isPrepTimeScalable = getLotSizingMode(item) === 'exact';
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
		aria-labelledby="edit-item-modal-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar edición de receta"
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
					<h2 id="edit-item-modal-title" class="text-lg sm:text-xl font-bold text-foreground">
						Editar Receta: {item.name}
					</h2>
					<p class="text-xs text-muted-foreground">
						Ajusta rendimiento, regla de loteo, vida útil y alerta de stock de esta elaboración.
					</p>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-9 sm:size-8 text-muted-foreground hover:text-foreground"
					onclick={handleClose}
				>
					<X class="size-4" />
				</Button>
			</div>

			<form
				id="edit-recipe-item-form"
				method="POST"
				action="?/updateItem"
				class="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6"
				use:enhance
			>
				<input type="hidden" name="businessId" value={$form.businessId} />
				<input type="hidden" name="id" value={$form.id} />
				<input type="hidden" name="replenishmentMode" value={$form.replenishmentMode} />
				<input type="hidden" name="lotSizingMode" value={$form.lotSizingMode ?? 'batch_multiple'} />
				<input type="hidden" name="isPhantom" value={$form.isPhantom ? 'true' : ''} />
				<input type="hidden" name="baseUnit" value={$form.baseUnit} />
				<input type="hidden" name="referenceCost" value={$form.referenceCost} />
				<input type="hidden" name="purchaseQuantity" value={$form.purchaseQuantity} />
				{#if $form.isPhantom || $form.shelfLifePolicy === 'immediate'}
					<input type="hidden" name="minStock" value="0" />
				{/if}
				<input type="hidden" name="prepTimeMinutes" value={$form.prepTimeMinutes} />
				<input type="hidden" name="passiveTimeMinutes" value={$form.passiveTimeMinutes} />
				<input type="hidden" name="isPrepTimeScalable" value={$form.lotSizingMode === 'exact' ? 'true' : ''} />

				{#if $message}
					<div class="flex items-center gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
						<AlertTriangle class="size-4 shrink-0" />
						<p class="text-xs font-semibold">{$message}</p>
					</div>
				{/if}

				<!-- Nombre -->
				<div class="space-y-1.5">
					<Label for="edit-name" class="font-semibold text-foreground">Nombre del artículo</Label>
					<Input
						id="edit-name"
						name="name"
						bind:value={$form.name}
						placeholder="Ej. Plancha de Bizcochuelo"
						class="h-10 text-base sm:text-sm font-medium"
						required
					/>
				</div>

				<!-- Regla de loteo y sub-receta al vuelo -->
				<div class="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
					<div class="grid grid-cols-1 {$form.lotSizingMode === 'exact' ? '' : 'sm:grid-cols-2'} gap-3">
						<div class="space-y-1">
							<Label for="edit-lot-mode" class="text-xs font-semibold">Regla de loteo</Label>
							<select
								id="edit-lot-mode"
								bind:value={$form.lotSizingMode}
								class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs shadow-xs"
							>
								{#each LOT_SIZING_MODES as lm}
									<option value={lm}>{LOT_SIZING_MODE_LABELS[lm]}</option>
								{/each}
							</select>
						</div>
						{#if $form.lotSizingMode === 'batch_multiple' || $form.lotSizingMode === 'min_plus_step'}
							<div class="space-y-1">
								<Label for="edit-batch-step" class="text-xs font-semibold">Paso de lote (opcional)</Label>
								<Input
									id="edit-batch-step"
									name="batchStep"
									type="number"
									step="any"
									min="0.0001"
									bind:value={$form.batchStep}
									placeholder={String($form.yieldQuantity || 1)}
									class="h-10 sm:h-9 font-mono text-base sm:text-xs"
								/>
							</div>
						{/if}
					</div>
					<p class="text-[11px] text-muted-foreground leading-snug">
						{#if $form.lotSizingMode === 'exact'}
							Sugiere exactamente la cantidad faltante, sin redondear a tandas.
						{:else if $form.lotSizingMode === 'min_plus_step'}
							Arranca en un mínimo inicial y luego suma de a pasos fijos.
						{:else}
							Redondea hacia arriba en tandas completas (ej. si faltan 5 y el paso es 12, sugiere 12).
						{/if}
					</p>
					{#if $form.lotSizingMode === 'min_plus_step'}
						<div class="space-y-1">
							<Label for="edit-min-batch" class="text-xs font-semibold">Cantidad mínima inicial</Label>
							<Input
								id="edit-min-batch"
								name="minBatchQuantity"
								type="number"
								step="any"
								min="0.0001"
								bind:value={$form.minBatchQuantity}
								placeholder={String($form.yieldQuantity || 1)}
								class="h-10 sm:h-9 font-mono text-base sm:text-xs"
							/>
						</div>
					{/if}
					<label class="flex items-start gap-2 cursor-pointer pt-1">
						<input
							type="checkbox"
							bind:checked={$form.isPhantom}
							class="mt-0.5 size-4 rounded border-input accent-primary"
						/>
						<div>
							<p class="text-xs font-semibold text-foreground">Sub-receta al vuelo (phantom)</p>
							<p class="text-[11px] text-muted-foreground leading-snug">
								No guarda stock ni crea orden de producción propia; sus ingredientes pasan directo a la orden del producto que la usa (ej. un almíbar o relleno rápido).
							</p>
						</div>
					</label>
				</div>

				<!-- Parámetros de Receta: Rendimiento y Stock Mínimo -->
				<div class="grid grid-cols-1 {!$form.isPhantom && $form.shelfLifePolicy !== 'immediate' ? 'sm:grid-cols-2' : ''} gap-3">
					<div class="space-y-1.5">
						<Label for="edit-yieldQuantity" class="flex items-center gap-1.5 font-semibold text-foreground">
							<CirclePile class="size-3.5 text-secondary" />
							<span>Rendimiento Base ({item.baseUnit === 'unit' ? 'un' : item.baseUnit})</span>
						</Label>
						<Input
							id="edit-yieldQuantity"
							name="yieldQuantity"
							type="number"
							step="any"
							min="0"
							bind:value={$form.yieldQuantity}
							class="h-10 font-mono text-base sm:text-sm"
							required
						/>
						{#if $errors.yieldQuantity}
							<p class="text-xs text-destructive">{$errors.yieldQuantity}</p>
						{/if}
					</div>

					{#if !$form.isPhantom && $form.shelfLifePolicy !== 'immediate'}
						<div class="space-y-1.5">
							<Label for="edit-minStock" class="flex items-center gap-1.5 font-semibold text-foreground">
								<AlertTriangle class="size-3.5 text-destructive" />
								<span>Stock Mínimo ({item.baseUnit === 'unit' ? 'un' : item.baseUnit})</span>
							</Label>
							<Input
								id="edit-minStock"
								name="minStock"
								type="number"
								step="any"
								min="0"
								bind:value={$form.minStock}
								class="h-10 font-mono text-base sm:text-sm"
							/>
						</div>
					{/if}
				</div>

				<!-- Vida útil / Conservación -->
				{#if $form.isPhantom}
					<input type="hidden" name="shelfLifePolicy" value="none" />
					<input type="hidden" name="shelfLifeValue" value="" />
				{:else}
					<ShelfLifeSelector
						policy={$form.shelfLifePolicy}
						value={$form.shelfLifeValue ?? null}
						onPolicyChange={(nextPolicy) => ($form.shelfLifePolicy = nextPolicy)}
						onValueChange={(nextValue) => ($form.shelfLifeValue = nextValue)}
						policyError={$errors.shelfLifePolicy}
						valueError={$errors.shelfLifeValue}
						idPrefix="edit-recipe-shelf-life"
					/>
				{/if}

				<!-- Notas -->
				<div class="space-y-1.5">
					<Label for="edit-notes" class="font-semibold text-foreground">Notas de la Elaboración (opcional)</Label>
					<Input
						id="edit-notes"
						name="notes"
						bind:value={$form.notes}
						placeholder="Ej. Hornear a 180°C durante 40 min, usar molde redondo 24cm"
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
						title="Mantené presionado para eliminar esta elaboración"
					>
						<Trash2 class="size-3.5" />
						<span>{isDeleting ? 'Eliminando...' : 'Eliminar Elaboración'}</span>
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
						form="edit-recipe-item-form"
						size="sm"
						disabled={$submitting ||
							!$form.name.trim() ||
							Number($form.yieldQuantity) <= 0 ||
							(($form.shelfLifePolicy === 'hours' || $form.shelfLifePolicy === 'days') &&
								(!Number($form.shelfLifeValue) || Number($form.shelfLifeValue) <= 0))}
					>
						<Check class="size-3.5 mr-1" />
						<span>{$submitting ? 'Guardando...' : 'Guardar Cambios'}</span>
					</Button>
				</div>
			</div>
		</div>
	</div>
{/if}
