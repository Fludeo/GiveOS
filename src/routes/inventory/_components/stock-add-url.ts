export function sanitizeReturnTo(
	raw: string | null | undefined,
	fallback = '/inventory/stock'
): string {
	if (!raw) return fallback;
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
		return fallback;
	}
	return trimmed;
}

export function buildAddStockUrl(opts: {
	itemId?: string | null;
	qty?: number | null;
	tab?: 'intake' | 'batches';
	returnTo?: string | null;
	businessId?: string | null;
}): string {
	const params = new URLSearchParams();
	if (opts.itemId) {
		params.set('item', opts.itemId);
	}
	if (typeof opts.qty === 'number' && Number.isFinite(opts.qty) && opts.qty > 0) {
		params.set('qty', String(Number(opts.qty.toFixed(2))));
	}
	if (opts.tab === 'batches') {
		params.set('tab', 'batches');
	}
	if (opts.returnTo) {
		const safeReturn = sanitizeReturnTo(opts.returnTo, '');
		if (safeReturn && safeReturn !== '/inventory/stock') {
			params.set('returnTo', safeReturn);
		}
	}
	if (opts.businessId) {
		params.set('business', opts.businessId);
	}
	const qs = params.toString();
	return qs ? `/inventory/stock/add?${qs}` : '/inventory/stock/add';
}
