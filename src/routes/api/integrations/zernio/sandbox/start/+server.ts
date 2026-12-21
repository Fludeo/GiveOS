import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, phone } = body;

	if (!businessId || !phone?.trim()) {
		return json(
			{ error: 'businessId y phone (en formato E.164, ej. +54911...) son requeridos' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'integrations');
	if (!access.ok) return access.response;

	try {
		const { zernioWhatsAppAdapter } = getServices();
		const result = await zernioWhatsAppAdapter.startSandboxSession(businessId, phone.trim());
		return json({ success: true, ...result });
	} catch (err: any) {
		console.error('[API Zernio Sandbox Start] Error:', err);
		return json(
			{ error: err?.message || 'No se pudo iniciar la sesión sandbox en Zernio' },
			{ status: 500 }
		);
	}
};
