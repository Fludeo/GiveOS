<script lang="ts">
	import type {
		ProductOptionChoice,
		ProductOptionGroup,
		ProductOptionStockComponent
	} from '#lib/features/orders/domain/product-options.entity';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import CircleDot from '@lucide/svelte/icons/circle-dot';
	import Type from '@lucide/svelte/icons/type';
	import ProductOptionGroupCard from './product-option-group-card.svelte';

	let {
		optionGroups = $bindable<ProductOptionGroup[]>([]),
		linkableItems = []
	}: {
		optionGroups: ProductOptionGroup[];
		linkableItems?: Item[];
	} = $props();

	let collapsedGroups = $state<Record<string, boolean>>({});

	function toggleCollapsed(groupId: string) {
		collapsedGroups = { ...collapsedGroups, [groupId]: !collapsedGroups[groupId] };
	}

	function makeId(prefix: string): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
		}
		return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
	}

	function addGroup(type: ProductOptionGroup['type']) {
		const id = makeId('grp');
		if (type === 'single_select') {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'single_select',
					required: true,
					enabled: true,
					priceMode: 'add',
					stockMode: 'add',
					options: [
						{
							id: makeId('opt'),
							label: '',
							price: 0,
							isDefault: false,
							isActive: true,
							stockComponents: []
						}
					]
				}
			];
		} else if (type === 'multi_select') {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'multi_select',
					required: false,
					enabled: true,
					options: [
						{
							id: makeId('opt'),
							label: '',
							price: 0,
							isDefault: false,
							isActive: true,
							stockComponents: []
						}
					]
				}
			];
		} else {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'text_input',
					required: false,
					enabled: true,
					inputType: 'text',
					placeholder: '',
					priceDelta: 0
				}
			];
		}
	}

	function removeGroup(index: number) {
		optionGroups = optionGroups.filter((_, i) => i !== index);
	}

	function moveGroup(index: number, delta: -1 | 1) {
		const target = index + delta;
		if (target < 0 || target >= optionGroups.length) return;
		const next = [...optionGroups];
		const [moved] = next.splice(index, 1);
		next.splice(target, 0, moved);
		optionGroups = next;
	}

	function setPriceMode(groupIndex: number, mode: 'add' | 'override') {
		optionGroups = optionGroups.map((g, i) => {
			if (g.type !== 'single_select') return g;
			if (i === groupIndex) return { ...g, priceMode: mode };
			if (mode === 'override' && g.priceMode === 'override') {
				return { ...g, priceMode: 'add' };
			}
			return g;
		});
	}

	function setStockMode(groupIndex: number, mode: 'add' | 'replace') {
		optionGroups = optionGroups.map((g, i) => {
			if (g.type !== 'single_select') return g;
			if (i === groupIndex) return { ...g, stockMode: mode };
			if (mode === 'replace' && g.stockMode === 'replace') {
				return { ...g, stockMode: 'add' };
			}
			return g;
		});
	}

	function addChoice(groupIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const newChoice: ProductOptionChoice = {
			id: makeId('opt'),
			label: '',
			price: 0,
			isDefault: false,
			isActive: true,
			stockComponents: []
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: [...group.options, newChoice] };
		optionGroups = next;
	}

	function removeChoice(groupIndex: number, choiceIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const next = [...optionGroups];
		next[groupIndex] = {
			...group,
			options: group.options.filter((_, i) => i !== choiceIndex)
		};
		optionGroups = next;
	}

	function setSingleDefault(groupIndex: number, choiceIndex: number, checked: boolean) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const next = [...optionGroups];
		next[groupIndex] = {
			...group,
			options: group.options.map((opt, i) => {
				if (group.type === 'single_select') {
					return { ...opt, isDefault: i === choiceIndex ? checked : false };
				}
				return i === choiceIndex ? { ...opt, isDefault: checked } : opt;
			})
		};
		optionGroups = next;
	}

	function addStockComponent(groupIndex: number, choiceIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const firstItem = linkableItems[0];
		if (!firstItem) return;
		const choice = group.options[choiceIndex];
		if (!choice) return;
		const existing: ProductOptionStockComponent[] = choice.stockComponents ?? [];
		const nextOptions = [...group.options];
		nextOptions[choiceIndex] = {
			...choice,
			directStock: null,
			stockComponents: [...existing, { itemId: firstItem.id, quantity: 1 }]
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: nextOptions };
		optionGroups = next;
	}

	function updateGroup(
		groupIndex: number,
		updater: (group: ProductOptionGroup) => ProductOptionGroup
	) {
		optionGroups = optionGroups.map((g, i) => (i === groupIndex ? updater(g) : g));
	}

	function updateChoice(
		groupIndex: number,
		choiceIndex: number,
		patch: Partial<ProductOptionChoice>
	) {
		updateGroup(groupIndex, (group) => {
			if (group.type === 'text_input') return group;
			return {
				...group,
				options: group.options.map((opt, i) =>
					i === choiceIndex ? { ...opt, ...patch } : opt
				)
			};
		});
	}

	function updateStockComponent(
		groupIndex: number,
		choiceIndex: number,
		compIndex: number,
		patch: Partial<ProductOptionStockComponent>
	) {
		updateGroup(groupIndex, (group) => {
			if (group.type === 'text_input') return group;
			return {
				...group,
				options: group.options.map((opt, i) => {
					if (i !== choiceIndex) return opt;
					return {
						...opt,
						stockComponents: (opt.stockComponents ?? []).map((comp, k) =>
							k === compIndex ? { ...comp, ...patch } : comp
						)
					};
				})
			};
		});
	}

	function removeStockComponent(groupIndex: number, choiceIndex: number, compIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const choice = group.options[choiceIndex];
		if (!choice) return;
		const nextOptions = [...group.options];
		nextOptions[choiceIndex] = {
			...choice,
			stockComponents: (choice.stockComponents ?? []).filter((_, i) => i !== compIndex)
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: nextOptions };
		optionGroups = next;
	}
