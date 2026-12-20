import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const pushService = getPushNotificationService();
	if (!pushService.isConfigured()) {
		return json(
			{ error: 'Las notificaciones push todavía no están configuradas en el servidor (VAPID).' },
			{ status: 503 }
		);
	}

	let body: {
		endpoint?: string;
		keys?: { p256dh?: string; auth?: string };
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

	if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
		return json({ error: 'Suscripción push incompleta.' }, { status: 400 });
	}

	const saved = await pushService.upsertSubscription(locals.user.id, {
		endpoint: body.endpoint,
		keys: {
			p256dh: body.keys.p256dh,
			auth: body.keys.auth
		},
		userAgent: request.headers.get('user-agent') ?? '',
		notifyOrders: body.notifyOrders,
		notifyMessages: body.notifyMessages,
		notifyOnlyPausedMessages: body.notifyOnlyPausedMessages,
		topicPreferences: body.topicPreferences
	});

	return json({
		ok: true,
		notifyOrders: saved.notifyOrders,
		notifyMessages: saved.notifyMessages,
		notifyOnlyPausedMessages: saved.notifyOnlyPausedMessages,
		topicPreferences: saved.topicPreferences
	});
};
