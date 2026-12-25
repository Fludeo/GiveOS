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

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function toValidDate(date: Date | string | number | null | undefined): Date | null {
	if (date === null || date === undefined || date === '') return null;
	if (date instanceof Date) {
		return isValid(date) ? date : null;
	}
	if (typeof date === 'string') {
		const trimmed = date.trim();
		if (!trimmed) return null;
		const dateOnlyMatch = trimmed.match(DATE_ONLY_REGEX);
		if (dateOnlyMatch) {
			const year = Number(dateOnlyMatch[1]);
			const month = Number(dateOnlyMatch[2]);
			const day = Number(dateOnlyMatch[3]);
			const local = new Date(year, month - 1, day, 12, 0, 0, 0);
			return isValid(local) ? local : null;
		}
		const normalized = trimmed.includes(' ') && !trimmed.includes('T')
			? trimmed.replace(' ', 'T')
			: trimmed;
		const parsed = new Date(normalized);
		return isValid(parsed) ? parsed : null;
	}
	const d = new Date(date);
	return isValid(d) ? d : null;
}

function capitalize(str: string): string {
	if (!str) return str;
	return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Formatea una fecha/hora de forma relativa y descriptiva en español natural,
 * omitiendo el año cuando corresponde al año en curso:
 * - "Hoy, 13:00 hs" / "Hoy"
 * - "Mañana, 16:00 hs" / "Mañana"
 * - "Ayer, 18:30 hs" / "Ayer"
 * - "Vie 5 dic, 13:00 hs" (próximos 6 días)
 * - "14 dic, 13:00 hs" (mismo año)
 * - "14 may 2025, 13:00 hs" (otro año)
 */
export function formatSmartDateTime(
	date: Date | string | number | null | undefined,
	options?: { fallback?: string; includeTime?: boolean; now?: Date }
): string {
	const fallback = options?.fallback ?? 'Sin horario pactado';
	const includeTime = options?.includeTime ?? true;
	const d = toValidDate(date);
	if (!d) return fallback;

	const timeSuffix = includeTime ? `, ${format(d, 'HH:mm')} hs` : '';
	const now = options?.now ?? new Date();

	const diffDays = differenceInCalendarDays(d, now);
	if (diffDays === 0 && (options?.now ? true : isToday(d))) {
		return `Hoy${timeSuffix}`;
	}
	if (diffDays === 1 && (options?.now ? true : isTomorrow(d))) {
		return `Mañana${timeSuffix}`;
	}
	if (diffDays === -1 && (options?.now ? true : isYesterday(d))) {
		return `Ayer${timeSuffix}`;
	}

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
 * Formatea solo la fecha de forma amigable sin incluir el año actual:
 * - "Hoy", "Mañana", "Ayer"
 * - "Vie 28 dic" (próximos 6 días)
 * - "14 dic" (mismo año)
 * - "14 may 2025" (otro año)
 */
export function formatSmartDate(
	date: Date | string | number | null | undefined,
	options?: { fallback?: string; now?: Date }
): string {
	return formatSmartDateTime(date, {
		fallback: options?.fallback ?? 'Sin fecha',
		includeTime: false,
		now: options?.now
	});
}

/**
 * Timestamp compacto para listados de conversaciones:
 * - Hoy: "14:30"
 * - Ayer: "Ayer"
 * - Últimos 6 días: "Lun"
 * - Mismo año: "14 dic"
 * - Otro año: "14 dic 25"
 */
export function formatConversationTime(
	date: Date | string | number | null | undefined,
	now?: Date
): string {
	const d = toValidDate(date);
	if (!d) return '';
	const ref = now ?? new Date();
	const diffDays = differenceInCalendarDays(d, ref);
	if (diffDays === 0) return format(d, 'HH:mm');
	if (diffDays === -1) return 'Ayer';
	if (diffDays < -1 && diffDays >= -6) {
		return capitalize(format(d, 'EEE', { locale: es }).replace(/\./g, ''));
	}
	if (isSameYear(d, ref)) {
		return format(d, 'd MMM', { locale: es }).replace(/\./g, '');
	}
	return format(d, 'd MMM yy', { locale: es }).replace(/\./g, '');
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

/**
 * Formato largo de fecha sin hora para tooltips (`title`).
 * Ej: "Viernes 5 de diciembre de 2026"
 */
export function formatFullDate(
	date: Date | string | number | null | undefined,
	fallback = 'Sin fecha'
): string {
	const d = toValidDate(date);
	if (!d) return fallback;
	return capitalize(format(d, "EEEE d 'de' MMMM 'de' yyyy", { locale: es }));
}
