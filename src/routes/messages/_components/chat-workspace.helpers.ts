import { formatRelativeDistance } from '#lib/utils/format-date';
import type {
	ChatMessageAttachment,
	ChatOrderDraftSummary
} from '#lib/features/messaging/domain/chat.entity';
import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
import {
	phonesMatch,
	type WhatsAppMessage
} from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
import {
	matchesCustomerQuery,
	normalizeCustomerPhone,
	phonesMatchCustomer
} from '#lib/features/customers/domain/customer.entity';

export interface Conversation {
	phone: string;
	channel: string;
	contactName: string;
	lastMessage: WhatsAppMessage;
	unreadCount: number;
	messages: WhatsAppMessage[];
}

export type ConversationFilter = 'all' | 'alerts' | 'paused' | 'drafts' | 'orders';

export interface PauseEntry {
	pausedAt: string | null;
	pausedUntil: string | null;
}

export interface AlertEntry {
	topicId: string;
	alertAt: string | null;
	acknowledgedAt: string | null;
}

export interface TopicAlertSummary {
	topic: NotificationTopic;
	acknowledged: boolean;
}

export interface ConversationAttention {
	order: any;
	hasProofSubmitted: boolean;
}

export interface RegisteredCustomerSummary {
	id: string;
	code: string;
	name: string;
	phone: string;
	phoneNormalized: string;
}

export function formatPhoneNumber(p: string): string {
	const clean = p.replace(/\D/g, '');
	if (clean.startsWith('549') && clean.length >= 13) {
		return `+54 9 ${clean.slice(3, 5)} ${clean.slice(5, 9)}-${clean.slice(9)}`;
	}
	return `+${clean}`;
}

export function formatTime(timestamp: number): string {
	const d = new Date(timestamp);
	return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function getLocalDayKey(timestamp: number): string {
	const d = new Date(timestamp);
	return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function normalizeSearchText(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim();
}

export function formatElapsedSince(iso?: string | null): string {
	return formatRelativeDistance(iso, '');
}

export function formatPauseUntilLabel(
	nowMs: number,
	pausedUntil?: string | null,
	pausedAt?: string | null
): string {
	if (!pausedUntil) {
		return formatElapsedSince(pausedAt);
	}
	const until = new Date(pausedUntil);
	if (Number.isNaN(until.getTime())) {
		return formatElapsedSince(pausedAt);
	}
	const diffMins = Math.max(1, Math.ceil((until.getTime() - nowMs) / 60_000));
	const hhmm = until.toLocaleTimeString('es-AR', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});
	if (diffMins <= 180) {
		return `hasta ${hhmm} (${diffMins}m)`;
	}
	return `hasta hoy ${hhmm}`;
}

export function getOrderStatusMeta(orderStatus: string): { label: string; badgeClass: string } {
	switch (orderStatus) {
		case 'unconfirmed':
			return {
				label: 'Por confirmar',
				badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
			};
		case 'pending':
			return {
				label: 'En producción',
				badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300'
			};
		case 'completed':
			return {
				label: 'Completado',
				badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
			};
		case 'cancelled':
			return {
				label: 'Rechazado',
				badgeClass: 'border-destructive/30 bg-destructive/10 text-destructive'
			};
		default:
			return {
				label: orderStatus,
				badgeClass: 'border-border bg-muted text-muted-foreground'
			};
	}
}

export function getMessageAttachments(msg: WhatsAppMessage): ChatMessageAttachment[] {
	const raw = msg?.key?.attachments;
	return Array.isArray(raw) ? (raw as ChatMessageAttachment[]) : [];
}

export function resolveMediaUrl(url: string): string {
	if (!url) return '';
	if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) {
		return url;
	}
	try {
		const parsed = new URL(url);
		const host = parsed.hostname.toLowerCase();
		if (host === 'zernio.com' || host.endsWith('.zernio.com')) {
			return `/api/messages/media?url=${encodeURIComponent(url)}`;
		}
	} catch {
		// URL relativa o no estándar: usar directo
	}
	return url;
}

