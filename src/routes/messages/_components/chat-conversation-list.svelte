<script lang="ts">
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Clock from '@lucide/svelte/icons/clock';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import Hand from '@lucide/svelte/icons/hand';
	import Plus from '@lucide/svelte/icons/plus';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { formatConversationTime, formatFullDateTime } from '#lib/utils/format-date';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import { NOTIFICATION_TOPIC_COLOR_STYLES } from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		formatPauseUntilLabel,
		formatPhoneNumber,
		type Conversation,
		type ConversationAttention,
		type ConversationFilter,
		type RegisteredCustomerSummary,
		type TopicAlertSummary
	} from './chat-workspace.helpers';

	let {
		mobileView,
		contactSearch = $bindable(''),
		showNewChatInput = $bindable(false),
		newChatPhone = $bindable(''),
		conversationFilter = $bindable<ConversationFilter>('all'),
		ordersAttentionCount,
		alertsCount,
		pausedCount,
		draftsCount,
		filteredConversations,
		matchingRegisteredCustomers,
		newChatMatchingCustomers,
		activeConversationPhone,
		nowMs,
		getAttention,
		getTopicAlert,
		isBotPaused,
		getPausedAt,
		getPausedUntil,
		getDraft,
		onSelectConversation,
		onStartNewChat,
		onOpenCustomerChat
	}: {
		mobileView: 'list' | 'chat';
		contactSearch: string;
		showNewChatInput: boolean;
		newChatPhone: string;
		conversationFilter: ConversationFilter;
		ordersAttentionCount: number;
		alertsCount: number;
		pausedCount: number;
		draftsCount: number;
		filteredConversations: Conversation[];
		matchingRegisteredCustomers: RegisteredCustomerSummary[];
		newChatMatchingCustomers: RegisteredCustomerSummary[];
		activeConversationPhone: string | null;
		nowMs: number;
		getAttention: (conv: Conversation) => ConversationAttention | null;
		getTopicAlert: (phone: string) => TopicAlertSummary | null;
		isBotPaused: (phone: string) => boolean;
		getPausedAt: (phone: string) => string | null;
		getPausedUntil: (phone: string) => string | null;
		getDraft: (phone: string) => ChatOrderDraftSummary | null;
		onSelectConversation: (conv: Conversation) => void;
		onStartNewChat: () => void;
		onOpenCustomerChat: (customer: RegisteredCustomerSummary) => void;
	} = $props();
</script>

<!-- COLUMNA IZQUIERDA: LISTA DE CONVERSACIONES (Full-width en mobile lista, oculta en mobile chat) -->
<div
	class="{mobileView === 'chat'
		? 'hidden md:flex'
		: 'flex'} w-full md:w-80 lg:w-88 shrink-0 md:border-r border-border flex-col bg-muted/10 h-full"
