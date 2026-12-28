<script lang="ts">
	import { REPLENISHMENT_MODE_LABELS, type Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatQuantity } from '../../inventory/_components/utils';

	interface Props {
		mode: 'create' | 'edit';
		linkableItems: Item[];
		name: string;
		isActive: boolean;
		components: Array<{ itemId: string; quantity: number }>;
		defaultFulfillmentMode: 'stock' | 'jit';
		directStock: number | null;
		tracksDirectStock: boolean;
		nameError?: unknown;
		componentsError?: unknown;
		onAddComponent: () => void;
		onRemoveComponent: (index: number) => void;
		onToggleDirectStock: (enabled: boolean) => void;
	}

	let {
		mode,
		linkableItems,
		name = $bindable(),
		isActive = $bindable(),
		components = $bindable(),
		defaultFulfillmentMode = $bindable(),
		directStock = $bindable(),
		tracksDirectStock,
		nameError,
		componentsError,
		onAddComponent,
		onRemoveComponent,
		onToggleDirectStock
	}: Props = $props();
</script>

<!-- PASO 1: Nombre, Estado (en edición) y Componentes / Stock -->
<div class="grid grid-cols-1 gap-4 {mode === 'edit' ? 'sm:grid-cols-3' : ''}">
	<div class="space-y-2 {mode === 'edit' ? 'sm:col-span-2' : ''}">
		<Label for="sp-step-name">Nombre Comercial</Label>
		<Input
			id="sp-step-name"
			name="name"
			bind:value={name}
			placeholder="Ej. Torta Selva Negra o Combo Cumpleaños"
			class="h-11 text-base font-medium"
			required
			autofocus
		/>
		{#if nameError}
			<p class="text-xs text-destructive">{nameError}</p>
		{/if}
	</div>

	{#if mode === 'edit'}
		<div class="space-y-2">
			<Label for="edit-sp-active">Estado</Label>
			<select
				id="edit-sp-active"
				name="isActive"
				value={isActive ? 'true' : 'false'}
				onchange={(e) => {
					isActive = e.currentTarget.value === 'true';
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
		{#if linkableItems.length > 0 && components.length === 0}
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-9 sm:h-8 px-3 text-xs shrink-0 cursor-pointer"
				onclick={onAddComponent}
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

	{#if components.length > 0}
		<div class="space-y-2">
			{#each components as comp, idx (idx)}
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
								onConfirm={() => onRemoveComponent(idx)}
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
								onclick={() => onRemoveComponent(idx)}
							>
								<Trash2 class="size-4 sm:size-3.5" />
							</Button>
						{/if}
					</div>
				</div>
			{/each}

			{#if componentsError}
				<p class="text-xs text-destructive">{componentsError}</p>
			{/if}

			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-9 sm:h-8 w-full text-xs cursor-pointer"
				onclick={onAddComponent}
			>
				<Plus class="size-3.5" />
				<span>Agregar otro ítem (combo)</span>
			</Button>
		</div>
	{/if}
</div>

{#if components.length > 0}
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
					onclick={() => (defaultFulfillmentMode = 'stock')}
					class="rounded-lg border px-3 py-2.5 text-left text-xs transition-all cursor-pointer {defaultFulfillmentMode === 'stock'
						? 'border-primary bg-primary/10 font-semibold text-foreground'
						: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
				>
					<span class="block">Desde Stock</span>
					<span class="block text-[10px] opacity-75">Descuenta stock disponible</span>
				</button>
				<button
					type="button"
					onclick={() => (defaultFulfillmentMode = 'jit')}
					class="rounded-lg border px-3 py-2.5 text-left text-xs transition-all cursor-pointer {defaultFulfillmentMode === 'jit'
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
				onchange={(e) => onToggleDirectStock(e.currentTarget.checked)}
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
					bind:value={directStock}
					class="h-10 sm:h-9 w-28 text-right font-mono text-base sm:text-sm"
					required
				/>
				<span class="text-xs text-muted-foreground">un</span>
			</div>
		{/if}
	</div>
{/if}
