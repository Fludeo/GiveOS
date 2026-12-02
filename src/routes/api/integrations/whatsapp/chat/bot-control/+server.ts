import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const { businessId, contactId, paused, channel = 'whatsapp' } = body;

	if (!businessId || !contactId || typeof paused !== 'boolean') {
		return json({ error: 'businessId, contactId y paused (boolean) son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const { chatService } = getServices();
	const result = await chatService.setSessionBotPaused(businessId, contactId, paused, channel);

	return json({
		success: true,
		...result
	});
};
