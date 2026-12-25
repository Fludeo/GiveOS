<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { UpdateSalesProductSchema } from '#lib/schemas/sales-product.schema';
	import { REPLENISHMENT_MODE_LABELS, type Item } from '#lib/features/items/domain/item.entity';
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Layers from '@lucide/svelte/icons/layers';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import ProductOptionGroupsEditor from '../product-option-groups-editor.svelte';
	import { formatCurrency, formatQuantity, calculateComponentsRecipeCost } from '../utils';

	interface Props {
		open: boolean;
		formData: SuperValidated<Infer<UpdateSalesProductSchema>>;
		product: SalesProductWithItems | null;
		businessId: string;
		linkableItems: Item[];
		recipeSummaries: Record<string, { estimatedUnitCost: number }>;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		formData,
		product,
		businessId,
		linkableItems,
		recipeSummaries,
		onClose
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, submitting, reset } = superForm(formData, {
		dataType: 'json',
		onResult({ result }) {
			if (result.type === 'success') {
				handleClose();
			} else if (result.type === 'failure') {
				const errMsg =
					(result.data as any)?.error ||
					'Revisa los campos del producto y sus opciones (ningún nombre de grupo u opción puede estar vacío).';
				toast.error('No se pudo guardar el producto', errMsg);
			}
		}
	});

	let editTab = $state<'general' | 'pricing' | 'options'>('general');

	$effect(() => {
		if (open && product) {
			editTab = 'general';
			reset();
			$form.id = product.id;
			$form.businessId = businessId;
			$form.name = product.name;
			$form.salePrice = product.salePrice;
			$form.description = product.description ?? '';
			$form.isActive = product.isActive;
			$form.isShortcut = product.isShortcut;
			$form.defaultFulfillmentMode =
				product.components.length > 0 && product.defaultFulfillmentMode === 'jit' ? 'jit' : 'stock';
			$form.directStock = product.components.length > 0 ? null : (product.directStock ?? null);
			$form.directCost = product.components.length > 0 ? null : (product.directCost ?? null);
			if (product.components.length > 0) {
				$form.components = product.components.map((c) => ({
					itemId: c.itemId,
					quantity: c.quantity
				}));
			} else {
				$form.components = [];
			}
			$form.pricingTiers = product.pricingTiers ?? [];
			$form.optionGroups = Array.isArray(product.optionGroups)
				? JSON.parse(JSON.stringify(product.optionGroups))
				: [];
		}
	});

	function handleClose() {
		open = false;
		onClose();
	}

	function addEditSalesComponentLine() {
		if (linkableItems.length === 0) return;
		const unused =
			linkableItems.find((cand) => !$form.components.some((c) => c.itemId === cand.id)) ??
			linkableItems[0];
		$form.components = [...$form.components, { itemId: unused.id, quantity: 1 }];
		$form.directStock = null;
		$form.directCost = null;
	}

	function removeEditSalesComponentLine(index: number) {
		$form.components = $form.components.filter((_, i) => i !== index);
		if ($form.components.length === 0) {
			$form.defaultFulfillmentMode = 'stock';
		}
	}

	const tracksDirectStock = $derived(
		$form.components.length === 0 && $form.directStock !== null && $form.directStock !== undefined
	);

	function toggleDirectStock(enabled: boolean) {
		$form.directStock = enabled ? 0 : null;
	}

	const estimatedCost = $derived(
		$form.components.length > 0
			? calculateComponentsRecipeCost($form.components, linkableItems, recipeSummaries)
			: typeof $form.directCost === 'number' && Number.isFinite($form.directCost) && $form.directCost > 0
				? $form.directCost
				: 0
	);

	function handleDirectCostInput(rawValue: string) {
		const trimmed = rawValue.trim();
		if (!trimmed) {
			$form.directCost = null;
			return;
		}
		const parsed = Number(trimmed);
		$form.directCost = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
	}

	function addEditPricingTier(preset?: { minQuantity: number; value: number }) {
		const current = $form.pricingTiers ?? [];
		if (preset) {
			if (current.some((t) => t.minQuantity === preset.minQuantity)) return;
			$form.pricingTiers = [
				...current,
				{ minQuantity: preset.minQuantity, type: 'percentage', value: preset.value }
			];
			return;
		}
		const maxQty = current.reduce((acc, t) => Math.max(acc, t.minQuantity || 0), 0);
		const nextMinQty = maxQty >= 2 ? maxQty + 3 : 6;
		$form.pricingTiers = [
			...current,
			{ minQuantity: nextMinQty, type: 'percentage', value: 10 }
		];
	}

	function removeEditPricingTier(index: number) {
		$form.pricingTiers = ($form.pricingTiers ?? []).filter((_, i) => i !== index);
	}

	function getEditTierPreviewUnitPrice(tier: { type: 'percentage' | 'fixed_price'; value: number }): number {
		const base = Number($form.salePrice) || 0;
		const val = Number(tier.value) || 0;
		if (tier.type === 'fixed_price') return Math.max(0, val);
		return Math.max(0, base * (1 - Math.min(100, Math.max(0, val)) / 100));
	}
