import { createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifyMercadoPagoSignatureInput {
	xSignature: string | null;
	xRequestId: string | null;
	dataId: string | null;
	secret: string;
}

export interface VerifyMercadoPagoSignatureResult {
	valid: boolean;
	reason?: string;
}

export function verifyMercadoPagoWebhookSignature(
	input: VerifyMercadoPagoSignatureInput
): VerifyMercadoPagoSignatureResult {
	const secret = input.secret.trim();
	if (!secret) {
		return { valid: false, reason: 'missing_secret' };
	}
	if (!input.xSignature || !input.xRequestId || !input.dataId) {
		return { valid: false, reason: 'missing_headers_or_data_id' };
	}

	let ts: string | null = null;
	let v1: string | null = null;
	for (const part of input.xSignature.split(',')) {
		const eqIdx = part.indexOf('=');
		if (eqIdx <= 0) continue;
		const key = part.slice(0, eqIdx).trim();
		const value = part.slice(eqIdx + 1).trim();
		if (key === 'ts') ts = value;
		if (key === 'v1') v1 = value;
	}

	if (!ts || !v1 || !/^[0-9a-f]+$/i.test(v1)) {
		return { valid: false, reason: 'invalid_signature_format' };
	}

	const manifest = `id:${input.dataId};request-id:${input.xRequestId};ts:${ts};`;
	const expectedHex = createHmac('sha256', secret).update(manifest).digest('hex');

	const expectedBuf = Buffer.from(expectedHex, 'hex');
	const receivedBuf = Buffer.from(v1.toLowerCase(), 'hex');
	if (expectedBuf.length !== receivedBuf.length) {
		return { valid: false, reason: 'signature_length_mismatch' };
	}

	if (!timingSafeEqual(expectedBuf, receivedBuf)) {
		return { valid: false, reason: 'signature_mismatch' };
	}

	return { valid: true };
}