export function isAttachmentPlaceholderOnly(
	text: string,
	attachments: ChatMessageAttachment[]
): boolean {
	if (attachments.length === 0) return false;
	const cleaned = text.replace(/\[(Imagen|Audio|Video|Archivo|Sticker)\]/g, '').trim();
	return cleaned.length === 0;
}

export function buildConversations(
	messages: WhatsAppMessage[],
	customContactNames: Record<string, string>,
	registeredCustomers: RegisteredCustomerSummary[]
): Conversation[] {
	const map = new Map<string, Conversation>();
	const seenMsgIdsByConv = new Map<string, Set<string>>();

	const findCustomer = (phoneVal: string) =>
		registeredCustomers.find((c) => phonesMatch(c.phoneNormalized || c.phone, phoneVal)) ?? null;

	for (const msg of messages) {
		const phoneKey = msg.from;
		let conv = map.get(phoneKey);
		let seenIds = seenMsgIdsByConv.get(phoneKey);
		if (!conv || !seenIds) {
			const customName = customContactNames[phoneKey];
			const linkedCustomer = findCustomer(phoneKey);
			const linkedHasLetters = Boolean(
				linkedCustomer?.name && /[a-zA-Z\u00C0-\u024F]/.test(linkedCustomer.name)
			);
			conv = {
				phone: phoneKey,
				channel: msg.channel || 'whatsapp',
				contactName:
					customName ||
					(linkedHasLetters ? linkedCustomer!.name : '') ||
					(msg.fromMe ? phoneKey : msg.senderName || phoneKey),
				lastMessage: msg,
				unreadCount: 0,
				messages: []
			};
			map.set(phoneKey, conv);
			seenIds = new Set<string>();
			seenMsgIdsByConv.set(phoneKey, seenIds);
		}

		// Evitar mensajes duplicados por ID dentro de la conversación
		if (msg.id && seenIds.has(msg.id)) {
			continue;
		}
		if (msg.id) {
			seenIds.add(msg.id);
		}

		const customName = customContactNames[phoneKey];
		const linkedCustomer = findCustomer(phoneKey);
		const linkedHasLetters = Boolean(
			linkedCustomer?.name && /[a-zA-Z\u00C0-\u024F]/.test(linkedCustomer.name)
		);
		if (customName) {
			conv.contactName = customName;
		} else if (linkedHasLetters) {
			conv.contactName = linkedCustomer!.name;
		} else if (!msg.fromMe && msg.senderName && conv.contactName === conv.phone) {
			conv.contactName = msg.senderName;
		}

		if (!msg.fromMe && !msg.isRead) {
			conv.unreadCount += 1;
		}

		conv.messages.push(msg);
	}

	const list = Array.from(map.values());
	list.sort((a, b) => b.lastMessage.timestamp - a.lastMessage.timestamp);

	for (const conv of list) {
		conv.messages.sort((a, b) => a.timestamp - b.timestamp);
	}

	return list;
}

export function getConversationAttention(
	conv: Conversation,
	unconfirmedOrders: any[]
): ConversationAttention | null {
	const order = unconfirmedOrders.find((ord: any) =>
		phonesMatch(ord.transactionId, conv.phone)
	);

	if (!order) return null;

	const hasProofSubmitted = conv.messages.some((m) => {
		if (m.fromMe) return false;
		const t = m.text.toLowerCase();
		return (
			t.includes('comprobante') ||
			t.includes('transferí') ||
			t.includes('transferido') ||
			t.includes('ya pagué') ||
			t.includes('adjunto') ||
			t.includes('pago enviado')
		);
	});

	return {
		order,
		hasProofSubmitted
	};
}

export function getActivePauseEntry(
	pausedSessionsMap: Record<string, PauseEntry>,
	phone: string,
	nowMs: number
): PauseEntry | null {
	const matchedKey = Object.keys(pausedSessionsMap).find((k) => phonesMatch(k, phone));
	if (!matchedKey) return null;
	const entry = pausedSessionsMap[matchedKey];
	if (!entry) return null;
	if (entry.pausedUntil) {
		const untilMs = new Date(entry.pausedUntil).getTime();
		if (!Number.isNaN(untilMs) && untilMs <= nowMs) {
			return null;
		}
	}
	return entry;
}

