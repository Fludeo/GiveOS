import type { ChatFlowStateSummary } from '#lib/features/messaging/domain/chat.entity';

export interface ChatApiResult<T> {
	ok: boolean;
	status: number;
	data: T;
}

export interface ChatBaseResponse {
	success?: boolean;
	error?: string;
}

export interface ChatBotControlResponse extends ChatBaseResponse {
	botPausedAt?: string;
	botPausedUntil?: string | null;
}

export interface ChatFlowAdvanceResponse extends ChatBaseResponse {
	flowState?: ChatFlowStateSummary | null;
	autoResponded?: boolean;
}

export interface ChatAlertAckResponse extends ChatBaseResponse {
	acknowledgedAt?: string | null;
}

export async function postChatJson<T>(
	url: string,
	body: Record<string, unknown>
): Promise<ChatApiResult<T>> {
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	const data = (await res.json()) as T;
	return { ok: res.ok, status: res.status, data };
}

export function setChatBotControl(params: {
	businessId: string;
	contactId: string;
	channel: string;
	paused: boolean;
	mode?: 'minutes' | 'end_of_day';
	durationMinutes?: number;
}) {
	return postChatJson<ChatBotControlResponse>('/api/integrations/whatsapp/chat/bot-control', params);
}

export function updateBotSettings(params: { businessId: string; enabled: boolean }) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/bot/settings', params);
}

export function confirmChatOrder(params: {
	businessId: string;
	orderId: string;
	paidAmount: number;
	sendWhatsApp: boolean;
}) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/orders/confirm', params);
}

export function rejectChatOrder(params: {
	businessId: string;
	orderId: string;
	reason: string;
	sendWhatsApp: boolean;
}) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/orders/reject', params);
}

export function sendChatMessage(params: {
	businessId: string;
	to: string;
	text: string;
	channel: string;
}) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/send', params);
}

export function markChatMessagesRead(params: {
	businessId: string;
	phone: string;
	messageKey?: unknown;
	messageId?: string;
	messageIds?: string[];
}) {
	return fetch('/api/integrations/whatsapp/read', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(params)
	});
}

export function clearChatHistory(params: { businessId: string; phone: string }) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/chat/clear', params);
}

export function resetChatFlowState(params: {
	businessId: string;
	contactId: string;
	channel: string;
}) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/chat/flow-reset', params);
}

export function advanceChatManualFlow(params: {
	businessId: string;
	contactId: string;
	transitionId: string;
	channel: string;
	variables?: Record<string, string>;
}) {
	return postChatJson<ChatFlowAdvanceResponse>(
		'/api/integrations/whatsapp/chat/flow-advance',
		params
	);
}

export function acknowledgeChatAlert(params: {
	businessId: string;
	contactId: string;
	channel: string;
	acknowledged: boolean;
}) {
	return postChatJson<ChatAlertAckResponse>('/api/integrations/whatsapp/chat/alert-ack', params);
}

export function renameChatContact(params: { businessId: string; phone: string; name: string }) {
	return postChatJson<ChatBaseResponse>('/api/integrations/whatsapp/chat/rename', params);
}