</script>

<div class="space-y-4">
	<div class="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
		<div class="text-xs text-muted-foreground">
			Configura variantes, extras o campos de texto. Cualquier grupo puede marcarse como
			<strong>requerido</strong> para que el POS y el bot lo soliciten al tomar pedidos.
		</div>
		<div class="flex flex-wrap gap-1.5">
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('single_select')}>
				<CircleDot class="mr-1.5 size-3.5" />
				Selección única / Variante
			</Button>
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('multi_select')}>
				<ListChecks class="mr-1.5 size-3.5" />
				Selección múltiple
			</Button>
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('text_input')}>
				<Type class="mr-1.5 size-3.5" />
				Campo de texto
			</Button>
		</div>
	</div>

	{#if optionGroups.length === 0}
		<div class="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
			Este producto no tiene opciones configuradas todavía. Agrega una variante, selección múltiple o campo de texto arriba.
		</div>
	{:else}
		<div class="space-y-3">
			{#each optionGroups as group, gi (group.id)}
				<ProductOptionGroupCard
					{group}
					isFirst={gi === 0}
					isLast={gi === optionGroups.length - 1}
					isCollapsed={collapsedGroups[group.id] === true}
					{linkableItems}
					onToggleCollapsed={() => toggleCollapsed(group.id)}
					onMoveUp={() => moveGroup(gi, -1)}
					onMoveDown={() => moveGroup(gi, 1)}
					onRemove={() => removeGroup(gi)}
					onUpdateGroup={(updater) => updateGroup(gi, updater)}
					onSetPriceMode={(mode) => setPriceMode(gi, mode)}
					onSetStockMode={(mode) => setStockMode(gi, mode)}
					onAddChoice={() => addChoice(gi)}
					onUpdateChoice={(ci, patch) => updateChoice(gi, ci, patch)}
					onRemoveChoice={(ci) => removeChoice(gi, ci)}
					onSetChoiceDefault={(ci, checked) => setSingleDefault(gi, ci, checked)}
					onAddStockComponent={(ci) => addStockComponent(gi, ci)}
					onUpdateStockComponent={(ci, ki, patch) => updateStockComponent(gi, ci, ki, patch)}
					onRemoveStockComponent={(ci, ki) => removeStockComponent(gi, ci, ki)}
				/>
			{/each}
		</div>
	{/if}
</div>
