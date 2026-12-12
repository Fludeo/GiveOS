import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const { businessId, contactId, channel = 'whatsapp' } = body;

	if (!businessId || !contactId) {
		return json({ error: 'businessId y contactId son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const cleanContact =
		channel === 'whatsapp'
			? String(contactId).replace(/\D/g, '') || String(contactId).trim()
			: String(contactId).trim();

	const { agentFlowService, chatService } = getServices();
	await agentFlowService.saveSessionFlowState(businessId, channel, cleanContact, null);

	chatService.broadcast(businessId, {
		type: 'whatsapp:flow_state_updated',
		businessId,
		channel,
		phone: cleanContact,
		flowState: null
	});

	return json({ success: true });
};
