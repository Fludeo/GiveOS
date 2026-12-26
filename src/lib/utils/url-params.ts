import { replaceState } from '$app/navigation';

export type UrlParamValue = string | number | boolean | null | undefined;

/**
 * Lee un query param de la URL actual (seguro para SSR).
 */
export function readUrlParam(key: string): string | null {
	if (typeof window === 'undefined') return null;
	return new URL(window.location.href).searchParams.get(key);
}

/**
 * Sincroniza un subconjunto de query params con la URL actual usando `replaceState`,
 * preservando el resto de los parámetros (como `business` o `tab`) y omitiendo los
 * valores que coinciden con `defaults` o están vacíos.
 */
export function syncUrlParams(
	updates: Record<string, UrlParamValue>,
	defaults?: Record<string, UrlParamValue>
): void {
	if (typeof window === 'undefined') return;
	const current = new URL(window.location.href);
	const next = new URL(window.location.href);

	for (const [key, rawVal] of Object.entries(updates)) {
		const defVal = defaults?.[key];
		const isEmpty =
			rawVal === null ||
			rawVal === undefined ||
			rawVal === '' ||
			rawVal === false ||
			(defVal !== undefined && String(rawVal) === String(defVal));

		if (isEmpty) {
			next.searchParams.delete(key);
		} else {
			next.searchParams.set(key, rawVal === true ? '1' : String(rawVal));
		}
	}

	if (next.search === current.search) return;

	try {
		replaceState(next, {});
	} catch {
		window.history.replaceState(window.history.state, '', next);
	}
}

/**
 * Copia los query params de la URL actual (como `tab`, `business`, `horizon`, etc.)
 * a la URL `action` de un `<form use:enhance>` para evitar perder la pestaña o filtros
 * activos al enviar acciones.
 */
export function preserveActionSearchParams(action: URL): void {
	if (typeof window === 'undefined') return;
	const currentUrl = new URL(window.location.href);
	for (const [k, v] of currentUrl.searchParams.entries()) {
		if (!action.searchParams.has(k)) {
			action.searchParams.set(k, v);
		}
	}
}
