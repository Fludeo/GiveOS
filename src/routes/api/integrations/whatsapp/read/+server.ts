import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, messageKey, messageId, messageIds, phone, channel = 'whatsapp' } = body;

	if (!businessId || (!messageKey && !phone && !messageId && (!messageIds || messageIds.length === 0))) {
		return json(
			{ error: 'businessId y al menos uno de (phone, messageKey, messageId, messageIds) son requeridos' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const { chatService } = getServices();

	if (phone || (messageIds && messageIds.length > 0)) {
		const ok = await chatService.markSessionAsRead(businessId, phone || '', messageIds, channel);
		return json({ success: ok });
	}

	const ok = await chatService.markAsRead(businessId, messageKey, messageId, channel);

	return json({ success: ok });
};
