<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import Bot from '@lucide/svelte/icons/bot';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Video from '@lucide/svelte/icons/video';
	import Package from '@lucide/svelte/icons/package';
	import Wrench from '@lucide/svelte/icons/wrench';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Bell from '@lucide/svelte/icons/bell';
	import Check from '@lucide/svelte/icons/check';
	import Hand from '@lucide/svelte/icons/hand';
	import Play from '@lucide/svelte/icons/play';
	import Variable from '@lucide/svelte/icons/variable';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Zap from '@lucide/svelte/icons/zap';
	import Activity from '@lucide/svelte/icons/activity';
	import Plus from '@lucide/svelte/icons/plus';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopicColor
	} from '#lib/features/notifications/domain/notification-topic.entity';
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
		onToggleAllowImages?: () => void;
		onToggleAllowAudio?: () => void;
		onToggleAllowVideo?: () => void;
		onQuickAdd?: () => void;
		catalogMode: AgentFlowCatalogMode;
		allowedProductCount: number;
		availableProductNames?: string[];
		allowedTools: AgentFlowToolId[];
		allowImages?: boolean;
		allowAudio?: boolean;
		allowVideo?: boolean;
		lifecycleBadges?: Array<{
			label: string;
			color: NotificationTopicColor;
			icon: 'bell' | 'pause' | 'play' | 'var' | 'trash' | 'check' | 'reset' | 'activity';
			phase?: 'Al entrar' | 'Al salir' | 'Al recibir mensaje';
		}>;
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


	const isStatic = $derived(data.mode === 'static');
	const isDisabled = $derived(data.enabled === false);
	const canToggle = $derived(data.canToggleEnabled !== false);

	const productNames = $derived(data.availableProductNames ?? []);
	const productCount = $derived(
		data.catalogMode === 'none' ? 0 : (data.availableProductNames?.length ?? data.allowedProductCount)
	);
	const toolCount = $derived(data.allowedTools.length);
	const lifecycleActions = $derived(data.lifecycleBadges ?? []);
	const actionCount = $derived(lifecycleActions.length);

	const resetDurationLabel = $derived.by(() => {
		if (data.endResetMode === 'manual') return 'Manual';
		if (data.endResetMode === 'next_day') return '00:00';
		if (data.endResetMode === 'timeout') {
			const mins = Math.max(1, Number(data.endResetMinutes) || 60);
			if (mins >= 60 && mins % 60 === 0) {
				return `${mins / 60}h`;
			}
			return `${mins}m`;
		}
		return '24h';
	});

	const resetTitle = $derived.by(() => {
		if (data.endResetMode === 'manual') return 'Se reinicia manualmente';
		if (data.endResetMode === 'next_day')
			return 'Se reinicia automáticamente al cambiar de día (después de las 00:00)';
		return `Se reinicia al principio tras ${resetDurationLabel} de inactividad`;
	});

	const imagesAllowed = $derived(data.allowImages !== false);
	const audioAllowed = $derived(data.allowAudio !== false);
	const videoAllowed = $derived(data.allowVideo !== false);
</script>

