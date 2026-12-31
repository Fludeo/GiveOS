<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Popover, PopoverTrigger, PopoverContent } from '#lib/components/ui/popover';
	import Activity from '@lucide/svelte/icons/activity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import CheckCheck from '@lucide/svelte/icons/check-check';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import Hand from '@lucide/svelte/icons/hand';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Play from '@lucide/svelte/icons/play';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatFullDateTime, formatSmartDateTime } from '#lib/utils/format-date';
	import type {
		ChatFlowStateSummary,
		ChatOrderDraftSummary
	} from '#lib/features/messaging/domain/chat.entity';
	import { NOTIFICATION_TOPIC_COLOR_STYLES } from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		formatPhoneNumber,
		type Conversation,
		type TopicAlertSummary
	} from './chat-workspace.helpers';

	let {
		activeConversation,
		isActiveChatBotPaused,
		isTogglingBotControl,
		manualPauseQuickMinutes,
		activeUnconfirmedOrder,
		activeDraft,
		activeChatEventsCount,
		activeAlert,
		isAcknowledgingAlert,
		displayedFlowState,
		activeFlowState,
		isResettingFlowState,
		onMobileBack,
		onOpenRenameModal,
		onSetBotPause,
		onToggleOrderPanel,
		onAcknowledgeAlert,
		onResetFlowState,
		onMarkAllAsRead,
		onOpenClearChatModal
	}: {
		activeConversation: Conversation;
		isActiveChatBotPaused: boolean;
		isTogglingBotControl: boolean;
		manualPauseQuickMinutes: number;
		activeUnconfirmedOrder: any | null;
		activeDraft: ChatOrderDraftSummary | null;
		activeChatEventsCount: number;
		activeAlert: TopicAlertSummary | null;
		isAcknowledgingAlert: boolean;
		displayedFlowState: ChatFlowStateSummary | null;
		activeFlowState: ChatFlowStateSummary | null;
		isResettingFlowState: boolean;
		onMobileBack: () => void;
		onOpenRenameModal: () => void;
		onSetBotPause: (
			paused: boolean,
			options?: { mode?: 'minutes' | 'end_of_day'; durationMinutes?: number }
		) => void;
		onToggleOrderPanel: () => void;
		onAcknowledgeAlert: (nextAcknowledged: boolean) => void;
		onResetFlowState: () => void;
		onMarkAllAsRead: (conv: Conversation) => void;
		onOpenClearChatModal: () => void;
	} = $props();
</script>

