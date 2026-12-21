import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

const checkoutSchema = z.object({
	businessId: z.string().trim().min(1),
	priceId: z.string().trim().min(1),
	notes: z.string().trim().max(300).optional()
});

export const POST: RequestHandler = async ({ request, locals, url }) => {
	const body = await request.json().catch(() => ({}));
	const parsed = checkoutSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos para iniciar el pago.' },
			{ status: 400 }
		);
	}

	const access = await requireBusinessApiAccess(locals, parsed.data.businessId, 'billing');
	if (!access.ok) return access.response;

	const { subscriptionCheckoutService } = getServices();
	try {
		const payment = await subscriptionCheckoutService.createCheckoutOrder({
			businessId: access.activeBusiness.id,
			actorUserId: locals.user!.id,
			actorEmail: locals.user!.email,
			priceId: parsed.data.priceId,
			notes: parsed.data.notes,
			originUrl: process.env.ORIGIN || url.origin
		});
		return json({ success: true, payment }, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo generar la orden de pago.' },
			{ status: 400 }
		);
	}
};
