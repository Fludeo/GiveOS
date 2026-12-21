import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const businessId = body.businessId;
	const isLogout = Boolean(body.isLogout);

	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, 'integrations');
	if (!access.ok) return access.response;

	const { zernioWhatsAppAdapter } = getServices();
	await zernioWhatsAppAdapter.disconnect(businessId);

	return json({ success: true });
};