export function getActiveTopicAlert(
	sessionAlertsMap: Record<string, AlertEntry>,
	phone: string,
	topics: NotificationTopic[]
): TopicAlertSummary | null {
	const matchedKey = Object.keys(sessionAlertsMap).find((k) => phonesMatch(k, phone));
	if (!matchedKey) return null;
	const entry = sessionAlertsMap[matchedKey];
	const topicId = entry?.topicId;
	if (!topicId) return null;
	const topic = topics.find((t) => t.id === topicId) ?? null;
	if (!topic) return null;
	return {
		topic,
		acknowledged: Boolean(entry.acknowledgedAt)
	};
}

export function filterConversationsList(params: {
	conversations: Conversation[];
	filter: ConversationFilter;
	search: string;
	registeredCustomers: RegisteredCustomerSummary[];
	unconfirmedOrders: any[];
	pausedSessionsMap: Record<string, PauseEntry>;
	sessionAlertsMap: Record<string, AlertEntry>;
	activeOrderDrafts: ChatOrderDraftSummary[];
	notificationTopics: NotificationTopic[];
	nowMs: number;
}): Conversation[] {
	const {
		conversations,
		filter,
		search,
		registeredCustomers,
		unconfirmedOrders,
		pausedSessionsMap,
		sessionAlertsMap,
		activeOrderDrafts,
		notificationTopics,
		nowMs
	} = params;

	let list = conversations;
	if (filter === 'alerts') {
		list = list.filter((c) => {
			const alert = getActiveTopicAlert(sessionAlertsMap, c.phone, notificationTopics);
			return Boolean(alert && !alert.acknowledged);
		});
	} else if (filter === 'paused') {
		list = list.filter((c) => Boolean(getActivePauseEntry(pausedSessionsMap, c.phone, nowMs)));
	} else if (filter === 'drafts') {
		list = list.filter((c) => activeOrderDrafts.some((d) => phonesMatch(d.phone, c.phone)));
	} else if (filter === 'orders') {
		list = list.filter((c) => Boolean(getConversationAttention(c, unconfirmedOrders)));
	}

	if (!search.trim()) return list;
	const term = normalizeSearchText(search);
	const termDigits = normalizeCustomerPhone(search);
	return list.filter((c) => {
		const linked =
			registeredCustomers.find((cust) => phonesMatch(cust.phoneNormalized || cust.phone, c.phone)) ??
			null;
		const matchText =
			normalizeSearchText(c.contactName).includes(term) ||
			normalizeSearchText(c.lastMessage.text).includes(term) ||
			(linked ? normalizeSearchText(linked.name).includes(term) : false) ||
			(linked ? normalizeSearchText(linked.code).includes(term) : false);
		const phoneNorm = normalizeCustomerPhone(c.phone);
		const matchDigits =
			termDigits.length >= 2 &&
			(phoneNorm.includes(termDigits) ||
				(termDigits.length >= 7 && phonesMatchCustomer(phoneNorm, termDigits)));
		const matchCustomer = linked ? matchesCustomerQuery(linked, search) : false;
		return matchText || matchDigits || matchCustomer;
	});
}

export function findMatchingRegisteredCustomers(
	registeredCustomers: RegisteredCustomerSummary[],
	filteredConversations: Conversation[],
	search: string
): RegisteredCustomerSummary[] {
	const q = search.trim();
	if (!q) return [];
	return registeredCustomers
		.filter((c) => {
			const phoneNorm = c.phoneNormalized || normalizeCustomerPhone(c.phone);
			if (phoneNorm.length < 6) return false;
			if (!matchesCustomerQuery(c, q)) return false;
			return !filteredConversations.some((conv) => phonesMatch(conv.phone, phoneNorm));
		})
		.slice(0, 6);
}

export function findNewChatMatchingCustomers(
	registeredCustomers: RegisteredCustomerSummary[],
	query: string
): RegisteredCustomerSummary[] {
	const q = query.trim();
	if (!q) return [];
	return registeredCustomers
		.filter((c) => {
			const phoneNorm = c.phoneNormalized || normalizeCustomerPhone(c.phone);
			return phoneNorm.length >= 6 && matchesCustomerQuery(c, q);
		})
		.slice(0, 5);
}
