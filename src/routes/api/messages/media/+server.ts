import { json, type RequestHandler } from '@sveltejs/kit';
import { and, inArray, sql } from 'drizzle-orm';
import { getZernioApiKey } from '#lib/features/integrations/zernio/infrastructure/zernio-client';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db';
import { chatMessages } from '#lib/server/db/schema';

const BLOCKED_MEDIA_CONTENT_TYPES = [
	'application/json',
	'text/html',
	'application/javascript',
	'text/javascript'
];

function resolveUpstreamAuthHeaders(
	parsed: URL
): { headers: Record<string, string> } | { error: string; status: number } {
	if (parsed.protocol !== 'https:') {
		return { error: 'Origen no permitido', status: 400 };
	}

	const host = parsed.hostname.toLowerCase();
	if (host === 'zernio.com' || host.endsWith('.zernio.com')) {
		const apiKey = getZernioApiKey();
		if (!apiKey) {
			return { error: 'ZERNIO_API_KEY no configurada', status: 503 };
		}
		return { headers: { Authorization: `Bearer ${apiKey}` } };
	}

	return { error: 'Origen no permitido', status: 400 };
}

export const GET: RequestHandler = async ({ url, locals, request }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const rawUrl = url.searchParams.get('url')?.trim() || '';
	if (!rawUrl) {
		return json({ error: 'Parámetro url requerido' }, { status: 400 });
	}

	let parsedUrl: URL;
	try {
		parsedUrl = new URL(rawUrl);
	} catch {
		return json({ error: 'URL inválida' }, { status: 400 });
	}

	const auth = resolveUpstreamAuthHeaders(parsedUrl);
	if ('error' in auth) {
		return json({ error: auth.error }, { status: auth.status });
	}

	// Verificar que la URL pertenezca efectivamente a un mensaje de un negocio del usuario
	const { businessService } = getServices();
	const memberships = await businessService.listUserBusinesses(locals.user.id);
	const allowedBusinessIds = memberships.map((m) => m.business.id);
	if (allowedBusinessIds.length === 0) {
		return json({ error: 'Acceso denegado al archivo' }, { status: 403 });
	}

	const db = getDb();
	const [match] = await db
		.select({ id: chatMessages.id })
		.from(chatMessages)
		.where(
			and(
				inArray(chatMessages.businessId, allowedBusinessIds),
				sql`${chatMessages.rawKey}::text LIKE ${'%' + rawUrl + '%'}`
			)
		)
		.limit(1);

	if (!match) {
		return json({ error: 'Acceso denegado al archivo' }, { status: 403 });
	}

	const upstreamHeaders: Record<string, string> = { ...auth.headers };
	const rangeHeader = request.headers.get('range');
	if (rangeHeader) {
		upstreamHeaders['Range'] = rangeHeader;
	}

	const upstream = await fetch(parsedUrl.toString(), {
		headers: upstreamHeaders,
		redirect: 'manual'
	});

	if (upstream.status >= 300 && upstream.status < 400) {
		return json({ error: 'Redirección no permitida' }, { status: 403 });
	}

	if (upstream.status === 404 || upstream.status === 410) {
		return json({ error: 'Archivo expirado o no disponible' }, { status: 404 });
	}

	if (!upstream.ok && upstream.status !== 206) {
		return json({ error: 'No se pudo obtener el archivo' }, { status: upstream.status });
	}

	const contentType = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
	if (BLOCKED_MEDIA_CONTENT_TYPES.some((blocked) => contentType.startsWith(blocked))) {
		return json({ error: 'Tipo de contenido no permitido' }, { status: 403 });
	}

	const responseHeaders = new Headers();
	responseHeaders.set('Content-Type', contentType);
	responseHeaders.set('Cache-Control', 'private, max-age=3600');

	const contentLength = upstream.headers.get('content-length');
	if (contentLength) responseHeaders.set('Content-Length', contentLength);

	const contentRange = upstream.headers.get('content-range');
	if (contentRange) responseHeaders.set('Content-Range', contentRange);

	const acceptRanges = upstream.headers.get('accept-ranges');
	if (acceptRanges) responseHeaders.set('Accept-Ranges', acceptRanges);

	return new Response(upstream.body, {
		status: upstream.status,
		headers: responseHeaders
	});
};