<!-- Header del Chat Activo (shrink-0) -->
<div class="border-b border-border bg-muted/20 shrink-0">
	<div class="p-2.5 sm:px-4 flex items-center justify-between gap-2">
		<div class="flex items-center gap-2 min-w-0">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-9 shrink-0 md:hidden cursor-pointer"
				onclick={onMobileBack}
				aria-label="Volver a conversaciones"
				title="Volver a conversaciones"
			>
				<ArrowLeft class="size-4.5" />
			</Button>
			<div
				class="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-bold text-xs text-emerald-700 dark:text-success/90"
			>
				{activeConversation.contactName.charAt(0).toUpperCase()}
			</div>
			<div class="min-w-0">
				<div class="flex items-center gap-1.5">
					<span class="text-xs font-bold text-foreground truncate">
						{activeConversation.contactName}
					</span>
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground cursor-pointer p-0.5 rounded"
						onclick={onOpenRenameModal}
						title="Editar nombre del contacto"
						aria-label="Editar nombre del contacto"
					>
						<Pencil class="size-3" />
					</button>
				</div>
				<p class="text-[10px] text-muted-foreground font-mono truncate">
					{formatPhoneNumber(activeConversation.phone)}
				</p>
			</div>
		</div>

		<div class="flex items-center gap-1.5 shrink-0">
			<!-- Controles rápidos visibles en mobile/tablet (< lg) cuando AppShell oculta su header -->
			<div class="flex items-center gap-1 lg:hidden">
				{#if isActiveChatBotPaused}
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={isTogglingBotControl}
						onclick={() => onSetBotPause(false)}
						class="h-8 px-2 text-[11px] gap-1 font-semibold bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 cursor-pointer"
						title="Reanudar bot en este chat"
					>
						<Play class="size-3.5 shrink-0" />
						<span>Reanudar</span>
					</Button>
				{:else}
					<Button
						type="button"
						variant="outline"
						size="icon"
						disabled={isTogglingBotControl}
						onclick={() =>
							onSetBotPause(true, {
								mode: 'minutes',
								durationMinutes: manualPauseQuickMinutes
							})}
						class="size-8 border-border text-muted-foreground hover:text-foreground cursor-pointer"
						title="Pausar bot {manualPauseQuickMinutes} min"
						aria-label="Pausar bot {manualPauseQuickMinutes} minutos"
					>
						<Hand class="size-3.5" />
					</Button>
				{/if}

				{#if activeUnconfirmedOrder}
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-8 px-2 text-[11px] gap-1 font-semibold border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 cursor-pointer"
						onclick={onToggleOrderPanel}
					>
						<ReceiptText class="size-3.5 shrink-0" />
						<span>Pedido</span>
					</Button>
				{:else if activeDraft}
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-8 px-2 text-[11px] gap-1 font-semibold border-primary/40 bg-primary/10 text-primary cursor-pointer"
						onclick={onToggleOrderPanel}
					>
						<FilePenLine class="size-3.5 shrink-0" />
						<span>{activeDraft.items.length}</span>
					</Button>
				{:else}
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-8 px-2 text-[11px] gap-1 font-semibold cursor-pointer"
						onclick={onToggleOrderPanel}
						title="Ver eventos del chat"
					>
						<Activity class="size-3.5 shrink-0" />
						<span>{activeChatEventsCount > 0 ? activeChatEventsCount : 'Eventos'}</span>
					</Button>
				{/if}
			</div>

			{#if activeAlert}
				{@const activeAlertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[activeAlert.topic.color]}
				{#if activeAlert.acknowledged}
					<button
						type="button"
						disabled={isAcknowledgingAlert}
						onclick={() => onAcknowledgeAlert(false)}
						class="hidden sm:inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer disabled:opacity-50"
						title="Atendida · Clic para marcar nuevamente como sin atender"
					>
						<Check class="size-2.5" />
						<span class="truncate max-w-[100px]">{activeAlert.topic.name}</span>
					</button>
				{:else}
					<button
						type="button"
						disabled={isAcknowledgingAlert}
						onclick={() => onAcknowledgeAlert(true)}
						class="hidden sm:inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80 cursor-pointer disabled:opacity-50 {activeAlertStyle.badge}"
						title="Clic para marcar como atendida"
					>
						<span class="size-1.5 rounded-full {activeAlertStyle.dot}"></span>
						<span class="truncate max-w-[100px]">{activeAlert.topic.name}</span>
						<Check class="size-3 ml-0.5 opacity-75" />
					</button>
				{/if}
			{/if}

			{#if displayedFlowState}
				<div class="hidden sm:flex items-center gap-1 pl-1 pr-1 py-0.5 rounded-md border border-border/70 bg-background/70 max-w-[220px]">
					<Popover>
						<PopoverTrigger>
							{#snippet child({ props })}
								<button
									{...props}
									type="button"
									class="flex flex-col items-end justify-center min-w-0 px-1.5 py-0.5 rounded hover:bg-muted/70 transition-colors cursor-pointer text-right"
									title="Ver historial del flujo en este chat"
								>
									<span class="text-[11px] font-semibold text-foreground leading-tight truncate max-w-full">
										{displayedFlowState.stateName}
									</span>
									<span class="text-[9px] text-muted-foreground/60 leading-none truncate max-w-full">
										{displayedFlowState.flowName}
									</span>
								</button>
							{/snippet}
						</PopoverTrigger>
						<PopoverContent align="end" class="w-80 max-w-[calc(100vw-2rem)] p-3">
							{@render flowTracePopoverBody(displayedFlowState)}
						</PopoverContent>
					</Popover>
					<button
						type="button"
						disabled={isResettingFlowState || !activeFlowState}
						onclick={onResetFlowState}
						class="p-1 rounded text-muted-foreground/70 hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-default"
						title={activeFlowState
							? 'Reiniciar estado del flujo al inicio'
							: 'Ya está en el estado inicial del flujo principal'}
						aria-label="Reiniciar estado del flujo al inicio"
					>
						<RefreshCw class="size-3 {isResettingFlowState ? 'animate-spin' : ''}" />
					</button>
				</div>
			{/if}

			{#if activeConversation.unreadCount > 0}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 text-xs gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
					onclick={() => onMarkAllAsRead(activeConversation)}
				>
					<CheckCheck class="size-3.5" />
					<span class="hidden sm:inline">Marcar leído</span>
				</Button>
			{/if}

			{#if activeConversation.messages.length > 0}
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-8 px-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1 cursor-pointer"
					onclick={onOpenClearChatModal}
					title="Vaciar mensajes de este chat"
				>
					<Trash2 class="size-3.5" />
					<span class="hidden sm:inline">Vaciar</span>
				</Button>
			{/if}
		</div>
	</div>

	<!-- Barra compacta de estado de flujo y alerta visible en mobile (< sm) -->
	{#if displayedFlowState || activeAlert}
		<div class="flex sm:hidden items-center justify-between gap-2 border-t border-border/50 bg-background/60 px-3 py-1.5 text-[11px]">
			{#if displayedFlowState}
				<div class="flex items-center gap-1 min-w-0">
					<Popover>
						<PopoverTrigger>
							{#snippet child({ props })}
								<button
									{...props}
									type="button"
									class="flex items-center gap-1.5 min-w-0 rounded px-1 py-0.5 hover:bg-muted/70 transition-colors cursor-pointer"
									title="Ver historial del flujo"
								>
									<span class="text-muted-foreground shrink-0">Flujo:</span>
									<span class="font-semibold text-foreground truncate">
										{displayedFlowState.stateName}
									</span>
								</button>
							{/snippet}
						</PopoverTrigger>
						<PopoverContent align="start" class="w-80 max-w-[calc(100vw-2rem)] p-3">
							{@render flowTracePopoverBody(displayedFlowState)}
						</PopoverContent>
					</Popover>
					<button
						type="button"
						disabled={isResettingFlowState || !activeFlowState}
						onclick={onResetFlowState}
						class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer shrink-0"
						title="Reiniciar flujo al inicio"
						aria-label="Reiniciar flujo al inicio"
					>
						<RefreshCw class="size-3 {isResettingFlowState ? 'animate-spin' : ''}" />
					</button>
				</div>
			{:else}
				<div></div>
			{/if}

			{#if activeAlert}
				{@const mobileAlertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[activeAlert.topic.color]}
				<button
					type="button"
					disabled={isAcknowledgingAlert}
					onclick={() => onAcknowledgeAlert(!activeAlert.acknowledged)}
					class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium shrink-0 cursor-pointer {activeAlert.acknowledged
						? 'border-border bg-muted/60 text-muted-foreground'
						: mobileAlertStyle.badge}"
				>
					{#if activeAlert.acknowledged}
						<Check class="size-2.5" />
					{:else}
						<span class="size-1.5 rounded-full {mobileAlertStyle.dot}"></span>
					{/if}
					<span class="truncate max-w-[110px]">{activeAlert.topic.name}</span>
				</button>
			{/if}
		</div>
	{/if}
</div>

{#snippet flowTracePopoverBody(flowState: ChatFlowStateSummary)}
	{@const events = [...(flowState.trace ?? [])].reverse()}
	<div class="space-y-2.5 text-xs">
		<div class="flex items-start justify-between gap-2 border-b border-border/70 pb-2">
			<div class="min-w-0">
				<p class="font-semibold text-foreground truncate">{flowState.stateName}</p>
				<p class="text-[11px] text-muted-foreground truncate">{flowState.flowName}</p>
			</div>
			<span class="shrink-0 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
				{events.length} {events.length === 1 ? 'evento' : 'eventos'}
			</span>
		</div>

		{#if events.length === 0}
			<p class="rounded-lg border border-dashed border-border bg-muted/20 p-2.5 text-[11px] text-muted-foreground leading-relaxed">
				Todavía no hay transiciones registradas en esta conversación.
			</p>
		{:else}
			<div class="max-h-72 overflow-y-auto space-y-2 pr-0.5">
				{#each events as ev, idx (`${ev.at}-${ev.toStateId}-${idx}`)}
					{@const modeMeta =
						ev.mode === 'ai'
							? { label: 'IA', cls: 'border-primary/30 bg-primary/10 text-primary' }
							: ev.mode === 'deterministic'
								? { label: 'Regla', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
								: ev.mode === 'manual'
									? { label: 'Manual', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' }
									: { label: 'Sistema', cls: 'border-border bg-muted/60 text-muted-foreground' }}
					<div class="rounded-lg border border-border/70 bg-muted/20 p-2 space-y-1">
						<div class="flex items-center justify-between gap-2">
							<span class="inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide {modeMeta.cls}">
								{modeMeta.label}
							</span>
							<span class="text-[10px] text-muted-foreground font-mono" title={formatFullDateTime(ev.at)}>
								{formatSmartDateTime(ev.at)}
							</span>
						</div>
						<div class="flex flex-wrap items-center gap-1 text-[11px] font-medium text-foreground leading-snug">
							{#if ev.fromStateName}
								<span class="text-muted-foreground">{ev.fromStateName}</span>
								<ArrowRight class="size-3 text-muted-foreground shrink-0" />
							{/if}
							<span>{ev.toStateName}</span>
						</div>
						{#if ev.trigger}
							<p class="text-[10px] text-muted-foreground leading-snug break-words">
								{ev.trigger}
							</p>
						{/if}
						{#if ev.actions && ev.actions.length > 0}
							<div class="flex flex-wrap gap-1 pt-0.5">
								{#each ev.actions as actLabel, ai (`${idx}-act-${ai}`)}
									<span class="rounded border border-border/80 bg-background px-1.5 py-0.5 text-[10px] text-foreground/85">
										{actLabel}
									</span>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}
