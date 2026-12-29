import crypto from 'node:crypto';
import Zernio from '@zernio/node';
import { ZERNIO_API_KEY, ZERNIO_WEBHOOK_SECRET } from '$app/env/private';

let cachedClient: Zernio | null = null;
let cachedKey: string | null = null;

export function getZernioApiKey(): string {
	return (ZERNIO_API_KEY || process.env.ZERNIO_API_KEY || '').trim();
}

export function isZernioConfigured(): boolean {
	return getZernioApiKey().length > 0;
}

export function getZernioClient(): Zernio {
	const apiKey = getZernioApiKey();
	if (!apiKey) {
		throw new Error(
			'ZERNIO_API_KEY no está configurada. Agrega tu API key de Zernio en las variables de entorno.'
		);
	}

	if (!cachedClient || cachedKey !== apiKey) {
		cachedClient = new Zernio({ apiKey });
		cachedKey = apiKey;
	}

	return cachedClient;
}

/**
 * Valida la firma HMAC-SHA256 del webhook de Zernio (`X-Zernio-Signature`)
 * contra el body crudo de la petición usando `ZERNIO_WEBHOOK_SECRET`.
 * Si `ZERNIO_WEBHOOK_SECRET` no está configurado, permite el paso en entornos de prueba
 * registrando una advertencia.
 */
export function verifyZernioWebhookSignature(
	rawBody: string,
	signatureHeader: string | null
): boolean {
	const secret = (ZERNIO_WEBHOOK_SECRET || process.env.ZERNIO_WEBHOOK_SECRET || '').trim();
	if (!secret) {
		if (process.env.NODE_ENV === 'production') {
			console.error(
				'[Zernio] ZERNIO_WEBHOOK_SECRET no configurado en producción; rechazando webhook sin firma.'
			);
			return false;
		}
		console.warn(
			'[Zernio] ZERNIO_WEBHOOK_SECRET no configurado; omitiendo verificación HMAC del webhook en entorno no productivo.'
		);
		return true;
	}

	if (!signatureHeader) {
		return false;
	}

	// Soportar tanto hex puro como prefijo "sha256=<hex>"
	const provided = signatureHeader.trim().replace(/^sha256=/i, '');
	const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

	const providedBuf = Buffer.from(provided, 'utf8');
	const expectedBuf = Buffer.from(expected, 'utf8');

	if (providedBuf.length !== expectedBuf.length) {
		return false;
	}

	return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
