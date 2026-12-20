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

	const textOnly = normalizeTextForSearch(trimmed.replace(/\d+/g, ' ')).replace(/\s+/g, ' ').trim();
	const queryDigits = normalizeCustomerPhone(trimmed);

	if (textOnly && queryDigits.length >= 2) {
		const phoneNorm = customer.phoneNormalized || normalizeCustomerPhone(customer.phone);
		return normName.includes(textOnly) && phoneNorm.includes(queryDigits);
	}

	if (queryDigits.length >= 2) {
		const phoneNorm = customer.phoneNormalized || normalizeCustomerPhone(customer.phone);
		if (phoneNorm.includes(queryDigits)) {
			return true;
		}
	}

	return false;
}
