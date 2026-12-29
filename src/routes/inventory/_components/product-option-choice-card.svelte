<script lang="ts">
	import type {
		ProductOptionChoice,
		ProductOptionStockComponent
	} from '#lib/features/orders/domain/product-options.entity';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Package from '@lucide/svelte/icons/package';

	let {
		choice,
		groupType,
		priceMode,
		stockMode,
		canRemove,
		linkableItems,
		onUpdate,
		onRemove,
		onSetDefault,
		onAddStockComponent,
		onUpdateStockComponent,
		onRemoveStockComponent
	}: {
		choice: ProductOptionChoice;
		groupType: 'single_select' | 'multi_select';
		priceMode?: 'add' | 'override';
		stockMode?: 'add' | 'replace';
		canRemove: boolean;
		linkableItems: Item[];
		onUpdate: (patch: Partial<ProductOptionChoice>) => void;
		onRemove: () => void;
		onSetDefault: (checked: boolean) => void;
		onAddStockComponent: () => void;
		onUpdateStockComponent: (compIndex: number, patch: Partial<ProductOptionStockComponent>) => void;
		onRemoveStockComponent: (compIndex: number) => void;
	} = $props();
</script>

<div class="rounded-lg border border-border/80 bg-muted/15 p-3 space-y-2.5">
	<!-- Fila 1: Nombre completo + eliminar (evita colapso en mobile 360px) -->
	<div class="flex items-end gap-2">
		<div class="flex-1 min-w-0 space-y-1">
			<Label class="text-[11px] text-muted-foreground">Nombre *</Label>
			<Input
				value={choice.label}
				oninput={(e) => {
					onUpdate({ label: e.currentTarget.value });
				}}
				placeholder="Ej: Grande (20 porciones)"
			/>
		</div>
		<Button
			type="button"
			variant="ghost"
			size="icon"
			class="size-10 sm:size-9 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
			disabled={!canRemove}
			onclick={onRemove}
			title="Eliminar opción"
		>
			<Trash2 class="size-4" />
		</Button>
	</div>

	<!-- Fila 2: Precio, Costo y Stock en grid responsivo -->
	<div class="grid {(choice.stockComponents ?? []).length === 0 ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'} gap-2">
		<div class="space-y-1">
			<Label class="text-[11px] text-muted-foreground truncate block">
				{groupType === 'single_select' && priceMode === 'override' ? 'Precio ($)' : 'Dif. ($)'}
			</Label>
			<Input
				type="number"
				step="0.01"
				value={choice.price}
				class="font-mono"
				oninput={(e) => {
					const n = Number(e.currentTarget.value);
					onUpdate({ price: Number.isFinite(n) ? n : 0 });
				}}
			/>
		</div>
		{#if (choice.stockComponents ?? []).length === 0}
			<div class="space-y-1">
				<Label class="text-[11px] text-muted-foreground truncate block">
					{groupType === 'single_select' && (priceMode === 'override' || stockMode === 'replace')
						? 'Costo ($)'
						: '+ Costo ($)'}
				</Label>
				<Input
					type="number"
					min="0"
					step="0.01"
					value={choice.directCost ?? ''}
					placeholder="Opcional"
					class="font-mono"
					oninput={(e) => {
						const raw = e.currentTarget.value.trim();
						if (!raw) {
							onUpdate({ directCost: null });
							return;
						}
						const n = Number(raw);
						onUpdate({ directCost: Number.isFinite(n) && n >= 0 ? n : null });
					}}
				/>
			</div>
			<div class="space-y-1">
				<Label class="text-[11px] text-muted-foreground truncate block">Stock (un)</Label>
				<Input
					type="number"
					min="0"
					step="any"
					value={choice.directStock ?? ''}
					placeholder="∞"
					class="font-mono"
					oninput={(e) => {
						const raw = e.currentTarget.value.trim();
						if (!raw) {
							onUpdate({ directStock: null });
							return;
						}
						const n = Number(raw);
						onUpdate({ directStock: Number.isFinite(n) && n >= 0 ? n : null });
					}}
				/>
			</div>
		{/if}
	</div>

	<div class="flex flex-wrap items-center gap-4">
		<label class="flex items-center gap-2 text-xs cursor-pointer py-0.5">
			<input
				type="checkbox"
				checked={choice.isDefault === true}
				onchange={(e) => onSetDefault(e.currentTarget.checked)}
				class="size-4 rounded border-input accent-primary"
			/>
			<span>Default</span>
		</label>
		<label class="flex items-center gap-2 text-xs cursor-pointer py-0.5">
			<input
				type="checkbox"
				checked={choice.isActive !== false}
				onchange={(e) => {
					onUpdate({ isActive: e.currentTarget.checked });
				}}
				class="size-4 rounded border-input accent-primary"
			/>
			<span>Activa</span>
		</label>
	</div>

	<!-- Stock components per choice -->
	<div class="border-t border-border/60 pt-2 space-y-2">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<span class="flex items-center gap-1 text-[11px] text-muted-foreground">
				<Package class="size-3" />
				Inventario vinculado ({(choice.stockComponents ?? []).length})
			</span>
			{#if linkableItems.length > 0}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 sm:h-7 px-2.5 text-[11px]"
					onclick={onAddStockComponent}
				>
					<Plus class="mr-1 size-3" />
					Vincular artículo
				</Button>
			{:else}
				<span class="text-[11px] text-muted-foreground">
					Crea ítems en Inventario → Stock para vincular
				</span>
			{/if}
		</div>

		{#if (choice.stockComponents ?? []).length > 0}
			<div class="space-y-2">
				{#each choice.stockComponents ?? [] as comp, ki}
					<div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
						<select
							value={comp.itemId}
							onchange={(e) => {
								onUpdateStockComponent(ki, { itemId: e.currentTarget.value });
							}}
							class="h-10 sm:h-8 min-w-[160px] flex-1 rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
						>
							{#each linkableItems as item (item.id)}
								<option value={item.id}>
									{item.name} ({item.baseUnit})
								</option>
							{/each}
						</select>
						<div class="flex items-center gap-1.5 w-full sm:w-auto">
							<Input
								type="number"
								min="0.001"
								step="any"
								value={comp.quantity}
								oninput={(e) => {
									const n = Number(e.currentTarget.value);
									if (Number.isFinite(n) && n > 0) {
										onUpdateStockComponent(ki, { quantity: n });
									}
								}}
								onblur={(e) => {
									const n = Number(e.currentTarget.value);
									if (!Number.isFinite(n) || n <= 0) {
										onUpdateStockComponent(ki, { quantity: 0.001 });
									}
								}}
								class="h-10 sm:h-8 flex-1 sm:w-24 font-mono text-base sm:text-xs"
								placeholder="Cant."
							/>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-10 sm:size-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
								onclick={() => onRemoveStockComponent(ki)}
							>
								<Trash2 class="size-4 sm:size-3.5" />
							</Button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
