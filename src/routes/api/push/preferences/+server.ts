import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	let body: {
		endpoint?: string;
		notifyOrders?: boolean;
		notifyMessages?: boolean;
		notifyOnlyPausedMessages?: boolean;
		topicPreferences?: Record<string, boolean>;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Payload JSON inválido' }, { status: 400 });
	}

	if (!body.endpoint) {
		return json({ error: 'Endpoint requerido.' }, { status: 400 });
	}

	const pushService = getPushNotificationService();
	const updated = await pushService.updatePreferences(locals.user.id, body.endpoint, {
		notifyOrders: body.notifyOrders,
		notifyMessages: body.notifyMessages,
		notifyOnlyPausedMessages: body.notifyOnlyPausedMessages,
		topicPreferences: body.topicPreferences
	});

	if (!updated) {
		return json({ error: 'Suscripción no encontrada para este dispositivo.' }, { status: 404 });
	}

	return json({
		ok: true,
		notifyOrders: updated.notifyOrders,
		notifyMessages: updated.notifyMessages,
		notifyOnlyPausedMessages: updated.notifyOnlyPausedMessages,
		topicPreferences: updated.topicPreferences
	});
};
