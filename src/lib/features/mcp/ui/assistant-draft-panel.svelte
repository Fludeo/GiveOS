<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Badge } from '#lib/components/ui/badge';
	import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import OrderDraftCard from '#lib/features/drafts/ui/order-draft-card.svelte';
	import Layers from '@lucide/svelte/icons/layers';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import X from '@lucide/svelte/icons/x';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Zap from '@lucide/svelte/icons/zap';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	interface Props {
		draftSummary: DraftSummaryStatus;
		loadingDraft: boolean;
		committingDraft: boolean;
		onRefresh: () => void;
		onAction: (action: 'commit' | 'clear' | 'remove_entry', entryId?: string) => void;
		onClose: () => void;
	}

	let {
		draftSummary,
		loadingDraft,
		committingDraft,
		onRefresh,
		onAction,
		onClose
	}: Props = $props();

	const draftEntries = $derived(draftSummary?.draft?.payload?.entries ?? []);
	const draftCount = $derived(draftSummary?.totalEntries ?? 0);

	const ENTITY_LABELS: Record<string, string> = {
		item: 'Insumo / Receta',
		recipe_line: 'Ingrediente',
		sales_product: 'Producto',
		order: 'Pedido / Venta',
		customer: 'Cliente',
		agent_flow: 'Flujo del Bot'
	};

	const DETAIL_LABELS: Record<string, string> = {
		code: 'Código',
		description: 'Descripción',
		price: 'Precio',
		salePrice: 'Precio',
		unitPrice: 'Precio unit.',
		cost: 'Costo',
		unitCost: 'Costo unit.',
		unit: 'Unidad',
		baseUnit: 'Unidad',
		stock: 'Stock',
		currentStock: 'Stock',
		minStock: 'Stock mín.',
		category: 'Categoría',
		yieldQuantity: 'Rendimiento',
		yieldUnit: 'Unidad rend.',
		isActive: 'Activo',
		trackStock: 'Controla stock',
		recipeId: 'Receta'
	};

	function getFlowStateName(states: any[], targetId: string): string {
		const found = states.find((s) => s?.id === targetId);
		return found?.name || targetId;
	}
</script>

