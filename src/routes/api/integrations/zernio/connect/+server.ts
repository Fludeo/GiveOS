import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { FeatureLockedError } from '#lib/features/subscriptions/application/entitlement.service';
import { signZernioConnectState } from '#lib/features/integrations/zernio/infrastructure/zernio-connect-state';

export const POST: RequestHandler = async ({ request, url, locals }) => {
	const body = await request.json().catch(() => ({}));
	const businessId = body.businessId as string | undefined;
	const onboarding: 'business_app' | 'api' =
		body.onboarding === 'api' ? 'api' : 'business_app';

	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'integrations');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const origin = (process.env.ORIGIN || url.origin).replace(/\/+$/, '');
	const state = signZernioConnectState({
		businessId: activeBusiness.id,
		userId: locals.user!.id
	});
	const redirectUrl = `${origin}/api/integrations/zernio/callback?businessId=${encodeURIComponent(activeBusiness.id)}&state=${encodeURIComponent(state)}`;

	try {
		const { zernioWhatsAppAdapter, entitlementService } = getServices();
		const isAlreadyConnected = Boolean(
			activeBusiness.settings?.integrations?.whatsapp?.zernioAccountId
		);
		if (!isAlreadyConnected) {
			await entitlementService.assertLimit(businessId, 'maxMessagingChannels', 0);
		}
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
		if (err instanceof FeatureLockedError) {
			return json(
				{ error: err.message, code: 'FEATURE_LOCKED', featureKey: err.featureKey },
				{ status: 403 }
			);
		}
		console.error('[API Zernio Connect] Error:', err);
		return json(
			{ error: err?.message || 'No se pudo iniciar la conexión con Zernio' },
			{ status: 500 }
		);
	}
};