<div
	class="w-[235px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {isDisabled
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

	<div class="space-y-1.5 p-2.5">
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
					<span class="rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
						Inicio
					</span>
				{/if}
			</div>
		</div>

		{#if isStatic}
			<p class="text-[11px] leading-snug text-muted-foreground italic line-clamp-2">
				{data.staticMessage || 'Sin mensaje fijo definido.'}
			</p>
			<div class="flex items-center gap-1.5 pt-0.5">
				<span class="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0 text-[9px] leading-4 font-medium text-emerald-700 dark:text-emerald-300">
					Estático
				</span>
				{@render lifecycleActionsPill()}
			</div>
		{:else}
			<p class="text-[11px] leading-snug text-muted-foreground line-clamp-2">
				{data.objective || 'Sin objetivo definido.'}
			</p>

			<div class="flex items-center gap-1.5 pt-0.5">
				<!-- Productos disponibles con listado al hacer hover -->
				<div class="relative group/products">
					<span
						class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {productCount > 0
							? 'border-border/80 bg-muted/50 text-foreground/85'
							: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
					>
						<Package class="size-3 shrink-0" />
						<span>{productCount}</span>
					</span>
					<div
						class="pointer-events-none invisible opacity-0 group-hover/products:visible group-hover/products:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-48 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
					>
						<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
							<span>
								{data.catalogMode === 'all'
									? 'Todos los productos'
									: data.catalogMode === 'selected'
										? 'Productos seleccionados'
										: 'Sin catálogo'}
							</span>
							<span class="text-muted-foreground font-mono">({productCount})</span>
						</div>
						{#if productNames.length === 0}
							<p class="text-muted-foreground italic">Sin productos disponibles</p>
						{:else}
							<ul class="space-y-0.5 max-h-36 overflow-hidden">
								{#each productNames.slice(0, 10) as name (name)}
									<li class="truncate text-muted-foreground">• {name}</li>
								{/each}
								{#if productNames.length > 10}
									<li class="text-muted-foreground/80 font-medium pt-0.5">
										+{productNames.length - 10} más...
									</li>
								{/if}
							</ul>
						{/if}
					</div>
				</div>

				<!-- Herramientas (Tools) con listado al hacer hover -->
				<div class="relative group/tools">
					<span
						class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {toolCount > 0
							? 'border-secondary/35 bg-secondary/10 text-secondary'
							: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
					>
						<Wrench class="size-3 shrink-0" />
						<span>{toolCount}</span>
					</span>
					<div
						class="pointer-events-none invisible opacity-0 group-hover/tools:visible group-hover/tools:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-48 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
					>
						<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
							<span>Herramientas</span>
							<span class="text-muted-foreground font-mono">({toolCount})</span>
						</div>
						{#if data.allowedTools.length === 0}
							<p class="text-muted-foreground italic">Sin herramientas habilitadas</p>
						{:else}
							<ul class="space-y-0.5">
								{#each data.allowedTools as toolId (toolId)}
									<li class="truncate text-muted-foreground">
										• {AGENT_FLOW_TOOL_LABELS[toolId] ?? toolId}
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</div>

				{@render lifecycleActionsPill()}
			</div>
		{/if}
	</div>

{#snippet lifecycleActionsPill()}
	<div class="relative group/actions">
		<span
			class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {actionCount > 0
				? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
				: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
		>
			<Zap class="size-3 shrink-0" />
			<span>{actionCount}</span>
		</span>
		<div
			class="pointer-events-none invisible opacity-0 group-hover/actions:visible group-hover/actions:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-56 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
		>
			<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
				<span>Acciones automáticas</span>
				<span class="text-muted-foreground font-mono">({actionCount})</span>
			</div>
			{#if lifecycleActions.length === 0}
				<p class="text-muted-foreground italic">Sin acciones automáticas</p>
			{:else}
				<ul class="space-y-1 max-h-40 overflow-hidden">
					{#each lifecycleActions as lb, i (`act-${i}`)}
						<li class="flex items-center justify-between gap-1.5 text-muted-foreground">
							<span class="inline-flex items-center gap-1 min-w-0">
								<span
									class="inline-flex size-4 shrink-0 items-center justify-center rounded border {NOTIFICATION_TOPIC_COLOR_STYLES[lb.color].badge}"
								>
									{#if lb.icon === 'bell'}
										<Bell class="size-2.5" />
									{:else if lb.icon === 'pause'}
										<Hand class="size-2.5" />
									{:else if lb.icon === 'play'}
										<Play class="size-2.5" />
									{:else if lb.icon === 'var'}
										<Variable class="size-2.5" />
									{:else if lb.icon === 'check'}
										<Check class="size-2.5" />
									{:else if lb.icon === 'reset'}
										<RefreshCw class="size-2.5" />
									{:else if lb.icon === 'activity'}
										<Activity class="size-2.5" />
									{:else}
										<Trash2 class="size-2.5" />
									{/if}
								</span>
								<span class="truncate text-foreground/90">{lb.label}</span>
							</span>
							{#if lb.phase}
								<span class="shrink-0 text-[9px] text-muted-foreground/80">
									{lb.phase}
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
{/snippet}

	<div class="flex items-center justify-between border-t border-border/60 bg-muted/20 px-2.5 py-1 text-[10px] text-muted-foreground rounded-b-xl">
		<div class="flex items-center gap-1.5">
			<span
				class="inline-flex items-center gap-1 font-medium pr-1 border-r border-border/60"
				title={resetTitle}
			>
				<RefreshCw class="size-2.5 shrink-0 opacity-80" />
				<span>{resetDurationLabel}</span>
			</span>

			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					data.onToggleAllowImages?.();
				}}
				title={imagesAllowed ? 'Imágenes permitidas (clic para desactivar)' : 'Imágenes bloqueadas (clic para activar)'}
				aria-label={imagesAllowed ? 'Desactivar imágenes' : 'Activar imágenes'}
				aria-pressed={imagesAllowed}
				class="nodrag nopan rounded p-0.5 transition-colors cursor-pointer {imagesAllowed
					? 'text-foreground/85 hover:bg-muted hover:text-primary'
					: 'text-muted-foreground/35 hover:text-muted-foreground/70 hover:bg-muted/60'}"
			>
				<ImageIcon class="size-3" />
			</button>

			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					data.onToggleAllowAudio?.();
				}}
				title={audioAllowed ? 'Audios permitidos (clic para desactivar)' : 'Audios bloqueados (clic para activar)'}
				aria-label={audioAllowed ? 'Desactivar audios' : 'Activar audios'}
				aria-pressed={audioAllowed}
				class="nodrag nopan rounded p-0.5 transition-colors cursor-pointer {audioAllowed
					? 'text-foreground/85 hover:bg-muted hover:text-primary'
					: 'text-muted-foreground/35 hover:text-muted-foreground/70 hover:bg-muted/60'}"
			>
				<Mic class="size-3" />
			</button>

			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					data.onToggleAllowVideo?.();
				}}
				title={videoAllowed ? 'Videos permitidos (clic para desactivar)' : 'Videos bloqueados (clic para activar)'}
				aria-label={videoAllowed ? 'Desactivar videos' : 'Activar videos'}
				aria-pressed={videoAllowed}
				class="nodrag nopan rounded p-0.5 transition-colors cursor-pointer {videoAllowed
					? 'text-foreground/85 hover:bg-muted hover:text-primary'
					: 'text-muted-foreground/35 hover:text-muted-foreground/70 hover:bg-muted/60'}"
			>
				<Video class="size-3" />
			</button>
		</div>

		<div class="flex items-center gap-1.5">
			{#if data.onQuickAdd}
				<button
					type="button"
					onclick={(e) => {
						e.stopPropagation();
						data.onQuickAdd?.();
					}}
					title="Agregar siguiente paso conectado"
					aria-label="Agregar siguiente paso conectado"
					class="nodrag nopan inline-flex size-5 items-center justify-center rounded-md border border-primary/35 bg-primary/10 text-primary hover:bg-primary/20 transition-colors cursor-pointer"
				>
					<Plus class="size-3" />
				</button>
			{/if}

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
