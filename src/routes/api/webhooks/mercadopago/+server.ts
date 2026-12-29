import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { verifyMercadoPagoWebhookSignature } from '#lib/features/subscriptions/infrastructure/mercadopago-webhook';

export const POST: RequestHandler = async ({ request, url }) => {
	const body = (await request.json().catch(() => ({}))) as Record<string, any>;

	const xSignature = request.headers.get('x-signature');
	const xRequestId = request.headers.get('x-request-id');
	const dataId =
		url.searchParams.get('data.id') ||
		url.searchParams.get('id') ||
		(body?.data?.id !== undefined && body?.data?.id !== null ? String(body.data.id) : null);
	const topic = String(
		url.searchParams.get('type') ||
			url.searchParams.get('topic') ||
			body?.type ||
			body?.topic ||
			''
	).trim();

	const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim() || '';
	if (secret) {
		const check = verifyMercadoPagoWebhookSignature({
			xSignature,
			xRequestId,
			dataId,
			secret
		});
		if (!check.valid) {
			console.warn('[mercadopago webhook] Firma inválida:', check.reason);
			return json({ error: 'Invalid webhook signature' }, { status: 401 });
		}
	} else if (
		process.env.NODE_ENV === 'production' &&
		process.env.MERCADOPAGO_ALLOW_UNSIGNED_WEBHOOKS !== 'true'
	) {
		console.error(
			'[mercadopago webhook] MERCADOPAGO_WEBHOOK_SECRET no configurado en producción; rechazando notificación.'
		);
		return json({ error: 'Webhook secret not configured' }, { status: 500 });
	}

	const { mercadoPagoGateway, subscriptionCheckoutService } = getServices();
	if (!mercadoPagoGateway || !dataId) {
		return json({ ok: true, ignored: true });
	}

	try {
		if (topic === 'payment') {
			const mpPayment = await mercadoPagoGateway.getPayment(dataId);
			await subscriptionCheckoutService.handleMercadoPagoPaymentEvent(mpPayment);
		} else if (topic === 'subscription_preapproval') {
			const preapproval = await mercadoPagoGateway.getPreapproval(dataId);
			await subscriptionCheckoutService.handleMercadoPagoPreapprovalEvent(preapproval);
		} else if (topic === 'subscription_authorized_payment') {
			const authPay = await mercadoPagoGateway.getAuthorizedPayment(dataId);
			await subscriptionCheckoutService.handleMercadoPagoAuthorizedPaymentEvent(authPay);
		}

		return json({ ok: true });
	} catch (err) {
		console.error('[mercadopago webhook] Error procesando notificación:', err);
		return json({ error: 'Webhook processing failed' }, { status: 500 });
	}
};
