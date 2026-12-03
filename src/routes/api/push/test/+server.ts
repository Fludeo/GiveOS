import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	let businessId: string | null = null;
	try {
		const body = (await request.json()) as { businessId?: string };
		businessId = body.businessId ?? null;
	} catch {
		// Body opcional
	}

	const pushService = getPushNotificationService();
	try {
		const result = await pushService.sendTestNotification(locals.user.id, businessId);
		return json({ ok: true, ...result });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo enviar la notificación de prueba.' },
			{ status: 400 }
		);
	}
};
