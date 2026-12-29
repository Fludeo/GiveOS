import { normalizeCustomerPhone } from '#lib/features/customers/domain/customer.entity';
import {
	phonesMatch,
	type WhatsAppMessage,
	type WhatsAppSessionStatus
} from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
import type {
	ChatFlowStateSummary,
	ChatOrderDraftSummary
} from '#lib/features/messaging/domain/chat.entity';
import type { ChatEvent } from '#lib/features/messaging/domain/chat-event.entity';
import type {
	AlertEntry,
	PauseEntry,
	RegisteredCustomerSummary
} from './chat-workspace.helpers';

export interface ChatRealtimeHandlers {
	onStatus: (payload: {
		status: WhatsAppSessionStatus;
		phone?: string | null;
		pushName?: string | null;
	}) => void;
	onMessage: (message: WhatsAppMessage) => void;
	onUnconfirmedOrderCreated: (order: any) => void;
	onChatEventCreated: (event: ChatEvent) => void;
	onOrderResolved: (payload: {
		orderId?: string;
		status?: string;
		paidAmount?: number;
		paymentStatus?: string;
		phone?: string;
	}) => void;
	onDraftUpdated: (phoneKey: string, draft: ChatOrderDraftSummary | null) => void;
	onBotPauseChanged: (payload: {
		phoneKey: string;
		botPaused: boolean;
		botPausedAt?: string | null;
		botPausedUntil?: string | null;
	}) => void;
	onCustomNotification: (phoneKey: string, topicId: string) => void;
	onAlertUpdated: (phoneKey: string, entry: AlertEntry | null) => void;
	onFlowStateUpdated: (phoneKey: string, flowState: ChatFlowStateSummary | null) => void;
	onSessionRead: (cleanTarget: string) => void;
	onContactUpdated: (payload: {
		phoneKey: string;
		nextName: string;
		customerId?: string;
		customerCode?: string;
	}) => void;
}

function listenJson(es: EventSource, eventName: string, handler: (payload: any) => void) {
	es.addEventListener(eventName, (e) => {
		try {
			const payload = JSON.parse((e as MessageEvent).data);
			handler(payload);
		} catch {
			// Ignorar payloads inválidos
		}
	});
}

export function connectChatRealtime(
	businessId: string,
	handlers: ChatRealtimeHandlers
): () => void {
	const es = new EventSource(`/api/realtime?business=${businessId}`);

	listenJson(es, 'whatsapp:status', (payload) => {
		handlers.onStatus({
			status: payload.status,
			phone: payload.phone ?? null,
			pushName: payload.pushName ?? null
		});
	});

	listenJson(es, 'whatsapp:message', (payload) => {
		if (payload?.message) {
			handlers.onMessage(payload.message as WhatsAppMessage);
		}
	});

	listenJson(es, 'whatsapp:unconfirmed_order_created', (payload) => {
		if (payload?.order) {
			handlers.onUnconfirmedOrderCreated(payload.order);
		}
	});

	listenJson(es, 'chat:event_created', (payload) => {
		const ev = payload?.event as ChatEvent | undefined;
		if (ev?.id) {
			handlers.onChatEventCreated(ev);
		}
	});

	listenJson(es, 'whatsapp:order_resolved', (payload) => {
		handlers.onOrderResolved({
			orderId: payload?.orderId,
			status: payload?.status,
			paidAmount: payload?.paidAmount,
			paymentStatus: payload?.paymentStatus,
			phone: payload?.phone
		});
	});

	listenJson(es, 'whatsapp:draft_updated', (payload) => {
		const phoneKey = String(payload?.phone || '');
		if (!phoneKey) return;
		handlers.onDraftUpdated(phoneKey, (payload.draft as ChatOrderDraftSummary) || null);
	});

	listenJson(es, 'whatsapp:bot_pause_changed', (payload) => {
		const phoneKey = String(payload?.phone || '');
		if (!phoneKey) return;
		handlers.onBotPauseChanged({
			phoneKey,
			botPaused: Boolean(payload.botPaused),
			botPausedAt: payload.botPausedAt ?? null,
			botPausedUntil: payload.botPausedUntil ?? null
		});
	});

	listenJson(es, 'whatsapp:custom_notification', (payload) => {
		const phoneKey = String(payload?.phone || '');
		const topicId = String(payload?.topicId || '');
		if (!phoneKey || !topicId) return;
		handlers.onCustomNotification(phoneKey, topicId);
	});

	listenJson(es, 'whatsapp:alert_updated', (payload) => {
		const phoneKey = String(payload?.phone || '');
		if (!phoneKey) return;
		handlers.onAlertUpdated(
			phoneKey,
			payload.topicId
				? {
						topicId: String(payload.topicId),
						alertAt: payload.alertAt ?? null,
						acknowledgedAt: payload.acknowledgedAt ?? null
					}
				: null
		);
	});

	listenJson(es, 'whatsapp:flow_state_updated', (payload) => {
		const phoneKey = String(payload?.phone || '');
		if (!phoneKey) return;
		handlers.onFlowStateUpdated(phoneKey, (payload.flowState as ChatFlowStateSummary | null) ?? null);
	});

	listenJson(es, 'whatsapp:session_read', (payload) => {
		const cleanTarget = String(payload?.phone || '').replace(/\D/g, '');
		if (cleanTarget) {
			handlers.onSessionRead(cleanTarget);
		}
	});

	listenJson(es, 'whatsapp:contact_updated', (payload) => {
		const phoneKey = String(payload?.phone || '').trim();
		const nextName = String(payload?.name || '').trim();
		if (!phoneKey || !nextName) return;
		handlers.onContactUpdated({
			phoneKey,
			nextName,
			customerId: payload.customerId ? String(payload.customerId) : undefined,
			customerCode: payload.customerCode ? String(payload.customerCode) : undefined
		});
	});

	return () => {
		es.close();
	};
}

