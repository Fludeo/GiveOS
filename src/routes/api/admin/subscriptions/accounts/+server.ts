import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { getServices } from '#lib/server/container';
import { requireSuperAdmin } from '#lib/server/superadmin';

const grantPlanSchema = z.object({
	action: z.literal('grant_plan'),
	accountId: z.string().trim().min(1),
	productId: z.string().trim().min(1),
	durationDays: z.number().int().min(1).max(1095),
	amountCents: z.number().int().min(0).optional().default(0),
	currency: z.string().trim().min(3).max(5).optional(),
	reason: z.string().trim().min(2).max(200)
});

const adjustCreditsSchema = z.object({
	action: z.literal('adjust_credits'),
	accountId: z.string().trim().min(1),
	credits: z.number().int().min(1),
	reason: z.string().trim().min(2).max(200)
});

const updateOverridesSchema = z.object({
	action: z.literal('update_overrides'),
	accountId: z.string().trim().min(1),
	countryCode: z.string().trim().min(2).max(10).optional(),
	featureOverrides: z.record(z.string(), z.unknown()).nullable(),
	reason: z.string().trim().min(2).max(200)
});

const accountActionSchema = z.discriminatedUnion('action', [
	grantPlanSchema,
	adjustCreditsSchema,
	updateOverridesSchema
]);

export const GET: RequestHandler = async ({ locals }) => {
	requireSuperAdmin(locals);
	const { subscriptionRepository } = getServices();
	const accounts = await subscriptionRepository.listAdminAccountsOverview();
	return json({ success: true, accounts });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const body = await request.json().catch(() => ({}));
	const parsed = accountActionSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
			{ status: 400 }
		);
	}

	const { subscriptionCheckoutService } = getServices();
	try {
		if (parsed.data.action === 'grant_plan') {
			const payment = await subscriptionCheckoutService.grantManualPlanPeriod(
				adminUser.id,
				parsed.data
			);
			return json({ success: true, payment });
		}
		if (parsed.data.action === 'adjust_credits') {
			await subscriptionCheckoutService.adjustManualCredits(adminUser.id, parsed.data);
			return json({ success: true });
		}
		await subscriptionCheckoutService.updateAccountOverrides(adminUser.id, {
			accountId: parsed.data.accountId,
			countryCode: parsed.data.countryCode,
			featureOverrides: parsed.data.featureOverrides as Record<string, unknown> | null,
			reason: parsed.data.reason
		});
		return json({ success: true });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Error ejecutando la acción.' },
			{ status: 400 }
		);
	}
};
