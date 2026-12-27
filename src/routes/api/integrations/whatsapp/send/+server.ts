import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, to, text, channel = 'whatsapp' } = body;

	if (!businessId || !to || !text?.trim()) {
		return json({ error: 'businessId, to y text son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const { chatService } = getServices();
	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};
	try {
		const sentMessage = await chatService.sendMessage(
			businessId,
			to,
			text.trim(),
			channel,
			false,
			actor
		);
		return json({ success: true, message: sentMessage });
	} catch (e: any) {
		console.error('[API Chat Send] Error:', e);
		return json({ error: e.message || 'Error al enviar mensaje' }, { status: 500 });
	}
};
