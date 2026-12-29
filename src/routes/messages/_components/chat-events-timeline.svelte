<script lang="ts">
	import type { ChatMessage } from '#lib/features/messaging/domain/chat.entity';
	import {
		getChatEventCategory,
		type ChatEvent,
		type ChatEventCategory
	} from '#lib/features/messaging/domain/chat-event.entity';
	import Activity from '@lucide/svelte/icons/activity';
	import X from '@lucide/svelte/icons/x';
	import ChatEventCard from './chat-event-card.svelte';
	import { getChatEventTriggerQuote } from './chat-events-helpers';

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
				<ChatEventCard
					event={ev}
					triggerQuote={getChatEventTriggerQuote(ev, messagesById)}
					linkedOrder={ev.payload?.orderId && typeof ev.payload.orderId === 'string'
						? (ordersById.get(ev.payload.orderId) ?? null)
						: null}
					{currencySymbol}
					{onJumpToMessage}
					{onOpenConfirmOrderModal}
				/>
			{/each}
		{/if}
	</div>
</div>
