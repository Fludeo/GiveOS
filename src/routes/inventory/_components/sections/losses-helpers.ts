import type {
	StockLoss,
	StockLossReason,
	StockLossSource
} from '#lib/features/items/domain/stock-loss.entity';
import { formatSmartDateTime } from '#lib/utils/format-date';

export const SOURCE_OPTIONS: Array<{ value: 'all' | StockLossSource; label: string }> = [
	{ value: 'all', label: 'Todos' },
	{ value: 'manual', label: 'Manual' },
	{ value: 'auto_expiry', label: 'Vencimiento automático' },
	{ value: 'production_surplus', label: 'Sobrante producción' },
	{ value: 'order_cancellation', label: 'Cancelación' }
];

export const SOURCE_LABELS: Record<StockLossSource, string> = {
	manual: 'Manual',
	auto_expiry: 'Vencimiento automático',
	production_surplus: 'Sobrante producción',
	order_cancellation: 'Cancelación'
};

export const SOURCE_BADGE_CLASSES: Record<StockLossSource, string> = {
	manual: 'border-border bg-muted/60 text-foreground',
	auto_expiry:
		'border-rose-500/40 bg-gradient-to-r from-amber-500/15 to-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold',
	production_surplus: 'border-secondary/35 bg-secondary/10 text-secondary',
	order_cancellation: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400'
};

export const REASON_BADGE_CLASSES: Record<StockLossReason, string> = {
	expired: 'border-destructive/30 bg-destructive/10 text-destructive',
	damaged: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400',
	production_error: 'border-orange-500/35 bg-orange-500/10 text-orange-700 dark:text-orange-400',
	production_surplus: 'border-secondary/35 bg-secondary/10 text-secondary',
	leftover: 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-400',
	quality: 'border-purple-500/35 bg-purple-500/10 text-purple-700 dark:text-purple-400',
	other: 'border-border bg-muted text-muted-foreground'
};

export function toIsoDate(value: Date | string): string {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? '' : value.toISOString();
	}
	return typeof value === 'string' ? value : '';
}

export function formatDateTimeAR(value: Date | string): string {
	return formatSmartDateTime(value, { fallback: '' });
}

export function hasBackdatedExpiry(loss: StockLoss): boolean {
	if (loss.source !== 'auto_expiry') return false;
	const occurredMs = new Date(loss.occurredAt).getTime();
	const createdMs = new Date(loss.createdAt).getTime();
	if (!Number.isFinite(occurredMs) || !Number.isFinite(createdMs)) return false;
	return Math.abs(createdMs - occurredMs) >= 60_000;
}

export function getLossSourceTooltip(
	loss: StockLoss,
	isBackdatedExpiry: boolean,
	expiredAtLabel: string,
	recordedAtLabel: string
): string | undefined {
	if (isBackdatedExpiry) return `Venció el ${expiredAtLabel} · Registrado el ${recordedAtLabel}`;
	if (loss.source === 'auto_expiry') return 'Descarte automático al vencimiento del lote';
	return undefined;
}
