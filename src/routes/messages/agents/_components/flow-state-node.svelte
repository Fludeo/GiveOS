<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import {
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowCatalogMode,
		type AgentFlowStateMode,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';

	export interface FlowStateNodeData extends Record<string, unknown> {
		name: string;
		mode?: AgentFlowStateMode;
		objective: string;
		staticMessage?: string;
		enabled: boolean;
		isInitial: boolean;
		catalogMode: AgentFlowCatalogMode;
		allowedProductCount: number;
		allowedTools: AgentFlowToolId[];
		transitionsCount: number;
		outgoingHandleIds: string[];
		direction?: 'TB' | 'LR' | 'BT' | 'RL';
	}

	let { data, selected }: NodeProps & { data: FlowStateNodeData } = $props();

	const isHorizontal = $derived(data.direction === 'LR' || data.direction === 'RL');
	const targetPos = $derived(
		data.direction === 'LR'
			? Position.Left
			: data.direction === 'RL'
				? Position.Right
				: data.direction === 'BT'
					? Position.Bottom
					: Position.Top
	);
	const sourcePos = $derived(
		data.direction === 'LR'
			? Position.Right
			: data.direction === 'RL'
				? Position.Left
				: data.direction === 'BT'
					? Position.Top
					: Position.Bottom
	);

	const SHORT_TOOL_LABELS: Record<AgentFlowToolId, string> = {
		get_catalog: 'Catálogo',
		get_business_info: 'Info Negocio',
		get_customer_orders: 'Pedidos',
		upsert_order_draft: 'Borrador',
		finalize_order_draft: 'Confirmar pago',
		request_human_attention: 'Atención humana'
	};

	const isStatic = $derived(data.mode === 'static');

	const catalogLabel = $derived(
		data.catalogMode === 'all'
			? 'Catálogo: Todos'
			: data.catalogMode === 'selected'
				? `Catálogo: ${data.allowedProductCount} prod.`
				: 'Sin catálogo'
	);
</script>

<div
	class="w-[260px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {selected
		? isStatic
			? 'border-emerald-500 ring-2 ring-emerald-500/35 shadow-md'
			: 'border-primary ring-2 ring-primary/35 shadow-md'
		: isStatic
			? 'border-emerald-500/40'
			: 'border-border'}"
>
	<Handle
		type="target"
		position={targetPos}
		class="!size-3 !border-2 !border-background !bg-muted-foreground"
	/>

	<div class="space-y-2 p-3">
		<div class="flex items-start justify-between gap-2">
			<div class="flex items-center gap-1.5 min-w-0">
				{#if isStatic}
					<MessageSquareText class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
				{:else}
					<Bot class="size-3.5 shrink-0 text-primary" />
				{/if}
				<span class="text-xs font-bold leading-snug text-foreground line-clamp-1">
					{data.name || 'Sin nombre'}
				</span>
			</div>
			<div class="flex items-center gap-1 shrink-0">
				{#if isStatic}
					<span class="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
						Estático
					</span>
				{/if}
				{#if data.isInitial}
					<span class="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
						Inicio
					</span>
				{/if}
			</div>
		</div>

		{#if isStatic}
			<p class="text-[11px] leading-relaxed text-muted-foreground italic line-clamp-2 min-h-[2rem]">
				{data.staticMessage || 'Sin mensaje fijo definido.'}
			</p>
			<div class="flex flex-wrap gap-1 pt-0.5">
				<span class="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0 text-[9px] leading-4 font-medium text-emerald-700 dark:text-emerald-300">
					Sin IA · 0 tokens
				</span>
			</div>
		{:else}
			<p class="text-[11px] leading-relaxed text-muted-foreground line-clamp-2 min-h-[2rem]">
				{data.objective || 'Sin objetivo definido.'}
			</p>

			<div class="flex flex-wrap gap-1 pt-0.5">
				<span class="rounded border border-border/80 bg-muted/40 px-1 py-0 text-[9px] leading-4 font-medium text-muted-foreground">
					{catalogLabel}
				</span>
				{#each data.allowedTools as toolId (toolId)}
					<span
						class="rounded border border-secondary/30 bg-secondary/10 px-1 py-0 text-[9px] leading-4 font-medium text-secondary"
						title={AGENT_FLOW_TOOL_LABELS[toolId]}
					>
						{SHORT_TOOL_LABELS[toolId] ?? toolId}
					</span>
				{/each}
			</div>
		{/if}
	</div>

	<div class="flex items-center justify-between border-t border-border/60 bg-muted/20 px-3 py-1.5 text-[10px] text-muted-foreground rounded-b-xl">
		<span>
			{data.transitionsCount} {data.transitionsCount === 1 ? 'transición' : 'transiciones'}
		</span>
		<span>Clic para editar</span>
	</div>

	{#if data.outgoingHandleIds && data.outgoingHandleIds.length > 1}
		{@const count = data.outgoingHandleIds.length}
		{#each data.outgoingHandleIds as handleId, idx (handleId)}
			<Handle
				id={handleId}
				type="source"
				position={sourcePos}
				style={isHorizontal
					? `top: ${((idx + 1) / (count + 1)) * 100}%`
					: `left: ${((idx + 1) / (count + 1)) * 100}%`}
				class="!size-3 !border-2 !border-background !bg-primary"
			/>
		{/each}
	{:else}
		<Handle
			id={data.outgoingHandleIds?.[0] ?? 'out-default'}
			type="source"
			position={sourcePos}
			class="!size-3 !border-2 !border-background !bg-primary"
		/>
	{/if}
</div>
