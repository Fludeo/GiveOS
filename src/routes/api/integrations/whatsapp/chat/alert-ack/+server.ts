import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, contactId, channel = 'whatsapp', acknowledged = true } = body;

	if (!businessId || !contactId) {
		return json({ error: 'businessId y contactId son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const cleanContact =
		channel === 'whatsapp'
			? String(contactId).replace(/\D/g, '') || String(contactId).trim()
			: String(contactId).trim();

	const { chatService } = getServices();
	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};
	const result = await chatService.acknowledgeSessionAlert(
		businessId,
		cleanContact,
		channel,
		acknowledged !== false,
		actor
	);

	return json({ success: true, ...result });
};
