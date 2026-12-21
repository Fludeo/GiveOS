import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, phone, channel = 'whatsapp' } = body;

	if (!businessId || !phone) {
		return json({ error: 'businessId y phone son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const { chatService } = getServices();
	await chatService.clearChatHistory(businessId, phone, channel);

	return json({ success: true });
};
