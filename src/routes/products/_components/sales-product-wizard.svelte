<script lang="ts">
	import { goto } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { SuperValidated, Infer } from 'sveltekit-superforms';
	import type {
		CreateSalesProductSchema,
		UpdateSalesProductSchema
	} from '#lib/schemas/sales-product.schema';
	import { REPLENISHMENT_MODE_LABELS, type Item } from '#lib/features/items/domain/item.entity';
	import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import Layers from '@lucide/svelte/icons/layers';
	import Package from '@lucide/svelte/icons/package';
	import Plus from '@lucide/svelte/icons/plus';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Star from '@lucide/svelte/icons/star';
	import Tag from '@lucide/svelte/icons/tag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ProductOptionGroupsEditor from '../../inventory/_components/product-option-groups-editor.svelte';
	import {
		calculateComponentsRecipeCost,
		formatCurrency,
		formatQuantity
	} from '../../inventory/_components/utils';

	type WizardStep = 1 | 2 | 3 | 4;

	interface Props {
		mode: 'create' | 'edit';
		formData:
			| SuperValidated<Infer<CreateSalesProductSchema>>
			| SuperValidated<Infer<UpdateSalesProductSchema>>;
		businessId: string;
		linkableItems: Item[];
		recipeSummaries: Record<string, { estimatedUnitCost: number }>;
		productCode: string;
		product?: SalesProductWithItems | null;
	}

	let {
		mode,
		formData,
		businessId,
		linkableItems,
		recipeSummaries,
		productCode,
		product = null
	}: Props = $props();

	let currentStep = $state<WizardStep>(1);

	const STEPS = $derived<
		Array<{
			step: WizardStep;
			shortLabel: string;
			title: string;
			subtitle: string;
		}>
	>([
		{
			step: 1,
			shortLabel: '1. Producto',
			title: mode === 'create' ? '¿Qué producto vas a vender?' : 'Identidad e inventario',
			subtitle: 'Define el nombre comercial y si descuenta stock directo o usa ítems/recetas.'
		},
		{
			step: 2,
			shortLabel: '2. Precio',
			title: 'Precio base y venta rápida',
			subtitle: 'Configura el precio unitario, costo estimado, descripción y atajos.'
		},
		{
			step: 3,
			shortLabel: '3. Escalas',
			title: 'Precios por cantidad (opcional)',
			subtitle: 'Ofrece descuentos automáticos o precios mayoristas según el volumen.'
		},
		{
			step: 4,
			shortLabel: '4. Opciones',
			title: 'Opciones y variantes (opcional)',
			subtitle: 'Agrega sabores, tamaños, toppings o personalizaciones elegibles al vender.'
		}
	]);

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, submitting } = superForm(formData as any, {
		dataType: 'json',
		onResult({ result }) {
			if (result.type === 'success') {
				toast.success(
					mode === 'create' ? 'Producto creado' : 'Cambios guardados',
					mode === 'create'
						? `"${$form.name}" ya está disponible en tu catálogo.`
						: `Se actualizó "${$form.name}" correctamente.`
				);
				void goto('/products');
			} else if (result.type === 'failure') {
				const errMsg =
					(result.data as any)?.error ||
					'Revisa los campos del producto y sus opciones (ningún nombre de grupo u opción puede estar vacío).';
				toast.error(
					mode === 'create' ? 'No se pudo crear el producto' : 'No se pudo guardar el producto',
					errMsg
				);
			}
		}
	});

	// Inicializar campos una vez según modo
	let initializedKey = $state('');
	$effect(() => {
		const key = mode === 'edit' ? `edit:${product?.id ?? ''}` : `create:${businessId}:${productCode}`;
		if (initializedKey === key) return;
		initializedKey = key;

		if (mode === 'edit' && product) {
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
			$form.components =
				product.components.length > 0
					? product.components.map((c) => ({ itemId: c.itemId, quantity: c.quantity }))
					: [];
			$form.pricingTiers = product.pricingTiers ?? [];
			$form.optionGroups = Array.isArray(product.optionGroups)
				? JSON.parse(JSON.stringify(product.optionGroups))
				: [];
		} else {
			$form.businessId = businessId;
			$form.code = productCode;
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

	function addComponentLine() {
		if (linkableItems.length === 0) return;
		const unused =
			linkableItems.find((cand) => !($form.components ?? []).some((c: any) => c.itemId === cand.id)) ??
			linkableItems[0];
		$form.components = [...($form.components ?? []), { itemId: unused.id, quantity: 1 }];
		$form.directStock = null;
		$form.directCost = null;
	}

	function removeComponentLine(index: number) {
		$form.components = ($form.components ?? []).filter((_: any, i: number) => i !== index);
		if ($form.components.length === 0) {
			$form.defaultFulfillmentMode = 'stock';
		}
	}

	const tracksDirectStock = $derived(
		($form.components?.length ?? 0) === 0 &&
			$form.directStock !== null &&
			$form.directStock !== undefined
	);

	function toggleDirectStock(enabled: boolean) {
		$form.directStock = enabled ? 0 : null;
	}

	const estimatedCost = $derived(
		($form.components?.length ?? 0) > 0
			? calculateComponentsRecipeCost($form.components, linkableItems, recipeSummaries)
			: typeof $form.directCost === 'number' &&
				  Number.isFinite($form.directCost) &&
				  $form.directCost > 0
				? $form.directCost
				: 0
	);

	const projectedMargin = $derived((Number($form.salePrice) || 0) - estimatedCost);
	const projectedMarginPct = $derived(
		(Number($form.salePrice) || 0) > 0
			? Math.round((projectedMargin / Number($form.salePrice)) * 100)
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

	function addPricingTier(preset?: { minQuantity: number; value: number }) {
		const current = $form.pricingTiers ?? [];
		if (preset) {
			if (current.some((t: any) => t.minQuantity === preset.minQuantity)) return;
			$form.pricingTiers = [
				...current,
				{ minQuantity: preset.minQuantity, type: 'percentage', value: preset.value }
			];
			return;
		}
		const maxQty = current.reduce((acc: number, t: any) => Math.max(acc, t.minQuantity || 0), 0);
		const nextMinQty = maxQty >= 2 ? maxQty + 3 : 6;
		$form.pricingTiers = [
			...current,
			{ minQuantity: nextMinQty, type: 'percentage', value: 10 }
		];
	}

	function removePricingTier(index: number) {
		$form.pricingTiers = ($form.pricingTiers ?? []).filter((_: any, i: number) => i !== index);
	}

	function getTierPreviewUnitPrice(tier: {
		type: 'percentage' | 'fixed_price';
		value: number;
	}): number {
		const base = Number($form.salePrice) || 0;
		const val = Number(tier.value) || 0;
		if (tier.type === 'fixed_price') return Math.max(0, val);
		return Math.max(0, base * (1 - Math.min(100, Math.max(0, val)) / 100));
	}

	const activeStepMeta = $derived(STEPS[currentStep - 1]);
	const canNavigateStep = $derived(mode === 'edit' || Boolean(($form.name ?? '').trim()));
	const formAction = $derived(mode === 'create' ? '?/createSalesProduct' : '?/updateSalesProduct');
</script>

<div class="mx-auto w-full max-w-6xl space-y-5">
	<!-- Stepper superior estilo Onboarding -->
	<div class="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2 min-w-0">
				<span class="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
					Paso {currentStep} de 4
				</span>
				<Badge variant="secondary" class="font-mono text-xs">{productCode}</Badge>
				{#if ($form.components?.length ?? 0) > 1}
					<Badge variant="outline" class="text-xs">Combo</Badge>
				{/if}
			</div>

			<Button
				type="button"
				variant="ghost"
				size="sm"
				href="/products"
				class="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft class="size-3.5" />
				<span>Volver al catálogo</span>
			</Button>
		</div>

		<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
			{#each STEPS as s (s.step)}
				{@const disabled = s.step > 1 && !canNavigateStep}
				{@const countBadge =
					s.step === 3
						? ` (${($form.pricingTiers ?? []).length})`
						: s.step === 4
							? ` (${($form.optionGroups ?? []).length})`
							: ''}
				<button
					type="button"
					{disabled}
					onclick={() => (currentStep = s.step)}
					class="flex flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed {currentStep ===
					s.step
						? 'border-primary/50 bg-primary/5'
						: 'border-border/70 bg-background hover:bg-muted/40'}"
				>
					<div
						class="h-1.5 w-full rounded-full transition-colors {currentStep >= s.step
							? 'bg-primary'
							: 'bg-muted'}"
					></div>
					<span
						class="text-xs truncate {currentStep === s.step
							? 'text-primary font-semibold'
							: 'text-muted-foreground font-medium'}"
					>
						{s.shortLabel}{countBadge}
					</span>
				</button>
			{/each}
		</div>
	</div>

	<!-- Layout principal: Formulario espacioso + Vista previa en vivo -->
	<form method="POST" action={formAction} use:enhance class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
		<div class="lg:col-span-8 rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
			<div class="border-b border-border px-5 py-4 sm:px-6">
				<h2 class="text-lg font-bold text-foreground">{activeStepMeta.title}</h2>
				<p class="text-xs text-muted-foreground mt-0.5">{activeStepMeta.subtitle}</p>
			</div>

			<div class="p-5 sm:p-6 space-y-5">
				{#if currentStep === 1}
					<!-- PASO 1: Nombre, Estado (en edición) y Componentes / Stock -->
					<div class="grid grid-cols-1 gap-4 {mode === 'edit' ? 'sm:grid-cols-3' : ''}">
						<div class="space-y-2 {mode === 'edit' ? 'sm:col-span-2' : ''}">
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

						{#if mode === 'edit'}
							<div class="space-y-2">
								<Label for="edit-sp-active">Estado</Label>
								<select
									id="edit-sp-active"
									name="isActive"
									value={$form.isActive ? 'true' : 'false'}
									onchange={(e) => {
										$form.isActive = e.currentTarget.value === 'true';
									}}
									class="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-2xs"
								>
									<option value="true">Activo para Órdenes</option>
									<option value="false">Pausado</option>
								</select>
							</div>
						{/if}
					</div>

					<div class="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
						<div class="flex items-center justify-between gap-2">
							<div class="space-y-0.5">
								<Label class="text-xs font-semibold text-foreground">
									Vincular con Inventario / Receta (opcional)
								</Label>
								<p class="text-[11px] text-muted-foreground">
									Puedes vender este producto sin vincular insumos ni recetas, o armar un combo con varios ítems.
								</p>
							</div>
							{#if linkableItems.length > 0 && ($form.components?.length ?? 0) === 0}
								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-9 sm:h-8 px-3 text-xs shrink-0 cursor-pointer"
									onclick={addComponentLine}
								>
									<Plus class="size-3.5" />
									<span>Vincular</span>
								</Button>
							{:else if linkableItems.length === 0}
								<a
									href="/inventory/stock"
									class="text-xs font-medium text-primary hover:underline shrink-0"
								>
									+ Crear ítem
								</a>
							{/if}
						</div>

						{#if ($form.components?.length ?? 0) > 0}
							<div class="space-y-2">
								{#each $form.components as comp, idx (idx)}
									{@const selectedItem = linkableItems.find((i) => i.id === comp.itemId)}
									<div class="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-border bg-background p-2">
										<div class="min-w-[180px] flex-1">
											<select
												aria-label="Ítem {idx + 1}"
												bind:value={comp.itemId}
												class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 py-1 text-base sm:text-xs shadow-2xs"
												required
											>
												{#each linkableItems as candidate (candidate.id)}
													<option value={candidate.id}>
														[{candidate.code}] {candidate.name} ({REPLENISHMENT_MODE_LABELS[candidate.replenishmentMode]} · {formatQuantity(candidate.currentStock)} {candidate.baseUnit === 'unit' ? 'un' : candidate.baseUnit})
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
											{#if mode === 'edit'}
												<HoldConfirmButton
													size="icon"
													variant="subtle"
													durationMs={900}
													class="size-10 sm:size-8 shrink-0"
													title="Mantené presionado para quitar asociación"
													aria-label="Quitar asociación"
													hintToastMessage="Mantené presionado para quitar la asociación con este ítem."
													onConfirm={() => removeComponentLine(idx)}
												>
													<Trash2 class="size-4 sm:size-3.5" />
												</HoldConfirmButton>
											{:else}
												<Button
													type="button"
													size="icon"
													variant="ghost"
													class="size-10 sm:size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
													title="Quitar vínculo"
													onclick={() => removeComponentLine(idx)}
												>
													<Trash2 class="size-4 sm:size-3.5" />
												</Button>
											{/if}
										</div>
									</div>
								{/each}

								{#if $errors.components}
									<p class="text-xs text-destructive">{$errors.components}</p>
								{/if}

								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-9 sm:h-8 w-full text-xs cursor-pointer"
									onclick={addComponentLine}
								>
									<Plus class="size-3.5" />
									<span>Agregar otro ítem (combo)</span>
								</Button>
							</div>
						{/if}
					</div>

					{#if ($form.components?.length ?? 0) > 0}
						<div class="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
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
									En ventas inmediatas de mostrador siempre se usa despacho inmediato. En pedidos podés cambiarlo ítem por ítem.
								</p>
							</div>
						</div>
					{:else}
						<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-4">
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
										class="h-10 sm:h-9 w-28 text-right font-mono text-base sm:text-sm"
										required
									/>
									<span class="text-xs text-muted-foreground">un</span>
								</div>
							{/if}
						</div>
					{/if}
				{:else if currentStep === 2}
					<!-- PASO 2: Precio, Costo, Atajo y Descripción -->
					<div class="grid grid-cols-1 gap-4 {($form.components?.length ?? 0) === 0 ? 'sm:grid-cols-2' : ''}">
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

						{#if ($form.components?.length ?? 0) === 0}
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

					<label class="flex items-center gap-2.5 rounded-xl border border-border bg-muted/20 p-4 cursor-pointer">
						<input
							type="checkbox"
							bind:checked={$form.isShortcut}
							class="size-4 rounded border-input text-amber-500 focus:ring-amber-500"
						/>
						<span class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
							<Star
								class="size-3.5 {$form.isShortcut
									? 'fill-amber-500 text-amber-500'
									: 'text-muted-foreground'}"
							/>
							Fijar como atajo rápido en la pantalla de ventas
						</span>
					</label>

					<div class="space-y-2">
						<Label for="sp-step-desc">Descripción (opcional)</Label>
						<Input
							id="sp-step-desc"
							name="description"
							bind:value={$form.description}
							placeholder="Ej. Incluye vela y cartel"
							class="h-10"
						/>
						{#if $errors.description}
							<p class="text-xs text-destructive">{$errors.description}</p>
						{/if}
					</div>
				{:else if currentStep === 3}
					<!-- PASO 3: Escalas de Precios por Cantidad -->
					<div class="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs">
						<span class="text-muted-foreground">Precio unitario base:</span>
						<span class="font-mono font-bold text-foreground">
							{formatCurrency($form.salePrice)} c/u
						</span>
					</div>

					<div class="flex flex-wrap items-center justify-between gap-2">
						<div>
							<p class="text-xs font-semibold text-foreground">Precios por volumen / cantidad</p>
							<p class="text-[11px] text-muted-foreground">
								Define descuentos automáticos o precios fijos según las unidades vendidas.
							</p>
						</div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-9 sm:h-8 shrink-0 gap-1 px-3 text-xs cursor-pointer"
							onclick={() => addPricingTier()}
						>
							<Plus class="size-3.5" />
							<span>Agregar escala</span>
						</Button>
					</div>

					<div class="flex flex-wrap items-center gap-1.5">
						<span class="text-[11px] text-muted-foreground">Atajos rápidos:</span>
						<button
							type="button"
							onclick={() => addPricingTier({ minQuantity: 6, value: 10 })}
							class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
						>
							+ 6u (-10%)
						</button>
						<button
							type="button"
							onclick={() => addPricingTier({ minQuantity: 12, value: 15 })}
							class="h-8 sm:h-7 rounded-lg border border-border bg-muted/30 px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
						>
							+ 12u (-15%)
						</button>
					</div>

					{#if ($form.pricingTiers ?? []).length === 0}
						<div class="rounded-xl border border-dashed border-border p-8 text-center">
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
								<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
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
												class="size-10 sm:size-9 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
												title="Eliminar escala"
												onclick={() => removePricingTier(idx)}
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
				{:else}
					<!-- PASO 4: Opciones y Variantes -->
					<ProductOptionGroupsEditor
						bind:optionGroups={$form.optionGroups}
						{linkableItems}
					/>
				{/if}
			</div>

			<!-- Footer de navegación entre pasos y guardado -->
			<div class="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 sm:px-6 py-4">
				{#if currentStep === 1}
					<Button type="button" variant="outline" href="/products">
						Cancelar
					</Button>
				{:else}
					<Button
						type="button"
						variant="outline"
						class="gap-1.5 cursor-pointer"
						onclick={() => (currentStep = (currentStep - 1) as WizardStep)}
					>
						<ArrowLeft class="size-4" />
						<span>Anterior</span>
					</Button>
				{/if}

				<div class="flex items-center gap-2">
					{#if currentStep < 4}
						<Button
							type="button"
							variant={mode === 'create' && currentStep === 1 ? 'default' : 'outline'}
							disabled={!canNavigateStep}
							class="gap-1.5 cursor-pointer"
							onclick={() => (currentStep = (currentStep + 1) as WizardStep)}
						>
							<span>Siguiente</span>
							<ArrowRight class="size-4" />
						</Button>
					{/if}

					{#if mode === 'edit' || currentStep >= 2}
						<Button type="submit" disabled={$submitting || !($form.name ?? '').trim()} class="gap-1.5 cursor-pointer">
							<Check class="size-4" />
							<span>
								{$submitting
									? 'Guardando...'
									: mode === 'create'
										? currentStep === 4
											? 'Guardar Producto'
											: 'Guardar'
										: 'Guardar Cambios'}
							</span>
						</Button>
					{/if}
				</div>
			</div>
		</div>

		<!-- Panel derecho: Resumen en vivo estilo Onboarding -->
		<aside class="lg:col-span-4 rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-4 lg:sticky lg:top-6">
			<div class="flex items-center justify-between gap-2">
				<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
					Resumen en vivo
				</span>
				{#if mode === 'edit'}
					<Badge variant={$form.isActive ? 'default' : 'secondary'} class="text-[10px]">
						{$form.isActive ? 'Activo' : 'Pausado'}
					</Badge>
				{/if}
			</div>

			<div class="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-2">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<p class="font-mono text-[11px] text-muted-foreground">{productCode}</p>
						<h3 class="text-base font-bold text-foreground truncate">
							{($form.name ?? '').trim() || 'Sin nombre todavía'}
						</h3>
					</div>
					{#if $form.isShortcut}
						<Star class="size-4 fill-amber-500 text-amber-500 shrink-0 mt-1" />
					{/if}
				</div>

				{#if ($form.description ?? '').trim()}
					<p class="text-xs text-muted-foreground line-clamp-2">{$form.description}</p>
				{/if}

				<div class="pt-2 border-t border-border/60 flex items-baseline justify-between">
					<span class="text-xs text-muted-foreground">Precio de venta</span>
					<span class="font-mono text-xl font-bold text-foreground">
						{formatCurrency(Number($form.salePrice) || 0)}
					</span>
				</div>
			</div>

			<div class="space-y-2 rounded-xl border border-border/70 bg-background p-3.5 text-xs">
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">Costo estimado</span>
					<span class="font-mono font-semibold text-foreground">
						{formatCurrency(estimatedCost)}
					</span>
				</div>
				<div class="flex items-center justify-between">
					<span class="text-muted-foreground">Margen proyectado</span>
					<span
						class="font-mono font-semibold {projectedMargin >= 0
							? 'text-emerald-600 dark:text-emerald-400'
							: 'text-destructive'}"
					>
						{formatCurrency(projectedMargin)}
						{#if (Number($form.salePrice) || 0) > 0}
							({projectedMarginPct}%)
						{/if}
					</span>
				</div>
			</div>

			<div class="grid grid-cols-3 gap-2 text-center">
				<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
					<Package class="size-3.5 mx-auto text-muted-foreground mb-1" />
					<p class="text-sm font-bold text-foreground">
						{($form.components?.length ?? 0) > 0
							? $form.components.length
							: tracksDirectStock
								? $form.directStock ?? 0
								: '∞'}
					</p>
					<p class="text-[10px] text-muted-foreground">
						{($form.components?.length ?? 0) > 0
							? 'Ítems'
							: tracksDirectStock
								? 'Stock'
								: 'A pedido'}
					</p>
				</div>
				<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
					<Tag class="size-3.5 mx-auto text-muted-foreground mb-1" />
					<p class="text-sm font-bold text-foreground">{($form.pricingTiers ?? []).length}</p>
					<p class="text-[10px] text-muted-foreground">Escalas</p>
				</div>
				<div class="rounded-xl border border-border/70 bg-muted/15 p-2.5">
					<SlidersHorizontal class="size-3.5 mx-auto text-muted-foreground mb-1" />
					<p class="text-sm font-bold text-foreground">{($form.optionGroups ?? []).length}</p>
					<p class="text-[10px] text-muted-foreground">Opciones</p>
				</div>
			</div>
		</aside>
	</form>
</div>
