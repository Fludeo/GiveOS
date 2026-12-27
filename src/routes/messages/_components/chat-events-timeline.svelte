<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import type { ChatMessage } from '#lib/features/messaging/domain/chat.entity';
	import {
		CHAT_EVENT_COLOR_STYLES,
		getChatEventCategory,
		isValidChatEventColor,
		type ChatEvent,
		type ChatEventCategory
	} from '#lib/features/messaging/domain/chat-event.entity';
	import { formatFullDateTime, formatSmartDateTime } from '#lib/utils/format-date';
	import Activity from '@lucide/svelte/icons/activity';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bell from '@lucide/svelte/icons/bell';
	import Bot from '@lucide/svelte/icons/bot';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CornerUpLeft from '@lucide/svelte/icons/corner-up-left';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Hand from '@lucide/svelte/icons/hand';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Play from '@lucide/svelte/icons/play';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import User from '@lucide/svelte/icons/user';
	import Wrench from '@lucide/svelte/icons/wrench';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		events: ChatEvent[];
		messages: ChatMessage[];
		orders: any[];
		currencySymbol: string;
		onJumpToMessage: (messageId: string) => void;
		onOpenConfirmOrderModal: (order: any) => void;
		onClose?: () => void;
		showCloseButton?: boolean;
	}

	let {
		events,
		messages,
		orders,
		currencySymbol,
		onJumpToMessage,
		onOpenConfirmOrderModal,
		onClose,
		showCloseButton = false
	}: Props = $props();

	type FilterId = 'all' | ChatEventCategory;
	let activeFilter = $state<FilterId>('all');

	const counts = $derived.by(() => {
		let flow = 0;
		let team = 0;
		let business = 0;
		for (const ev of events) {
			const cat = getChatEventCategory(ev.type);
			if (cat === 'flow') flow++;
			else if (cat === 'team') team++;
			else business++;
		}
		return { all: events.length, flow, team, business };
	});

	const filteredEvents = $derived(
		activeFilter === 'all'
			? events
			: events.filter((ev) => getChatEventCategory(ev.type) === activeFilter)
	);

	const messagesById = $derived.by(() => {
		const map = new Map<string, ChatMessage>();
		for (const m of messages) {
			if (m.id) map.set(m.id, m);
		}
		return map;
	});

	const ordersById = $derived.by(() => {
		const map = new Map<string, any>();
		for (const o of orders) {
			if (o?.id) map.set(o.id, o);
		}
		return map;
	});

	function getModeMeta(mode?: ChatEvent['mode']): { label: string; className: string } | null {
		if (!mode) return null;
		switch (mode) {
			case 'ai':
				return {
					label: 'IA',
					className: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
				};
			case 'deterministic':
				return {
					label: 'Regla',
					className:
						'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
				};
			case 'manual':
				return {
					label: 'Manual',
					className: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300'
				};
			case 'system':
				return {
					label: 'Sistema',
					className: 'border-border bg-muted/60 text-muted-foreground'
				};
		}
	}

	function getActorLabel(ev: ChatEvent): string {
		if (ev.actorName?.trim()) return ev.actorName.trim();
		switch (ev.actorType) {
			case 'bot':
				return 'Bot IA';
			case 'customer':
				return 'Cliente';
			case 'user':
				return 'Equipo';
			default:
				return 'Sistema';
		}
	}

	function getEventVisual(ev: ChatEvent): { iconBg: string; borderClass: string } {
		if (ev.type === 'custom_event') {
			const color = isValidChatEventColor(ev.payload?.color) ? ev.payload.color : 'indigo';
			const style = CHAT_EVENT_COLOR_STYLES[color];
			return { iconBg: style.badge, borderClass: style.border };
		}
		switch (ev.type) {
			case 'flow_transition':
				return {
					iconBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
					borderClass: 'border-indigo-500/25'
				};
			case 'flow_reset':
				return {
					iconBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
					borderClass: 'border-amber-500/25'
				};
			case 'flow_on_message':
			case 'bot_action':
				return {
					iconBg: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
					borderClass: 'border-sky-500/25'
				};
			case 'bot_paused':
				return {
					iconBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
					borderClass: 'border-amber-500/25'
				};
			case 'bot_resumed':
				return {
					iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
					borderClass: 'border-emerald-500/25'
				};
			case 'human_message':
				return {
					iconBg: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
					borderClass: 'border-violet-500/25'
				};
			case 'alert_triggered':
				return {
					iconBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
					borderClass: 'border-rose-500/25'
				};
			case 'alert_acknowledged':
				return {
					iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
					borderClass: 'border-emerald-500/25'
				};
			case 'draft_discarded':
				return {
					iconBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
					borderClass: 'border-rose-500/25'
				};
			case 'order_created':
			case 'order_confirmed':
				return {
					iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
					borderClass: 'border-emerald-500/25'
				};
			case 'order_cancelled':
				return {
					iconBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
					borderClass: 'border-rose-500/25'
				};
		}
	}

	function getTriggerQuote(ev: ChatEvent): string {
		if (ev.messageId) {
			const msg = messagesById.get(ev.messageId);
			if (msg?.text?.trim()) return msg.text.trim();
		}
		if (typeof ev.payload?.triggerMessageText === 'string' && ev.payload.triggerMessageText.trim()) {
			return ev.payload.triggerMessageText.trim();
		}
		return '';
	}

	function getVariableEntries(ev: ChatEvent): Array<[string, string]> {
		const vars = ev.payload?.variables;
		if (!vars || typeof vars !== 'object') return [];
		return Object.entries(vars)
			.filter(([k, v]) => k.trim() && v !== undefined && v !== null)
			.map(([k, v]) => [k, String(v)]);
	}
