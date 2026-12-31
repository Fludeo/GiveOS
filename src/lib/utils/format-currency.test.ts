import { describe, expect, it } from 'vitest';
import { formatCurrency } from './format-currency';

describe('formatCurrency', () => {
	it('formats positive and zero amounts with default symbol and decimals', () => {
		expect(formatCurrency(12500)).toBe('$12.500');
		expect(formatCurrency(0)).toBe('$0');
	});

	it('handles negative amounts cleanly with sign before currency symbol', () => {
		expect(formatCurrency(-1500)).toBe('-$1.500');
		expect(formatCurrency(-250.5, 'US$', { decimals: 2, space: true })).toBe('-US$ 250,50');
	});

	it('supports custom symbols, decimals, and spacing', () => {
		expect(formatCurrency(1999.5, 'US$', { decimals: 2 })).toBe('US$1.999,50');
		expect(formatCurrency(4200, '€', { space: true })).toBe('€ 4.200');
	});

	it('falls back to zero for non-finite values', () => {
		expect(formatCurrency(Number.NaN)).toBe('$0');
		expect(formatCurrency(Number.POSITIVE_INFINITY, 'US$')).toBe('US$0');
	});
});
