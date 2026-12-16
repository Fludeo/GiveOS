<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import Bot from '@lucide/svelte/icons/bot';
	import ImageIcon from '@lucide/svelte/icons/image';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import {
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowCatalogMode,
		type AgentFlowEndResetMode,
		type AgentFlowStateMode,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';

	export interface FlowStateNodeData extends Record<string, unknown> {
		name: string;
		mode?: AgentFlowStateMode;
		objective: string;
		staticMessage?: string;
		enabled: boolean;
		canToggleEnabled?: boolean;
		toggleDisabledReason?: string;
		isInitial: boolean;
		endResetMode?: AgentFlowEndResetMode;
		endResetMinutes?: number;
		issueSeverity?: 'error' | 'warning' | null;
		issueCount?: number;
		onToggleEnabled?: () => void;
		catalogMode: AgentFlowCatalogMode;
		allowedProductCount: number;
		allowedTools: AgentFlowToolId[];
		allowImages?: boolean;
		allowAudio?: boolean;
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
	const isDisabled = $derived(data.enabled === false);
	const canToggle = $derived(data.canToggleEnabled !== false);

	const resetDurationLabel = $derived.by(() => {
		if (data.endResetMode === 'manual') return 'Manual';
		if (data.endResetMode === 'timeout') {
			const mins = Math.max(1, Number(data.endResetMinutes) || 60);
			if (mins >= 60 && mins % 60 === 0) {
				return `${mins / 60}h`;
			}
			return `${mins}m`;
		}
		return '24h';
	});

	const catalogLabel = $derived(
		data.catalogMode === 'all'
			? 'Catálogo: Todos'
			: data.catalogMode === 'selected'
				? `Catálogo: ${data.allowedProductCount} prod.`
				: 'Sin catálogo'
	);
</script>

<div
	class="w-[265px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {isDisabled
		? selected
			? 'border-dashed border-muted-foreground ring-2 ring-muted-foreground/25 opacity-75'
			: 'border-dashed border-muted-foreground/50 bg-muted/40 opacity-55'
		: selected
			? data.issueSeverity === 'error'
				? 'border-destructive ring-2 ring-destructive/35 shadow-md'
				: isStatic
					? 'border-emerald-500 ring-2 ring-emerald-500/35 shadow-md'
					: 'border-primary ring-2 ring-primary/35 shadow-md'
			: data.issueSeverity === 'error'
				? 'border-destructive/80 ring-1 ring-destructive/25'
				: data.issueSeverity === 'warning'
					? 'border-amber-500/70'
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
		<div class="flex items-start justify-between gap-1.5">
			<div class="flex items-center gap-1.5 min-w-0">
				{#if isStatic}
					<MessageSquareText
						class="size-3.5 shrink-0 {isDisabled ? 'text-muted-foreground' : 'text-emerald-600 dark:text-emerald-400'}"
					/>
				{:else}
					<Bot class="size-3.5 shrink-0 {isDisabled ? 'text-muted-foreground' : 'text-primary'}" />
				{/if}
				<span
					class="text-xs font-bold leading-snug line-clamp-1 {isDisabled
						? 'text-muted-foreground'
						: 'text-foreground'}"
				>
					{data.name || 'Sin nombre'}
				</span>
			</div>
			<div class="flex items-center gap-1 shrink-0">
				{#if !isDisabled && data.issueSeverity === 'error'}
					<span
						class="inline-flex items-center gap-0.5 rounded-md bg-destructive/15 px-1 py-0.5 text-[9px] font-bold text-destructive"
						title="{data.issueCount ?? 1} error(es) de coherencia"
					>
						<AlertCircle class="size-2.5" />
					</span>
				{:else if !isDisabled && data.issueSeverity === 'warning'}
					<span
						class="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-400"
						title="{data.issueCount ?? 1} aviso(s) de coherencia"
					>
						<AlertTriangle class="size-2.5" />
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
					Estático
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
		<div class="flex items-center gap-2">
			<span
				class="inline-flex items-center gap-1 font-medium"
				title={data.endResetMode === 'manual'
					? 'Se reinicia manualmente'
					: `Se reinicia al principio tras ${resetDurationLabel} de inactividad`}
			>
				<RefreshCw class="size-3 shrink-0 opacity-80" />
				<span>{resetDurationLabel}</span>
			</span>
			<span
				title={data.allowImages !== false ? 'Acepta imágenes (solo metadato)' : 'Imágenes bloqueadas'}
				class={data.allowImages !== false ? 'text-foreground/75' : 'opacity-25'}
			>
				<ImageIcon class="size-3" />
			</span>
		</div>

		{#if data.onToggleEnabled && !data.isInitial}
			<button
				type="button"
				disabled={!canToggle}
				onclick={(e) => {
					e.stopPropagation();
					if (canToggle) data.onToggleEnabled?.();
				}}
				title={!canToggle
					? (data.toggleDisabledReason || 'Conecta este estado a un camino activo para activarlo')
					: isDisabled
						? 'Activar estado'
						: 'Desactivar estado y su rama'}
				aria-label={isDisabled ? 'Activar estado' : 'Desactivar estado'}
				aria-pressed={!isDisabled}
				class="nodrag nopan relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors {!canToggle
					? 'border-border bg-muted/60 opacity-45 cursor-not-allowed'
					: !isDisabled
						? 'border-emerald-600/40 bg-emerald-500 cursor-pointer'
						: 'border-muted-foreground/30 bg-muted-foreground/25 hover:bg-muted-foreground/35 cursor-pointer'}"
			>
				<span
					class="pointer-events-none inline-block size-3 rounded-full bg-white shadow-xs transition-transform {!isDisabled
						? 'translate-x-3.5'
						: 'translate-x-0.5'}"
				></span>
			</button>
		{/if}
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
				class="!size-3 !border-2 !border-background {isDisabled ? '!bg-muted-foreground' : '!bg-primary'}"
			/>
		{/each}
	{:else}
		<Handle
			id={data.outgoingHandleIds?.[0] ?? 'out-default'}
			type="source"
			position={sourcePos}
			class="!size-3 !border-2 !border-background {isDisabled ? '!bg-muted-foreground' : '!bg-primary'}"
		/>
	{/if}
</div>
