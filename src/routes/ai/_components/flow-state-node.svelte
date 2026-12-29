<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import Bot from '@lucide/svelte/icons/bot';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Video from '@lucide/svelte/icons/video';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Plus from '@lucide/svelte/icons/plus';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Zap from '@lucide/svelte/icons/zap';
	import Hand from '@lucide/svelte/icons/hand';
	import type { NotificationTopicColor } from '#lib/features/notifications/domain/notification-topic.entity';
	import type {
		AgentFlowCatalogMode,
		AgentFlowEndResetMode,
		AgentFlowStateMode,
		AgentFlowToolId,
		AgentFlowTransitionMode
	} from '#lib/features/ai/domain/agent-flow.entity';
	import FlowStateNodeBadges from './flow-state-node-badges.svelte';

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
		onCreateTransition?: (mode: AgentFlowTransitionMode) => void;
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
	const lifecycleActions = $derived(data.lifecycleBadges ?? []);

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

	let menuOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (!menuOpen) return;

		function handlePointerDown(event: PointerEvent) {
			if (containerEl && event.target instanceof Node && !containerEl.contains(event.target)) {
				menuOpen = false;
			}
		}

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				menuOpen = false;
			}
		}

		window.addEventListener('pointerdown', handlePointerDown, true);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown, true);
			window.removeEventListener('keydown', handleKeyDown);
		};
	});
</script>

<div
	bind:this={containerEl}
	class="group relative w-[235px] rounded-xl border bg-card text-card-foreground shadow-sm transition-all {isDisabled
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
		{:else}
			<p class="text-[11px] leading-snug text-muted-foreground line-clamp-2">
				{data.objective || 'Sin objetivo definido.'}
			</p>
		{/if}
		<FlowStateNodeBadges
			{isStatic}
			catalogMode={data.catalogMode}
			{productCount}
			{productNames}
			allowedTools={data.allowedTools}
			{lifecycleActions}
		/>
	</div>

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

	{#if data.onCreateTransition}
		{@const menuPosClass =
			data.direction === 'LR'
				? 'top-1/2 -translate-y-1/2 left-full pl-3.5'
				: data.direction === 'RL'
					? 'top-1/2 -translate-y-1/2 right-full pr-3.5'
					: data.direction === 'BT'
						? 'left-1/2 -translate-x-1/2 bottom-full pb-3.5'
						: 'left-1/2 -translate-x-1/2 top-full pt-3.5'}
		{@const popoverPosClass =
			data.direction === 'LR'
				? 'top-1/2 -translate-y-1/2 left-full ml-2'
				: data.direction === 'RL'
					? 'top-1/2 -translate-y-1/2 right-full mr-2'
					: data.direction === 'BT'
						? 'left-1/2 -translate-x-1/2 bottom-full mb-2'
						: 'left-1/2 -translate-x-1/2 top-full mt-2'}
		<div
			class="nodrag nopan absolute z-30 transition-opacity {menuPosClass} {menuOpen || selected
				? 'opacity-100 pointer-events-auto'
				: 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'}"
		>
			<div class="relative">
				<button
					type="button"
					title="Agregar transición"
					aria-label="Agregar transición"
					aria-expanded={menuOpen}
					onclick={(e) => {
						e.stopPropagation();
						menuOpen = !menuOpen;
					}}
					class="inline-flex size-6 items-center justify-center rounded-full border border-primary/40 bg-card text-primary shadow-sm transition-colors hover:bg-primary hover:text-primary-foreground cursor-pointer {menuOpen
						? 'bg-primary text-primary-foreground'
						: ''}"
				>
					<Plus class="size-3.5" />
				</button>

				{#if menuOpen}
					<div
						class="absolute z-40 flex min-w-[165px] flex-col gap-0.5 rounded-xl border border-border bg-card/95 backdrop-blur-md p-1 shadow-lg whitespace-nowrap {popoverPosClass}"
					>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								menuOpen = false;
								data.onCreateTransition?.('ai');
							}}
							class="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer"
						>
							<GitBranch class="size-3.5 shrink-0" />
							<span>Transición IA</span>
						</button>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								menuOpen = false;
								data.onCreateTransition?.('deterministic');
							}}
							class="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
						>
							<Zap class="size-3.5 shrink-0" />
							<span>Regla</span>
						</button>
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								menuOpen = false;
								data.onCreateTransition?.('manual');
							}}
							class="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 transition-colors cursor-pointer"
						>
							<Hand class="size-3.5 shrink-0" />
							<span>Botón manual</span>
						</button>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
