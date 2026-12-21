import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'integrations');
	if (!access.ok) return access.response;

	try {
		const { zernioWhatsAppAdapter } = getServices();
		const result = await zernioWhatsAppAdapter.checkSandboxSession(businessId);
		return json({ success: true, ...result });
	} catch (err: any) {
		console.error('[API Zernio Sandbox Status] Error:', err);
		return json(
			{ error: err?.message || 'No se pudo verificar el estado de la sesión sandbox' },
			{ status: 500 }
		);
	}
};
