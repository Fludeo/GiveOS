import type { MrpPreorderItemInput } from '#lib/features/production/domain/mrp-engine';
import { formatSmartDate } from '#lib/utils/format-date';

export interface MrpPreorderDisplayRow extends MrpPreorderItemInput {
	productName: string;
	orderNumber: string;
}

export function formatNum(n: number): string {
	return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(n);
}

export function formatMoney(n: number): string {
	return new Intl.NumberFormat('es-AR', {
		style: 'currency',
		currency: 'ARS',
		maximumFractionDigits: 0
	}).format(n);
}

export function formatShortDate(d: Date | string | null | undefined): string {
	return formatSmartDate(d, { fallback: 'Sin fecha' });
}
