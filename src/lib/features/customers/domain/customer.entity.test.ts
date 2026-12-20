import { describe, expect, it } from 'vitest';
import {
	generateNextCustomerCode,
	getPhoneLastDigits,
	matchesCustomerQuery,
	normalizeCustomerPhone,
	phonesMatchCustomer
} from './customer.entity';

describe('customer.entity', () => {
	it('normalizes phone numbers to digits only', () => {
		expect(normalizeCustomerPhone('+54 9 11 4567-8901')).toBe('5491145678901');
		expect(normalizeCustomerPhone('(011) 15-2233-4455')).toBe('0111522334455');
		expect(normalizeCustomerPhone(null)).toBe('');
		expect(normalizeCustomerPhone('')).toBe('');
	});

	it('extracts last N digits safely', () => {
		expect(getPhoneLastDigits('+54 9 11 4567-8901', 4)).toBe('8901');
		expect(getPhoneLastDigits('123', 4)).toBe('123');
		expect(getPhoneLastDigits('', 4)).toBe('');
	});

	it('generates next sequential CLI code', () => {
		expect(generateNextCustomerCode([])).toBe('CLI-001');
		expect(generateNextCustomerCode(['CLI-001', 'CLI-009', 'CLI-004'])).toBe('CLI-010');
		expect(generateNextCustomerCode(['cli-012'])).toBe('CLI-013');
	});

	it('matches customer queries by name, code, phone digits, or mixed query', () => {
		const customer = {
			name: 'María José Pérez',
			code: 'CLI-007',
			phone: '+54 9 11 5555-3456',
			phoneNormalized: '5491155553456'
		};

		expect(matchesCustomerQuery(customer, 'maria')).toBe(true);
		expect(matchesCustomerQuery(customer, 'perez')).toBe(true);
		expect(matchesCustomerQuery(customer, 'CLI-007')).toBe(true);
		expect(matchesCustomerQuery(customer, '3456')).toBe(true);
		expect(matchesCustomerQuery(customer, 'Maria 3456')).toBe(true);
		expect(matchesCustomerQuery(customer, 'Juan 3456')).toBe(false);
		expect(matchesCustomerQuery(customer, '9999')).toBe(false);
		expect(matchesCustomerQuery(customer, '+54 9 11 5555-3456')).toBe(true);
		expect(matchesCustomerQuery(customer, '(11) 5555-3456')).toBe(true);
		expect(matchesCustomerQuery(customer, '541155553456')).toBe(true);
	});

	it('matches phones across international and Argentine mobile prefix variants', () => {
		expect(phonesMatchCustomer('5491155553456', '541155553456')).toBe(true);
		expect(phonesMatchCustomer('+54 9 11 5555-3456', '1155553456')).toBe(true);
		expect(phonesMatchCustomer('5491155553456', '5491199990000')).toBe(false);
		expect(phonesMatchCustomer('', '1155553456')).toBe(false);
	});
});
