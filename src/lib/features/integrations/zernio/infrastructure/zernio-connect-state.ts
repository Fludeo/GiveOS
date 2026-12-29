import { createHmac, timingSafeEqual } from 'node:crypto';

const STATE_TTL_MS = 65 * 60 * 1000;

interface ZernioConnectStatePayload {
	businessId: string;
	userId: string;
	exp: number;
}

function getStateSecret(): string {
	return (
		process.env.BETTER_AUTH_SECRET?.trim() ||
		process.env.ZERNIO_API_KEY?.trim() ||
		'dev-zernio-state-secret'
	);
}

export function signZernioConnectState(payload: { businessId: string; userId: string }): string {
	const data: ZernioConnectStatePayload = {
		businessId: payload.businessId,
		userId: payload.userId,
		exp: Date.now() + STATE_TTL_MS
	};
	const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
	const sig = createHmac('sha256', getStateSecret()).update(encoded).digest('hex');
	return `${encoded}.${sig}`;
}

export function verifyZernioConnectState(
	token: string | null
): { businessId: string; userId: string } | null {
	if (!token) return null;
	const dotIdx = token.indexOf('.');
	if (dotIdx <= 0) return null;

	const encoded = token.slice(0, dotIdx);
	const receivedSig = token.slice(dotIdx + 1);
	if (!/^[0-9a-f]+$/i.test(receivedSig)) return null;

	const expectedSig = createHmac('sha256', getStateSecret()).update(encoded).digest('hex');
	const receivedBuf = Buffer.from(receivedSig.toLowerCase(), 'hex');
	const expectedBuf = Buffer.from(expectedSig, 'hex');
	if (receivedBuf.length !== expectedBuf.length || !timingSafeEqual(receivedBuf, expectedBuf)) {
		return null;
	}

	try {
		const parsed = JSON.parse(
			Buffer.from(encoded, 'base64url').toString('utf8')
		) as ZernioConnectStatePayload;
		if (
			!parsed ||
			typeof parsed.businessId !== 'string' ||
			typeof parsed.userId !== 'string' ||
			typeof parsed.exp !== 'number'
		) {
			return null;
		}
		if (Date.now() > parsed.exp) return null;
		return { businessId: parsed.businessId, userId: parsed.userId };
	} catch {
		return null;
	}
}
