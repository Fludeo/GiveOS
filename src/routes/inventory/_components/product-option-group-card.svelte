<script lang="ts">
	import type {
		ProductOptionChoice,
		ProductOptionGroup,
		ProductOptionStockComponent
	} from '#lib/features/orders/domain/product-options.entity';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ProductOptionChoiceCard from './product-option-choice-card.svelte';

	let {
		group,
		isFirst,
		isLast,
		isCollapsed,
		linkableItems,
		onToggleCollapsed,
		onMoveUp,
		onMoveDown,
		onRemove,
		onUpdateGroup,
		onSetPriceMode,
		onSetStockMode,
		onAddChoice,
		onUpdateChoice,
		onRemoveChoice,
		onSetChoiceDefault,
		onAddStockComponent,
		onUpdateStockComponent,
		onRemoveStockComponent
	}: {
		group: ProductOptionGroup;
		isFirst: boolean;
		isLast: boolean;
		isCollapsed: boolean;
		linkableItems: Item[];
		onToggleCollapsed: () => void;
		onMoveUp: () => void;
		onMoveDown: () => void;
		onRemove: () => void;
		onUpdateGroup: (updater: (group: ProductOptionGroup) => ProductOptionGroup) => void;
		onSetPriceMode: (mode: 'add' | 'override') => void;
		onSetStockMode: (mode: 'add' | 'replace') => void;
		onAddChoice: () => void;
		onUpdateChoice: (choiceIndex: number, patch: Partial<ProductOptionChoice>) => void;
		onRemoveChoice: (choiceIndex: number) => void;
		onSetChoiceDefault: (choiceIndex: number, checked: boolean) => void;
		onAddStockComponent: (choiceIndex: number) => void;
		onUpdateStockComponent: (
			choiceIndex: number,
			compIndex: number,
			patch: Partial<ProductOptionStockComponent>
		) => void;
		onRemoveStockComponent: (choiceIndex: number, compIndex: number) => void;
	} = $props();
</script>

