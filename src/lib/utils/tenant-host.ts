import { RESERVED_SLUGS } from '#lib/features/businesses/domain/slug';

export const PUBLIC_ROOT_DOMAIN = 'giveo.net';

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const SINGLE_LABEL_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Extrae el slug de subdominio si el hostname corresponde a una tienda pública:
 * - `mi-tienda.giveo.net` -> `"mi-tienda"`
 * - `mi-tienda.staging.giveo.net` -> `"mi-tienda"`
 * - `mi-tienda.localhost` -> `"mi-tienda"`
 *
 * Devuelve `null` para el dominio raíz (`giveo.net`), `www`, `staging`, `localhost` o IPs.
 */
export function extractStorefrontSubdomain(hostname: string): string | null {
	const host = hostname.trim().toLowerCase().split(':')[0];
	if (!host || host === 'localhost' || host === PUBLIC_ROOT_DOMAIN || IPV4_REGEX.test(host)) {
		return null;
	}

	let candidate: string | null = null;

	if (host.endsWith('.localhost')) {
		candidate = host.slice(0, -'.localhost'.length);
	} else if (host.endsWith(`.${PUBLIC_ROOT_DOMAIN}`)) {
		const sub = host.slice(0, -(PUBLIC_ROOT_DOMAIN.length + 1));
		if (sub.endsWith('.staging')) {
			candidate = sub.slice(0, -'.staging'.length);
		} else {
			candidate = sub;
		}
	}

	if (!candidate || candidate.includes('.')) {
		return null;
	}

	if (!SINGLE_LABEL_REGEX.test(candidate) || RESERVED_SLUGS.has(candidate)) {
		return null;
	}

	return candidate;
}

/**
 * Construye la URL pública de la tienda según el entorno actual:
 * - Producción (`giveo.net`): `https://<slug>.giveo.net`
 * - Staging (`staging.giveo.net`): `https://staging.giveo.net/s/<slug>`
 * - Local (`localhost`): `http://localhost:<port>/s/<slug>`
 */
export function buildStorefrontUrl(slug: string, currentOrigin?: string): string {
	const cleanSlug = slug.trim().toLowerCase();
	if (!currentOrigin) {
		return `https://${cleanSlug}.${PUBLIC_ROOT_DOMAIN}`;
	}

	try {
		const parsed = new URL(currentOrigin);
		const host = parsed.hostname.toLowerCase();
		if (host === PUBLIC_ROOT_DOMAIN || host === `www.${PUBLIC_ROOT_DOMAIN}`) {
			return `https://${cleanSlug}.${PUBLIC_ROOT_DOMAIN}`;
		}
		return `${parsed.origin}/s/${cleanSlug}`;
	} catch {
		return `https://${cleanSlug}.${PUBLIC_ROOT_DOMAIN}`;
	}
}
