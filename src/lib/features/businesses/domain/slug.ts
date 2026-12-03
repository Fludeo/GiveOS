export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 48;

export const RESERVED_SLUGS = new Set([
	'www',
	'app',
	'api',
	'admin',
	'staging',
	'stage',
	'dev',
	'test',
	'demo',
	'beta',
	'alpha',
	'mail',
	'email',
	'smtp',
	'imap',
	'pop',
	'ftp',
	'cdn',
	'static',
	'assets',
	'media',
	'files',
	'auth',
	'login',
	'logout',
	'register',
	'signup',
	'signin',
	'dashboard',
	'orders',
	'inventory',
	'settings',
	'onboarding',
	'messages',
	'assistant',
	'integrations',
	'ui-design',
	'health-check',
	'status',
	'support',
	'help',
	'docs',
	'blog',
	'about',
	'pricing',
	'terms',
	'privacy',
	'billing',
	'webhooks',
	'mcp',
	'giveo',
	'giveos',
	'root',
	'system',
	's',
	't',
	'p'
]);

const VALID_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Convierte un nombre comercial (ej. "Pastelería Doña María!") en un slug válido
 * para subdominio ("pasteleria-dona-maria").
 */
export function slugifyBusinessName(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, SLUG_MAX_LENGTH)
		.replace(/-+$/g, '');
}

/**
 * Sanitiza la entrada mientras el usuario escribe manualmente su slug.
 * Permite un guión final temporal mientras escribe espacios o separadores.
 */
export function sanitizeSlugInput(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[\s_]+/g, '-')
		.replace(/[^a-z0-9-]/g, '')
		.replace(/-{2,}/g, '-')
		.replace(/^-+/, '')
		.slice(0, SLUG_MAX_LENGTH);
}

export interface SlugValidationResult {
	valid: boolean;
	normalized: string;
	reason: 'valid' | 'invalid' | 'reserved';
	error: string | null;
}

export function validateBusinessSlug(rawSlug: string): SlugValidationResult {
	const normalized = rawSlug.trim().toLowerCase();

	if (!normalized) {
		return {
			valid: false,
			normalized,
			reason: 'invalid',
			error: 'El enlace de tu página es obligatorio.'
		};
	}

	if (normalized.length < SLUG_MIN_LENGTH) {
		return {
			valid: false,
			normalized,
			reason: 'invalid',
			error: `Debe tener al menos ${SLUG_MIN_LENGTH} caracteres.`
		};
	}

	if (normalized.length > SLUG_MAX_LENGTH) {
		return {
			valid: false,
			normalized,
			reason: 'invalid',
			error: `No puede superar los ${SLUG_MAX_LENGTH} caracteres.`
		};
	}

	if (!VALID_SLUG_REGEX.test(normalized)) {
		return {
			valid: false,
			normalized,
			reason: 'invalid',
			error: 'Solo letras minúsculas, números y guiones intermedios (sin empezar ni terminar con guión).'
		};
	}

	if (RESERVED_SLUGS.has(normalized)) {
		return {
			valid: false,
			normalized,
			reason: 'reserved',
			error: 'Este nombre está reservado por el sistema. Elegí otro.'
		};
	}

	return {
		valid: true,
		normalized,
		reason: 'valid',
		error: null
	};
}

export interface SlugAvailabilityResult {
	available: boolean;
	normalized: string;
	reason: 'available' | 'invalid' | 'reserved' | 'taken';
	message: string;
	suggestion?: string;
}