<div class="rounded-xl border border-border bg-card p-3.5 space-y-3 {group.enabled === false ? 'opacity-65' : ''}">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<button
			type="button"
			onclick={onToggleCollapsed}
			class="flex flex-wrap items-center gap-2 text-left cursor-pointer hover:opacity-80 min-w-0 py-1"
		>
			{#if isCollapsed}
				<ChevronRight class="size-4 text-muted-foreground shrink-0" />
			{:else}
				<ChevronDown class="size-4 text-muted-foreground shrink-0" />
			{/if}
			<span class="text-sm font-semibold text-foreground truncate">
				{group.name.trim() || 'Grupo sin nombre'}
			</span>
			<Badge variant="secondary" class="text-[11px]">
				{#if group.type === 'single_select'}
					Selección única
				{:else if group.type === 'multi_select'}
					Selección múltiple
				{:else}
					Campo de texto
				{/if}
			</Badge>
			{#if group.required}
				<Badge variant="default" class="text-[11px]">Requerido</Badge>
			{:else}
				<Badge variant="outline" class="text-[11px]">Opcional</Badge>
			{/if}
			{#if group.type !== 'text_input'}
				<span class="text-[11px] text-muted-foreground">
					({group.options.length} {group.options.length === 1 ? 'opción' : 'opciones'})
				</span>
			{/if}
		</button>

		<div class="flex items-center gap-1">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-9 sm:size-7"
				disabled={isFirst}
				onclick={onMoveUp}
				title="Subir"
			>
				<ArrowUp class="size-4 sm:size-3.5" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-9 sm:size-7"
				disabled={isLast}
				onclick={onMoveDown}
				title="Bajar"
			>
				<ArrowDown class="size-4 sm:size-3.5" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-9 sm:size-7 text-destructive hover:text-destructive"
				onclick={onRemove}
				title="Eliminar grupo"
			>
				<Trash2 class="size-4 sm:size-3.5" />
			</Button>
		</div>
	</div>

	{#if !isCollapsed}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div class="space-y-1">
				<Label class="text-xs">Nombre del grupo *</Label>
				<Input
					value={group.name}
					oninput={(e) => {
						const val = e.currentTarget.value;
						onUpdateGroup((g) => ({ ...g, name: val }));
					}}
					placeholder={group.type === 'single_select'
						? 'Ej: Tamaño, Sabor, Porciones'
						: group.type === 'multi_select'
							? 'Ej: Toppings, Extras'
							: 'Ej: Dedicatoria en la torta'}
				/>
			</div>

			<div class="flex flex-wrap items-end gap-4 pb-1.5">
				<label class="flex items-center gap-2 text-xs cursor-pointer py-1">
					<input
						type="checkbox"
						checked={group.required}
						onchange={(e) => {
							const checked = e.currentTarget.checked;
							onUpdateGroup((g) => ({ ...g, required: checked }));
						}}
						class="size-4 rounded border-input accent-primary"
					/>
					<span>Requerido</span>
				</label>
				<label class="flex items-center gap-2 text-xs cursor-pointer py-1">
					<input
						type="checkbox"
						checked={group.enabled !== false}
						onchange={(e) => {
							const checked = e.currentTarget.checked;
							onUpdateGroup((g) => ({ ...g, enabled: checked }));
						}}
						class="size-4 rounded border-input accent-primary"
					/>
					<span>Habilitado</span>
				</label>
			</div>
		</div>

		{#if group.type === 'single_select'}
			<div class="grid grid-cols-1 gap-3 rounded-md bg-muted/30 p-2.5 sm:grid-cols-2">
				<div class="space-y-1">
					<Label class="text-xs">Modo de precio</Label>
					<select
						value={group.priceMode}
						onchange={(e) =>
							onSetPriceMode(e.currentTarget.value === 'override' ? 'override' : 'add')}
						class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
					>
						<option value="add">Sumar / restar al precio base</option>
						<option value="override">Reemplazar precio base (Variante)</option>
					</select>
				</div>
				<div class="space-y-1">
					<Label class="text-xs">Modo de stock</Label>
					<select
						value={group.stockMode}
						onchange={(e) =>
							onSetStockMode(e.currentTarget.value === 'replace' ? 'replace' : 'add')}
						class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
					>
						<option value="add">Sumar al stock / receta base</option>
						<option value="replace">Reemplazar stock / receta base</option>
					</select>
				</div>
			</div>
		{:else if group.type === 'multi_select'}
			<div class="grid grid-cols-2 gap-3 rounded-md bg-muted/30 p-2.5">
				<div class="space-y-1">
					<Label class="text-xs">Mínimo de selecciones</Label>
					<Input
						type="number"
						min="0"
						step="1"
						value={group.minSelections ?? ''}
						oninput={(e) => {
							const raw = e.currentTarget.value.trim();
							const minSelections =
								raw === '' ? undefined : Math.max(0, parseInt(raw, 10) || 0);
							onUpdateGroup((g) => (g.type === 'multi_select' ? { ...g, minSelections } : g));
						}}
						placeholder="Opcional"
					/>
				</div>
				<div class="space-y-1">
					<Label class="text-xs">Máximo de selecciones</Label>
					<Input
						type="number"
						min="1"
						step="1"
						value={group.maxSelections ?? ''}
						oninput={(e) => {
							const raw = e.currentTarget.value.trim();
							const maxSelections =
								raw === '' ? undefined : Math.max(1, parseInt(raw, 10) || 1);
							onUpdateGroup((g) => (g.type === 'multi_select' ? { ...g, maxSelections } : g));
						}}
						placeholder="Sin límite"
					/>
				</div>
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/30 p-2.5 sm:grid-cols-3">
				<div class="space-y-1">
					<Label class="text-xs">Tipo de entrada</Label>
					<select
						value={group.inputType ?? 'text'}
						onchange={(e) => {
							const val = e.currentTarget.value;
							const inputType = val === 'textarea' || val === 'number' ? val : 'text';
							onUpdateGroup((g) => (g.type === 'text_input' ? { ...g, inputType } : g));
						}}
						class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
					>
						<option value="text">Texto corto</option>
						<option value="textarea">Texto largo</option>
						<option value="number">Número</option>
					</select>
				</div>
				<div class="space-y-1 sm:col-span-2">
					<Label class="text-xs">Placeholder / ayuda</Label>
					<Input
						value={group.placeholder ?? ''}
						oninput={(e) => {
							const placeholder = e.currentTarget.value;
							onUpdateGroup((g) => (g.type === 'text_input' ? { ...g, placeholder } : g));
						}}
						placeholder="Ej: Feliz cumpleaños María"
					/>
				</div>
			</div>
		{/if}

		{#if group.type !== 'text_input'}
			<div class="space-y-2 pt-1">
				<div class="flex items-center justify-between gap-2">
					<Label class="text-xs font-medium text-muted-foreground">
						Opciones ({group.options.length})
					</Label>
					<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={onAddChoice}>
						<Plus class="mr-1 size-3.5" />
						Agregar opción
					</Button>
				</div>

				<div class="space-y-2.5">
					{#each group.options as choice, ci (choice.id)}
						<ProductOptionChoiceCard
							{choice}
							groupType={group.type}
							priceMode={group.type === 'single_select' ? group.priceMode : undefined}
							stockMode={group.type === 'single_select' ? group.stockMode : undefined}
							canRemove={group.options.length > 1}
							{linkableItems}
							onUpdate={(patch) => onUpdateChoice(ci, patch)}
							onRemove={() => onRemoveChoice(ci)}
							onSetDefault={(checked) => onSetChoiceDefault(ci, checked)}
							onAddStockComponent={() => onAddStockComponent(ci)}
							onUpdateStockComponent={(compIndex, patch) =>
								onUpdateStockComponent(ci, compIndex, patch)}
							onRemoveStockComponent={(compIndex) => onRemoveStockComponent(ci, compIndex)}
						/>
					{/each}
				</div>
			</div>
		{/if}
	{/if}
</div>
