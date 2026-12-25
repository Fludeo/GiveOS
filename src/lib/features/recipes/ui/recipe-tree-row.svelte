<script lang="ts">
	import type { RecipeTreeNode } from '../domain/recipe.entity';
	import ReplenishmentModeBadge from '#lib/features/items/ui/replenishment-mode-badge.svelte';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Layers from '@lucide/svelte/icons/layers';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Clock from '@lucide/svelte/icons/clock';
	import ClockFading from '@lucide/svelte/icons/clock-fading';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import Flame from '@lucide/svelte/icons/flame';

	let {
		node,
		businessId,
		isDirectChild = false,
		onSelectItem
	}: {
		node: RecipeTreeNode;
		businessId: string;
		isDirectChild?: boolean;
		onSelectItem?: (itemId: string) => void;
	} = $props();

	let isExpanded = $state(false);

	function formatCurrency(val: number): string {
		return `$ ${new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: 2,
			maximumFractionDigits: 3
		}).format(val)}`;
	}
</script>

{#snippet renderNode(current: RecipeTreeNode, direct: boolean)}
	<tr
		class="border-b border-border/60 transition-colors hover:bg-muted/30 {current.depth > 0
			? 'bg-muted/15 text-muted-foreground'
			: ''}"
	>
		<td class="py-4 pr-4 pl-5 align-middle">
			<div class="flex items-center gap-2.5" style="padding-left: {current.depth * 1.75}rem;">
				{#if current.depth > 0}
					<CornerDownRight class="size-4 shrink-0 text-muted-foreground/70" />
				{/if}
				<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-medium text-foreground">
					{current.component.code}
				</span>
				{#if current.component.replenishmentMode !== 'buy' && onSelectItem}
					<button
						type="button"
						onclick={() => onSelectItem(current.component.id)}
						class="group inline-flex items-center gap-1 text-left font-medium hover:text-secondary hover:underline cursor-pointer {current.depth === 0 ? 'text-foreground' : 'text-foreground/85'}"
						title="Abrir receta de {current.component.name}"
					>
						<span>{current.component.name}</span>
						<ArrowUpRight class="size-3.5 text-muted-foreground opacity-70 group-hover:text-secondary group-hover:opacity-100 transition-opacity" />
					</button>
				{:else}
					<span class="font-medium {current.depth === 0 ? 'text-foreground' : 'text-foreground/85'}">
						{current.component.name}
					</span>
				{/if}
			</div>
			{#if current.notes}
				<div
					class="mt-1.5 text-xs text-muted-foreground"
					style="padding-left: {current.depth * 1.75 + (current.depth > 0 ? 1.5 : 0)}rem;"
				>
					Nota: {current.notes}
				</div>
			{/if}
		</td>

		<td class="px-4 py-4 align-middle">
			<ReplenishmentModeBadge mode={current.component.replenishmentMode} short={true} />
		</td>

		<td class="px-4 py-4 text-right align-middle font-mono text-sm">
			<span class="font-semibold text-foreground">{current.quantity}</span>
			<span class="ml-1 text-xs text-muted-foreground">{current.unit === 'unit' ? 'un' : current.unit}</span>
		</td>

		<td class="px-4 py-4 text-right align-middle font-mono text-xs text-muted-foreground">
			{formatCurrency(current.componentUnitCost)} / {current.component.baseUnit === 'unit' ? 'un' : current.component.baseUnit}
		</td>

		<td class="px-4 py-4 text-right align-middle font-mono text-sm font-medium">
			<span class={current.depth > 0 ? 'text-muted-foreground' : 'text-foreground'}>
				{formatCurrency(current.estimatedLineCost)}
			</span>
			{#if current.depth > 0}
				<span class="mt-0.5 block text-[11px] text-muted-foreground">(incluido en elaboración)</span>
			{/if}
		</td>

		<td class="px-4 py-4 text-center align-middle font-mono text-xs">
			{#if current.component.replenishmentMode !== 'buy' && ((current.component.prepTimeMinutes ?? 0) > 0 || (current.component.passiveTimeMinutes ?? 0) > 0)}
				<div class="inline-flex items-center gap-1.5 flex-wrap justify-center">
					{#if (current.component.prepTimeMinutes ?? 0) > 0}
						<span class="inline-flex items-center gap-1 rounded-full border border-secondary/30 bg-secondary/10 px-2 py-0.5 text-xs text-secondary font-semibold" title={current.component.isPrepTimeScalable ? "Tiempo activo: min / un" : "Tiempo activo: min / lote"}>
							<ChefHat class="size-3" />
							{current.component.prepTimeMinutes} min{current.component.isPrepTimeScalable ? ' / un' : ''}
						</span>
					{/if}
					{#if (current.component.passiveTimeMinutes ?? 0) > 0}
						<span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400 font-semibold" title="Cocción / Espera en paralelo">
							<Flame class="size-3" />
							{current.component.passiveTimeMinutes} min
						</span>
					{/if}
				</div>
			{:else}
				<span class="text-muted-foreground/40">-</span>
			{/if}
		</td>

		<td class="py-4 pr-5 pl-3 text-right align-middle">
			<div class="flex items-center justify-end gap-1">
				{#if current.children.length > 0 || current.component.replenishmentMode === 'make'}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-8 gap-1.5 px-2 text-secondary hover:bg-secondary/10 font-mono text-xs cursor-pointer"
						onclick={() => (isExpanded = !isExpanded)}
						title={isExpanded ? 'Ocultar componentes' : 'Desplegar sub-receta'}
					>
						<Layers class="size-3.5 text-secondary" />
						{#if current.children.length > 0}
							<span class="font-bold">{current.children.length}</span>
						{/if}
						<ChevronDown class="size-3.5 transition-transform duration-200 {isExpanded ? 'rotate-180' : ''}" />
					</Button>
				{/if}
				{#if direct}
					<ActionMenu
						items={[
							{
								label: 'Quitar ingrediente',
								icon: Trash2,
								variant: 'destructive',
								holdToConfirm: true,
								form: {
									action: '?/removeRecipeLine',
									fields: { businessId, lineId: current.lineId }
								}
							}
						]}
					/>
				{:else}
					<span class="text-xs text-muted-foreground">Nivel {current.depth + 1}</span>
				{/if}
			</div>
		</td>
	</tr>

	{#if isExpanded}
		{#each current.children as childNode (childNode.lineId + '-' + childNode.depth)}
			{@render renderNode(childNode, false)}
		{/each}
	{/if}
{/snippet}

{@render renderNode(node, isDirectChild)}
