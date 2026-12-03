import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	let body: { endpoint?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Payload JSON inválido' }, { status: 400 });
	}

	if (!body.endpoint) {
		return json({ error: 'Endpoint requerido.' }, { status: 400 });
	}

	const pushService = getPushNotificationService();
	await pushService.removeSubscription(locals.user.id, body.endpoint);
	return json({ ok: true });
};
