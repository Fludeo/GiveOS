<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Popover, PopoverTrigger, PopoverContent } from '#lib/components/ui/popover';
	import { Switch } from '#lib/components/ui/switch';
	import Activity from '@lucide/svelte/icons/activity';
	import Bot from '@lucide/svelte/icons/bot';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import Hand from '@lucide/svelte/icons/hand';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import Play from '@lucide/svelte/icons/play';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import type { WhatsAppSessionStatus } from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
	import { formatPauseUntilLabel, type Conversation } from './chat-workspace.helpers';

	let {
		activeConversation,
		mobileView,
		isActiveChatBotPaused,
		activePausedUntil,
		activePausedAt,
		nowMs,
		isTogglingBotControl,
		manualPauseQuickMinutes,
		pauseMenuOpen = $bindable(false),
		showOrderPanel,
		activeUnconfirmedOrder,
		activeDraft,
		activeChatEventsCount,
		isConnected,
		isResolvingStatus,
		status,
		phone,
		canManageIntegrations,
		botEnabled,
		isSavingBotSettings,
		onSetBotPause,
		onToggleOrderPanel,
		onToggleBot
	}: {
		activeConversation: Conversation | null;
		mobileView: 'list' | 'chat';
		isActiveChatBotPaused: boolean;
		activePausedUntil: string | null;
		activePausedAt: string | null;
		nowMs: number;
		isTogglingBotControl: boolean;
		manualPauseQuickMinutes: number;
		pauseMenuOpen: boolean;
		showOrderPanel: boolean;
		activeUnconfirmedOrder: any | null;
		activeDraft: ChatOrderDraftSummary | null;
		activeChatEventsCount: number;
		isConnected: boolean;
		isResolvingStatus: boolean;
		status: WhatsAppSessionStatus;
		phone: string | null;
		canManageIntegrations: boolean;
		botEnabled: boolean;
		isSavingBotSettings: boolean;
		onSetBotPause: (
			paused: boolean,
			options?: { mode?: 'minutes' | 'end_of_day'; durationMinutes?: number }
		) => void;
		onToggleOrderPanel: () => void;
		onToggleBot: (nextVal: boolean) => void;
	} = $props();
</script>

