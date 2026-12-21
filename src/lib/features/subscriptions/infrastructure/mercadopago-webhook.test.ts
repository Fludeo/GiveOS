import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyMercadoPagoWebhookSignature } from './mercadopago-webhook';

describe('verifyMercadoPagoWebhookSignature', () => {
	const secret = 'mp_test_webhook_secret_123';

	it('validates a correctly signed x-signature header', () => {
		const ts = '1742505638683';
		const dataId = '987654321';
		const requestId = 'req-abc-123';
		const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
		const v1 = createHmac('sha256', secret).update(manifest).digest('hex');

		const result = verifyMercadoPagoWebhookSignature({
			xSignature: `ts=${ts},v1=${v1}`,
			xRequestId: requestId,
			dataId,
			secret
		});

		expect(result.valid).toBe(true);
	});

	it('rejects tampered signature or mismatched dataId', () => {
		const ts = '1742505638683';
		const requestId = 'req-abc-123';
		const manifest = `id:987654321;request-id:${requestId};ts:${ts};`;
		const v1 = createHmac('sha256', secret).update(manifest).digest('hex');

		const result = verifyMercadoPagoWebhookSignature({
			xSignature: `ts=${ts},v1=${v1}`,
			xRequestId: requestId,
			dataId: '111111111',
			secret
		});

		expect(result.valid).toBe(false);
		expect(result.reason).toBe('signature_mismatch');
	});

	it('rejects missing headers or non-hex v1', () => {
		expect(
			verifyMercadoPagoWebhookSignature({
				xSignature: null,
				xRequestId: 'req-1',
				dataId: '123',
				secret
			}).valid
		).toBe(false);

		expect(
			verifyMercadoPagoWebhookSignature({
				xSignature: 'ts=123,v1=not-hex!',
				xRequestId: 'req-1',
				dataId: '123',
				secret
			}).valid
		).toBe(false);
	});
});
