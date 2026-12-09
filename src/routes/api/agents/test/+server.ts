import { json, type RequestHandler } from '@sveltejs/kit';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getEcommerceBotService } from '#lib/features/ai/application/ecommerce-bot.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const {
		action,
		businessId,
		messageText,
		chatHistory = [],
		aiProvider,
		sandboxFlowState = null,
		sandboxDraft = null,
		initialFlowId = null,
		draftFlowOverride = null,
		sessionContactId = 'agent-tester',
		customerName = 'Tester Agente'
	} = body;

	if (!businessId) {
		return json({ error: 'businessId es requerido' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	if (action === 'reset') {
		return json({
			success: true,
			reset: true,
			draft: null,
			flowState: null
		});
	}

	if (!messageText || !String(messageText).trim()) {
		return json({ error: 'messageText es requerido' }, { status: 400 });
	}

	const botService = getEcommerceBotService();
	const startTime = Date.now();

	try {
		const output = await botService.processMessage({
			businessId,
			channel: 'web',
			customerPhone: String(sessionContactId || 'agent-tester').trim(),
			customerName,
			messageText: String(messageText).trim(),
			chatHistory: Array.isArray(chatHistory) ? chatHistory : [],
			aiProvider: aiProvider === 'gemini' || aiProvider === 'ollama' ? aiProvider : undefined,
			sandbox: {
				flowState: sandboxFlowState,
				draft: sandboxDraft,
				initialFlowId: initialFlowId ? String(initialFlowId) : null,
				flowOverride:
					draftFlowOverride &&
					typeof draftFlowOverride === 'object' &&
					typeof draftFlowOverride.id === 'string' &&
					Array.isArray(draftFlowOverride.states)
						? draftFlowOverride
						: null
			}
		});

		const durationMs = Date.now() - startTime;
		return json({
			success: true,
			output,
			durationMs,
			draft: output.sandboxDraft ?? null,
			flowState: output.sandboxFlowState ?? null
		});
	} catch (err: any) {
		console.error('[API Agents Test] Error ejecutando agente:', err);
		return json(
			{
				error: err?.message || 'Error procesando el mensaje de prueba.'
			},
			{ status: 500 }
		);
	}
};
