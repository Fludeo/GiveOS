export const CHAT_EVENT_TYPES = [
	'flow_transition',
	'flow_reset',
	'flow_on_message',
	'bot_action',
	'bot_paused',
	'bot_resumed',
	'human_message',
	'alert_triggered',
	'alert_acknowledged',
	'draft_discarded',
	'order_created',
	'order_confirmed',
	'order_cancelled',
	'custom_event'
] as const;

export type ChatEventType = (typeof CHAT_EVENT_TYPES)[number];

export type ChatEventMode = 'ai' | 'deterministic' | 'manual' | 'system';

export type ChatEventActorType = 'customer' | 'bot' | 'user' | 'system';

export const CHAT_EVENT_COLORS = [
	'slate',
	'indigo',
	'violet',
	'emerald',
	'amber',
	'rose',
	'sky'
] as const;

export type ChatEventColor = (typeof CHAT_EVENT_COLORS)[number];

export const CHAT_EVENT_COLOR_STYLES: Record<
	ChatEventColor,
	{ dot: string; badge: string; border: string; label: string }
> = {
	slate: {
		dot: 'bg-slate-500',
		badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
		border: 'border-slate-500/40',
		label: 'Gris'
	},
	indigo: {
		dot: 'bg-indigo-500',
		badge: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
		border: 'border-indigo-500/40',
		label: 'Índigo'
	},
	violet: {
		dot: 'bg-violet-500',
		badge: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
		border: 'border-violet-500/40',
		label: 'Violeta'
	},
	emerald: {
		dot: 'bg-emerald-500',
		badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
		border: 'border-emerald-500/40',
		label: 'Esmeralda'
	},
	amber: {
		dot: 'bg-amber-500',
		badge: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
		border: 'border-amber-500/40',
		label: 'Ámbar'
	},
	rose: {
		dot: 'bg-rose-500',
		badge: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
		border: 'border-rose-500/40',
		label: 'Rojo'
	},
	sky: {
		dot: 'bg-sky-500',
		badge: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
		border: 'border-sky-500/40',
		label: 'Celeste'
	}
};

export interface ChatEventPayload {
	trigger?: string;
	triggerMessageText?: string;
	actions?: string[];
	toolsUsed?: string[];
	variables?: Record<string, string>;
	pauseMode?: string;
	pausedUntil?: string | null;
	topicId?: string;
	topicName?: string;
	topicColor?: string;
	acknowledged?: boolean;
	orderId?: string;
	orderNumber?: string;
	orderStatus?: string;
	totalAmount?: number;
	paidAmount?: number;
	reason?: string;
	eventKey?: string;
	color?: ChatEventColor;
	[key: string]: unknown;
}

export interface ChatEvent {
	id: string;
	businessId: string;
	sessionId: string;
	channel: string;
	customerPhone: string;
	type: ChatEventType;
	mode?: ChatEventMode | null;
	actorType: ChatEventActorType;
	actorUserId?: string | null;
	actorName?: string | null;
	messageId?: string | null;
	flowId?: string | null;
	flowName?: string | null;
	fromStateId?: string | null;
	fromStateName?: string | null;
	toStateId?: string | null;
	toStateName?: string | null;
	title: string;
	summary?: string | null;
	payload: ChatEventPayload;
	createdAt: string;
}

export interface CreateChatEventInput {
	businessId: string;
	sessionId: string;
	channel?: string;
	customerPhone: string;
	type: ChatEventType;
	mode?: ChatEventMode | null;
	actorType?: ChatEventActorType;
	actorUserId?: string | null;
	actorName?: string | null;
	messageId?: string | null;
	flowId?: string | null;
	flowName?: string | null;
	fromStateId?: string | null;
	fromStateName?: string | null;
	toStateId?: string | null;
	toStateName?: string | null;
	title: string;
	summary?: string | null;
	payload?: ChatEventPayload;
	createdAt?: Date;
}

export interface ChatActorInfo {
	type?: ChatEventActorType;
	userId?: string | null;
	name?: string | null;
}

export type ChatEventCategory = 'flow' | 'team' | 'business';

export function getChatEventCategory(type: ChatEventType): ChatEventCategory {
	switch (type) {
		case 'flow_transition':
		case 'flow_reset':
		case 'flow_on_message':
		case 'bot_action':
			return 'flow';
		case 'bot_paused':
		case 'bot_resumed':
		case 'human_message':
		case 'alert_acknowledged':
			return 'team';
		case 'alert_triggered':
		case 'draft_discarded':
		case 'order_created':
		case 'order_confirmed':
		case 'order_cancelled':
		case 'custom_event':
			return 'business';
	}
}

export function isValidChatEventColor(value: unknown): value is ChatEventColor {
	return (
		typeof value === 'string' && (CHAT_EVENT_COLORS as readonly string[]).includes(value)
	);
}
