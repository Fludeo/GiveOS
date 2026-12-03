import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServices } from '#lib/server/container';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const rawSlug = url.searchParams.get('slug') ?? '';
	const excludeBusinessId = url.searchParams.get('excludeBusinessId');

	const { businessService } = getServices();

	// Si se envía excludeBusinessId, validar que el negocio pertenezca al usuario autenticado
	let safeExcludeBusinessId: string | null = null;
	if (excludeBusinessId) {
		const memberships = await businessService.listUserBusinesses(locals.user.id);
		if (memberships.some((m) => m.business.id === excludeBusinessId)) {
			safeExcludeBusinessId = excludeBusinessId;
		}
	}

	const result = await businessService.checkSlugAvailability(rawSlug, safeExcludeBusinessId);
	return json(result, {
		headers: {
			'Cache-Control': 'no-store'
		}
	});
};
