<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { AddRecipeLineSchema } from '#lib/schemas/recipe-line.schema';
	import {
		areUnitsCompatible,
		REPLENISHMENT_MODE_LABELS,
		UNITS_OF_MEASURE,
		type Item,
		type UnitOfMeasure
	} from '#lib/features/items/domain/item.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import CirclePile from '@lucide/svelte/icons/circle-pile';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { toast } from '#lib/components/ui/toast';

	interface Props {
		open: boolean;
		formData: SuperValidated<Infer<AddRecipeLineSchema>>;
		parentItem: Item | null;
		businessId: string;
		availableComponents: Item[];
		onClose: () => void;
	}

	let {
		open = $bindable(),
		formData,
		parentItem,
		businessId,
		availableComponents,
		onClose
	}: Props = $props();

	let componentSearch = $state('');
	let keepAdding = $state(false);

	const filteredComponents = $derived.by(() => {
		const q = componentSearch.trim().toLowerCase();
		if (!q) return availableComponents;
		return availableComponents.filter(
			(c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
		);
	});

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message, reset } = superForm(formData, {
		resetForm: false,
		onResult: ({ result }) => {
			if (result.type === 'success') {
				if (keepAdding && parentItem) {
					toast.success('Ingrediente añadido', 'Podés seguir cargando el siguiente.');
					componentSearch = '';
					$form.quantity = '' as unknown as number;
					$form.notes = '';
				} else {
					handleClose();
				}
			}
		}
	});

	const selectedComponent = $derived(
		availableComponents.find((i) => i.id === $form.componentItemId) ?? null
	);

	const compatibleUnits = $derived<UnitOfMeasure[]>(
		selectedComponent
			? UNITS_OF_MEASURE.filter((u) => areUnitsCompatible(u, selectedComponent.baseUnit))
			: [...UNITS_OF_MEASURE]
	);

	$effect(() => {
		if (!open || !parentItem) return;
		const currentBusinessId = businessId;
		const currentParentId = parentItem.id;
		const components = filteredComponents;

		untrack(() => {
			$form.businessId = currentBusinessId;
			$form.parentItemId = currentParentId;
			if (components.length > 0) {
				if (!$form.componentItemId || !components.some((c) => c.id === $form.componentItemId)) {
					$form.componentItemId = components[0].id;
					$form.unit = components[0].baseUnit;
				}
			}
		});
	});

	$effect(() => {
		const comp = selectedComponent;
		if (!comp) return;
		untrack(() => {
			if (!areUnitsCompatible($form.unit as UnitOfMeasure, comp.baseUnit)) {
				$form.unit = comp.baseUnit;
			}
		});
	});

	function handleClose() {
		open = false;
		componentSearch = '';
		keepAdding = false;
		reset();
		onClose();
	}
</script>

