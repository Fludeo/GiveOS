import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const businessId = body.businessId as string | undefined;
	const onboarding: 'business_app' | 'api' =
		body.onboarding === 'api' ? 'api' : 'business_app';

	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessId);

	const origin = (process.env.ORIGIN || url.origin).replace(/\/+$/, '');
	const redirectUrl = `${origin}/api/integrations/zernio/callback?businessId=${encodeURIComponent(businessId)}`;

	try {
		const { zernioWhatsAppAdapter } = getServices();
		const result = await zernioWhatsAppAdapter.startHostedConnect({
			businessId,
			redirectUrl,
			onboarding,
			brandName: activeBusiness.name || 'GiveOS',
			primaryColor: '#16A34A'
		});

		return json({
			success: true,
			authUrl: result.authUrl,
			profileId: result.profileId
		});
	} catch (err: any) {
		console.error('[API Zernio Connect] Error:', err);
		return json(
			{ error: err?.message || 'No se pudo iniciar la conexión con Zernio' },
			{ status: 500 }
		);
	}
};
