import { json, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { verifyZernioWebhookSignature } from '#lib/features/integrations/zernio/infrastructure/zernio-client';

/**
 * Webhook receptor de eventos entrantes desde Zernio (ej. `message.received` de WhatsApp).
 * Valida la firma HMAC-SHA256 en el header `X-Zernio-Signature` contra `ZERNIO_WEBHOOK_SECRET`.
 */
export const POST: RequestHandler = async ({ request }) => {
	const rawBody = await request.text();
	const signature = request.headers.get('x-zernio-signature');

	if (!verifyZernioWebhookSignature(rawBody, signature)) {
		console.warn('[Webhook Zernio] Firma HMAC inválida.');
		return json({ error: 'Firma inválida' }, { status: 401 });
	}

	let payload: any;
	try {
		payload = JSON.parse(rawBody);
	} catch {
		return json({ error: 'JSON inválido' }, { status: 400 });
	}

	try {
		const { zernioWhatsAppAdapter } = getServices();
		const result = await zernioWhatsAppAdapter.handleIncomingWebhook(payload);
		console.log('[Webhook Zernio]', {
			event: payload?.event || payload?.type,
			accountId: payload?.account?.id || payload?.account?.accountId || payload?.data?.accountId,
			conversationId: payload?.message?.conversationId || payload?.data?.conversationId,
			handled: result.handled,
			reason: result.reason
		});
		return json({ ok: true, ...result });
	} catch (err: any) {
		console.error('[Webhook Zernio] Error procesando evento:', err);
		return json({ error: err?.message || 'Error interno procesando webhook' }, { status: 500 });
	}
};