</script>

{#if open && product}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && !$submitting) handleClose();
		}}
	>
		<div class="w-full max-w-full {editTab === 'options' ? 'sm:max-w-3xl' : 'sm:max-w-lg'} max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl transition-all">
			<div class="border-b border-border px-4 sm:px-6 pt-4 sm:pt-5 pb-3">
				<div class="flex items-start justify-between gap-3">
					<div class="space-y-1 min-w-0">
						<div class="flex items-center gap-2">
							<Badge variant="secondary" class="font-mono text-xs">
								{product.code}
							</Badge>
							{#if $form.components.length > 1}
								<Badge variant="outline" class="text-xs">Combo</Badge>
							{/if}
						</div>
						<h2 class="text-base sm:text-lg font-bold text-foreground truncate">
							Editar "{product.name}"
						</h2>
					</div>
					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-9 sm:size-8 shrink-0"
						onclick={handleClose}
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</Button>
				</div>

				<div class="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/30 p-0.5">
					<Button
						type="button"
						variant={editTab === 'general' ? 'default' : 'ghost'}
						size="sm"
						class="h-10 sm:h-8 px-2 text-xs font-semibold"
						onclick={() => (editTab = 'general')}
					>
						General
					</Button>
					<Button
						type="button"
						variant={editTab === 'pricing' ? 'default' : 'ghost'}
						size="sm"
						class="h-10 sm:h-8 px-2 text-xs font-semibold gap-1"
						onclick={() => (editTab = 'pricing')}
					>
						<Layers class="size-3.5 shrink-0" />
						<span class="truncate">Escalas ({($form.pricingTiers ?? []).length})</span>
					</Button>
					<Button
						type="button"
						variant={editTab === 'options' ? 'default' : 'ghost'}
						size="sm"
						class="h-10 sm:h-8 px-2 text-xs font-semibold gap-1"
						onclick={() => (editTab = 'options')}
					>
						<SlidersHorizontal class="size-3.5 shrink-0" />
						<span class="truncate">Opciones ({($form.optionGroups ?? []).length})</span>
					</Button>
				</div>
			</div>

			<form
				method="POST"
				action="?/updateSalesProduct"
				use:enhance
				class="flex min-h-0 flex-1 flex-col"
			>
				<div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
					{#if editTab === 'general'}
					<div class="space-y-2">
						<Label for="edit-sp-name">Nombre Comercial</Label>
						<Input
							id="edit-sp-name"
							name="name"
							bind:value={$form.name}
							class="h-10"
							required
						/>
						{#if $errors.name}
							<p class="text-xs text-destructive">{$errors.name}</p>
						{/if}
					</div>

					<!-- Lista de Ítems asociados -->
					<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
						<div class="flex items-center justify-between gap-2">
							<span class="text-xs font-semibold text-foreground">
								Ítems que incluye ({$form.components.length})
							</span>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-9 sm:h-7 px-2.5 sm:px-2 text-xs"
								onclick={addEditSalesComponentLine}
							>
								<Plus class="size-3.5" />
								<span>Agregar ítem</span>
							</Button>
						</div>

						<div class="space-y-2">
							{#each $form.components as comp, idx (idx)}
								{@const selectedItem = linkableItems.find((i) => i.id === comp.itemId)}
								<div class="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-border bg-background p-2">
									<div class="min-w-[160px] flex-1">
										<select
											aria-label="Producto Final {idx + 1}"
											bind:value={comp.itemId}
											class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 py-1 text-base sm:text-xs shadow-2xs"
											required
										>
											{#each linkableItems as candidate (candidate.id)}
												<option value={candidate.id}>
													[{candidate.code}] {candidate.name} ({REPLENISHMENT_MODE_LABELS[candidate.replenishmentMode]} · Stock: {formatQuantity(candidate.currentStock)} {candidate.baseUnit === 'unit' ? 'un' : candidate.baseUnit})
												</option>
											{/each}
										</select>
									</div>

									<div class="flex items-center gap-1.5 w-full sm:w-auto">
										<Input
											type="number"
											step="any"
											min="0"
											bind:value={comp.quantity}
											class="h-10 sm:h-9 flex-1 sm:w-20 text-right font-mono text-base sm:text-xs"
											required
										/>
										<span class="w-8 text-[11px] text-muted-foreground">
											{selectedItem?.baseUnit === 'unit' ? 'un' : (selectedItem?.baseUnit ?? 'un')}
										</span>
										<HoldConfirmButton
											size="icon"
											variant="subtle"
											durationMs={900}
											class="size-10 sm:size-8 shrink-0"
											title="Mantené presionado para quitar asociación"
											aria-label="Quitar asociación"
											hintToastMessage="Mantené presionado para quitar la asociación con este ítem."
											onConfirm={() => removeEditSalesComponentLine(idx)}
										>
											<Trash2 class="size-4 sm:size-3.5" />
										</HoldConfirmButton>
									</div>
								</div>
							{/each}
						</div>
						{#if $errors.components}
							<p class="text-xs text-destructive">{$errors.components}</p>
						{/if}
					</div>

					{#if $form.components.length > 0}
						<div class="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
							<p class="text-xs text-emerald-800 dark:text-emerald-200">
								Stock gestionado automáticamente por <strong>Inventario</strong> según los ítems vinculados.
							</p>
							<div class="space-y-1.5">
								<Label class="text-xs font-semibold text-foreground">
									Modo por defecto en pedidos / encargos
								</Label>
								<div class="grid grid-cols-2 gap-2">
									<button
										type="button"
										onclick={() => ($form.defaultFulfillmentMode = 'stock')}
										class="rounded-lg border px-3 py-2.5 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'stock'
											? 'border-primary bg-primary/10 font-semibold text-foreground'
											: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
									>
										<span class="block">Desde Stock</span>
										<span class="block text-[10px] opacity-75">Descuenta stock disponible</span>
									</button>
									<button
										type="button"
										onclick={() => ($form.defaultFulfillmentMode = 'jit')}
										class="rounded-lg border px-3 py-2.5 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'jit'
											? 'border-primary bg-primary/10 font-semibold text-foreground'
											: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
									>
										<span class="block">JIT (A pedido)</span>
										<span class="block text-[10px] opacity-75">Va a cola de producción</span>
									</button>
								</div>
								<p class="text-[11px] text-muted-foreground">
									En ventas inmediatas de mostrador siempre se usa despacho inmediato.
								</p>
							</div>
						</div>
					{:else}
						<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
							<label class="flex items-start gap-2.5 cursor-pointer">
								<input
									type="checkbox"
									checked={tracksDirectStock}
									onchange={(e) => toggleDirectStock(e.currentTarget.checked)}
									class="mt-0.5 size-4 rounded border-input text-primary focus:ring-primary"
								/>
								<div class="space-y-0.5">
									<span class="block text-xs font-semibold text-foreground">
										Controlar stock directo (disponibilidad inmediata)
									</span>
									<span class="block text-[11px] text-muted-foreground">
										Sin marcar, el producto se vende por encargo sin límite de stock.
									</span>
								</div>
							</label>

							{#if tracksDirectStock}
								<div class="flex items-center gap-2 pt-1">
									<Label for="edit-sp-direct-stock" class="text-xs text-muted-foreground shrink-0">
										Stock actual:
									</Label>
									<Input
										id="edit-sp-direct-stock"
										name="directStock"
										type="number"
										step="any"
										min="0"
										bind:value={$form.directStock}
										class="h-10 sm:h-9 w-28 text-right font-mono text-base sm:text-sm"
										required
									/>
									<span class="text-xs text-muted-foreground">un</span>
								</div>
							{/if}
						</div>
					{/if}

					<div class="grid grid-cols-1 gap-4 {$form.components.length === 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}">
						<div class="space-y-2">
							<Label for="edit-sp-price">Precio de Venta ($)</Label>
							<Input
								id="edit-sp-price"
								name="salePrice"
								type="number"
								step="any"
								min="0"
								bind:value={$form.salePrice}
								class="h-10 font-mono"
								required
							/>
							{#if $errors.salePrice}
								<p class="text-xs text-destructive">{$errors.salePrice}</p>
							{/if}
						</div>

						{#if $form.components.length === 0}
							<div class="space-y-2">
								<Label for="edit-sp-cost">Precio de Costo ($)</Label>
								<Input
									id="edit-sp-cost"
									name="directCost"
									type="number"
									step="any"
									min="0"
									value={$form.directCost ?? ''}
									oninput={(e) => handleDirectCostInput(e.currentTarget.value)}
									class="h-10 font-mono"
									placeholder="Opcional"
								/>
								{#if $errors.directCost}
									<p class="text-xs text-destructive">{$errors.directCost}</p>
								{/if}
							</div>
						{/if}

						<div class="space-y-2">
							<Label for="edit-sp-active">Estado</Label>
							<select
								id="edit-sp-active"
								name="isActive"
								value={$form.isActive ? 'true' : 'false'}
								onchange={(e) => {
									$form.isActive = e.currentTarget.value === 'true';
								}}
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-sm"
							>
								<option value="true">Activo para Órdenes</option>
								<option value="false">Pausado</option>
							</select>
						</div>
					</div>

					<div class="space-y-2">
						<Label for="edit-sp-desc">Descripción</Label>
						<Input
							id="edit-sp-desc"
							name="description"
							bind:value={$form.description}
							class="h-10"
						/>
						{#if $errors.description}
							<p class="text-xs text-destructive">{$errors.description}</p>
						{/if}
					</div>

					<div class="flex items-center gap-2 pt-1">
						<input
							id="edit-sp-shortcut"
							name="isShortcut"
							type="checkbox"
							bind:checked={$form.isShortcut}
							class="size-4 rounded border-input text-primary focus:ring-primary"
						/>
						<Label for="edit-sp-shortcut" class="text-xs font-medium cursor-pointer">
							⭐ Fijar como Atajo Rápido en la pantalla de Ventas / Órdenes
						</Label>
					</div>

					<div class="rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Costo estimado según Receta:</span>
							<span class="font-mono font-semibold text-foreground">
								{formatCurrency(estimatedCost)}
							</span>
						</div>
						<div class="mt-1 flex items-center justify-between">
							<span class="text-muted-foreground">Margen bruto proyectado:</span>
							<span
								class="font-mono font-semibold {$form.salePrice - estimatedCost >= 0
									? 'text-emerald-600'
									: 'text-destructive'}"
							>
								{formatCurrency($form.salePrice - estimatedCost)}
							</span>
						</div>
					</div>
					{:else if editTab === 'pricing'}
						<div class="space-y-4">
							<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
								<span class="text-muted-foreground">Precio unitario base:</span>
								<span class="font-mono font-bold text-foreground">
									{formatCurrency($form.salePrice)} c/u
								</span>
							</div>

							<div class="flex flex-wrap items-center justify-between gap-2">
								<div>
									<p class="text-xs font-semibold text-foreground">
										Precios por volumen / cantidad
									</p>
									<p class="text-[11px] text-muted-foreground">
										Define descuentos porcentuales o precios fijos por cantidad vendida.
									</p>
								</div>
								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-9 sm:h-8 shrink-0 gap-1 px-2.5 text-xs"
									onclick={() => addEditPricingTier()}
								>
									<Plus class="size-3.5" />
									<span>Agregar precio</span>
								</Button>
							</div>

							<div class="flex flex-wrap items-center gap-1.5">
								<span class="text-[11px] text-muted-foreground">Atajos rápidos:</span>
								<button
									type="button"
									onclick={() => addEditPricingTier({ minQuantity: 6, value: 10 })}
									class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
								>
									+ 6u (-10%)
								</button>
								<button
									type="button"
									onclick={() => addEditPricingTier({ minQuantity: 12, value: 15 })}
									class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
								>
									+ 12u (-15%)
								</button>
							</div>

							{#if ($form.pricingTiers ?? []).length === 0}
								<div class="rounded-xl border border-dashed border-border p-6 text-center">
									<Layers class="mx-auto size-8 text-muted-foreground/50" />
									<p class="mt-2 text-xs font-semibold text-foreground">
										Sin escalas de precio configuradas
									</p>
									<p class="mt-1 text-[11px] text-muted-foreground">
										Ejemplo: desde 6 unidades → 10% de descuento, o desde 12 unidades → precio fijo mayorista.
									</p>
								</div>
							{:else}
								<div class="space-y-2.5">
									{#each $form.pricingTiers as tier, idx (idx)}
										{@const previewUnit = getEditTierPreviewUnitPrice(tier)}
										<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
											<div class="grid grid-cols-2 sm:grid-cols-12 items-end gap-2">
												<div class="sm:col-span-3 space-y-1">
													<Label class="text-[11px] text-muted-foreground">Desde (un.)</Label>
													<Input
														type="number"
														min="2"
														step="1"
														bind:value={tier.minQuantity}
														class="h-10 sm:h-9 font-mono text-base sm:text-xs text-right"
														required
													/>
												</div>
												<div class="sm:col-span-4 space-y-1">
													<Label class="text-[11px] text-muted-foreground">Tipo</Label>
													<select
														bind:value={tier.type}
														class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-base sm:text-xs shadow-2xs"
													>
														<option value="percentage">% Descuento</option>
														<option value="fixed_price">Precio fijo c/u</option>
													</select>
												</div>
												<div class="sm:col-span-3 space-y-1">
													<Label class="text-[11px] text-muted-foreground">
														{tier.type === 'percentage' ? 'Desc. (%)' : 'Precio ($)'}
													</Label>
													<Input
														type="number"
														min="0"
														max={tier.type === 'percentage' ? 100 : undefined}
														step="any"
														bind:value={tier.value}
														class="h-10 sm:h-9 font-mono text-base sm:text-xs text-right"
														required
													/>
												</div>
												<div class="sm:col-span-2 flex justify-end">
													<Button
														type="button"
														size="icon"
														variant="ghost"
														class="size-10 sm:size-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
														title="Eliminar escala"
														onclick={() => removeEditPricingTier(idx)}
													>
														<Trash2 class="size-4 sm:size-3.5" />
													</Button>
												</div>
											</div>
											<div class="flex items-center justify-between text-[11px] text-muted-foreground border-t border-border/60 pt-1.5">
												<span>Llevando {tier.minQuantity || 2}+ unidades:</span>
												<span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
													{formatCurrency(previewUnit)} c/u
												</span>
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					{:else if editTab === 'options'}
						<ProductOptionGroupsEditor
							bind:optionGroups={$form.optionGroups}
							{linkableItems}
						/>
					{/if}
				</div>

				<div class="flex items-center justify-end gap-3 border-t border-border bg-muted/20 px-5 sm:px-6 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:py-4">
					<Button type="button" variant="outline" onclick={handleClose} disabled={$submitting}>
						Cancelar
					</Button>
					<Button type="submit" disabled={$submitting}>
						{$submitting ? 'Guardando...' : 'Guardar Cambios'}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
