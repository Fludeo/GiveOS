import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
import type { McpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
import type { AssistantChatMessage } from './assistant-chat-messages.svelte';
import type { AssistantSessionSummary } from './assistant-session-history.svelte';

export interface AssistantTokenUsage {
	inputTokens?: number;
	outputTokens?: number;
	cachedTokens?: number;
	totalTokens?: number;
}

export interface AssistantChatResponse {
	assistantSessionId?: string;
	durationMs?: number;
	output?: {
		replyText?: string;
		draftSummary?: DraftSummaryStatus;
		tokenUsage?: AssistantTokenUsage;
		toolsExecuted?: AssistantChatMessage['toolsExecuted'];
	};
	error?: string;
}

export interface AssistantDraftActionResponse {
	summary?: DraftSummaryStatus;
	mcpKeyStatus?: McpKeyStatus;
	rawApiKey?: string;
	commitResult?: {
		createdItems: unknown[];
		createdRecipeLinesCount: number;
		createdSalesProducts: unknown[];
		createdOrders: unknown[];
	};
	error?: string;
}

export async function fetchAssistantDraft(
	businessId: string,
	sessionId?: string | null
): Promise<DraftSummaryStatus | null> {
	const params = new URLSearchParams({ businessId });
	if (sessionId) params.set('sessionId', sessionId);
	const res = await fetch(`/api/assistant/draft?${params.toString()}`);
	const json = await res.json();
	if (!res.ok) {
		throw new Error(json.error || 'Error al sincronizar el borrador');
	}
	return json.summary ?? null;
}

export async function postAssistantDraftAction(payload: {
	businessId: string;
	sessionId?: string | null;
	action: 'generate_mcp_key' | 'revoke_mcp_key' | 'remove_entry' | 'clear' | 'commit';
	durationDays?: number | null;
	entryId?: string;
}): Promise<AssistantDraftActionResponse> {
	const res = await fetch('/api/assistant/draft', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	const json = (await res.json()) as AssistantDraftActionResponse;
	if (!res.ok) {
		throw new Error(json.error || 'Error en el borrador');
	}
	return json;
}

export async function postAssistantChat(payload: {
	businessId: string;
	messageText: string;
	chatHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
	currentRoute?: string;
	assistantSessionId?: string | null;
	persistSession?: boolean;
	aiProvider?: 'ollama' | 'gemini';
}): Promise<AssistantChatResponse> {
	const res = await fetch('/api/assistant/chat', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
	const json = (await res.json()) as AssistantChatResponse;
	if (!res.ok) {
		throw new Error(json.error || 'Error al consultar al asistente');
	}
	return json;
}

export async function fetchAssistantSessions(
	businessId: string
): Promise<AssistantSessionSummary[]> {
	const res = await fetch(`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}`);
	if (!res.ok) {
		throw new Error('Error al cargar las conversaciones');
	}
	const data = await res.json();
	return Array.isArray(data.sessions) ? data.sessions : [];
}

export async function fetchAssistantSessionDetail(
	businessId: string,
	sessionId: string
): Promise<{ id: string; messages: AssistantChatMessage[] } | null> {
	const res = await fetch(
		`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}&sessionId=${encodeURIComponent(sessionId)}`
	);
	if (!res.ok) return null;
	const data = await res.json();
	return {
		id: data.session.id,
		messages: Array.isArray(data.session.messages) ? data.session.messages : []
	};
}

export async function deleteAssistantSession(
	businessId: string,
	sessionId: string
): Promise<boolean> {
	const res = await fetch('/api/assistant/sessions', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ businessId, action: 'delete', sessionId })
	});
	return res.ok;
}
