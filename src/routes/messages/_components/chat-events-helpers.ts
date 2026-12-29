import type { ChatMessage } from '#lib/features/messaging/domain/chat.entity';
import {
	CHAT_EVENT_COLOR_STYLES,
	isValidChatEventColor,
	type ChatEvent
} from '#lib/features/messaging/domain/chat-event.entity';

export function getChatEventModeMeta(
	mode?: ChatEvent['mode']
): { label: string; className: string } | null {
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

export function getChatEventActorLabel(ev: ChatEvent): string {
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

export function getChatEventVisual(ev: ChatEvent): { iconBg: string; borderClass: string } {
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

export function getChatEventTriggerQuote(
	ev: ChatEvent,
	messagesById: Map<string, ChatMessage>
): string {
	if (ev.messageId) {
		const msg = messagesById.get(ev.messageId);
		if (msg?.text?.trim()) return msg.text.trim();
	}
	if (typeof ev.payload?.triggerMessageText === 'string' && ev.payload.triggerMessageText.trim()) {
		return ev.payload.triggerMessageText.trim();
	}
	return '';
}

export function getChatEventVariableEntries(ev: ChatEvent): Array<[string, string]> {
	const vars = ev.payload?.variables;
	if (!vars || typeof vars !== 'object') return [];
	return Object.entries(vars)
		.filter(([k, v]) => k.trim() && v !== undefined && v !== null)
		.map(([k, v]) => [k, String(v)]);
}
