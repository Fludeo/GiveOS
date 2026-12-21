<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { CreateItemSchema } from '#lib/schemas/item.schema';
	import {
		generateNextItemCode,
		LOT_SIZING_MODES,
		LOT_SIZING_MODE_LABELS,
		UNITS_OF_MEASURE,
		UNIT_LABELS,
		type LotSizingMode,
		type ReplenishmentMode,
		type UnitOfMeasure
	} from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import ShelfLifeSelector from '../shelf-life-selector.svelte';
	import X from '@lucide/svelte/icons/x';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Factory from '@lucide/svelte/icons/factory';
	import Repeat from '@lucide/svelte/icons/repeat';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';

	interface Props {
		open: boolean;
		formData: SuperValidated<Infer<CreateItemSchema>>;
		businessId: string;
		existingCodes: string[];
		initialMode?: ReplenishmentMode;
		onClose: () => void;
		onSuccess?: (createdId?: string) => void;
	}

	let {
		open = $bindable(),
		formData,
		businessId,
		existingCodes,
		initialMode = 'buy',
		onClose,
		onSuccess
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message, reset } = superForm(formData, {
		resetForm: true,
		onResult: ({ result }) => {
			if (result.type === 'success') {
				const createdId = (result.data as any)?.created?.id;
				handleClose();
				if (onSuccess) {
					onSuccess(createdId);
				}
			}
		}
	});

	let newItemStep = $state<1 | 2 | 3>(1);

	$effect(() => {
		if (open) {
			$form.businessId = businessId;
			$form.replenishmentMode = initialMode;
			$form.name = '';
			$form.baseUnit = initialMode === 'buy' ? 'g' : 'unit';
			$form.yieldQuantity = 1;
			$form.lotSizingMode = 'batch_multiple';
			$form.batchStep = null;
			$form.minBatchQuantity = null;
			$form.isPhantom = false;
			$form.minStock = 0;
			$form.prepTimeMinutes = 0;
			$form.passiveTimeMinutes = 0;
			$form.shelfLifePolicy = 'none';
			$form.shelfLifeValue = null;
			$form.notes = '';
			newItemStep = initialMode === 'make' ? 2 : 1;
		}
	});

	function handleClose() {
		open = false;
		reset();
		onClose();
	}

	const canMake = $derived(
		$form.replenishmentMode === 'make' || $form.replenishmentMode === 'both'
	);
	const canBuy = $derived(
		$form.replenishmentMode === 'buy' || $form.replenishmentMode === 'both'
	);
	const nextAutoCode = $derived(generateNextItemCode(existingCodes));
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="new-item-modal-title"
	>
		<div class="flex max-h-[92vh] sm:max-h-[90vh] w-full max-w-full sm:max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="flex items-start justify-between gap-4 border-b border-border p-5 pb-4">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<span class="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
							Paso {newItemStep} de 3
						</span>
						<span class="text-xs text-muted-foreground font-mono">
							Código: {nextAutoCode}
						</span>
					</div>
					<h2 id="new-item-modal-title" class="text-lg font-bold text-foreground">
						{#if newItemStep === 1}
							¿Cómo se obtiene este artículo?
						{:else if newItemStep === 2}
							Nombre y Unidad Base
						{:else}
							Parámetros de Reposición y Alertas
						{/if}
					</h2>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground"
					onclick={handleClose}
				>
					<X class="size-4" />
				</Button>
			</div>

			<form
				method="POST"
				action="?/createItem"
				use:enhance
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" bind:value={$form.businessId} />
				<input type="hidden" name="replenishmentMode" bind:value={$form.replenishmentMode} />
				<input type="hidden" name="baseUnit" bind:value={$form.baseUnit} />
				<input type="hidden" name="lotSizingMode" bind:value={$form.lotSizingMode} />
				<input type="hidden" name="isPhantom" value={$form.isPhantom ? 'true' : ''} />
				{#if newItemStep !== 2}
					<input type="hidden" name="name" bind:value={$form.name} />
				{/if}

				{#if $message}
					<div class="m-5 mb-0 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
						<AlertTriangle class="size-4 shrink-0" />
						<p class="text-xs font-semibold">{$message}</p>
					</div>
				{/if}

				<div class="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
					{#if newItemStep === 1}
						<div class="grid grid-cols-1 gap-3">
							<button
								type="button"
								onclick={() => {
									$form.replenishmentMode = 'buy';
									$form.baseUnit = 'g';
									$form.isPhantom = false;
									$form.shelfLifePolicy = 'none';
									$form.shelfLifeValue = null;
									newItemStep = 2;
								}}
								class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {$form.replenishmentMode === 'buy' ? 'border-primary bg-primary/5 shadow-xs' : 'border-border'}"
							>
								<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-tertiary/20 text-yellow-800 dark:text-yellow-300">
									<ShoppingCart class="size-5" />
								</div>
								<div class="space-y-0.5">
									<p class="text-sm font-bold text-foreground">Compra</p>
									<p class="text-xs text-muted-foreground leading-relaxed">
										Se adquiere a proveedores. Ideal para ingredientes base, envases o productos de reventa.
									</p>
								</div>
							</button>

							<button
								type="button"
								onclick={() => {
									$form.replenishmentMode = 'make';
									$form.baseUnit = 'unit';
									$form.shelfLifePolicy = 'none';
									$form.shelfLifeValue = null;
									newItemStep = 2;
								}}
								class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {$form.replenishmentMode === 'make' ? 'border-secondary bg-secondary/5 shadow-xs' : 'border-border'}"
							>
								<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary/15 text-secondary">
									<Factory class="size-5" />
								</div>
								<div class="space-y-0.5">
									<p class="text-sm font-bold text-foreground">Producción</p>
									<p class="text-xs text-muted-foreground leading-relaxed">
										Se fabrica internamente usando una receta, rendimiento y regla de loteo.
									</p>
								</div>
							</button>

							<button
								type="button"
								onclick={() => {
									$form.replenishmentMode = 'both';
									$form.baseUnit = 'unit';
									$form.shelfLifePolicy = 'none';
									$form.shelfLifeValue = null;
									newItemStep = 2;
								}}
								class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {$form.replenishmentMode === 'both' ? 'border-primary bg-primary/5 shadow-xs' : 'border-border'}"
							>
								<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
									<Repeat class="size-5" />
								</div>
								<div class="space-y-0.5">
									<p class="text-sm font-bold text-foreground">Ambos (Compra y Producción)</p>
									<p class="text-xs text-muted-foreground leading-relaxed">
										Puedes comprarlo hecho o producirlo con receta según convenga en cada planificación.
									</p>
								</div>
							</button>
							<p class="text-[11px] text-muted-foreground text-center pt-1">
								Podés cambiar el modo de obtención después en cualquier momento desde Ajustar artículo.
							</p>
						</div>
					{:else if newItemStep === 2}
						<div class="space-y-4">
							<div class="space-y-1.5">
								<Label for="new-item-name" class="font-semibold text-foreground">
									Nombre del artículo
								</Label>
								<Input
									id="new-item-name"
									name="name"
									bind:value={$form.name}
									placeholder={canMake ? 'Ej. Bizcochuelo de Vainilla 20cm' : 'Ej. Harina 0000'}
									class="h-10 text-sm font-medium"
									autofocus
									required
								/>
								{#if $errors.name}
									<p class="text-xs text-destructive">{$errors.name}</p>
								{/if}
							</div>

							<div class="space-y-1.5">
								<Label for="new-item-unit" class="font-semibold text-foreground">
									Unidad base de stock
								</Label>
								<select
									id="new-item-unit"
									bind:value={$form.baseUnit}
									class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs"
								>
									{#each UNITS_OF_MEASURE as u}
										<option value={u}>{UNIT_LABELS[u]}</option>
									{/each}
								</select>
								<p class="text-[11px] text-muted-foreground">
									Unidad en la que se controla el stock y se calculan costos (ej. gramos para harina, unidades para tortas).
								</p>
							</div>
						</div>
					{:else}
						<div class="space-y-4">
							{#if canMake}
								<div class="grid grid-cols-2 gap-3">
									<div class="space-y-1.5">
										<Label for="new-item-yield" class="text-xs font-semibold">
											Rendimiento base ({$form.baseUnit === 'unit' ? 'un' : $form.baseUnit})
										</Label>
										<Input
											id="new-item-yield"
											name="yieldQuantity"
											type="number"
											step="any"
											min="0.0001"
											bind:value={$form.yieldQuantity}
											class="h-9 font-mono text-sm"
										/>
										<p class="text-[10px] text-muted-foreground">Base matemática de la receta.</p>
									</div>

								<div class="space-y-1.5">
									<Label for="new-item-lot-mode" class="text-xs font-semibold">
										Regla de loteo
									</Label>
									<select
										id="new-item-lot-mode"
										bind:value={$form.lotSizingMode}
										class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs"
									>
										{#each LOT_SIZING_MODES as lm}
											<option value={lm}>{LOT_SIZING_MODE_LABELS[lm]}</option>
										{/each}
									</select>
								</div>
							</div>

							<p class="text-[11px] text-muted-foreground -mt-2 leading-snug">
								{#if $form.lotSizingMode === 'exact'}
									Sugiere exactamente la cantidad faltante, sin redondear a tandas.
								{:else if $form.lotSizingMode === 'min_plus_step'}
									Arranca en un mínimo inicial y luego suma de a pasos fijos.
								{:else}
									Redondea hacia arriba en tandas completas (ej. si faltan 5 y el paso es 12, sugiere 12).
								{/if}
							</p>

								{#if $form.lotSizingMode === 'batch_multiple' || $form.lotSizingMode === 'min_plus_step'}
									<div class="grid grid-cols-2 gap-3">
										{#if $form.lotSizingMode === 'min_plus_step'}
											<div class="space-y-1">
												<Label for="new-item-min-batch" class="text-xs font-semibold">
													Mínimo inicial
												</Label>
												<Input
													id="new-item-min-batch"
													name="minBatchQuantity"
													type="number"
													step="any"
													min="0.0001"
													bind:value={$form.minBatchQuantity}
													placeholder={String($form.yieldQuantity || 1)}
													class="h-9 font-mono text-sm"
												/>
											</div>
										{/if}
										<div class="space-y-1">
											<Label for="new-item-batch-step" class="text-xs font-semibold">
												Paso de lote (opcional)
											</Label>
											<Input
												id="new-item-batch-step"
												name="batchStep"
												type="number"
												step="any"
												min="0.0001"
												bind:value={$form.batchStep}
												placeholder={String($form.yieldQuantity || 1)}
												class="h-9 font-mono text-sm"
											/>
										</div>
									</div>
								{/if}

								<label class="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3 cursor-pointer">
									<input
										type="checkbox"
										bind:checked={$form.isPhantom}
										class="mt-0.5 size-4 rounded border-input accent-primary"
									/>
									<div>
										<p class="text-xs font-semibold text-foreground">
											Sub-receta al vuelo (phantom)
										</p>
										<p class="text-[11px] text-muted-foreground leading-snug">
											No guarda stock ni crea orden de producción propia; sus ingredientes pasan directo a la orden del producto que la usa (ej. un almíbar o relleno rápido).
										</p>
									</div>
								</label>

								{#if $form.isPhantom}
									<input type="hidden" name="shelfLifePolicy" value="none" />
									<input type="hidden" name="shelfLifeValue" value="" />
								{:else}
									<ShelfLifeSelector
										policy={$form.shelfLifePolicy}
										value={$form.shelfLifeValue}
										onPolicyChange={(next) => {
											$form.shelfLifePolicy = next;
										}}
										onValueChange={(next) => {
											$form.shelfLifeValue = next;
										}}
									/>
								{/if}
							{/if}

							{#if canBuy}
								<div class="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/15 p-3">
									<div class="space-y-1">
										<Label for="new-item-ref-cost" class="text-xs font-semibold">
											Costo de compra ($)
										</Label>
										<Input
											id="new-item-ref-cost"
											name="referenceCost"
											type="number"
											step="0.01"
											min="0"
											bind:value={$form.referenceCost}
											class="h-9 font-mono text-sm"
										/>
									</div>
									<div class="space-y-1">
										<Label for="new-item-purch-qty" class="text-xs font-semibold">
											Por cantidad ({$form.baseUnit === 'unit' ? 'un' : $form.baseUnit})
										</Label>
										<Input
											id="new-item-purch-qty"
											name="purchaseQuantity"
											type="number"
											step="any"
											min="0.0001"
											bind:value={$form.purchaseQuantity}
											class="h-9 font-mono text-sm"
										/>
									</div>
									<p class="col-span-2 text-[10px] text-muted-foreground">
										Referencia inicial para calcular costos de recetas y compras estimadas.
									</p>
								</div>
							{/if}

							{#if !$form.isPhantom && $form.shelfLifePolicy !== 'immediate'}
								<div class="space-y-1.5">
									<Label for="new-item-min-stock" class="text-xs font-semibold">
										Stock mínimo de seguridad / vidriera ({$form.baseUnit === 'unit' ? 'un' : $form.baseUnit})
									</Label>
									<Input
										id="new-item-min-stock"
										name="minStock"
										type="number"
										step="any"
										min="0"
										bind:value={$form.minStock}
										class="h-9 font-mono text-sm"
									/>
									<p class="text-[10px] text-muted-foreground">
										Activa alerta visual en Stock y actúa como colchón en Planificación MRP.
									</p>
								</div>
							{:else}
								<input type="hidden" name="minStock" value="0" />
							{/if}

							<div class="space-y-1.5">
								<Label for="new-item-notes" class="text-xs font-semibold">Notas (opcional)</Label>
								<Input
									id="new-item-notes"
									name="notes"
									bind:value={$form.notes}
									placeholder="Observaciones, marca preferida o detalle..."
									class="h-9 text-sm"
								/>
							</div>
						</div>
					{/if}
				</div>

				<div class="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button
						type="button"
						variant="outline"
						onclick={() => {
							if (newItemStep === 1) {
								handleClose();
							} else {
								newItemStep = (newItemStep - 1) as 1 | 2;
							}
						}}
					>
						{newItemStep === 1 ? 'Cancelar' : '← Atrás'}
					</Button>

					{#if newItemStep < 3}
						<Button
							type="button"
							disabled={newItemStep === 2 && !$form.name?.trim()}
							onclick={() => (newItemStep = (newItemStep + 1) as 2 | 3)}
						>
							Siguiente →
						</Button>
					{:else}
						<Button
							type="submit"
							disabled={$delayed}
							class="gap-1.5"
						>
							<Check class="size-4" />
							<span>{$delayed ? 'Guardando...' : 'Crear artículo'}</span>
						</Button>
					{/if}
				</div>
			</form>
		</div>
	</div>
{/if}
