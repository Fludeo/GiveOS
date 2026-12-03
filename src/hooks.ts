import { extractStorefrontSubdomain } from '#lib/utils/tenant-host';

const BYPASS_PREFIXES = ['/api/', '/_app/', '/health-check', '/s/'];
const STATIC_ASSET_REGEX =
	/\.(?:ico|png|jpg|jpeg|webp|gif|svg|css|js|webmanifest|txt|xml|woff2?|ttf|map)$/i;

/**
 * Reescribe de forma invisible los subdominios de tiendas (`mi-tienda.giveo.net`)
 * hacia la ruta interna `/s/[slug]` manteniendo la URL limpia en el navegador.
 */
export const reroute = ({ url }: { url: URL }): string | void => {
	const slug = extractStorefrontSubdomain(url.hostname);
	if (!slug) return;

	const { pathname } = url;
	if (
		BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
		STATIC_ASSET_REGEX.test(pathname)
	) {
		return;
	}

	if (pathname === '/' || pathname === '') {
		return `/s/${slug}`;
	}

	return `/s/${slug}${pathname}`;
};
