import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

const cancelSchema = z.object({
	businessId: z.string().trim().min(1)
});

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const parsed = cancelSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos para cancelar.' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, parsed.data.businessId, 'billing');
	if (!access.ok) return access.response;

	const { subscriptionCheckoutService } = getServices();
	try {
		const subscription = await subscriptionCheckoutService.cancelAutoRenewForBusiness(
			access.activeBusiness.id,
			locals.user!.id
		);
		return json({ success: true, subscription });
	} catch (err) {
		return json(
			{
				error:
					err instanceof Error
						? err.message
						: 'No se pudo cancelar la renovación automática.'
			},
			{ status: 400 }
		);
	}
};
