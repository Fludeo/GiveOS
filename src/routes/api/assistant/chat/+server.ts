import { dev } from '$app/env';
import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { AiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { getAssistantChatService } from '#lib/features/mcp/application/assistant-chat.service';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getDb } from '#lib/server/db';
import { assistantSessions, type AssistantSessionMessage } from '#lib/server/db/schema';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		messageText,
		chatHistory = [],
		sessionId = null,
		assistantSessionId = null,
		persistSession = false,
		aiProvider,
		currentRoute
	} = body;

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

		let savedSessionId: string | null = assistantSessionId;
		let savedSessionTitle: string | null = null;

		if (persistSession || assistantSessionId) {
			const db = getDb();
			const nowIso = new Date().toISOString();
			const userMsg: AssistantSessionMessage = {
				id: `u_${Date.now()}`,
				role: 'user',
				text: messageText.trim(),
				createdAt: nowIso
			};
			const assistantMsg: AssistantSessionMessage = {
				id: `a_${Date.now() + 1}`,
				role: 'assistant',
				text: output.replyText,
				createdAt: nowIso,
				toolsExecuted: output.toolsExecuted,
				durationMs
			};

			if (assistantSessionId) {
				const [existing] = await db
					.select()
					.from(assistantSessions)
					.where(
						and(
							eq(assistantSessions.id, assistantSessionId),
							eq(assistantSessions.businessId, businessId),
							eq(assistantSessions.userId, locals.user.id)
						)
					)
					.limit(1);

				if (existing) {
					const prev = Array.isArray(existing.messages) ? existing.messages : [];
					const nextTitle =
						existing.title === 'Nueva conversación' && prev.length === 0
							? messageText.trim().slice(0, 60)
							: existing.title;
					await db
						.update(assistantSessions)
						.set({
							title: nextTitle,
							messages: [...prev, userMsg, assistantMsg],
							updatedAt: new Date()
						})
						.where(eq(assistantSessions.id, existing.id));
					savedSessionId = existing.id;
					savedSessionTitle = nextTitle;
				}
			}

			if (!savedSessionId) {
				const nextTitle = messageText.trim().slice(0, 60) || 'Nueva conversación';
				const [created] = await db
					.insert(assistantSessions)
					.values({
						businessId,
						userId: locals.user.id,
						title: nextTitle,
						messages: [userMsg, assistantMsg]
					})
					.returning();
				savedSessionId = created.id;
				savedSessionTitle = created.title;
			}
		}

		return json({
			success: true,
			output,
			durationMs,
			assistantSessionId: savedSessionId,
			sessionTitle: savedSessionTitle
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