{#if open && parentItem}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="add-recipe-modal-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar añadir ingrediente"
			onclick={handleClose}
		></button>
		<div class="relative z-10 w-full max-w-full sm:max-w-md max-h-[92dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="shrink-0 flex items-start justify-between gap-4 border-b border-border p-5">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<span class="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
							{parentItem.code}
						</span>
						<ReplenishmentModeBadge mode={parentItem.replenishmentMode} short={true} />
					</div>
					<h2 id="add-recipe-modal-title" class="text-lg font-bold text-foreground">
						Añadir a {parentItem.name}
					</h2>
					<p class="text-xs text-muted-foreground flex items-center gap-1">
						<CirclePile class="size-3 text-secondary shrink-0" />
						<span>Rinde {parentItem.yieldQuantity} {parentItem.baseUnit === 'unit' ? 'un' : parentItem.baseUnit}</span>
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
				method="POST"
				action="?/addRecipeLine"
				use:enhance
				class="flex flex-1 flex-col overflow-hidden"
			>
				<input type="hidden" name="businessId" bind:value={$form.businessId} />
				<input type="hidden" name="parentItemId" bind:value={$form.parentItemId} />

				<div class="flex-1 overflow-y-auto space-y-4 p-5">
					{#if $message}
						<div class="flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
							<AlertTriangle class="size-4 shrink-0" />
							<p class="text-xs font-semibold">{$message}</p>
						</div>
					{/if}

					<div class="space-y-2">
						<div class="flex items-center justify-between gap-2">
							<Label for="recipe-component-search">Ingrediente</Label>
							{#if componentSearch.trim()}
								<span class="text-[11px] text-muted-foreground">
									{filteredComponents.length} coincidencia{filteredComponents.length === 1 ? '' : 's'}
								</span>
							{/if}
						</div>
						<div class="relative">
							<Search class="pointer-events-none absolute top-3 sm:top-2.5 left-3 size-4 text-muted-foreground" />
							<Input
								id="recipe-component-search"
								type="search"
								bind:value={componentSearch}
								placeholder="Filtrar ingrediente por nombre o código..."
								class="h-10 sm:h-9 pl-9 text-base sm:text-sm"
							/>
						</div>
						<select
							id="recipe-componentItemId"
							name="componentItemId"
							bind:value={$form.componentItemId}
							class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs"
							required
						>
							{#if filteredComponents.length === 0}
								<option value="" disabled>Sin coincidencias para "{componentSearch}"</option>
							{:else}
								{#each filteredComponents as candidate (candidate.id)}
									<option value={candidate.id}>
										[{candidate.code}] {candidate.name} ({REPLENISHMENT_MODE_LABELS[candidate.replenishmentMode]})
									</option>
								{/each}
							{/if}
						</select>
						{#if $errors.componentItemId}
							<p class="text-xs text-destructive">{$errors.componentItemId}</p>
						{/if}
					</div>

					<div class="grid grid-cols-2 gap-3">
						<div class="space-y-1.5">
							<Label for="recipe-quantity">Cantidad</Label>
							<Input
								id="recipe-quantity"
								name="quantity"
								type="number"
								step="any"
								min="0"
								bind:value={$form.quantity}
								class="h-10 font-mono text-base sm:text-sm"
								placeholder="Ej. 250"
								required
							/>
							{#if $errors.quantity}
								<p class="text-xs text-destructive">{$errors.quantity}</p>
							{/if}
						</div>

						<div class="space-y-1.5">
							<Label for="recipe-unit">Unidad</Label>
							<select
								id="recipe-unit"
								name="unit"
								bind:value={$form.unit}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs"
							>
								{#each compatibleUnits as u}
									<option value={u}>{u === 'unit' ? 'un' : u}</option>
								{/each}
							</select>
							{#if $errors.unit}
								<p class="text-xs text-destructive">{$errors.unit}</p>
							{/if}
						</div>
					</div>
					<p class="-mt-2 text-[11px] text-muted-foreground">
						Solo se muestran unidades compatibles con el componente elegido; se convierten automáticamente.
					</p>

					<div class="space-y-1.5">
						<Label for="recipe-notes">Nota (opcional)</Label>
						<Input
							id="recipe-notes"
							name="notes"
							bind:value={$form.notes}
							class="h-10 sm:h-9 text-base sm:text-xs"
							placeholder="Ej. Relleno, cobertura"
						/>
						{#if $errors.notes}
							<p class="text-xs text-destructive">{$errors.notes}</p>
						{/if}
					</div>

					<label class="flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-xs font-medium text-foreground cursor-pointer">
						<input
							type="checkbox"
							bind:checked={keepAdding}
							class="size-4 rounded border-border accent-primary cursor-pointer"
						/>
						<span>Guardar y seguir agregando ingredientes</span>
					</label>
				</div>

				<div class="shrink-0 flex items-center justify-end gap-2.5 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-3.5">
					<Button type="button" variant="outline" class="h-10 sm:h-9" onclick={handleClose}>
						{keepAdding ? 'Listo' : 'Cancelar'}
					</Button>
					<Button type="submit" disabled={$delayed || filteredComponents.length === 0} class="h-10 sm:h-9 gap-1.5">
						<Plus class="size-4" />
						<span>{keepAdding ? 'Guardar y otro' : 'Añadir a Receta'}</span>
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
