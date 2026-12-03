import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const endpoint = url.searchParams.get('endpoint');
	const pushService = getPushNotificationService();
	const status = await pushService.getDeviceStatus(locals.user.id, endpoint);

	return json(status, {
		headers: { 'Cache-Control': 'no-store' }
	});
};
