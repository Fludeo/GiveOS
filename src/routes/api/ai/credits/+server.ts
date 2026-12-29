import { dev } from '$app/env';
import { json, type RequestHandler } from '@sveltejs/kit';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const access = await requireBusinessApiAccess(locals, businessId, [
		'settings',
		'assistant',
		'agents'
	]);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const { aiCreditsService } = getServices();
	const summary = await aiCreditsService.getMonthlyAiCreditsSummary(activeBusiness.id);

	return json({
		success: true,
		summary
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!dev) {
		return json(
			{ error: 'Operación solo disponible en entorno de desarrollo.' },
			{ status: 403 }
		);
	}
	const body = await request.json().catch(() => ({}));
	const businessId = typeof body?.businessId === 'string' ? body.businessId : null;
	const action = body?.action;

	if (action !== 'reset') {
		return json({ error: 'Acción no válida' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'settings');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	const { aiCreditsService } = getServices();
	const summary = await aiCreditsService.resetMonthlyAiCredits(activeBusiness.id);

	return json({
		success: true,
		summary
	});
};
