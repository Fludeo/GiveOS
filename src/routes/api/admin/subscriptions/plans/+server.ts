import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { parsePlanFeatures } from '#lib/features/subscriptions/domain/plan-features';
import { SUBSCRIPTION_PRODUCT_KINDS } from '#lib/features/subscriptions/domain/subscription.entity';
import { getServices } from '#lib/server/container';
import { requireSuperAdmin } from '#lib/server/superadmin';

const saveProductSchema = z.object({
	id: z.string().trim().optional(),
	code: z.string().trim().min(2).max(40),
	kind: z.enum(SUBSCRIPTION_PRODUCT_KINDS),
	name: z.string().trim().min(2).max(80),
	description: z.string().trim().max(240).optional().default(''),
	isActive: z.boolean().optional().default(true),
	isDefaultFree: z.boolean().optional().default(false),
	sortOrder: z.number().int().optional().default(0),
	creditsAmount: z.number().int().min(0).optional().default(0),
	referenceAmountUsdCents: z.number().int().min(0).optional().default(0),
	features: z.record(z.string(), z.unknown()).optional().default({})
});

export const GET: RequestHandler = async ({ locals }) => {
	requireSuperAdmin(locals);
	const { subscriptionCatalogService } = getServices();
	const catalog = await subscriptionCatalogService.listAllProductsWithPrices();
	return json({ success: true, catalog });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const body = await request.json().catch(() => ({}));
	const parsed = saveProductSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos de plan inválidos.' },
			{ status: 400 }
		);
	}

	const { subscriptionCatalogService } = getServices();
	try {
		const product = await subscriptionCatalogService.saveProduct(adminUser.id, {
			...parsed.data,
			features: parsePlanFeatures(parsed.data.features)
		});
		return json({ success: true, product });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo guardar el plan.' },
			{ status: 400 }
		);
	}
};
