export interface Customer {
	id: string;
	businessId: string;
	code: string;
	name: string;
	phone: string;
	phoneNormalized: string;
	email: string | null;
	notes: string | null;
	userId?: string | null;
	metadata?: Record<string, unknown>;
	createdAt: Date;
	updatedAt: Date;
}

export interface CustomerStats {
	ordersCount: number;
	totalSpent: number;
	lastOrderAt: Date | null;
}

export interface CustomerWithStats extends Customer {
	ordersCount: number;
	totalSpent: number;
	lastOrderAt: Date | null;
}

export interface CreateCustomerInput {
	businessId: string;
	name: string;
	phone?: string | null;
	email?: string | null;
	notes?: string | null;
	userId?: string | null;
	metadata?: Record<string, unknown>;
}

export interface UpdateCustomerInput {
	name?: string;
	phone?: string | null;
	email?: string | null;
	notes?: string | null;
	userId?: string | null;
	metadata?: Record<string, unknown>;
}

/**
 * Extrae únicamente los dígitos de un teléfono para búsqueda y comparación consistente.
 */
export function normalizeCustomerPhone(phone: string | null | undefined): string {
	if (!phone) return '';
	return String(phone).replace(/\D/g, '');
}

/**
 * Compara dos números de teléfono normalizados (maneja prefijos internacionales, '9' móvil de AR y sufijos).
 */
export function phonesMatchCustomer(a: string | null | undefined, b: string | null | undefined): boolean {
	const d1 = normalizeCustomerPhone(a);
	const d2 = normalizeCustomerPhone(b);
	if (!d1 || !d2) return false;
	if (d1 === d2) return true;
	if (d1.length >= 7 && d2.length >= 7 && (d1.endsWith(d2) || d2.endsWith(d1))) {
		return true;
	}
	if (d1.length >= 8 && d2.length >= 8) {
		const compareLen = Math.min(10, Math.min(d1.length, d2.length));
		if (d1.slice(-compareLen) === d2.slice(-compareLen)) {
			return true;
		}
	}
	return false;
}

/**
 * Devuelve las últimas N cifras del teléfono normalizado (útil para desambiguación).
 */
export function getPhoneLastDigits(phone: string | null | undefined, count = 4): string {
	const norm = normalizeCustomerPhone(phone);
	if (!norm) return '';
	const safeCount = Math.max(1, Math.floor(count));
	return norm.length <= safeCount ? norm : norm.slice(-safeCount);
}

/**
 * Genera el siguiente código correlativo de cliente (`CLI-001`, `CLI-002`, ...).
 */
export function generateNextCustomerCode(existingCodes: string[]): string {
	const prefix = 'CLI';
	const regex = /^CLI-(\d+)$/i;
	let maxNumber = 0;

	for (const code of existingCodes) {
		const match = code.trim().match(regex);
		if (match) {
			const num = parseInt(match[1], 10);
			if (Number.isFinite(num) && num > maxNumber) {
				maxNumber = num;
			}
		}
	}

	return `${prefix}-${String(maxNumber + 1).padStart(3, '0')}`;
}

function normalizeTextForSearch(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim();
}

/**
 * Verifica si un cliente coincide con una búsqueda por nombre (sin tildes), código o dígitos del teléfono.
 */
export function matchesCustomerQuery(
	customer: Pick<Customer, 'name' | 'code' | 'phone' | 'phoneNormalized'>,
	query: string
): boolean {
	const trimmed = query.trim();
	if (!trimmed) return true;

	const normQuery = normalizeTextForSearch(trimmed);
	const normName = normalizeTextForSearch(customer.name);
	const normCode = normalizeTextForSearch(customer.code);

	if (normName.includes(normQuery) || normCode.includes(normQuery)) {
		return true;
	}

	const textOnly = normalizeTextForSearch(trimmed)
		.replace(/[^a-z\s]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const queryDigits = normalizeCustomerPhone(trimmed);

	if (textOnly && queryDigits.length >= 2) {
		const phoneNorm = customer.phoneNormalized || normalizeCustomerPhone(customer.phone);
		const digitsMatch =
			phoneNorm.includes(queryDigits) ||
			(queryDigits.length >= 7 && phonesMatchCustomer(phoneNorm, queryDigits));
		return normName.includes(textOnly) && digitsMatch;
	}

	if (queryDigits.length >= 2) {
		const phoneNorm = customer.phoneNormalized || normalizeCustomerPhone(customer.phone);
		if (
			phoneNorm.includes(queryDigits) ||
			(queryDigits.length >= 7 && phonesMatchCustomer(phoneNorm, queryDigits))
		) {
			return true;
		}
	}

	return false;
}
