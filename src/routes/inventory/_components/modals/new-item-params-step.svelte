<script lang="ts">
	import {
		LOT_SIZING_MODES,
		LOT_SIZING_MODE_LABELS,
		type LotSizingMode,
		type ShelfLifePolicy
	} from '#lib/features/items/domain/item.entity';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import ShelfLifeSelector from '../shelf-life-selector.svelte';

	interface Props {
		canMake: boolean;
		canBuy: boolean;
		baseUnit: string;
		yieldQuantity: number;
		lotSizingMode: LotSizingMode;
		minBatchQuantity: number | null;
		batchStep: number | null;
		isPhantom: boolean;
		shelfLifePolicy: ShelfLifePolicy;
		shelfLifeValue: number | null;
		referenceCost: number;
		purchaseQuantity: number;
		minStock: number;
		notes?: string | null;
	}

	let {
		canMake,
		canBuy,
		baseUnit,
		yieldQuantity = $bindable(),
		lotSizingMode = $bindable(),
		minBatchQuantity = $bindable(),
		batchStep = $bindable(),
		isPhantom = $bindable(),
		shelfLifePolicy = $bindable(),
		shelfLifeValue = $bindable(),
		referenceCost = $bindable(),
		purchaseQuantity = $bindable(),
		minStock = $bindable(),
		notes = $bindable()
	}: Props = $props();
</script>

<div class="space-y-4">
	{#if canMake}
		<div class="grid grid-cols-2 gap-3">
			<div class="space-y-1.5">
				<Label for="new-item-yield" class="text-xs font-semibold">
					Rendimiento base ({baseUnit === 'unit' ? 'un' : baseUnit})
				</Label>
				<Input
					id="new-item-yield"
					name="yieldQuantity"
					type="number"
					step="any"
					min="0.0001"
					bind:value={yieldQuantity}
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
					bind:value={lotSizingMode}
					class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs shadow-xs"
				>
					{#each LOT_SIZING_MODES as lm}
						<option value={lm}>{LOT_SIZING_MODE_LABELS[lm]}</option>
					{/each}
				</select>
			</div>
		</div>

		<p class="text-[11px] text-muted-foreground -mt-2 leading-snug">
			{#if lotSizingMode === 'exact'}
				Sugiere exactamente la cantidad faltante, sin redondear a tandas.
			{:else if lotSizingMode === 'min_plus_step'}
				Arranca en un mínimo inicial y luego suma de a pasos fijos.
			{:else}
				Redondea hacia arriba en tandas completas (ej. si faltan 5 y el paso es 12, sugiere 12).
			{/if}
		</p>

		{#if lotSizingMode === 'batch_multiple' || lotSizingMode === 'min_plus_step'}
			<div class="grid grid-cols-2 gap-3">
				{#if lotSizingMode === 'min_plus_step'}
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
							bind:value={minBatchQuantity}
							placeholder={String(yieldQuantity || 1)}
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
						bind:value={batchStep}
						placeholder={String(yieldQuantity || 1)}
						class="h-9 font-mono text-sm"
					/>
				</div>
			</div>
		{/if}

		<label class="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3 cursor-pointer">
			<input
				type="checkbox"
				bind:checked={isPhantom}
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

		{#if isPhantom}
			<input type="hidden" name="shelfLifePolicy" value="none" />
			<input type="hidden" name="shelfLifeValue" value="" />
		{:else}
			<ShelfLifeSelector
				policy={shelfLifePolicy}
				value={shelfLifeValue}
				onPolicyChange={(next) => {
					shelfLifePolicy = next;
				}}
				onValueChange={(next) => {
					shelfLifeValue = next;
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
					bind:value={referenceCost}
					class="h-9 font-mono text-sm"
				/>
			</div>
			<div class="space-y-1">
				<Label for="new-item-purch-qty" class="text-xs font-semibold">
					Por cantidad ({baseUnit === 'unit' ? 'un' : baseUnit})
				</Label>
				<Input
					id="new-item-purch-qty"
					name="purchaseQuantity"
					type="number"
					step="any"
					min="0.0001"
					bind:value={purchaseQuantity}
					class="h-9 font-mono text-sm"
				/>
			</div>
			<p class="col-span-2 text-[10px] text-muted-foreground">
				Referencia inicial para calcular costos de recetas y compras estimadas.
			</p>
		</div>
	{/if}

	{#if !isPhantom && shelfLifePolicy !== 'immediate'}
		<div class="space-y-1.5">
			<Label for="new-item-min-stock" class="text-xs font-semibold">
				Stock mínimo de seguridad / vidriera ({baseUnit === 'unit' ? 'un' : baseUnit})
			</Label>
			<Input
				id="new-item-min-stock"
				name="minStock"
				type="number"
				step="any"
				min="0"
				bind:value={minStock}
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
			bind:value={notes}
			placeholder="Observaciones, marca preferida o detalle..."
			class="h-9 text-sm"
		/>
	</div>
</div>
