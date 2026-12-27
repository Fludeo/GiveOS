import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, contactId, channel = 'whatsapp' } = body;

	if (!businessId || !contactId) {
		return json({ error: 'businessId y contactId son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const cleanContact =
		channel === 'whatsapp'
			? String(contactId).replace(/\D/g, '') || String(contactId).trim()
			: String(contactId).trim();

	const { agentFlowService, chatService } = getServices();
	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};
	const [prevSessionInfo, allFlows] = await Promise.all([
		agentFlowService.getSessionFlowState(businessId, channel, cleanContact).catch(() => null),
		agentFlowService.listFlows(businessId).catch(() => [])
	]);
	const prevState = prevSessionInfo?.state ?? null;
	const prevFlow = prevState ? allFlows.find((f) => f.id === prevState.activeFlowId) : undefined;
	const prevStateObj = prevFlow
		? (prevFlow.publishedStates ?? prevFlow.states).find((s) => s.id === prevState?.currentStateId) ??
			prevFlow.states.find((s) => s.id === prevState?.currentStateId)
		: undefined;

	await agentFlowService.saveSessionFlowState(businessId, channel, cleanContact, null);

	// También limpiar cualquier sesión cuyo teléfono normalizado coincida por sufijo (ej. prefijo 9 de Argentina)
	const cleanDigits = cleanContact.replace(/\D/g, '');
	if (channel === 'whatsapp' && cleanDigits.length >= 8) {
		const sessions = await agentFlowService.listSessionFlowStates(businessId);
		const suffix = cleanDigits.slice(-8);
		for (const s of sessions) {
			if (s.channel !== channel || s.phone === cleanContact) continue;
			const sDigits = s.phone.replace(/\D/g, '');
			if (sDigits.length >= 8 && sDigits.slice(-8) === suffix) {
				await agentFlowService.saveSessionFlowState(businessId, channel, s.phone, null);
			}
		}
	}

	await chatService.clearSessionAlert(businessId, cleanContact, channel);
	await chatService.setSessionBotPaused(businessId, cleanContact, false, channel, { actor });

	await chatService.recordChatEvent({
		businessId,
		sessionId: prevSessionInfo?.chatSessionId ?? null,
		channel,
		customerPhone: cleanContact,
		type: 'flow_reset',
		mode: 'manual',
		actorType: 'user',
		actorUserId: actor.userId,
		actorName: actor.name,
		flowId: prevFlow?.id ?? null,
		flowName: prevFlow?.name ?? null,
		fromStateId: prevStateObj?.id ?? prevState?.currentStateId ?? null,
		fromStateName: prevStateObj?.name ?? null,
		title: 'Flujo reiniciado manualmente',
		summary: prevStateObj?.name ? `Desde "${prevStateObj.name}"` : null,
		payload: prevState?.variables ? { variables: prevState.variables } : {}
	});

	chatService.broadcast(businessId, {
		type: 'whatsapp:flow_state_updated',
		businessId,
		channel,
		phone: cleanContact,
		flowState: null
	});

	return json({ success: true });
};
