import {
	DRAFT_SCOPE_LABELS,
	type DraftScope,
	type DraftSummaryStatus
} from '#lib/features/drafts/domain/draft.entity';
import type { CommitDraftResult } from '#lib/features/drafts/application/draft.service';
import type { AssistantChatPostInput } from '#lib/features/mcp/domain/assistant-api.schema';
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
		activeDrafts?: DraftSummaryStatus[];
		focusedScope?: DraftScope | null;
		tokenUsage?: AssistantTokenUsage;
		toolsExecuted?: AssistantChatMessage['toolsExecuted'];
	};
	error?: string;
}

export interface AssistantDraftActionResponse {
	summary?: DraftSummaryStatus;
	activeDrafts?: DraftSummaryStatus[];
	mcpKeyStatus?: McpKeyStatus;
	rawApiKey?: string;
	commitResult?: CommitDraftResult;
	error?: string;
}

export interface FetchAssistantDraftsResult {
	summary: DraftSummaryStatus | null;
	activeDrafts: DraftSummaryStatus[];
}

export function formatDraftCommitSummaryToast(
	scope: DraftScope | null | undefined,
	commitResult?: CommitDraftResult | null
): string {
	const scopePrefix = scope && scope !== 'general' ? `${DRAFT_SCOPE_LABELS[scope]} confirmado` : 'Borrador confirmado';
	if (!commitResult) return `¡${scopePrefix} y guardado!`;

	const parts: string[] = [];
	if (commitResult.createdItems.length > 0) parts.push(`${commitResult.createdItems.length} ítem(s)`);
	if (commitResult.updatedItems.length > 0) parts.push(`${commitResult.updatedItems.length} ítem(s) act.`);
	if (commitResult.deletedItemIds.length > 0) parts.push(`${commitResult.deletedItemIds.length} ítem(s) elim.`);
	if (commitResult.createdRecipeLinesCount > 0) {
		parts.push(`${commitResult.createdRecipeLinesCount} línea(s) de receta`);
	}
	if (commitResult.createdSalesProducts.length > 0) {
		parts.push(`${commitResult.createdSalesProducts.length} producto(s)`);
	}
	if (commitResult.updatedSalesProducts.length > 0) {
		parts.push(`${commitResult.updatedSalesProducts.length} producto(s) act.`);
	}
	if (commitResult.deletedSalesProductIds.length > 0) {
		parts.push(`${commitResult.deletedSalesProductIds.length} producto(s) elim.`);
	}
	if (commitResult.createdCustomers.length > 0) {
		parts.push(`${commitResult.createdCustomers.length} cliente(s)`);
	}
	if (commitResult.updatedCustomers.length > 0) {
		parts.push(`${commitResult.updatedCustomers.length} cliente(s) act.`);
	}
	if (commitResult.deletedCustomerIds.length > 0) {
		parts.push(`${commitResult.deletedCustomerIds.length} cliente(s) elim.`);
	}
	if (commitResult.createdOrders.length > 0) {
		parts.push(`${commitResult.createdOrders.length} pedido(s)`);
	}
	if (commitResult.createdFlows.length > 0) {
		parts.push(`${commitResult.createdFlows.length} flujo(s)`);
	}
	if (commitResult.updatedFlows.length > 0) {
		parts.push(`${commitResult.updatedFlows.length} flujo(s) act.`);
	}

	return parts.length > 0 ? `¡${scopePrefix}! ${parts.join(', ')}.` : `¡${scopePrefix} y guardado!`;
}

export async function fetchAssistantDrafts(
	businessId: string,
	sessionId?: string | null,
	scope?: DraftScope | null
): Promise<FetchAssistantDraftsResult> {
	const params = new URLSearchParams({ businessId });
	if (sessionId) params.set('sessionId', sessionId);
	if (scope) params.set('scope', scope);
	const res = await fetch(`/api/assistant/draft?${params.toString()}`);
	const json = await res.json();
	if (!res.ok) {
		throw new Error(json.error || 'Error al sincronizar el borrador');
	}
	return {
		summary: json.summary ?? null,
		activeDrafts: Array.isArray(json.activeDrafts) ? json.activeDrafts : []
	};
}

export async function fetchAssistantDraft(
	businessId: string,
	sessionId?: string | null,
	scope?: DraftScope | null
): Promise<DraftSummaryStatus | null> {
	const { summary } = await fetchAssistantDrafts(businessId, sessionId, scope);
	return summary;
}

export async function postAssistantDraftAction(payload: {
	businessId: string;
	sessionId?: string | null;
	draftId?: string | null;
	scope?: DraftScope | null;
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

export async function postAssistantChat(
	payload: AssistantChatPostInput
): Promise<AssistantChatResponse> {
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
