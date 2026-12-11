import { dev } from '$app/env';
import { json, type RequestHandler } from '@sveltejs/kit';
import type { AiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { getAssistantChatService } from '#lib/features/mcp/application/assistant-chat.service';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const { businessId, messageText, chatHistory = [], sessionId = null, aiProvider, currentRoute } = body;

	if (!businessId || !messageText?.trim()) {
		return json({ error: 'businessId y messageText son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const providerOverride: AiProviderType | undefined =
		dev && (aiProvider === 'ollama' || aiProvider === 'gemini') ? aiProvider : undefined;

	const chatService = getAssistantChatService();
	const startTime = Date.now();

	try {
		const output = await chatService.processMessage({
			businessId,
			sessionId,
			messageText: messageText.trim(),
			currentRoute: typeof currentRoute === 'string' ? currentRoute.slice(0, 200) : null,
			chatHistory,
			providerOverride
		});

		const durationMs = Date.now() - startTime;

		return json({
			success: true,
			output,
			durationMs
		});
	} catch (err: any) {
		console.error('[API Assistant Chat] Error procesando mensaje:', err);
		return json(
			{
				error: err?.message || 'Error procesando mensaje con el asistente'
			},
			{ status: 500 }
		);
	}
};
