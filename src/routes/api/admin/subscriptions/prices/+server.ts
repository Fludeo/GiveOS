import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
	PAYMENT_PROVIDERS,
	SUBSCRIPTION_BILLING_MODES
} from '#lib/features/subscriptions/domain/subscription.entity';
import { getServices } from '#lib/server/container';
import { requireSuperAdmin } from '#lib/server/superadmin';

const createPriceSchema = z.object({
	productId: z.string().trim().min(1),
	countryCode: z.string().trim().min(2).max(10),
	currency: z.string().trim().min(3).max(5),
	provider: z.enum(PAYMENT_PROVIDERS),
	billingMode: z.enum(SUBSCRIPTION_BILLING_MODES),
	durationDays: z.number().int().min(1).nullable().optional(),
	unitAmountCents: z.number().int().min(0),
	externalPriceId: z.string().trim().nullable().optional()
});

export const POST: RequestHandler = async ({ request, locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const body = await request.json().catch(() => ({}));
	const parsed = createPriceSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos de precio inválidos.' },
			{ status: 400 }
		);
	}

	const { subscriptionCatalogService } = getServices();
	try {
		const price = await subscriptionCatalogService.createPriceVersion(adminUser.id, {
			productId: parsed.data.productId,
			countryCode: parsed.data.countryCode,
			currency: parsed.data.currency,
			provider: parsed.data.provider,
			billingMode: parsed.data.billingMode,
			durationDays: parsed.data.durationDays ?? null,
			unitAmountCents: parsed.data.unitAmountCents,
			externalPriceId: parsed.data.externalPriceId ?? null
		});
		return json({ success: true, price }, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo crear la versión de precio.' },
			{ status: 400 }
		);
	}
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const body = await request.json().catch(() => ({}));
	const priceId = typeof body?.priceId === 'string' ? body.priceId.trim() : '';
	if (!priceId) {
		return json({ error: 'priceId es requerido.' }, { status: 400 });
	}

	const { subscriptionCatalogService } = getServices();
	try {
		await subscriptionCatalogService.archivePrice(adminUser.id, priceId);
		return json({ success: true });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo archivar el precio.' },
			{ status: 400 }
		);
	}
};