</script>

<div class="w-full flex flex-col flex-1 min-h-0 overflow-hidden">
	<div class="p-3 sm:px-4 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
		<div class="flex items-center gap-2 min-w-0">
			<div class="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary shrink-0">
				<Activity class="size-4" />
			</div>
			<div class="min-w-0">
				<h3 class="text-xs font-bold text-foreground truncate">Eventos del chat</h3>
				<span class="text-[10px] text-muted-foreground font-medium">
					{events.length} {events.length === 1 ? 'evento registrado' : 'eventos registrados'}
				</span>
			</div>
		</div>
		{#if showCloseButton && onClose}
			<button
				type="button"
				class="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted cursor-pointer"
				onclick={onClose}
				title="Ocultar panel lateral"
				aria-label="Ocultar panel lateral"
			>
				<X class="size-4" />
			</button>
		{/if}
	</div>

	<div class="px-3 py-2 border-b border-border bg-background/60 flex items-center gap-1 overflow-x-auto shrink-0">
		{#each [
			{ id: 'all', label: 'Todos', count: counts.all },
			{ id: 'flow', label: 'Flujo', count: counts.flow },
			{ id: 'team', label: 'Equipo', count: counts.team },
			{ id: 'business', label: 'Negocio', count: counts.business }
		] as pill (pill.id)}
			<button
				type="button"
				onclick={() => (activeFilter = pill.id as FilterId)}
				class="shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer {activeFilter === pill.id
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			>
				{pill.label} ({pill.count})
			</button>
		{/each}
	</div>

	<div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 text-xs">
		{#if filteredEvents.length === 0}
			<div class="py-10 px-4 text-center space-y-1.5 text-muted-foreground">
				<Activity class="size-6 mx-auto opacity-40" />
				<p class="text-xs font-semibold text-foreground/80">Sin eventos para mostrar</p>
				<p class="text-[11px] leading-snug">
					Aquí vas a ver cada transición del flujo, reglas disparadas, pausas, mensajes manuales, pedidos y eventos personalizados.
				</p>
			</div>
		{:else}
			{#each filteredEvents as ev (ev.id)}
				{@const visual = getEventVisual(ev)}
				{@const modeMeta = getModeMeta(ev.mode)}
				{@const triggerQuote = getTriggerQuote(ev)}
				{@const varEntries = getVariableEntries(ev)}
				{@const linkedOrder =
					ev.payload?.orderId && typeof ev.payload.orderId === 'string'
						? ordersById.get(ev.payload.orderId)
						: null}
				<div class="rounded-xl border bg-background p-2.5 space-y-2 shadow-2xs {visual.borderClass}">
					<div class="flex items-start gap-2">
						<div class="flex size-6 items-center justify-center rounded-md shrink-0 mt-0.5 {visual.iconBg}">
							{#if ev.type === 'flow_transition'}
								<GitBranch class="size-3.5" />
							{:else if ev.type === 'flow_reset'}
								<RefreshCw class="size-3.5" />
							{:else if ev.type === 'flow_on_message'}
								<MessageSquare class="size-3.5" />
							{:else if ev.type === 'bot_action'}
								<Wrench class="size-3.5" />
							{:else if ev.type === 'bot_paused'}
								<Hand class="size-3.5" />
							{:else if ev.type === 'bot_resumed'}
								<Play class="size-3.5" />
							{:else if ev.type === 'human_message'}
								<User class="size-3.5" />
							{:else if ev.type === 'alert_triggered'}
								<Bell class="size-3.5" />
							{:else if ev.type === 'alert_acknowledged'}
								<Check class="size-3.5" />
							{:else if ev.type === 'draft_discarded'}
								<Trash2 class="size-3.5" />
							{:else if ev.type === 'order_created' || ev.type === 'order_confirmed' || ev.type === 'order_cancelled'}
								<ShoppingBag class="size-3.5" />
							{:else}
								<Activity class="size-3.5" />
							{/if}
						</div>

						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex items-start justify-between gap-2">
								<p class="text-[11px] font-bold text-foreground leading-snug break-words">
									{ev.title}
								</p>
								<span
									class="text-[10px] text-muted-foreground whitespace-nowrap shrink-0"
									title={formatFullDateTime(ev.createdAt)}
								>
									{formatSmartDateTime(ev.createdAt)}
								</span>
							</div>

							<div class="flex flex-wrap items-center gap-1">
								{#if modeMeta}
									<Badge variant="outline" class="text-[9.5px] px-1.5 py-0 h-4 font-semibold {modeMeta.className}">
										{modeMeta.label}
									</Badge>
								{/if}
								<span class="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-1.5 py-0 text-[9.5px] font-medium text-muted-foreground h-4">
									{#if ev.actorType === 'bot'}
										<Bot class="size-2.5" />
									{:else if ev.actorType === 'user'}
										<User class="size-2.5" />
									{/if}
									<span>{getActorLabel(ev)}</span>
								</span>
								{#if ev.payload?.eventKey}
									<span class="rounded border border-border/70 bg-muted/30 px-1.5 py-0 text-[9.5px] font-mono text-muted-foreground h-4 inline-flex items-center">
										{ev.payload.eventKey}
									</span>
								{/if}
							</div>
						</div>
					</div>

					{#if ev.type === 'flow_transition' || ev.type === 'flow_reset'}
						<div class="rounded-lg border border-border/60 bg-muted/20 px-2 py-1.5 space-y-1">
							{#if ev.fromStateName || ev.toStateName}
								<div class="flex flex-wrap items-center gap-1 text-[10.5px] font-semibold text-foreground">
									{#if ev.fromStateName}
										<span class="text-muted-foreground">{ev.fromStateName}</span>
										<ArrowRight class="size-3 text-muted-foreground shrink-0" />
									{/if}
									<span>{ev.toStateName || 'Inicio del flujo'}</span>
								</div>
							{/if}
							<div class="flex items-center justify-between gap-2 text-[10px]">
								<span class="text-muted-foreground truncate">
									{ev.flowName ? `Flujo: ${ev.flowName}` : ''}
								</span>
								{#if ev.flowId && ev.toStateId}
									<a
										href="/ai/flows/{encodeURIComponent(ev.flowId)}?state={encodeURIComponent(ev.toStateId)}"
										class="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
									>
										<span>Editar estado</span>
										<ExternalLink class="size-2.5" />
									</a>
								{/if}
							</div>
						</div>
					{/if}

					{#if ev.summary && ev.summary !== ev.payload?.trigger}
						<p class="text-[11px] text-foreground/85 leading-snug break-words">
							{ev.summary}
						</p>
					{/if}

					{#if ev.payload?.trigger}
						<p class="text-[10.5px] text-muted-foreground leading-snug">
							<span class="font-semibold text-foreground/80">Disparador:</span>
							{ev.payload.trigger}
						</p>
					{/if}

					{#if Array.isArray(ev.payload?.actions) && ev.payload.actions.length > 0}
						<div class="flex flex-wrap gap-1">
							{#each ev.payload.actions as actLabel}
								<span class="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-sky-800 dark:text-sky-300">
									{actLabel}
								</span>
							{/each}
						</div>
					{/if}

					{#if Array.isArray(ev.payload?.toolsUsed) && ev.payload.toolsUsed.length > 0}
						<div class="flex flex-wrap gap-1">
							{#each ev.payload.toolsUsed as toolName}
								<span class="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[9.5px] font-mono text-muted-foreground">
									{toolName}
								</span>
							{/each}
						</div>
					{/if}

					{#if triggerQuote || ev.messageId}
						<div class="rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5 flex items-start justify-between gap-2">
							<p class="text-[10.5px] text-muted-foreground italic line-clamp-2 min-w-0 flex-1">
								{triggerQuote ? `"${triggerQuote}"` : 'Mensaje disparador vinculado'}
							</p>
							{#if ev.messageId}
								<button
									type="button"
									onclick={() => onJumpToMessage(ev.messageId!)}
									class="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer shrink-0"
									title="Saltar y resaltar este mensaje en el chat"
								>
									<CornerUpLeft class="size-2.5" />
									<span>Ir al mensaje</span>
								</button>
							{/if}
						</div>
					{/if}

					{#if ev.type === 'order_created' || ev.type === 'order_confirmed' || ev.type === 'order_cancelled'}
						<div class="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
							<div class="text-[10.5px] min-w-0">
								{#if ev.payload?.orderNumber}
									<span class="font-mono font-bold text-foreground">#{ev.payload.orderNumber}</span>
								{/if}
								{#if typeof ev.payload?.totalAmount === 'number'}
									<span class="ml-1.5 font-mono text-muted-foreground">
										{currencySymbol}{ev.payload.totalAmount.toLocaleString('es-AR')}
									</span>
								{/if}
								{#if typeof ev.payload?.paidAmount === 'number' && ev.payload.paidAmount > 0}
									<span class="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
										(Pagado {currencySymbol}{ev.payload.paidAmount.toLocaleString('es-AR')})
									</span>
								{/if}
							</div>
							<div class="flex items-center gap-1.5 shrink-0">
								{#if linkedOrder && linkedOrder.status === 'unconfirmed'}
									<Button
										type="button"
										size="sm"
										class="h-6 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
										onclick={() => onOpenConfirmOrderModal(linkedOrder)}
									>
										Confirmar
									</Button>
								{/if}
								<a
									href="/orders"
									class="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"
								>
									<span>Pedidos</span>
									<ExternalLink class="size-2.5" />
								</a>
							</div>
						</div>
					{/if}

					{#if varEntries.length > 0}
						<details class="group pt-1 border-t border-border/40">
							<summary class="flex items-center justify-between gap-1 cursor-pointer list-none select-none text-[10px] font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
								<span>Variables ({varEntries.length})</span>
								<ChevronDown class="size-3 transition-transform group-open:rotate-180" />
							</summary>
							<div class="mt-1.5 rounded-md bg-muted/40 p-2 space-y-1 font-mono text-[10px]">
								{#each varEntries as [k, v] (k)}
									<div class="flex items-start justify-between gap-2">
										<span class="text-muted-foreground shrink-0">{k}:</span>
										<span class="text-foreground break-all text-right">{v}</span>
									</div>
								{/each}
							</div>
						</details>
					{/if}
				</div>
			{/each}
		{/if}
	</div>
</div>
