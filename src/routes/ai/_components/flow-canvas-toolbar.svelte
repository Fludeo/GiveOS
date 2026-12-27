<script lang="ts">
	import { FLOW_RECIPES, type FlowRecipeId } from '#lib/features/ai/domain/agent-flow-recipes';
	import type {
		FlowGraphIssue,
		FlowValidationSummary
	} from '#lib/features/ai/domain/agent-flow-validation';
	import { Button } from '#lib/components/ui/button';
	import FlowCoherencePopover from './flow-coherence-popover.svelte';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import type { LayoutPreset } from './flow-canvas.types';

	interface Props {
		layoutPreset: LayoutPreset;
		showRecipesMenu: boolean;
		showCoherencePanel: boolean;
		canUndo: boolean;
		canRedo: boolean;
		summary: FlowValidationSummary;
		issues: FlowGraphIssue[];
		errorCount: number;
		warningCount: number;
		onApplyLayout: (preset?: LayoutPreset) => void;
		onCreateState: () => void;
		onInsertRecipe: (recipeId: FlowRecipeId) => void;
		onUndo: () => void;
		onRedo: () => void;
		onFocusIssue: (issue: FlowGraphIssue) => void;
	}

	let {
		layoutPreset,
		showRecipesMenu = $bindable(),
		showCoherencePanel = $bindable(),
		canUndo,
		canRedo,
		summary,
		issues,
		errorCount,
		warningCount,
		onApplyLayout,
		onCreateState,
		onInsertRecipe,
		onUndo,
		onRedo,
		onFocusIssue
	}: Props = $props();
</script>

<div class="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card/95 backdrop-blur-md px-2 py-1.5 shadow-md">
	<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5 gap-0.5">
		<select
			aria-label="Tipo de ordenamiento"
			value={layoutPreset}
			onchange={(e) => onApplyLayout(e.currentTarget.value as LayoutPreset)}
			class="h-6 rounded-md bg-transparent px-1.5 text-[11px] font-medium text-foreground focus:outline-none cursor-pointer"
		>
			<option value="TB">Vertical (↓)</option>
			<option value="LR">Horizontal (→)</option>
			<option value="COMPACT">Compacto (→)</option>
		</select>
		<Button
			type="button"
			size="sm"
			variant="ghost"
			class="h-6 gap-1 px-2 text-[11px] cursor-pointer"
			onclick={() => onApplyLayout()}
			title="Aplicar auto-ordenamiento"
		>
			<LayoutGrid class="size-3" />
			<span>Ordenar</span>
		</Button>
	</div>

	<Button
		type="button"
		size="sm"
		variant="secondary"
		class="h-7 gap-1 px-2.5 text-[11px] cursor-pointer"
		onclick={onCreateState}
	>
		<Plus class="size-3" />
		<span>Estado</span>
	</Button>

	<div class="relative">
		<Button
			type="button"
			size="sm"
			variant="outline"
			class="h-7 gap-1 px-2.5 text-[11px] bg-background cursor-pointer"
			onclick={() => (showRecipesMenu = !showRecipesMenu)}
			aria-expanded={showRecipesMenu}
		>
			<Sparkles class="size-3 text-primary" />
			<span>Recetas</span>
		</Button>
		{#if showRecipesMenu}
			<div class="absolute left-0 mt-1.5 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-border bg-card/98 p-1.5 shadow-xl backdrop-blur-md z-30 space-y-1">
				<p class="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
					Insertar bloque prearmado
				</p>
				{#each FLOW_RECIPES as recipe (recipe.id)}
					<button
						type="button"
						onclick={() => onInsertRecipe(recipe.id)}
						class="w-full rounded-lg px-2.5 py-2 text-left hover:bg-muted transition-colors cursor-pointer space-y-0.5"
					>
						<div class="text-[11px] font-semibold text-foreground">{recipe.label}</div>
						<div class="text-[10px] text-muted-foreground leading-snug">{recipe.description}</div>
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<div class="inline-flex items-center rounded-lg border border-border bg-background p-0.5 gap-0.5">
		<Button
			type="button"
			size="icon"
			variant="ghost"
			disabled={!canUndo}
			class="size-6 cursor-pointer disabled:opacity-40"
			onclick={onUndo}
			title="Deshacer (Ctrl+Z)"
			aria-label="Deshacer"
		>
			<Undo2 class="size-3" />
		</Button>
		<Button
			type="button"
			size="icon"
			variant="ghost"
			disabled={!canRedo}
			class="size-6 cursor-pointer disabled:opacity-40"
			onclick={onRedo}
			title="Rehacer (Ctrl+Shift+Z)"
			aria-label="Rehacer"
		>
			<Redo2 class="size-3" />
		</Button>
	</div>

	<FlowCoherencePopover
		bind:open={showCoherencePanel}
		{summary}
		{issues}
		{errorCount}
		{warningCount}
		{onFocusIssue}
	/>
</div>
