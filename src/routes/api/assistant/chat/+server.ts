import { dev } from '$app/env';
import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { AiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { assistantChatPostSchema } from '#lib/features/mcp/domain/assistant-api.schema';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { InsufficientCreditsError } from '#lib/features/subscriptions/application/entitlement.service';
import { getDb } from '#lib/server/db';
import { assistantSessions, type AssistantSessionMessage } from '#lib/server/db/schema';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const rawBody = await request.json().catch(() => ({}));
	const parsed = assistantChatPostSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'businessId y messageText son requeridos' },
			{ status: 400 }
		);
	}

	const {
		businessId,
		messageText,
		chatHistory,
		sessionId = null,
		assistantSessionId = null,
		persistSession,
		aiProvider,
		currentRoute,
		activeDraftScope = null
	} = parsed.data;

	const access = await requireBusinessApiAccess(locals, businessId, 'assistant');
	if (!access.ok) return access.response;

	const providerOverride: AiProviderType | undefined =
		dev && (aiProvider === 'ollama' || aiProvider === 'gemini') ? aiProvider : undefined;

	const { assistantChatService: chatService, entitlementService } = getServices();
	if (providerOverride !== 'ollama') {
		try {
			await entitlementService.assertHasAiCredits(businessId);
		} catch (err) {
			if (err instanceof InsufficientCreditsError) {
				return json({ error: err.message, code: 'INSUFFICIENT_CREDITS' }, { status: 402 });
			}
			throw err;
		}
	}
	const startTime = Date.now();

	try {
		const db = getDb();
		let resolvedSessionId: string | null = assistantSessionId;
		let savedSessionTitle: string | null = null;
		let existingMessages: AssistantSessionMessage[] = [];

		if (persistSession || assistantSessionId) {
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
					resolvedSessionId = existing.id;
					existingMessages = Array.isArray(existing.messages) ? existing.messages : [];
					savedSessionTitle =
						existing.title === 'Nueva conversación' && existingMessages.length === 0
							? messageText.slice(0, 60)
							: existing.title;
				} else {
					resolvedSessionId = null;
				}
			}

			if (!resolvedSessionId) {
				const nextTitle = messageText.slice(0, 60) || 'Nueva conversación';
				const [created] = await db
					.insert(assistantSessions)
					.values({
						businessId,
						userId: locals.user.id,
						title: nextTitle,
						messages: []
					})
					.returning();
				resolvedSessionId = created.id;
				savedSessionTitle = created.title;
				existingMessages = [];
			}
		}

		const draftSessionId =
			sessionId ?? (resolvedSessionId ? `assistant:${resolvedSessionId}` : null);

		const output = await chatService.processMessage({
			businessId,
			sessionId: draftSessionId,
			userId: locals.user.id,
			messageText,
			currentRoute: typeof currentRoute === 'string' ? currentRoute : null,
			activeDraftScope,
			chatHistory,
			providerOverride
		});

		const durationMs = Date.now() - startTime;
		const savedSessionId: string | null = resolvedSessionId;

		if (resolvedSessionId) {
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

			await db
				.update(assistantSessions)
				.set({
					title: savedSessionTitle ?? 'Nueva conversación',
					messages: [...existingMessages, userMsg, assistantMsg],
					updatedAt: new Date()
				})
				.where(eq(assistantSessions.id, resolvedSessionId));
		}

		return json({
			success: true,
			output,
			durationMs,
			assistantSessionId: savedSessionId,
			sessionTitle: savedSessionTitle
		});
	} catch (err: any) {
		if (err instanceof InsufficientCreditsError) {
			return json({ error: err.message, code: 'INSUFFICIENT_CREDITS' }, { status: 402 });
		}
		console.error('[API Assistant Chat] Error procesando mensaje:', err);
		return json(
			{
				error: err?.message || 'Error procesando mensaje con el asistente'
			},
			{ status: 500 }
		);
	}
};
