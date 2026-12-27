<script lang="ts">
	import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
	import { Input } from '#lib/components/ui/input';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		flowState: AgentFlowState;
		stateIdx: number;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		onToggleProduct: (stateIdx: number, productId: string) => void;
	}

	let { flowState, stateIdx, salesProducts, onToggleProduct }: Props = $props();

	let productSearch = $state('');

	const activeProducts = $derived(salesProducts.filter((p) => p.isActive !== false));
	const normalizedSearch = $derived(
		productSearch
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.trim()
	);
	const filteredProducts = $derived(
		normalizedSearch
			? activeProducts.filter((p) =>
					p.name
						.normalize('NFD')
						.replace(/[\u0300-\u036f]/g, '')
						.toLowerCase()
						.includes(normalizedSearch)
				)
			: activeProducts
	);
</script>

<details class="group rounded-xl border border-border bg-muted/20 p-3">
	<summary class="flex items-center justify-between gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
		<span class="font-semibold text-foreground">Productos disponibles</span>
		<ChevronDown class="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
	</summary>
	<div class="pt-2 space-y-2">
		<div class="inline-flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
			{#each [
				{ id: 'all', label: 'Todos' },
				{ id: 'selected', label: 'Seleccionados' },
				{ id: 'none', label: 'Ninguno' }
			] as modeOpt (modeOpt.id)}
				<button
					type="button"
					onclick={() => (flowState.catalogMode = modeOpt.id as any)}
					class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer {flowState.catalogMode === modeOpt.id
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					{modeOpt.label}
				</button>
			{/each}
		</div>

		{#if flowState.catalogMode === 'selected'}
			{#if activeProducts.length === 0}
				<p class="text-[11px] text-muted-foreground">No hay productos activos.</p>
			{:else}
				<Input
					bind:value={productSearch}
					placeholder="Buscar producto..."
					class="h-7 text-[11px]"
				/>
				{#if normalizedSearch}
					{@const results = filteredProducts.filter(
						(p) => !flowState.allowedProductIds.includes(p.id)
					)}
					{#if results.length === 0}
						<p class="text-[11px] text-muted-foreground">Sin resultados.</p>
					{:else}
						<div class="max-h-40 overflow-y-auto rounded-md border border-border bg-card p-1 space-y-0.5">
							{#each results.slice(0, 20) as prod (prod.id)}
								<button
									type="button"
									onclick={() => {
										onToggleProduct(stateIdx, prod.id);
										productSearch = '';
									}}
									class="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-[11px] hover:bg-muted cursor-pointer"
								>
									<Plus class="size-3" />
									{prod.name}
								</button>
							{/each}
						</div>
					{/if}
				{/if}
				{#if flowState.allowedProductIds.length > 0}
					<div class="flex flex-wrap gap-1 pt-1">
						{#each salesProducts.filter((p) => flowState.allowedProductIds.includes(p.id)) as prod (prod.id)}
							<button
								type="button"
								onclick={() => onToggleProduct(stateIdx, prod.id)}
								title="Quitar"
								class="inline-flex items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary cursor-pointer {prod.isActive === false
									? 'opacity-60 line-through'
									: ''}"
							>
								{prod.name}
								<X class="size-3" />
							</button>
						{/each}
					</div>
				{:else if !normalizedSearch}
					<p class="text-[11px] text-muted-foreground">
						Buscá un producto para agregarlo.
					</p>
				{/if}
			{/if}
		{/if}
	</div>
</details>