<div class="flex h-full flex-col bg-muted/15" role="region" aria-label="Borrador de cambios">
	<div class="flex h-12 shrink-0 items-center justify-between border-b border-border/60 px-4">
		<div class="flex items-center gap-2">
			<Layers class="size-4 text-primary" />
			<span class="text-xs font-semibold text-foreground">Borrador</span>
			<Badge variant="outline" class="text-[10px]">{draftCount}</Badge>
		</div>
		<div class="flex items-center gap-1">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-7 cursor-pointer"
				onclick={onRefresh}
				disabled={loadingDraft}
				title="Actualizar borrador"
				aria-label="Actualizar borrador"
			>
				<RefreshCw class="size-3.5 {loadingDraft ? 'animate-spin' : ''}" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-7 cursor-pointer"
				onclick={onClose}
				title="Ocultar borrador"
				aria-label="Ocultar borrador"
			>
				<X class="size-3.5" />
			</Button>
		</div>
	</div>

	<div class="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
		{#each draftEntries as entry (entry.entryId)}
			{@const issue = draftSummary.pendingQuestionsSummary.find(
				(p) => p.entryId === entry.entryId
			)}
			<div class="rounded-xl border border-border/70 bg-card p-3 space-y-1.5 shadow-2xs">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<span class="text-[10px] uppercase tracking-wide text-muted-foreground">
							{ENTITY_LABELS[entry.entityType] ?? entry.entityType} · {entry.action}
						</span>
						<p class="font-semibold text-foreground truncate">
							{entry.data?.name || entry.data?.customerName || entry.entryId}
						</p>
					</div>
					<div class="flex items-center gap-1.5 shrink-0">
						{#if issue}
							<AlertCircle class="size-3.5 text-amber-500" />
						{:else}
							<CheckCircle2 class="size-3.5 text-emerald-500" />
						{/if}
						<button
							type="button"
							onclick={() => onAction('remove_entry', entry.entryId)}
							class="text-muted-foreground hover:text-destructive cursor-pointer"
							title="Quitar del borrador"
							aria-label="Quitar del borrador"
						>
							<X class="size-3.5" />
						</button>
					</div>
				</div>

				{#if entry.entityType === 'order' && entry.data}
					{@const orderData = entry.data}
					{@const orderLines = Array.isArray(orderData.lines) ? orderData.lines : []}
					<div class="mt-1.5 border-t border-border/60 pt-2">
						<OrderDraftCard
							customerName={orderData.customerName ?? null}
							customerPhone={orderData.customerPhone ?? null}
							deliveryDate={orderData.deliveryDate ?? null}
							fulfillmentType={orderData.fulfillmentType ?? null}
							paymentStatus={orderData.paymentStatus ?? null}
							notes={orderData.notes ?? null}
							items={orderLines}
							estimatedTotal={typeof orderData.totalAmount === 'number'
								? orderData.totalAmount
								: null}
							compact={true}
						/>
					</div>
				{:else if entry.entityType === 'customer' && entry.data}
					<div class="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
						{#if entry.data.phone}
							<p class="font-mono">Tel: {entry.data.phone}</p>
						{/if}
						{#if entry.data.email}
							<p>Email: {entry.data.email}</p>
						{/if}
					</div>
				{:else if entry.entityType === 'agent_flow' && Array.isArray(entry.data?.states)}
					{@const flowStates = entry.data.states}
					{@const totalTransitions = flowStates.reduce(
						(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
						0
					)}
					{#if entry.data?.description}
						<p class="text-[11px] text-muted-foreground line-clamp-2">
							{entry.data.description}
						</p>
					{/if}
					<div class="flex items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
						<GitBranch class="size-3 text-primary shrink-0" />
						<span>
							{flowStates.length} {flowStates.length === 1 ? 'estado' : 'estados'} · {totalTransitions}
							{totalTransitions === 1 ? 'transición' : 'transiciones'}
						</span>
					</div>
					<div class="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5">
						{#each flowStates as st (st.id)}
							<div class="rounded-md bg-muted/50 px-2 py-1.5 space-y-1">
								<div class="flex items-center justify-between gap-1.5">
									<div class="flex items-center gap-1 min-w-0">
										{#if st.mode === 'static'}
											<MessageSquareText class="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
										{:else}
											<Bot class="size-3 text-primary shrink-0" />
										{/if}
										<span class="font-medium text-[11px] text-foreground truncate">
											{st.name || st.id}
										</span>
									</div>
									<div class="flex items-center gap-1 shrink-0">
										{#if st.mode === 'static'}
											<Badge variant="outline" class="text-[9px] px-1.5 py-0 h-4 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
												Estático
											</Badge>
										{/if}
										{#if st.id === entry.data?.initialStateId}
											<Badge variant="secondary" class="text-[9px] px-1.5 py-0 h-4">
												Inicio
											</Badge>
										{/if}
									</div>
								</div>
								{#if st.mode === 'static' && st.staticMessage}
									<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug italic">
										"{st.staticMessage}"
									</p>
								{:else if st.objective}
									<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug">
										{st.objective}
									</p>
								{/if}
								{#if Array.isArray(st.transitions) && st.transitions.length > 0}
									<div class="space-y-0.5 pt-0.5">
										{#each st.transitions as tr (tr.id ?? `${st.id}-${tr.targetId}-${tr.when}`)}
											<div class="flex items-start gap-1 text-[10px] text-muted-foreground">
												{#if tr.mode === 'deterministic'}
													<Zap class="size-2.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
												{:else}
													<ArrowRight class="size-2.5 mt-0.5 shrink-0 text-primary" />
												{/if}
												<span class="min-w-0 leading-snug">
													<span class="font-medium text-foreground">
														{tr.targetType === 'flow'
															? `Flujo: ${tr.targetId}`
															: getFlowStateName(flowStates, tr.targetId)}
													</span>
													{#if tr.mode === 'deterministic' && Array.isArray(tr.patterns) && tr.patterns.length > 0}
														<span class="text-emerald-700 dark:text-emerald-300">
															[{tr.patterns.join(', ')}]
														</span>
													{:else if tr.when}
														<span> — {tr.when}</span>
													{/if}
												</span>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{:else if entry.data && typeof entry.data === 'object'}
					{@const detailEntries = Object.entries(entry.data).filter(
						([k, v]) =>
							k !== 'name' &&
							k !== 'title' &&
							k !== 'ingredients' &&
							v !== null &&
							v !== undefined &&
							v !== '' &&
							typeof v !== 'object'
					)}
					{@const ingredientsList = Array.isArray(entry.data.ingredients)
						? entry.data.ingredients
						: []}
					{#if detailEntries.length > 0 || ingredientsList.length > 0}
						<div class="mt-1.5 space-y-1 border-t border-border/60 pt-1.5 text-[11px]">
							{#each detailEntries as [key, val] (`${entry.entryId}-${key}`)}
								<div class="flex items-start justify-between gap-2 text-muted-foreground">
									<span class="shrink-0">{DETAIL_LABELS[key] ?? key}:</span>
									<span class="text-right font-medium text-foreground break-words">
										{#if typeof val === 'boolean'}
											{val ? 'Sí' : 'No'}
										{:else if typeof val === 'number' && /price|cost|amount/i.test(key)}
											${val.toLocaleString('es-AR')}
										{:else}
											{String(val)}
										{/if}
									</span>
								</div>
							{/each}
							{#if ingredientsList.length > 0}
								<div class="mt-1 space-y-0.5 rounded-md bg-muted/40 p-1.5">
									<p class="text-[10px] font-semibold text-foreground">
										Ingredientes ({ingredientsList.length})
									</p>
									{#each ingredientsList as ing, idx (`${entry.entryId}-ing-${idx}`)}
										<div class="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
											<span class="truncate text-foreground">
												{ing.itemName || ing.name || ing.itemId || 'Insumo'}
											</span>
											<span class="shrink-0 font-mono">{ing.quantity ?? ''} {ing.unit ?? ''}</span>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				{/if}

				{#if issue}
					<p class="text-[11px] text-amber-600 dark:text-amber-400">
						Falta: {issue.issues.map((i) => i.message).join('; ')}
					</p>
				{/if}
			</div>
		{/each}
	</div>

	<div class="flex shrink-0 items-center gap-2 border-t border-border/60 bg-background/80 px-3.5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
		<HoldConfirmButton
			variant="outline"
			size="sm"
			durationMs={1000}
			hintLabel="Mantené..."
			class="h-9 text-xs gap-1"
			title="Mantené presionado para vaciar el borrador"
			onConfirm={() => onAction('clear')}
			disabled={committingDraft}
		>
			<Trash2 class="size-3.5" />
			<span>Vaciar</span>
		</HoldConfirmButton>
		<Button
			type="button"
			size="sm"
			class="h-9 flex-1 text-xs cursor-pointer"
			onclick={() => onAction('commit')}
			disabled={committingDraft || !draftSummary.readyToCommit}
		>
			<CheckCircle2 class="size-3.5 mr-1" />
			{committingDraft ? 'Guardando...' : 'Confirmar todo'}
		</Button>
	</div>
</div>
