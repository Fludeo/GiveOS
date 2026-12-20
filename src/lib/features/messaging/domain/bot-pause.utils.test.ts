import { describe, expect, it } from 'vitest';
import {
	BOT_MANUAL_PAUSE_DEFAULT_MINUTES,
	computeEndOfDayInTimezone,
	isBotPauseActive,
	resolveBotPauseUntil
} from './bot-pause.utils';

describe('bot-pause.utils', () => {
	describe('isBotPauseActive', () => {
		it('retorna inactivo cuando botPaused es false o null', () => {
			expect(isBotPauseActive(null)).toEqual({ active: false, expired: false });
			expect(isBotPauseActive({ botPaused: false, botPausedUntil: null })).toEqual({
				active: false,
				expired: false
			});
		});

		it('retorna activo cuando botPaused es true y botPausedUntil es null (legacy)', () => {
			expect(isBotPauseActive({ botPaused: true, botPausedUntil: null })).toEqual({
				active: true,
				expired: false
			});
		});

		it('retorna activo cuando botPausedUntil está en el futuro', () => {
			const now = new Date('2026-12-20T15:00:00.000Z');
			const future = new Date('2026-12-20T15:30:00.000Z');
			expect(isBotPauseActive({ botPaused: true, botPausedUntil: future }, now)).toEqual({
				active: true,
				expired: false
			});
		});

		it('retorna expirado cuando botPausedUntil ya pasó o es igual a now', () => {
			const now = new Date('2026-12-20T15:30:00.000Z');
			expect(
				isBotPauseActive(
					{ botPaused: true, botPausedUntil: new Date('2026-12-20T15:29:59.000Z') },
					now
				)
			).toEqual({ active: false, expired: true });

			expect(isBotPauseActive({ botPaused: true, botPausedUntil: now }, now)).toEqual({
				active: false,
				expired: true
			});
		});
	});

	describe('resolveBotPauseUntil', () => {
		it('calcula minutos correctamente y usa el default cuando se omite', () => {
			const now = new Date('2026-12-20T12:00:00.000Z');
			const defaultUntil = resolveBotPauseUntil('minutes', { now });
			expect(defaultUntil.getTime() - now.getTime()).toBe(
				BOT_MANUAL_PAUSE_DEFAULT_MINUTES * 60_000
			);

			const customUntil = resolveBotPauseUntil('minutes', { durationMinutes: 15, now });
			expect(customUntil.getTime() - now.getTime()).toBe(15 * 60_000);
		});
	});

	describe('computeEndOfDayInTimezone', () => {
		it('calcula 23:59:59.999 en UTC', () => {
			const now = new Date('2026-12-20T14:15:00.000Z');
			const eod = computeEndOfDayInTimezone(now, 'UTC');
			expect(eod.toISOString()).toBe('2026-12-20T23:59:59.999Z');
		});

		it('calcula 23:59:59.999 en America/Argentina/Buenos_Aires (UTC-3)', () => {
			// 2026-12-21T01:30:00.000Z equivale a 2026-12-20 22:30:00 en Buenos Aires (-03:00)
			const now = new Date('2026-12-21T01:30:00.000Z');
			const eod = computeEndOfDayInTimezone(now, 'America/Argentina/Buenos_Aires');
			// 23:59:59.999 ART = 02:59:59.999Z del día siguiente
			expect(eod.toISOString()).toBe('2026-12-21T02:59:59.999Z');
		});
	});
});
