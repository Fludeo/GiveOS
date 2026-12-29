<script lang="ts">
	import {
		FLOW_RECIPES,
		type FlowRecipeId
	} from '#lib/features/ai/domain/agent-flow-recipes';
	import { Button } from '#lib/components/ui/button';
	import Bot from '@lucide/svelte/icons/bot';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Hand from '@lucide/svelte/icons/hand';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import type { StatePresetId } from './flow-canvas.types';

	let {
		sourceStateName,
		onSelectPreset,
		onSelectManualTransition,
		onInsertRecipe,
		onClose
	}: {
		sourceStateName: string;
		onSelectPreset: (preset: StatePresetId) => void;
		onSelectManualTransition: () => void;
		onInsertRecipe: (recipeId: FlowRecipeId) => void;
		onClose: () => void;
	} = $props();
</script>

<div class="absolute top-16 left-3 z-30 w-80 max-w-[calc(100%-1.5rem)] rounded-xl border border-border bg-card/98 p-2.5 shadow-2xl backdrop-blur-md space-y-2">
	<div class="flex items-center justify-between gap-2 px-1">
		<div class="min-w-0">
			<p class="text-[10px] font-semibold uppercase tracking-wider text-primary">
				Siguiente paso conectado
			</p>
			<p class="truncate text-xs font-bold text-foreground">
				Desde "{sourceStateName}"
			</p>
		</div>
		<Button
			type="button"
			size="icon"
			variant="ghost"
			class="size-6 shrink-0 cursor-pointer"
			onclick={onClose}
			aria-label="Cerrar menú rápido"
		>
			<X class="size-3.5" />
		</Button>
	</div>

	<div class="space-y-1">
		<button
			type="button"
			onclick={() => onSelectPreset('ai_chat')}
			class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
		>
			<Bot class="size-4 shrink-0 text-primary" />
			<div class="min-w-0">
				<div class="text-xs font-semibold text-foreground">Estado IA (conversación)</div>
				<div class="text-[10px] text-muted-foreground">Paso libre con catálogo y preguntas</div>
			</div>
		</button>
		<button
			type="button"
			onclick={() => onSelectPreset('ai_order')}
			class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
		>
			<ShoppingCart class="size-4 shrink-0 text-primary" />
			<div class="min-w-0">
				<div class="text-xs font-semibold text-foreground">Tomar pedido IA</div>
				<div class="text-[10px] text-muted-foreground">Con borrador y datos de cliente activos</div>
			</div>
		</button>
		<button
			type="button"
			onclick={() => onSelectPreset('static_message')}
			class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
		>
			<MessageSquareText class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
			<div class="min-w-0">
				<div class="text-xs font-semibold text-foreground">Mensaje fijo (0 tokens)</div>
				<div class="text-[10px] text-muted-foreground">Respuesta exacta sin gastar IA</div>
			</div>
		</button>
		<button
			type="button"
			onclick={onSelectManualTransition}
			class="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted transition-colors cursor-pointer"
		>
			<Hand class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
			<div class="min-w-0">
				<div class="text-xs font-semibold text-foreground">Transición manual (botón)</div>
				<div class="text-[10px] text-muted-foreground">Avance disparado por el operador</div>
			</div>
		</button>
	</div>

	<div class="border-t border-border/60 pt-2 space-y-1">
		<p class="flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
			<Sparkles class="size-3 text-primary" />
			<span>Recetas rápidas</span>
		</p>
		<div class="max-h-44 overflow-y-auto space-y-0.5">
			{#each FLOW_RECIPES as recipe (recipe.id)}
				<button
					type="button"
					onclick={() => onInsertRecipe(recipe.id)}
					class="w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted transition-colors cursor-pointer"
				>
					<div class="text-[11px] font-semibold text-foreground">{recipe.label}</div>
					<div class="text-[10px] text-muted-foreground line-clamp-1">{recipe.description}</div>
				</button>
			{/each}
		</div>
	</div>
</div>