export function upsertPausedSession(
	map: Record<string, PauseEntry>,
	phoneKey: string,
	paused: boolean,
	pausedAt?: string | null,
	pausedUntil?: string | null
): Record<string, PauseEntry> {
	const next = { ...map };
	if (paused) {
		next[phoneKey] = {
			pausedAt: pausedAt || new Date().toISOString(),
			pausedUntil: pausedUntil ?? null
		};
	} else {
		for (const k of Object.keys(next)) {
			if (phonesMatch(k, phoneKey)) delete next[k];
		}
	}
	return next;
}

export function upsertAlertEntry(
	map: Record<string, AlertEntry>,
	phoneKey: string,
	nextEntry: AlertEntry | null
): Record<string, AlertEntry> {
	const next = { ...map };
	for (const k of Object.keys(next)) {
		if (phonesMatch(k, phoneKey)) delete next[k];
	}
	if (nextEntry) {
		next[phoneKey] = nextEntry;
	}
	return next;
}

export function acknowledgeAlertsForPhone(
	map: Record<string, AlertEntry>,
	phoneKey: string,
	acknowledged: boolean,
	acknowledgedAt?: string | null,
	onlyUnacked = false
): Record<string, AlertEntry> {
	const next = { ...map };
	for (const k of Object.keys(next)) {
		if (!phonesMatch(k, phoneKey)) continue;
		if (onlyUnacked && next[k].acknowledgedAt) continue;
		next[k] = {
			...next[k],
			acknowledgedAt: acknowledged ? (acknowledgedAt ?? new Date().toISOString()) : null
		};
	}
	return next;
}

export function upsertFlowState(
	list: ChatFlowStateSummary[],
	phoneKey: string,
	nextFlowState: ChatFlowStateSummary | null
): ChatFlowStateSummary[] {
	if (!nextFlowState) {
		return list.filter((s) => !phonesMatch(s.phone, phoneKey));
	}
	const idx = list.findIndex((s) => phonesMatch(s.phone, phoneKey));
	if (idx >= 0) {
		const copy = [...list];
		copy[idx] = nextFlowState;
		return copy;
	}
	return [nextFlowState, ...list];
}

export function applyContactRename(params: {
	phoneKey: string;
	nextName: string;
	customerId?: string;
	customerCode?: string;
	customContactNames: Record<string, string>;
	registeredCustomers: RegisteredCustomerSummary[];
}): {
	customContactNames: Record<string, string>;
	registeredCustomers: RegisteredCustomerSummary[];
} {
	const { phoneKey, nextName, customerId, customerCode, customContactNames, registeredCustomers } =
		params;

	const nextNames = { ...customContactNames, [phoneKey]: nextName };
	for (const k of Object.keys(nextNames)) {
		if (phonesMatch(k, phoneKey)) {
			nextNames[k] = nextName;
		}
	}

	let nextCustomers = registeredCustomers;
	const phoneNorm = normalizeCustomerPhone(phoneKey);
	if (phoneNorm) {
		const existingIdx = registeredCustomers.findIndex((c) =>
			phonesMatch(c.phoneNormalized || c.phone, phoneKey)
		);
		const nextEntry: RegisteredCustomerSummary = {
			id: customerId || (existingIdx >= 0 ? registeredCustomers[existingIdx].id : phoneNorm),
			code: customerCode || (existingIdx >= 0 ? registeredCustomers[existingIdx].code : ''),
			name: nextName,
			phone: existingIdx >= 0 ? registeredCustomers[existingIdx].phone || phoneKey : phoneKey,
			phoneNormalized: phoneNorm
		};
		if (existingIdx >= 0) {
			nextCustomers = [...registeredCustomers];
			nextCustomers[existingIdx] = nextEntry;
		} else {
			nextCustomers = [nextEntry, ...registeredCustomers];
		}
	}

	return {
		customContactNames: nextNames,
		registeredCustomers: nextCustomers
	};
}
