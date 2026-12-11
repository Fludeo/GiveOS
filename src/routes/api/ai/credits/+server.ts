import { json, type RequestHandler } from '@sveltejs/kit';
import { getMonthlyAiCreditsSummary } from '#lib/features/ai/application/ai-credits.service';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessId);

	const summary = await getMonthlyAiCreditsSummary(activeBusiness.id);

	return json({
		success: true,
		summary
	});
};
