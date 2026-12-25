import { describe, it, expect } from 'vitest';
import {
	formatSmartDate,
	formatSmartDateTime,
	formatConversationTime,
	formatFullDate
} from './format-date';

describe('format-date helpers', () => {
	const now = new Date(2026, 11, 25, 14, 0, 0); // 25 dic 2026 14:00 local

	it('formats today, tomorrow, yesterday without year', () => {
		expect(formatSmartDate(new Date(2026, 11, 25, 9, 30), { now })).toBe('Hoy');
		expect(formatSmartDateTime(new Date(2026, 11, 25, 9, 30), { now })).toBe('Hoy, 09:30 hs');
		expect(formatSmartDate(new Date(2026, 11, 26, 18, 0), { now })).toBe('Mañana');
		expect(formatSmartDateTime(new Date(2026, 11, 26, 18, 0), { now })).toBe('Mañana, 18:00 hs');
		expect(formatSmartDate(new Date(2026, 11, 24, 11, 15), { now })).toBe('Ayer');
	});

	it('parses YYYY-MM-DD in local time without off-by-one timezone shifts', () => {
		expect(formatSmartDate('2026-12-25', { now })).toBe('Hoy');
		expect(formatSmartDate('2026-12-26', { now })).toBe('Mañana');
		expect(formatSmartDate('2026-12-24', { now })).toBe('Ayer');
	});

	it('omits year for dates in the same year and includes year for other years', () => {
		const sameYear = formatSmartDate(new Date(2026, 4, 14), { now });
		expect(sameYear).not.toContain('2026');
		expect(sameYear.toLowerCase()).toContain('14');

		const otherYear = formatSmartDate(new Date(2027, 0, 10), { now });
		expect(otherYear).toContain('2027');
	});

	it('formats conversation timestamps compactly', () => {
		expect(formatConversationTime(new Date(2026, 11, 25, 8, 5), now)).toBe('08:05');
		expect(formatConversationTime(new Date(2026, 11, 24, 21, 0), now)).toBe('Ayer');
		expect(formatConversationTime(new Date(2026, 4, 14, 10, 0), now)).not.toContain('2026');
		expect(formatConversationTime(new Date(2025, 4, 14, 10, 0), now)).toContain('25');
	});

	it('provides full date string for tooltips', () => {
		const full = formatFullDate('2026-12-25');
		expect(full).toContain('2026');
		expect(full.toLowerCase()).toContain('diciembre');
	});
});
