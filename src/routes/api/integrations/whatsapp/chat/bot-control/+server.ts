import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		contactId,
		paused,
		channel = 'whatsapp',
		mode,
		durationMinutes
	} = body;

	if (!businessId || !contactId || typeof paused !== 'boolean') {
		return json({ error: 'businessId, contactId y paused (boolean) son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'messages');
	if (!access.ok) return access.response;

	const { chatService } = getServices();
	const pauseMode = mode === 'minutes' || mode === 'end_of_day' ? mode : undefined;
	const parsedDuration =
		typeof durationMinutes === 'number' && Number.isFinite(durationMinutes)
			? durationMinutes
			: undefined;
	const actor = {
		type: 'user' as const,
		userId: locals.user?.id ?? null,
		name: locals.user?.name || locals.user?.email || 'Equipo'
	};
	const result = await chatService.setSessionBotPaused(businessId, contactId, paused, channel, {
		mode: pauseMode,
		durationMinutes: parsedDuration,
		actor
	});

	return json({
		success: true,
		...result
	});
};