<div class="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
	<!-- Acciones del chat activo afuera arriba a la derecha: Tomar control + Ver pedido/borrador -->
	{#if activeConversation}
		<div class="flex items-center gap-1.5 {mobileView === 'list' ? 'hidden md:flex' : 'flex'}">
			{#if isActiveChatBotPaused}
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={isTogglingBotControl}
					onclick={() => onSetBotPause(false)}
					class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25"
					title="El bot está pausado ({formatPauseUntilLabel(nowMs, activePausedUntil, activePausedAt)}). Haz clic para reanudarlo ahora."
				>
					<Play class="size-3.5 shrink-0" />
					<span class="hidden sm:inline">
						Reanudar ({formatPauseUntilLabel(nowMs, activePausedUntil, activePausedAt)})
					</span>
					<span class="sm:hidden">Reanudar</span>
				</Button>
			{:else}
				<Popover bind:open={pauseMenuOpen}>
					<PopoverTrigger>
						{#snippet child({ props })}
							<Button
								{...props}
								type="button"
								variant="outline"
								size="sm"
								disabled={isTogglingBotControl}
								class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer border-border text-muted-foreground hover:text-foreground"
								title="Pausar el bot en esta conversación"
							>
								<Hand class="size-3.5 shrink-0" />
								<span>Pausar bot</span>
								<ChevronDown class="size-3 opacity-70" />
							</Button>
						{/snippet}
					</PopoverTrigger>
					<PopoverContent class="w-56 p-1.5" align="end">
						<button
							type="button"
							onclick={() =>
								onSetBotPause(true, {
									mode: 'minutes',
									durationMinutes: manualPauseQuickMinutes
								})}
							class="w-full text-left rounded-md px-2.5 py-2 hover:bg-muted transition-colors cursor-pointer"
						>
							<div class="text-xs font-semibold text-foreground">
								Pausar {manualPauseQuickMinutes} min
							</div>
							<div class="text-[11px] text-muted-foreground">
								Se reanuda automáticamente
							</div>
						</button>
						<button
							type="button"
							onclick={() => onSetBotPause(true, { mode: 'end_of_day' })}
							class="w-full text-left rounded-md px-2.5 py-2 hover:bg-muted transition-colors cursor-pointer"
						>
							<div class="text-xs font-semibold text-foreground">
								Pausar hasta fin del día
							</div>
							<div class="text-[11px] text-muted-foreground">
								Se reanuda hoy a las 23:59
							</div>
						</button>
					</PopoverContent>
				</Popover>
			{/if}

			{#if activeUnconfirmedOrder}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
						? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
						: 'border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10'}"
					onclick={onToggleOrderPanel}
					title={showOrderPanel ? 'Ocultar panel de pedido' : 'Ver pedido'}
				>
					<ReceiptText class="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
					<span>Pedido</span>
					{#if showOrderPanel}
						<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
					{:else}
						<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
					{/if}
				</Button>
			{:else if activeDraft}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
						? 'bg-primary/15 border-primary/40 text-primary'
						: 'border-primary/30 text-primary hover:bg-primary/10'}"
					onclick={onToggleOrderPanel}
					title={showOrderPanel ? 'Ocultar borrador' : 'Ver y editar borrador'}
				>
					<FilePenLine class="size-3.5 shrink-0" />
					<span>Borrador ({activeDraft.items.length})</span>
					{#if showOrderPanel}
						<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
					{:else}
						<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
					{/if}
				</Button>
			{:else}
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
						? 'bg-muted border-border text-foreground'
						: 'border-border text-muted-foreground hover:text-foreground'}"
					onclick={onToggleOrderPanel}
					title={showOrderPanel ? 'Ocultar eventos del chat' : 'Ver eventos del chat'}
				>
					<Activity class="size-3.5 shrink-0" />
					<span>
						{activeChatEventsCount > 0 ? `Eventos (${activeChatEventsCount})` : 'Eventos'}
					</span>
					{#if showOrderPanel}
						<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
					{:else}
						<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
					{/if}
				</Button>
			{/if}
		</div>
	{/if}

	<!-- Estado global de WhatsApp (oculto en mobile cuando estás dentro de un chat para no saturar) -->
	{#if isConnected}
		<div class="items-center gap-1.5 sm:gap-2 {mobileView === 'chat' && activeConversation ? 'hidden lg:flex' : 'flex'}">
			{#if activeConversation}
				<div class="hidden h-5 w-px bg-border lg:block"></div>
			{/if}
			<div class="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-xs">
				<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
				<span class="hidden sm:inline font-mono text-[11px] font-bold text-emerald-700 dark:text-success/90">+{phone}</span>
				<span class="sm:hidden text-[11px] font-semibold text-emerald-700 dark:text-success/90">En línea</span>
			</div>

			{#if canManageIntegrations}
				<div class="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-muted/60 border border-border text-xs">
					<Bot class="size-3.5 {botEnabled ? 'text-primary' : 'text-muted-foreground'}" />
					<span class="text-[11px] font-semibold text-foreground">
						Bot {botEnabled ? 'ON' : 'OFF'}
					</span>
					<Switch
						checked={botEnabled}
						disabled={isSavingBotSettings}
						onCheckedChange={onToggleBot}
						aria-label="Activar o pausar bot de WhatsApp"
					/>
				</div>

				<Button
					type="button"
					variant="ghost"
					size="sm"
					href="/settings?tab=integrations"
					class="text-xs h-8 px-2 text-muted-foreground hover:text-foreground gap-1"
					title="Configuración de WhatsApp"
					aria-label="Configuración de WhatsApp"
				>
					<Settings2 class="size-4 sm:size-3.5" />
					<span class="hidden xl:inline">Ajustes</span>
				</Button>
			{/if}
		</div>
	{:else if status === 'connecting' || isResolvingStatus}
		<div class="flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-xs">
			<Loader2 class="size-3 animate-spin text-amber-600 dark:text-amber-400" />
			<span class="text-[11px] font-medium text-amber-700 dark:text-amber-400">
				{phone ? `Conectando (+${phone})...` : 'Conectando WhatsApp...'}
			</span>
		</div>
	{/if}
</div>
