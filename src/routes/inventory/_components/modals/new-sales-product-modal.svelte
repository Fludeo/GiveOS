<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type { CreateSalesProductSchema } from '#lib/schemas/sales-product.schema';
	import { REPLENISHMENT_MODE_LABELS, type Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Star from '@lucide/svelte/icons/star';
	import Check from '@lucide/svelte/icons/check';
	import CakeSlice from '@lucide/svelte/icons/cake-slice';
	import Layers from '@lucide/svelte/icons/layers';
	import ProductOptionGroupsEditor from '../product-option-groups-editor.svelte';
	import { formatCurrency, formatQuantity, calculateComponentsRecipeCost } from '../utils';

	interface Props {
		open: boolean;
		formData: SuperValidated<Infer<CreateSalesProductSchema>>;
		businessId: string;
		linkableItems: Item[];
		recipeSummaries: Record<string, { estimatedUnitCost: number }>;
		nextCode: string;
		onClose: () => void;
		onOpenNewItem?: () => void;
	}

	let {
		open = $bindable(),
		formData,
		businessId,
		linkableItems,
		recipeSummaries,
		nextCode,
		onClose,
		onOpenNewItem
	}: Props = $props();

	let newSalesStep = $state<1 | 2 | 3 | 4>(1);
	let newSalesIsCombo = $state(false);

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
				toast.error('No se pudo crear el producto', errMsg);
			}
		}
	});

	$effect(() => {
		if (open) {
			newSalesStep = 1;
			newSalesIsCombo = false;
			reset();
			$form.businessId = businessId;
			$form.code = nextCode;
			$form.components = [];
			$form.name = '';
			$form.salePrice = 0;
			$form.description = '';
			$form.isShortcut = false;
			$form.defaultFulfillmentMode = 'stock';
			$form.directStock = null;
			$form.directCost = null;
			$form.pricingTiers = [];
			$form.optionGroups = [];
		}
	});

	function handleClose() {
		open = false;
		onClose();
	}

	function addNewSalesComponentLine() {
		if (linkableItems.length === 0) return;
		const unused =
			linkableItems.find((cand) => !$form.components.some((c) => c.itemId === cand.id)) ??
			linkableItems[0];
		$form.components = [...$form.components, { itemId: unused.id, quantity: 1 }];
		$form.directStock = null;
		$form.directCost = null;
	}

	function removeNewSalesComponentLine(index: number) {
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

	function addPricingTier() {
		const current = $form.pricingTiers ?? [];
		const maxQty = current.reduce((acc, t) => Math.max(acc, t.minQuantity || 0), 0);
		const nextMinQty = maxQty >= 2 ? maxQty + 3 : 6;
		$form.pricingTiers = [
			...current,
			{ minQuantity: nextMinQty, type: 'percentage', value: 10 }
		];
	}

	function removePricingTier(index: number) {
		$form.pricingTiers = ($form.pricingTiers ?? []).filter((_, i) => i !== index);
	}

	function getTierPreviewUnitPrice(tier: { type: 'percentage' | 'fixed_price'; value: number }): number {
		const base = Number($form.salePrice) || 0;
		const val = Number(tier.value) || 0;
		if (tier.type === 'fixed_price') return Math.max(0, val);
		return Math.max(0, base * (1 - Math.min(100, Math.max(0, val)) / 100));
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="new-sales-product-title"
	>
		<div class="w-full max-w-full {newSalesStep === 4 ? 'sm:max-w-3xl' : 'sm:max-w-lg'} max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl transition-all">
			<!-- Header con Barra de Progreso y Paso -->
			<div class="border-b border-border p-5">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<span class="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
							Paso {newSalesStep} de 4
						</span>
						<span class="text-xs font-mono text-muted-foreground">{nextCode}</span>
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

				<h2 id="new-sales-product-title" class="mt-3 text-lg font-bold text-foreground">
					{#if newSalesStep === 1}
						¿Qué producto vas a vender?
					{:else if newSalesStep === 2}
						Precio base y venta rápida
					{:else if newSalesStep === 3}
						Precios por cantidad (opcional)
					{:else}
						Opciones y variantes (opcional)
					{/if}
				</h2>

				<!-- Pestañas / Barra de progreso visual -->
				<div class="mt-3 grid grid-cols-4 gap-1.5">
					<button
						type="button"
						onclick={() => (newSalesStep = 1)}
						class="flex flex-col gap-1 text-left cursor-pointer"
					>
						<div class="h-1 w-full rounded-full {newSalesStep >= 1 ? 'bg-primary' : 'bg-muted'}"></div>
						<span class="text-[11px] font-medium {newSalesStep === 1 ? 'text-primary font-semibold' : 'text-muted-foreground'}">
							1. Producto
						</span>
					</button>
					<button
						type="button"
						disabled={!$form.name.trim()}
						onclick={() => (newSalesStep = 2)}
						class="flex flex-col gap-1 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
					>
						<div class="h-1 w-full rounded-full {newSalesStep >= 2 ? 'bg-primary' : 'bg-muted'}"></div>
						<span class="text-[11px] font-medium {newSalesStep === 2 ? 'text-primary font-semibold' : 'text-muted-foreground'}">
							2. Precio base
						</span>
					</button>
					<button
						type="button"
						disabled={!$form.name.trim()}
						onclick={() => (newSalesStep = 3)}
						class="flex flex-col gap-1 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
					>
						<div class="h-1 w-full rounded-full {newSalesStep >= 3 ? 'bg-primary' : 'bg-muted'}"></div>
						<span class="text-[11px] font-medium {newSalesStep === 3 ? 'text-primary font-semibold' : 'text-muted-foreground'}">
							3. Escalas ({($form.pricingTiers ?? []).length})
						</span>
					</button>
					<button
						type="button"
						disabled={!$form.name.trim()}
						onclick={() => (newSalesStep = 4)}
						class="flex flex-col gap-1 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
					>
						<div class="h-1 w-full rounded-full {newSalesStep >= 4 ? 'bg-primary' : 'bg-muted'}"></div>
						<span class="text-[11px] font-medium {newSalesStep === 4 ? 'text-primary font-semibold' : 'text-muted-foreground'}">
							4. Opciones ({($form.optionGroups ?? []).length})
						</span>
					</button>
				</div>
			</div>

				<form
					method="POST"
					action="?/createSalesProduct"
					use:enhance
					class="flex min-h-0 flex-1 flex-col"
				>
					<div class="min-h-0 flex-1 overflow-y-auto p-6">
						{#if newSalesStep === 1}
							<!-- PASO 1: Nombre y Componentes (Opcional) -->
							<div class="space-y-4">
								<div class="space-y-2">
									<Label for="sp-step-name">Nombre Comercial</Label>
									<Input
										id="sp-step-name"
										name="name"
										bind:value={$form.name}
										placeholder="Ej. Torta Selva Negra o Combo Cumpleaños"
										class="h-11 text-base font-medium"
										required
										autofocus
									/>
									{#if $errors.name}
										<p class="text-xs text-destructive">{$errors.name}</p>
									{/if}
								</div>

								<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
									<div class="flex items-center justify-between gap-2">
										<div class="space-y-0.5">
											<Label class="text-xs font-semibold text-foreground">
												Vincular con Inventario / Receta (opcional)
											</Label>
											<p class="text-[11px] text-muted-foreground">
												Puedes vender este producto sin vincular insumos ni recetas.
											</p>
										</div>
										{#if linkableItems.length > 0 && $form.components.length === 0}
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="h-7 px-2.5 text-xs shrink-0"
												onclick={() => {
													addNewSalesComponentLine();
													newSalesIsCombo = true;
												}}
											>
												<Plus class="size-3.5" />
												<span>Vincular</span>
											</Button>
										{:else if linkableItems.length === 0 && onOpenNewItem}
											<button
												type="button"
												onclick={() => {
													handleClose();
													onOpenNewItem();
												}}
												class="text-xs font-medium text-primary hover:underline shrink-0"
											>
												+ Crear ítem
											</button>
										{/if}
									</div>

									{#if $form.components.length > 0}
										<div class="space-y-2">
											{#each $form.components as comp, idx (idx)}
												{@const selectedItem = linkableItems.find((i) => i.id === comp.itemId)}
												<div class="flex items-center gap-2 rounded-lg border border-border bg-background p-2">
													<div class="min-w-0 flex-1">
														<select
															aria-label="Ítem {idx + 1}"
															bind:value={comp.itemId}
															class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-2xs"
															required
														>
															{#each linkableItems as candidate (candidate.id)}
																<option value={candidate.id}>
																	[{candidate.code}] {candidate.name} ({REPLENISHMENT_MODE_LABELS[candidate.replenishmentMode]} · {formatQuantity(candidate.currentStock)} {candidate.baseUnit === 'unit' ? 'un' : candidate.baseUnit})
																</option>
															{/each}
														</select>
													</div>

													<div class="flex items-center gap-1.5">
														<Input
															type="number"
															step="any"
															min="0"
															bind:value={comp.quantity}
															class="h-9 w-18 text-right font-mono text-xs"
															required
														/>
														<span class="w-7 text-[11px] text-muted-foreground">
															{selectedItem?.baseUnit ?? 'u'}
														</span>
													</div>

													<Button
														type="button"
														size="icon"
														variant="ghost"
														class="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
														title="Quitar vínculo"
														onclick={() => removeNewSalesComponentLine(idx)}
													>
														<Trash2 class="size-3.5" />
													</Button>
												</div>
											{/each}

											{#if $errors.components}
												<p class="text-xs text-destructive">{$errors.components}</p>
											{/if}

											<Button
												type="button"
												variant="outline"
												size="sm"
												class="w-full text-xs"
												onclick={addNewSalesComponentLine}
											>
												<Plus class="size-3.5" />
												<span>Agregar otro ítem (combo)</span>
											</Button>
										</div>
									{/if}
								</div>

								{#if $form.components.length > 0}
									<div class="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
										<p class="text-xs text-emerald-800 dark:text-emerald-200">
											Stock gestionado automáticamente por <strong>Inventario</strong> según los ítems vinculados.
										</p>
										<div class="space-y-1.5">
											<Label for="sp-step-fulfillment-mode" class="text-xs font-semibold text-foreground">
												Modo por defecto en pedidos / encargos
											</Label>
											<div class="grid grid-cols-2 gap-2">
												<button
													type="button"
													onclick={() => ($form.defaultFulfillmentMode = 'stock')}
													class="rounded-lg border px-3 py-2 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'stock'
														? 'border-primary bg-primary/10 font-semibold text-foreground'
														: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
												>
													<span class="block">Desde Stock</span>
													<span class="block text-[10px] opacity-75">Descuenta stock disponible</span>
												</button>
												<button
													type="button"
													onclick={() => ($form.defaultFulfillmentMode = 'jit')}
													class="rounded-lg border px-3 py-2 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'jit'
														? 'border-primary bg-primary/10 font-semibold text-foreground'
														: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
												>
													<span class="block">JIT (A pedido)</span>
													<span class="block text-[10px] opacity-75">Va a cola de producción</span>
												</button>
											</div>
											<p class="text-[11px] text-muted-foreground">
												En ventas inmediatas de mostrador siempre se usa despacho inmediato. En pedidos podés cambiarlo ítem por ítem.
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
													Ideal si no usas recetas. Sin marcar, el producto queda disponible siempre por encargo.
												</span>
											</div>
										</label>

										{#if tracksDirectStock}
											<div class="flex items-center gap-2 pt-1">
												<Label for="sp-direct-stock" class="text-xs text-muted-foreground shrink-0">
													Stock actual:
												</Label>
												<Input
													id="sp-direct-stock"
													name="directStock"
													type="number"
													step="any"
													min="0"
													bind:value={$form.directStock}
													class="h-9 w-28 text-right font-mono text-sm"
													required
												/>
												<span class="text-xs text-muted-foreground">un</span>
											</div>
										{/if}
									</div>
								{/if}
							</div>
						{:else if newSalesStep === 2}
							<!-- PASO 2: Precio y Atajos -->
							<div class="space-y-4">
								<div class="grid grid-cols-1 gap-4 {$form.components.length === 0 ? 'sm:grid-cols-2' : ''}">
									<div class="space-y-2">
										<Label for="sp-step-price">Precio de Venta ($)</Label>
										<Input
											id="sp-step-price"
											name="salePrice"
											type="number"
											step="any"
											min="0"
											bind:value={$form.salePrice}
											class="h-11 font-mono text-xl font-bold"
											placeholder="0.00"
											required
											autofocus
										/>
										{#if $errors.salePrice}
											<p class="text-xs text-destructive">{$errors.salePrice}</p>
										{/if}
									</div>

									{#if $form.components.length === 0}
										<div class="space-y-2">
											<Label for="sp-step-cost">Precio de Costo ($)</Label>
											<Input
												id="sp-step-cost"
												name="directCost"
												type="number"
												step="any"
												min="0"
												value={$form.directCost ?? ''}
												oninput={(e) => handleDirectCostInput(e.currentTarget.value)}
												class="h-11 font-mono text-base"
												placeholder="Opcional"
											/>
											{#if $errors.directCost}
												<p class="text-xs text-destructive">{$errors.directCost}</p>
											{/if}
										</div>
									{/if}
								</div>

								<!-- Resumen de Costo y Margen -->
								<div class="rounded-xl border border-border bg-muted/30 p-3.5 text-xs space-y-1.5">
									<div class="flex items-center justify-between">
										<span class="text-muted-foreground">Costo estimado:</span>
										<span class="font-mono font-semibold text-foreground">
											{formatCurrency(estimatedCost)}
										</span>
									</div>
									<div class="flex items-center justify-between">
										<span class="text-muted-foreground">Margen proyectado:</span>
										<span
											class="font-mono font-semibold {$form.salePrice - estimatedCost >= 0
												? 'text-emerald-600'
												: 'text-destructive'}"
										>
											{formatCurrency($form.salePrice - estimatedCost)}
											{#if $form.salePrice > 0}
												({Math.round((($form.salePrice - estimatedCost) / $form.salePrice) * 100)}%)
											{/if}
										</span>
									</div>
								</div>

								<label class="flex items-center gap-2.5 rounded-xl border border-border bg-muted/20 p-3 cursor-pointer">
									<input
										type="checkbox"
										bind:checked={$form.isShortcut}
										class="size-4 rounded border-input text-amber-500 focus:ring-amber-500"
									/>
									<span class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
										<Star class="size-3.5 {$form.isShortcut ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground'}" />
										Fijar como atajo rápido en la pantalla de ventas
									</span>
								</label>

								<div class="space-y-1.5">
									<Label for="sp-step-desc">Descripción (opcional)</Label>
									<Input
										id="sp-step-desc"
										name="description"
										bind:value={$form.description}
										placeholder="Ej. Incluye vela y cartel"
										class="h-9 text-xs"
									/>
									{#if $errors.description}
										<p class="text-xs text-destructive">{$errors.description}</p>
									{/if}
								</div>

								{#if $form.components.length > 0}
									<div class="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
										<p class="text-xs text-emerald-800 dark:text-emerald-200">
											Stock gestionado automáticamente por <strong>Inventario</strong> según los ítems vinculados.
										</p>
										<div class="space-y-1.5">
											<Label for="sp-step-fulfillment-mode" class="text-xs font-semibold text-foreground">
												Modo por defecto en pedidos / encargos
											</Label>
											<div class="grid grid-cols-2 gap-2">
												<button
													type="button"
													onclick={() => ($form.defaultFulfillmentMode = 'stock')}
													class="rounded-lg border px-3 py-2 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'stock'
														? 'border-primary bg-primary/10 font-semibold text-foreground'
														: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
												>
													<span class="block">Desde Stock</span>
													<span class="block text-[10px] opacity-75">Descuenta stock disponible</span>
												</button>
												<button
													type="button"
													onclick={() => ($form.defaultFulfillmentMode = 'jit')}
													class="rounded-lg border px-3 py-2 text-left text-xs transition-all cursor-pointer {$form.defaultFulfillmentMode === 'jit'
														? 'border-primary bg-primary/10 font-semibold text-foreground'
														: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
												>
													<span class="block">JIT (A pedido)</span>
													<span class="block text-[10px] opacity-75">Va a cola de producción</span>
												</button>
											</div>
											<p class="text-[11px] text-muted-foreground">
												En ventas inmediatas de mostrador siempre se usa despacho inmediato. En pedidos podés cambiarlo ítem por ítem.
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
													Ideal si no usas recetas. Sin marcar, el producto queda disponible siempre por encargo.
												</span>
											</div>
										</label>

										{#if tracksDirectStock}
											<div class="flex items-center gap-2 pt-1">
												<Label for="sp-direct-stock" class="text-xs text-muted-foreground shrink-0">
													Stock actual:
												</Label>
												<Input
													id="sp-direct-stock"
													name="directStock"
													type="number"
													step="any"
													min="0"
													bind:value={$form.directStock}
													class="h-9 w-28 text-right font-mono text-sm"
													required
												/>
												<span class="text-xs text-muted-foreground">un</span>
											</div>
										{/if}
									</div>
								{/if}
							</div>
						{:else if newSalesStep === 3}
							<!-- PASO 3: Escalas de Precios por Cantidad -->
							<div class="space-y-4">
								<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
									<span class="text-muted-foreground">Precio unitario base:</span>
									<span class="font-mono font-bold text-foreground">
										{formatCurrency($form.salePrice)} c/u
									</span>
								</div>

								<div class="flex items-center justify-between gap-2">
									<div>
										<p class="text-xs font-semibold text-foreground">
											Precios por volumen / cantidad
										</p>
										<p class="text-[11px] text-muted-foreground">
											Define descuentos automáticos o precios fijos según las unidades vendidas.
										</p>
									</div>
									<Button
										type="button"
										variant="outline"
										size="sm"
										class="h-8 shrink-0 gap-1 px-2.5 text-xs"
										onclick={addPricingTier}
									>
										<Plus class="size-3.5" />
										<span>Agregar precio</span>
									</Button>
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
											{@const previewUnit = getTierPreviewUnitPrice(tier)}
											<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
												<div class="grid grid-cols-12 items-end gap-2">
													<div class="col-span-3 space-y-1">
														<Label class="text-[11px] text-muted-foreground">Desde (un.)</Label>
														<Input
															type="number"
															min="2"
															step="1"
															bind:value={tier.minQuantity}
															class="h-9 font-mono text-xs text-right"
															required
														/>
													</div>
													<div class="col-span-4 space-y-1">
														<Label class="text-[11px] text-muted-foreground">Tipo</Label>
														<select
															bind:value={tier.type}
															class="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-2xs"
														>
															<option value="percentage">% Descuento</option>
															<option value="fixed_price">Precio fijo c/u</option>
														</select>
													</div>
													<div class="col-span-3 space-y-1">
														<Label class="text-[11px] text-muted-foreground">
															{tier.type === 'percentage' ? 'Desc. (%)' : 'Precio ($)'}
														</Label>
														<Input
															type="number"
															min="0"
															max={tier.type === 'percentage' ? 100 : undefined}
															step="any"
															bind:value={tier.value}
															class="h-9 font-mono text-xs text-right"
															required
														/>
													</div>
													<div class="col-span-2 flex justify-end">
														<Button
															type="button"
															size="icon"
															variant="ghost"
															class="size-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
															title="Eliminar escala"
															onclick={() => removePricingTier(idx)}
														>
															<Trash2 class="size-3.5" />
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
						{:else if newSalesStep === 4}
							<ProductOptionGroupsEditor
								bind:optionGroups={$form.optionGroups}
								{linkableItems}
							/>
						{/if}
					</div>

					<!-- Footer del Wizard -->
					<div class="flex items-center justify-between border-t border-border bg-muted/20 px-6 py-4">
						{#if newSalesStep === 1}
							<Button
								type="button"
								variant="outline"
								onclick={handleClose}
							>
								Cancelar
							</Button>
							<Button
								type="button"
								disabled={!$form.name.trim()}
								onclick={() => (newSalesStep = 2)}
							>
								Siguiente →
							</Button>
						{:else if newSalesStep === 2}
							<Button
								type="button"
								variant="outline"
								onclick={() => (newSalesStep = 1)}
							>
								← Atrás
							</Button>
							<div class="flex items-center gap-2">
								<Button
									type="button"
									variant="outline"
									onclick={() => (newSalesStep = 3)}
								>
									Precios por cantidad →
								</Button>
								<Button type="submit" disabled={$submitting}>
									<Check class="size-4" />
									<span>{$submitting ? 'Guardando...' : 'Guardar'}</span>
								</Button>
							</div>
						{:else if newSalesStep === 3}
							<Button
								type="button"
								variant="outline"
								onclick={() => (newSalesStep = 2)}
							>
								← Atrás
							</Button>
							<div class="flex items-center gap-2">
								<Button
									type="button"
									variant="outline"
									onclick={() => (newSalesStep = 4)}
								>
									Opciones →
								</Button>
								<Button type="submit" disabled={$submitting}>
									<Check class="size-4" />
									<span>{$submitting ? 'Guardando...' : 'Guardar'}</span>
								</Button>
							</div>
						{:else}
							<Button
								type="button"
								variant="outline"
								onclick={() => (newSalesStep = 3)}
							>
								← Atrás
							</Button>
							<Button type="submit" disabled={$submitting}>
								<Check class="size-4" />
								<span>{$submitting ? 'Guardando...' : 'Guardar Producto'}</span>
							</Button>
						{/if}
					</div>
				</form>
		</div>
	</div>
{/if}
