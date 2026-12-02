import { json, error, type RequestHandler } from '@sveltejs/kit';
import { ENABLE_CHAT_TEST } from '$app/env/private';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';
import { getEcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	// Solo disponible en ambiente local/desarrollo o si está explícitamente habilitado
	const isEnabled =
		process.env.NODE_ENV !== 'production' ||
		(ENABLE_CHAT_TEST || process.env.ENABLE_CHAT_TEST) === 'true';
	if (!isEnabled) {
		throw error(404, 'Ruta de prueba de chat no disponible en producción');
	}

	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		messageText,
		chatHistory = [],
		customSystemPrompt,
		aiProvider,
		sessionContactId = 'web-chat-test',
		customerName = 'Tester Web',
		persistToInbox = true
	} = body;

	if (!businessId || !messageText?.trim()) {
		return json({ error: 'businessId y messageText son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const { webChatAdapter } = getServices();
	const botService = getEcommerceBotService();
	const startTime = Date.now();
	const cleanText = messageText.trim();

	try {
		if (persistToInbox) {
			await webChatAdapter
				.recordIncomingMessage({
					businessId,
					sessionContactId,
					senderName: customerName,
					text: cleanText,
					triggerBot: false
				})
				.catch((err) => console.warn('[API Chat Test] No se pudo persistir mensaje entrante:', err));
		}

		const output = await botService.processMessage({
			businessId,
			channel: 'web',
			customerPhone: sessionContactId,
			customerName,
			messageText: cleanText,
			chatHistory,
			customSystemPrompt,
			aiProvider: aiProvider === 'gemini' || aiProvider === 'ollama' ? aiProvider : undefined
		});

		if (persistToInbox && output.replyText) {
			await webChatAdapter
				.sendMessage(businessId, sessionContactId, output.replyText, true)
				.catch((err) => console.warn('[API Chat Test] No se pudo persistir respuesta del bot:', err));
		}

		const durationMs = Date.now() - startTime;

		return json({
			success: true,
			output,
			durationMs
		});
	} catch (err: any) {
		console.error('[API Chat Test] Error ejecutando bot:', err);
		return json(
			{
				error: err.message || 'Error procesando mensaje con IA local'
			},
			{ status: 500 }
		);
	}
};
