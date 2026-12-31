export function formatCurrency(
	amount: number,
	currencySymbol = '$',
	options?: { decimals?: number; space?: boolean }
): string {
	const decimals = options?.decimals ?? 0;
	const space = options?.space ?? false;
	const safeAmount = Number.isFinite(amount) ? amount : 0;
	const isNegative = safeAmount < 0;
	const formatted = new Intl.NumberFormat('es-AR', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	}).format(Math.abs(safeAmount));
	const sep = space ? ' ' : '';
	return `${isNegative ? '-' : ''}${currencySymbol}${sep}${formatted}`;
}
