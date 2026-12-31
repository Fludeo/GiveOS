<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { CreateItemSchema } from '#lib/schemas/item.schema';
	import {
		generateNextItemCode,
		UNITS_OF_MEASURE,
		UNIT_LABELS,
		type ReplenishmentMode
	} from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import NewItemModeStep from './new-item-mode-step.svelte';
	import NewItemParamsStep from './new-item-params-step.svelte';
	import X from '@lucide/svelte/icons/x';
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

	function handleSelectMode(mode: ReplenishmentMode) {
		$form.replenishmentMode = mode;
		$form.baseUnit = mode === 'buy' ? 'g' : 'unit';
		if (mode === 'buy') {
			$form.isPhantom = false;
		}
		$form.shelfLifePolicy = 'none';
		$form.shelfLifeValue = null;
		newItemStep = 2;
	}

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

<ModalShell
	{open}
	onClose={handleClose}
	closeDisabled={$delayed}
	size="lg"
	labelledBy="new-item-modal-title"
	closeLabel="Cerrar nuevo artículo"
	panelClass="shadow-xl"
>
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
						<NewItemModeStep
							selectedMode={$form.replenishmentMode}
							onSelectMode={handleSelectMode}
						/>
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
									class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs"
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
						<NewItemParamsStep
							{canMake}
							{canBuy}
							baseUnit={$form.baseUnit}
							bind:yieldQuantity={$form.yieldQuantity}
							bind:lotSizingMode={$form.lotSizingMode}
							bind:minBatchQuantity={$form.minBatchQuantity}
							bind:batchStep={$form.batchStep}
							bind:isPhantom={$form.isPhantom}
							bind:shelfLifePolicy={$form.shelfLifePolicy}
							bind:shelfLifeValue={$form.shelfLifeValue}
							bind:referenceCost={$form.referenceCost}
							bind:purchaseQuantity={$form.purchaseQuantity}
							bind:minStock={$form.minStock}
							bind:notes={$form.notes}
						/>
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
</ModalShell>
