import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { getServices } from '#lib/server/container';
import { requireSuperAdmin } from '#lib/server/superadmin';

const approvePaymentSchema = z.object({
	action: z.literal('approve_payment'),
	paymentId: z.string().trim().min(1),
	reason: z.string().trim().max(200).optional()
});

export const GET: RequestHandler = async ({ locals }) => {
	requireSuperAdmin(locals);
	const { subscriptionRepository } = getServices();
	const [payments, auditLogs] = await Promise.all([
		subscriptionRepository.listRecentPaymentsAdmin(50),
		subscriptionRepository.listRecentAuditLogs(50)
	]);
	return json({ success: true, payments, auditLogs });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const adminUser = requireSuperAdmin(locals);
	const body = await request.json().catch(() => ({}));
	const parsed = approvePaymentSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
			{ status: 400 }
		);
	}

	const { subscriptionCheckoutService } = getServices();
	try {
		const payment = await subscriptionCheckoutService.approveAndApplyPayment(
			parsed.data.paymentId,
			adminUser.id,
			parsed.data.reason ?? 'Aprobado manualmente desde SuperAdmin'
		);
		return json({ success: true, payment });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'No se pudo aprobar el pago.' },
			{ status: 400 }
		);
	}
};
