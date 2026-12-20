export const BOT_MANUAL_PAUSE_DEFAULT_MINUTES = 30;
export const BOT_MANUAL_PAUSE_MIN_MINUTES = 0;
export const BOT_MANUAL_PAUSE_MAX_MINUTES = 240;

export const DEFAULT_BOT_PAUSE_TIMEZONE = 'America/Argentina/Buenos_Aires';

export type BotPauseMode = 'minutes' | 'end_of_day';

function getLocalWallClockParts(
	date: Date,
	timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(date);

	const getNum = (type: Intl.DateTimeFormatPartTypes, fallback = 0): number => {
		const raw = parts.find((p) => p.type === type)?.value;
		const parsed = raw ? Number(raw) : Number.NaN;
		return Number.isFinite(parsed) ? parsed : fallback;
	};

	const rawHour = getNum('hour');
	return {
		year: getNum('year', date.getUTCFullYear()),
		month: getNum('month', date.getUTCMonth() + 1),
		day: getNum('day', date.getUTCDate()),
		hour: rawHour === 24 ? 0 : rawHour,
		minute: getNum('minute'),
		second: getNum('second')
	};
}

/**
 * Calcula el instante UTC correspondiente al fin del día actual (23:59:59.999)
 * en la zona horaria del negocio.
 */
export function computeEndOfDayInTimezone(
	now: Date = new Date(),
	timeZone?: string | null
): Date {
	const tz = timeZone?.trim() || DEFAULT_BOT_PAUSE_TIMEZONE;
	try {
		const localNow = getLocalWallClockParts(now, tz);
		const targetWallUtcMs = Date.UTC(
			localNow.year,
			localNow.month - 1,
			localNow.day,
			23,
			59,
			59,
			999
		);

		let candidateMs = targetWallUtcMs;
		for (let i = 0; i < 2; i++) {
			const candidateLocal = getLocalWallClockParts(new Date(candidateMs), tz);
			const candidateWallUtcMs = Date.UTC(
				candidateLocal.year,
				candidateLocal.month - 1,
				candidateLocal.day,
				candidateLocal.hour,
				candidateLocal.minute,
				candidateLocal.second,
				999
			);
			const diff = targetWallUtcMs - candidateWallUtcMs;
			if (diff === 0) break;
			candidateMs += diff;
		}

		if (candidateMs <= now.getTime()) {
			return new Date(now.getTime() + 60_000);
		}
		return new Date(candidateMs);
	} catch {
		const fallback = new Date(now);
		fallback.setHours(23, 59, 59, 999);
		if (fallback.getTime() <= now.getTime()) {
			return new Date(now.getTime() + 60_000);
		}
		return fallback;
	}
}

export function resolveBotPauseUntil(
	mode: BotPauseMode,
	options?: {
		durationMinutes?: number;
		now?: Date;
		timeZone?: string | null;
	}
): Date {
	const now = options?.now ?? new Date();
	if (mode === 'minutes') {
		const raw = options?.durationMinutes ?? BOT_MANUAL_PAUSE_DEFAULT_MINUTES;
		const mins = Number.isFinite(raw) ? Math.max(1, Math.round(raw)) : BOT_MANUAL_PAUSE_DEFAULT_MINUTES;
		return new Date(now.getTime() + mins * 60_000);
	}
	return computeEndOfDayInTimezone(now, options?.timeZone);
}

export function isBotPauseActive(
	session: { botPaused?: boolean | null; botPausedUntil?: Date | string | null } | null | undefined,
	now: Date = new Date()
): { active: boolean; expired: boolean } {
	if (!session?.botPaused) {
		return { active: false, expired: false };
	}

	if (session.botPausedUntil) {
		const until =
			session.botPausedUntil instanceof Date
				? session.botPausedUntil
				: new Date(session.botPausedUntil);
		if (!Number.isNaN(until.getTime()) && until.getTime() <= now.getTime()) {
			return { active: false, expired: true };
		}
	}

	return { active: true, expired: false };
}
