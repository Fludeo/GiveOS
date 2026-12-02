import {
	differenceInCalendarDays,
	format,
	formatDistanceToNow,
	isSameYear,
	isToday,
	isTomorrow,
	isValid,
	isYesterday
} from 'date-fns';
import { es } from 'date-fns/locale';

function toValidDate(date: Date | string | number | null | undefined): Date | null {
	if (date === null || date === undefined || date === '') return null;
	const d = date instanceof Date ? date : new Date(date);
	return isValid(d) ? d : null;
}

function capitalize(str: string): string {
	if (!str) return str;
	return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Formatea una fecha/hora de forma relativa y descriptiva en español natural:
 * - "Hoy, 13:00 hs"
 * - "Mañana, 16:00 hs"
 * - "Ayer, 18:30 hs"
 * - "Vie 5 dic, 13:00 hs" (próximos 6 días)
 * - "14 dic, 13:00 hs" (mismo año)
 * - "14 may 2025, 13:00 hs" (otro año)
 */
export function formatSmartDateTime(
	date: Date | string | number | null | undefined,
	options?: { fallback?: string; includeTime?: boolean }
): string {
	const fallback = options?.fallback ?? 'Sin horario pactado';
	const includeTime = options?.includeTime ?? true;
	const d = toValidDate(date);
	if (!d) return fallback;

	const timeSuffix = includeTime ? `, ${format(d, 'HH:mm')} hs` : '';
	const now = new Date();

	if (isToday(d)) {
		return `Hoy${timeSuffix}`;
	}
	if (isTomorrow(d)) {
		return `Mañana${timeSuffix}`;
	}
	if (isYesterday(d)) {
		return `Ayer${timeSuffix}`;
	}

	const diffDays = differenceInCalendarDays(d, now);
	if (diffDays > 1 && diffDays <= 6) {
		const weekdayAndDate = capitalize(
			format(d, 'EEE d MMM', { locale: es }).replace(/\./g, '')
		);
		return `${weekdayAndDate}${timeSuffix}`;
	}

	if (isSameYear(d, now)) {
		const dayAndMonth = format(d, 'd MMM', { locale: es }).replace(/\./g, '');
		return `${dayAndMonth}${timeSuffix}`;
	}

	const fullShort = format(d, 'd MMM yyyy', { locale: es }).replace(/\./g, '');
	return `${fullShort}${timeSuffix}`;
}

/**
 * Devuelve la distancia relativa en español (ej: "hace 5 minutos", "en 2 días").
 */
export function formatRelativeDistance(
	date: Date | string | number | null | undefined,
	fallback = ''
): string {
	const d = toValidDate(date);
	if (!d) return fallback;
	return formatDistanceToNow(d, { addSuffix: true, locale: es });
}

/**
 * Formato largo descriptivo ideal para tooltips (`title`).
 * Ej: "Viernes 5 de diciembre de 2026 · 13:00 hs"
 */
export function formatFullDateTime(
	date: Date | string | number | null | undefined,
	fallback = 'Sin horario pactado'
): string {
	const d = toValidDate(date);
	if (!d) return fallback;
	return capitalize(format(d, "EEEE d 'de' MMMM 'de' yyyy '·' HH:mm 'hs'", { locale: es }));
}
