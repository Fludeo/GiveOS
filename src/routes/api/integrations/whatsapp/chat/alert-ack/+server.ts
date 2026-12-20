import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const { businessId, contactId, channel = 'whatsapp', acknowledged = true } = body;

	if (!businessId || !contactId) {
		return json({ error: 'businessId y contactId son requeridos' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const cleanContact =
		channel === 'whatsapp'
			? String(contactId).replace(/\D/g, '') || String(contactId).trim()
			: String(contactId).trim();

	const { chatService } = getServices();
	const result = await chatService.acknowledgeSessionAlert(
		businessId,
		cleanContact,
		channel,
		acknowledged !== false
	);

	return json({ success: true, ...result });
};