>
	<!-- Barra de búsqueda y Nuevo Chat -->
	<div class="p-3 border-b border-border space-y-2 shrink-0">
		<div class="flex items-center gap-2">
			<div class="relative flex-1">
				<Search class="absolute left-3 top-3 sm:top-2.5 size-4 sm:size-3.5 text-muted-foreground" />
				<Input
					type="search"
					inputmode="search"
					placeholder="Buscar chat o número..."
					bind:value={contactSearch}
					class="pl-9 sm:pl-8 h-10 sm:h-8 text-base sm:text-xs bg-background"
				/>
				{#if contactSearch}
					<button
						type="button"
						onclick={() => (contactSearch = '')}
						aria-label="Limpiar búsqueda"
						class="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
					>
						<X class="size-4 sm:size-3.5" />
					</button>
				{/if}
			</div>
			<Button
				type="button"
				variant="outline"
				size="icon"
				class="size-10 sm:size-8 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={() => (showNewChatInput = !showNewChatInput)}
				title="Iniciar chat con nuevo número"
				aria-label="Iniciar chat con nuevo número"
			>
				<Plus class="size-4" />
			</Button>
		</div>

		{#if showNewChatInput}
			<div
				transition:slide={{ duration: 180, easing: cubicOut }}
				class="p-2.5 rounded-xl border border-border bg-card space-y-2"
			>
				<label for="new-phone-input" class="text-[11px] font-semibold text-muted-foreground">
					Buscar cliente por nombre o ingresar número:
				</label>
				<div class="flex gap-1.5">
					<Input
						id="new-phone-input"
						type="text"
						placeholder="Ej: María o 5491122334455"
						bind:value={newChatPhone}
						class="h-10 sm:h-8 text-base sm:text-xs"
					/>
					<Button
						type="button"
						size="sm"
						class="h-10 sm:h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
						onclick={onStartNewChat}
					>
						Abrir
					</Button>
				</div>
				{#if newChatMatchingCustomers.length > 0}
					<div class="divide-y divide-border/40 rounded-lg border border-border/60 bg-background">
						{#each newChatMatchingCustomers as cust (cust.id)}
							<button
								type="button"
								onclick={() => onOpenCustomerChat(cust)}
								class="w-full px-2.5 py-2 sm:py-1.5 text-left hover:bg-muted/50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
							>
								<span class="text-xs font-semibold text-foreground truncate">{cust.name}</span>
								<span class="text-[10px] font-mono text-muted-foreground shrink-0">
									{formatPhoneNumber(cust.phoneNormalized || cust.phone)}
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
		{#if alertsCount > 0 || ordersAttentionCount > 0 || pausedCount > 0 || draftsCount > 0 || conversationFilter !== 'all'}
			<div class="flex items-center gap-1.5 flex-wrap pt-1">
				<button
					type="button"
					onclick={() => (conversationFilter = 'all')}
					class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer {conversationFilter === 'all'
						? 'bg-foreground text-background'
						: 'bg-muted text-muted-foreground hover:text-foreground'}"
				>
					Todos
				</button>
				{#if ordersAttentionCount > 0 || conversationFilter === 'orders'}
					<button
						type="button"
						onclick={() => (conversationFilter = conversationFilter === 'orders' ? 'all' : 'orders')}
						class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'orders'
							? 'bg-amber-600 text-white'
							: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25'}"
					>
						<ReceiptText class="size-3 sm:size-2.5" />
						<span>Pedidos ({ordersAttentionCount})</span>
					</button>
				{/if}
				{#if alertsCount > 0 || conversationFilter === 'alerts'}
					<button
						type="button"
						onclick={() => (conversationFilter = conversationFilter === 'alerts' ? 'all' : 'alerts')}
						class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'alerts'
							? 'bg-rose-600 text-white'
							: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'}"
					>
						<CircleAlert class="size-3 sm:size-2.5" />
						<span>Alertas ({alertsCount})</span>
					</button>
				{/if}
				{#if pausedCount > 0 || conversationFilter === 'paused'}
					<button
						type="button"
						onclick={() => (conversationFilter = conversationFilter === 'paused' ? 'all' : 'paused')}
						class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'paused'
							? 'bg-indigo-600 text-white'
							: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25'}"
					>
						<Hand class="size-3 sm:size-2.5" />
						<span>Pausados ({pausedCount})</span>
					</button>
				{/if}
				{#if draftsCount > 0 || conversationFilter === 'drafts'}
					<button
						type="button"
						onclick={() => (conversationFilter = conversationFilter === 'drafts' ? 'all' : 'drafts')}
						class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'drafts'
							? 'bg-primary text-primary-foreground'
							: 'bg-primary/15 text-primary hover:bg-primary/25'}"
					>
						<FilePenLine class="size-3 sm:size-2.5" />
						<span>Borradores ({draftsCount})</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>
	<div class="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40">
		{#if filteredConversations.length === 0 && matchingRegisteredCustomers.length === 0}
			<div class="p-8 text-center text-xs text-muted-foreground space-y-1">
				<p class="font-medium text-foreground">No hay conversaciones</p>
				<p class="text-[11px]">Cuando tus clientes escriban por WhatsApp aparecerán aquí.</p>
			</div>
		{:else}
			{#each filteredConversations as conv (conv.phone)}
				{@const isSelected = activeConversationPhone === conv.phone}
				{@const attention = getAttention(conv)}
				{@const convDraft = getDraft(conv.phone)}
				{@const convBotPaused = isBotPaused(conv.phone)}
				{@const convPausedAt = getPausedAt(conv.phone)}
				{@const convPausedUntil = getPausedUntil(conv.phone)}
				{@const convAlert = getTopicAlert(conv.phone)}
				<button
					type="button"
					onclick={() => onSelectConversation(conv)}
					class="w-full text-left p-3.5 sm:p-3 transition-colors flex items-start gap-3 cursor-pointer {isSelected
						? 'bg-muted/80 border-l-3 border-tertiary'
						: 'hover:bg-muted/40'} {attention?.hasProofSubmitted ? 'bg-amber-500/5' : ''}"
				>
					<!-- Avatar con Iniciales y Badge Flotante de Atención -->
					<div class="relative shrink-0">
						<div
							class="flex size-10 sm:size-9 items-center justify-center rounded-full {attention?.hasProofSubmitted ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 font-bold' : 'bg-muted text-foreground font-bold'} text-xs"
						>
							{conv.contactName.charAt(0).toUpperCase()}
						</div>
						{#if attention?.hasProofSubmitted}
							<span
								class="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs animate-bounce"
								title="Comprobante enviado - Requiere atención"
							>
								<ReceiptText class="size-2.5" />
							</span>
						{:else if attention}
							<span
								class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs"
								title="Pedido pendiente de confirmación"
							>
								<Clock class="size-2" />
							</span>
						{:else if convBotPaused}
							<span
								class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-xs"
								title="Bot pausado · {formatPauseUntilLabel(nowMs, convPausedUntil, convPausedAt)}"
							>
								<Hand class="size-2" />
							</span>
						{:else if convDraft}
							<span
								class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
								title="Borrador de pedido en curso"
							>
								<FilePenLine class="size-2" />
							</span>
						{/if}
					</div>

					<div class="flex-1 min-w-0 space-y-1">
						<div class="flex items-center justify-between gap-1">
							<span class="text-xs font-bold text-foreground truncate">
								{conv.contactName === conv.phone
									? formatPhoneNumber(conv.phone)
									: conv.contactName}
							</span>
							<span
								class="text-[10px] text-muted-foreground whitespace-nowrap"
								title={formatFullDateTime(conv.lastMessage.timestamp)}
							>
								{formatConversationTime(conv.lastMessage.timestamp)}
							</span>
						</div>

						{#if convAlert}
							{@const alertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[convAlert.topic.color]}
							<div class="flex items-center gap-1">
								{#if convAlert.acknowledged}
									<span
										class="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-1.5 py-0 text-[9.5px] font-medium text-muted-foreground"
										title="Alerta atendida"
									>
										<Check class="size-2.5" />
										<span>{convAlert.topic.name}</span>
									</span>
								{:else}
									<span
										class="inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[9.5px] font-medium {alertStyle.badge}"
									>
										<span class="size-1.5 rounded-full {alertStyle.dot}"></span>
										<span>{convAlert.topic.name}</span>
									</span>
								{/if}
							</div>
						{/if}

						<div class="flex items-center justify-between gap-2">
							<p class="text-[11px] text-muted-foreground truncate">
								{#if conv.lastMessage.fromMe}
									<span class="text-amber-700 dark:text-tertiary font-semibold">
										{conv.lastMessage.isBot
											? 'Bot IA'
											: conv.lastMessage.senderName &&
												  conv.lastMessage.senderName !== 'Yo (GiveOS)'
												? conv.lastMessage.senderName
												: 'Equipo'}:
									</span>
								{/if}
								{conv.lastMessage.text}
							</p>

							{#if conv.unreadCount > 0}
								<span
									class="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-tertiary text-[10px] font-bold text-tertiary-foreground shadow-xs"
								>
									{conv.unreadCount}
								</span>
							{/if}
						</div>
					</div>
				</button>
			{/each}
			{#if matchingRegisteredCustomers.length > 0}
				<div class="px-3 py-1.5 bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
					Clientes registrados
				</div>
				{#each matchingRegisteredCustomers as cust (cust.id)}
					<button
						type="button"
						onclick={() => onOpenCustomerChat(cust)}
						class="w-full text-left p-3 hover:bg-muted/40 transition-colors flex items-center gap-3 cursor-pointer"
					>
						<div class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-bold text-xs">
							{cust.name.charAt(0).toUpperCase()}
						</div>
						<div class="flex-1 min-w-0">
							<div class="flex items-center justify-between gap-1">
								<span class="text-xs font-bold text-foreground truncate">{cust.name}</span>
								{#if cust.code}
									<span class="text-[10px] font-mono text-muted-foreground shrink-0">{cust.code}</span>
								{/if}
							</div>
							<p class="text-[11px] font-mono text-muted-foreground truncate">
								{formatPhoneNumber(cust.phoneNormalized || cust.phone)}
							</p>
						</div>
					</button>
				{/each}
			{/if}
		{/if}
	</div>
</div>
