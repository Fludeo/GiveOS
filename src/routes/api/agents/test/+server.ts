import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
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
		customerName = 'Tester Agente',
		incomingMedia = null
	} = body;

	if (!businessId) {
		return json({ error: 'businessId es requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'agents');
	if (!access.ok) return access.response;

	if (action === 'reset') {
		return json({
			success: true,
			reset: true,
			draft: null,
			flowState: null
		});
	}

	const normalizedMedia = {
		imageCount: Math.max(0, Number(incomingMedia?.imageCount) || 0),
		audioCount: Math.max(0, Number(incomingMedia?.audioCount) || 0),
		videoCount: Math.max(0, Number(incomingMedia?.videoCount) || 0)
	};
	const totalMedia =
		normalizedMedia.imageCount + normalizedMedia.audioCount + normalizedMedia.videoCount;

	const cleanMessageText = messageText ? String(messageText).trim() : '';
	if (!cleanMessageText && totalMedia === 0) {
		return json({ error: 'messageText o incomingMedia es requerido' }, { status: 400 });
	}

	const effectiveMessageText =
		cleanMessageText ||
		(normalizedMedia.imageCount > 0
			? '[El cliente adjuntó 1 imagen (solo metadato, la IA no procesa la imagen)]'
			: normalizedMedia.audioCount > 0
				? '[El cliente adjuntó 1 audio]'
				: '[El cliente adjuntó 1 video]');

	const botService = getEcommerceBotService();
	const startTime = Date.now();

	try {
		const output = await botService.processMessage({
			businessId,
			channel: 'web',
			customerPhone: String(sessionContactId || 'agent-tester').trim(),
			customerName,
			messageText: effectiveMessageText,
			chatHistory: Array.isArray(chatHistory) ? chatHistory : [],
			aiProvider: aiProvider === 'gemini' || aiProvider === 'ollama' ? aiProvider : undefined,
			incomingMedia: normalizedMedia,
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
