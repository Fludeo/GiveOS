<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import OrderDraftCard from '#lib/features/drafts/ui/order-draft-card.svelte';
	import type { TestFlowTrace } from './agent-test-helpers';

	let {
		mobileActive,
		lastFlowTrace,
		liveDraft
	}: {
		mobileActive: boolean;
		lastFlowTrace: TestFlowTrace | null;
		liveDraft: ChatOrderDraftSummary | null;
	} = $props();
</script>

<!-- Columna Derecha: Borrador y Estado en Vivo -->
<div class="{mobileActive ? 'flex flex-col flex-1' : 'hidden lg:block'} lg:col-span-5 lg:border-l border-border bg-muted/15 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4 space-y-4">
	<!-- Estado y variables del flujo -->
	<div class="rounded-xl border border-border bg-card p-3.5 space-y-2 text-xs">
		<div class="flex items-center justify-between gap-2">
			<span class="font-bold text-foreground">Estado del Flujo</span>
			{#if lastFlowTrace}
				<Badge variant="outline" class="text-[10px] border-secondary/40 bg-secondary/10 text-secondary">
					{lastFlowTrace.transitionedTo?.stateName ?? lastFlowTrace.stateName}
				</Badge>
			{/if}
		</div>
		{#if lastFlowTrace}
			<p class="text-[11px] text-muted-foreground">
				Flujo: <strong class="text-foreground">{lastFlowTrace.transitionedTo?.flowName ?? lastFlowTrace.flowName}</strong>
			</p>
			{#if Object.keys(lastFlowTrace.variables).length > 0}
				<div class="pt-1 border-t border-border/50 space-y-1">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
						Variables
					</span>
					<div class="flex flex-wrap gap-1">
						{#each Object.entries(lastFlowTrace.variables) as [k, v] (k)}
							<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
								{k}: {v}
							</span>
						{/each}
					</div>
				</div>
			{/if}
			{#if lastFlowTrace.lifecycleLogs && lastFlowTrace.lifecycleLogs.length > 0}
				<div class="pt-1 border-t border-border/50 space-y-1">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
						Acciones simuladas
					</span>
					<div class="space-y-0.5">
						{#each lastFlowTrace.lifecycleLogs as log, idx (idx)}
							<div class="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
								{log}
							</div>
						{/each}
					</div>
				</div>
			{/if}
		{:else}
			<p class="text-[11px] text-muted-foreground">
				Envía un mensaje para ver el estado activo.
			</p>
		{/if}
	</div>

	<!-- Borrador en Vivo -->
	<div class="rounded-xl border border-border bg-card p-3.5 space-y-3 text-xs">
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-1.5">
				<ClipboardList class="size-4 text-primary" />
				<span class="font-bold text-foreground">Borrador en Vivo</span>
			</div>
			{#if liveDraft}
				<Badge
					variant="outline"
					class="text-[10px] {liveDraft.readyForPayment
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'}"
				>
					{liveDraft.readyForPayment ? 'Listo para pago' : 'En armado'}
				</Badge>
			{/if}
		</div>

		{#if !liveDraft}
			<div class="rounded-lg border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
				Sin borrador activo todavía. Se irá completando cuando el agente llame a <code class="font-mono">upsert_order_draft</code>.
			</div>
		{:else}
			<OrderDraftCard
				customerName={liveDraft.customerName || null}
				deliveryDate={liveDraft.deliveryDate || null}
				notes={liveDraft.notes || null}
				items={liveDraft.items}
				estimatedTotal={liveDraft.estimatedTotal}
				missingFields={liveDraft.missingFields}
				compact={true}
			/>
		{/if}
	</div>
</div>
