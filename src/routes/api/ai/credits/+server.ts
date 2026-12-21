import { json, type RequestHandler } from '@sveltejs/kit';
import {
	getMonthlyAiCreditsSummary,
	resetMonthlyAiCredits
} from '#lib/features/ai/application/ai-credits.service';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const access = await requireBusinessApiAccess(locals, businessId, [
		'settings',
		'assistant',
		'agents'
	]);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const summary = await getMonthlyAiCreditsSummary(activeBusiness.id);

	return json({
		success: true,
		summary
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const businessId = typeof body?.businessId === 'string' ? body.businessId : null;
	const action = body?.action;

	if (action !== 'reset') {
		return json({ error: 'Acción no válida' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'settings');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	const summary = await resetMonthlyAiCredits(activeBusiness.id);

	return json({
		success: true,
		summary
	});
};
