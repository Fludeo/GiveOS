export const DELIVERY_METHOD_TYPES = ['pickup', 'delivery', 'shipping', 'custom'] as const;
export type DeliveryMethodType = (typeof DELIVERY_METHOD_TYPES)[number];

export const DELIVERY_METHOD_COST_MODES = ['free', 'fixed', 'to_coordinate'] as const;
export type DeliveryMethodCostMode = (typeof DELIVERY_METHOD_COST_MODES)[number];

export interface DeliveryMethodTypeMeta {
	label: string;
	shortLabel: string;
	description: string;
	defaultRequiresAddress: boolean;
	defaultCostMode: DeliveryMethodCostMode;
	locationLabel: string;
	locationPlaceholder: string;
}

export const DELIVERY_METHOD_TYPE_META: Record<DeliveryMethodType, DeliveryMethodTypeMeta> = {
	pickup: {
		label: 'Retiro en local',
		shortLabel: 'Retiro',
		description: 'El cliente retira su pedido por tu dirección o punto de entrega.',
		defaultRequiresAddress: false,
		defaultCostMode: 'free',
		locationLabel: 'Dirección / punto de retiro',
		locationPlaceholder: 'Ej. Av. Corrientes 1234, Lun–Sáb 9 a 18 hs'
	},
	delivery: {
		label: 'Envío a domicilio',
		shortLabel: 'Domicilio',
		description: 'Entrega propia o con cadetería dentro de tu zona de cobertura.',
		defaultRequiresAddress: true,
		defaultCostMode: 'to_coordinate',
		locationLabel: 'Zona de cobertura',
		locationPlaceholder: 'Ej. CABA y GBA Norte (radio 10 km)'
	},
	shipping: {
		label: 'Envío por correo / transporte',
		shortLabel: 'Correo',
		description: 'Despacho por correo, encomienda o transporte a todo el país.',
		defaultRequiresAddress: true,
		defaultCostMode: 'to_coordinate',
		locationLabel: 'Transportes / alcance',
		locationPlaceholder: 'Ej. Correo Argentino / Andreani a todo el país'
	},
	custom: {
		label: 'Personalizado',
		shortLabel: 'Otro',
		description: 'Modalidad de entrega personalizada (ej. punto de encuentro, evento).',
		defaultRequiresAddress: false,
		defaultCostMode: 'to_coordinate',
		locationLabel: 'Ubicación o zona',
		locationPlaceholder: 'Ej. Punto de encuentro a coordinar'
	}
};

export interface DeliveryMethod {
	id: string;
	type: DeliveryMethodType;
	name: string;
	enabled: boolean;
	costMode: DeliveryMethodCostMode;
	cost?: number | null;
	requiresAddress: boolean;
	locationOrZone?: string;
	instructions?: string;
}

export const PAYMENT_METHOD_TYPES = [
	'bank_transfer',
	'payment_link',
	'mercadopago_checkout',
	'cash',
	'custom'
] as const;
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

export const PAYMENT_CONFIRMATION_MODES = ['manual', 'automatic'] as const;
export type PaymentConfirmationMode = (typeof PAYMENT_CONFIRMATION_MODES)[number];

export const PAYMENT_CONFIRMATION_LABELS: Record<PaymentConfirmationMode, string> = {
	manual: 'Comprobación manual',
	automatic: 'Confirmación automática'
};

export interface PaymentMethodTypeMeta {
	label: string;
	shortLabel: string;
	description: string;
	defaultConfirmationMode: PaymentConfirmationMode;
	confirmationModeLocked: boolean;
	confirmationNote: string;
	futureFlowHint?: string;
}

export const PAYMENT_METHOD_TYPE_META: Record<PaymentMethodType, PaymentMethodTypeMeta> = {
	bank_transfer: {
		label: 'Transferencia bancaria',
		shortLabel: 'Transferencia',
		description: 'Transferencia directa a tu CBU, CVU o Alias.',
		defaultConfirmationMode: 'manual',
		confirmationModeLocked: true,
		confirmationNote:
			'Los pagos por transferencia siempre requieren verificación manual del comprobante antes de confirmar el pedido.'
	},
	payment_link: {
		label: 'Link de pago',
		shortLabel: 'Link de pago',
		description: 'Cobro online mediante un enlace de pago.',
		defaultConfirmationMode: 'automatic',
		confirmationModeLocked: true,
		confirmationNote:
			'El pedido se confirma automáticamente al acreditarse el pago.',
		futureFlowHint: 'Queda listo para conectar tu flujo automático de link de pago más adelante.'
	},
	mercadopago_checkout: {
		label: 'Checkout Mercado Pago',
		shortLabel: 'Mercado Pago',
		description: 'Checkout integrado de Mercado Pago / Mercado Libre.',
		defaultConfirmationMode: 'automatic',
		confirmationModeLocked: true,
		confirmationNote:
			'El pedido se confirma automáticamente al acreditarse el pago en Mercado Pago.',
		futureFlowHint:
			'Queda listo para conectar tu flujo automático de Checkout Mercado Pago / Mercado Libre más adelante.'
	},
	cash: {
		label: 'Efectivo',
		shortLabel: 'Efectivo',
		description: 'Pago en efectivo al retirar o recibir el pedido.',
		defaultConfirmationMode: 'manual',
		confirmationModeLocked: true,
		confirmationNote:
			'Los pagos en efectivo siempre se confirman de forma manual al cobrar el pedido.'
	},
	custom: {
		label: 'Personalizado',
		shortLabel: 'Otro',
		description: 'Otro medio de pago definido por tu negocio.',
		defaultConfirmationMode: 'manual',
		confirmationModeLocked: false,
		confirmationNote: 'Puedes elegir si este medio requiere comprobación manual o confirmación automática.'
	}
};

export interface BankTransferDetails {
	alias?: string;
	cbuCvu?: string;
	accountHolder?: string;
	bankName?: string;
}

export interface PaymentMethod {
	id: string;
	type: PaymentMethodType;
	name: string;
	enabled: boolean;
	confirmationMode: PaymentConfirmationMode;
	bankDetails?: BankTransferDetails;
	instructions?: string;
}

export const DEFAULT_DELIVERY_METHODS: DeliveryMethod[] = [
	{
		id: 'pickup',
		type: 'pickup',
		name: 'Retiro en local',
		enabled: true,
		costMode: 'free',
		requiresAddress: false
	},
	{
		id: 'delivery',
		type: 'delivery',
		name: 'Envío a domicilio',
		enabled: true,
		costMode: 'to_coordinate',
		requiresAddress: true
	},
	{
		id: 'shipping',
		type: 'shipping',
		name: 'Envío por correo / transporte',
		enabled: false,
		costMode: 'to_coordinate',
		requiresAddress: true
	}
];

export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
	{
		id: 'bank_transfer',
		type: 'bank_transfer',
		name: 'Transferencia bancaria',
		enabled: true,
		confirmationMode: 'manual'
	},
	{
		id: 'payment_link',
		type: 'payment_link',
		name: 'Link de pago',
		enabled: false,
		confirmationMode: 'automatic'
	},
	{
		id: 'mercadopago_checkout',
		type: 'mercadopago_checkout',
		name: 'Checkout Mercado Pago',
		enabled: false,
		confirmationMode: 'automatic'
	},
	{
		id: 'cash',
		type: 'cash',
		name: 'Efectivo',
		enabled: true,
		confirmationMode: 'manual'
	}
];

export function slugifyMethodName(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}

function isValidDeliveryMethodType(value: unknown): value is DeliveryMethodType {
	return (
		typeof value === 'string' && (DELIVERY_METHOD_TYPES as readonly string[]).includes(value)
	);
}

function isValidDeliveryMethodCostMode(value: unknown): value is DeliveryMethodCostMode {
	return (
		typeof value === 'string' &&
		(DELIVERY_METHOD_COST_MODES as readonly string[]).includes(value)
	);
}

function isValidPaymentMethodType(value: unknown): value is PaymentMethodType {
	return (
		typeof value === 'string' && (PAYMENT_METHOD_TYPES as readonly string[]).includes(value)
	);
}

function sanitizeOptionalText(value: unknown, maxLength: number): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	return trimmed.slice(0, maxLength);
}

function sanitizeBankDetails(raw: unknown): BankTransferDetails | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const src = raw as Record<string, unknown>;
	const alias = sanitizeOptionalText(src.alias, 80);
	const cbuCvu = sanitizeOptionalText(src.cbuCvu, 60);
	const accountHolder = sanitizeOptionalText(src.accountHolder, 100);
	const bankName = sanitizeOptionalText(src.bankName, 80);

	if (!alias && !cbuCvu && !accountHolder && !bankName) {
		return undefined;
	}

	return {
		...(alias ? { alias } : {}),
		...(cbuCvu ? { cbuCvu } : {}),
		...(accountHolder ? { accountHolder } : {}),
		...(bankName ? { bankName } : {})
	};
}

/**
 * Resuelve la regla de confirmación de pedido garantizando las invariantes de negocio:
 * - `bank_transfer` y `cash`: siempre `'manual'`.
 * - `payment_link` y `mercadopago_checkout`: siempre `'automatic'`.
 * - `custom`: configurable entre `'manual'` (default) y `'automatic'`.
 */
export function resolvePaymentConfirmationMode(
	type: PaymentMethodType,
	requestedMode?: unknown
): PaymentConfirmationMode {
	const meta = PAYMENT_METHOD_TYPE_META[type];
	if (meta.confirmationModeLocked) {
		return meta.defaultConfirmationMode;
	}
	return requestedMode === 'automatic' ? 'automatic' : 'manual';
}

export function normalizeDeliveryMethod(raw: unknown): DeliveryMethod | null {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;
	const name = typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '';
	if (!name) return null;

	const type: DeliveryMethodType = isValidDeliveryMethodType(item.type) ? item.type : 'custom';
	const meta = DELIVERY_METHOD_TYPE_META[type];

	const rawId = typeof item.id === 'string' ? item.id.trim() : '';
	const id = rawId || slugifyMethodName(name) || `delivery-${Date.now()}`;

	const costMode: DeliveryMethodCostMode = isValidDeliveryMethodCostMode(item.costMode)
		? item.costMode
		: meta.defaultCostMode;

	let cost: number | undefined;
	if (costMode === 'fixed') {
		const parsedCost = typeof item.cost === 'number' ? item.cost : Number(item.cost);
		cost = Number.isFinite(parsedCost) && parsedCost >= 0 ? Number(parsedCost.toFixed(2)) : 0;
	}

	const requiresAddress =
		typeof item.requiresAddress === 'boolean'
			? item.requiresAddress
			: meta.defaultRequiresAddress;

	const locationOrZone = sanitizeOptionalText(item.locationOrZone, 200);
	const instructions = sanitizeOptionalText(item.instructions, 300);

	return {
		id,
		type,
		name,
		enabled: item.enabled !== false,
		costMode,
		...(cost !== undefined ? { cost } : {}),
		requiresAddress,
		...(locationOrZone ? { locationOrZone } : {}),
		...(instructions ? { instructions } : {})
	};
}

export function normalizePaymentMethod(raw: unknown): PaymentMethod | null {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;
	const name = typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '';
	if (!name) return null;

	const type: PaymentMethodType = isValidPaymentMethodType(item.type) ? item.type : 'custom';
	const rawId = typeof item.id === 'string' ? item.id.trim() : '';
	const id = rawId || slugifyMethodName(name) || `payment-${Date.now()}`;

	const confirmationMode = resolvePaymentConfirmationMode(type, item.confirmationMode);
	const bankDetails = type === 'bank_transfer' ? sanitizeBankDetails(item.bankDetails) : undefined;
	const instructions = sanitizeOptionalText(item.instructions, 300);

	return {
		id,
		type,
		name,
		enabled: item.enabled !== false,
		confirmationMode,
		...(bankDetails ? { bankDetails } : {}),
		...(instructions ? { instructions } : {})
	};
}

function deduplicateIds<T extends { id: string }>(items: T[]): T[] {
	const seen = new Set<string>();
	return items.map((item) => {
		let uniqueId = item.id;
		let suffix = 2;
		while (seen.has(uniqueId)) {
			uniqueId = `${item.id}-${suffix++}`;
		}
		seen.add(uniqueId);
		return uniqueId === item.id ? item : { ...item, id: uniqueId };
	});
}

export function sanitizeDeliveryMethods(rawList: unknown[]): DeliveryMethod[] {
	const normalized = rawList
		.map((item) => normalizeDeliveryMethod(item))
		.filter((m): m is DeliveryMethod => m !== null);
	return deduplicateIds(normalized);
}

export function sanitizePaymentMethods(rawList: unknown[]): PaymentMethod[] {
	const normalized = rawList
		.map((item) => normalizePaymentMethod(item))
		.filter((m): m is PaymentMethod => m !== null);
	return deduplicateIds(normalized);
}

export function getEffectiveDeliveryMethods(
	settings?: { deliveryMethods?: DeliveryMethod[] } | null
): DeliveryMethod[] {
	if (Array.isArray(settings?.deliveryMethods)) {
		return sanitizeDeliveryMethods(settings.deliveryMethods);
	}
	return DEFAULT_DELIVERY_METHODS.map((m) => ({ ...m }));
}

export function getEffectivePaymentMethods(
	settings?: { paymentMethods?: PaymentMethod[] } | null
): PaymentMethod[] {
	if (Array.isArray(settings?.paymentMethods)) {
		return sanitizePaymentMethods(settings.paymentMethods);
	}
	return DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m }));
}

export function getEnabledDeliveryMethods(
	settings?: { deliveryMethods?: DeliveryMethod[] } | null
): DeliveryMethod[] {
	return getEffectiveDeliveryMethods(settings).filter((m) => m.enabled);
}

export function getEnabledPaymentMethods(
	settings?: { paymentMethods?: PaymentMethod[] } | null
): PaymentMethod[] {
	return getEffectivePaymentMethods(settings).filter((m) => m.enabled);
}

export function formatDeliveryCostLabel(
	method: Pick<DeliveryMethod, 'costMode' | 'cost'>,
	currencySymbol = '$'
): string {
	if (method.costMode === 'free') return 'Gratis';
	if (method.costMode === 'fixed') {
		const amount = typeof method.cost === 'number' && Number.isFinite(method.cost) ? method.cost : 0;
		const formatted = new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
			maximumFractionDigits: 2
		}).format(amount);
		return `${currencySymbol}${formatted}`;
	}
	return 'A coordinar';
}

export function formatBankDetailsSummary(details?: BankTransferDetails): string {
	if (!details) return '';
	const parts: string[] = [];
	if (details.alias) parts.push(`Alias: ${details.alias}`);
	if (details.cbuCvu) parts.push(`CBU/CVU: ${details.cbuCvu}`);
	if (details.accountHolder) parts.push(`Titular: ${details.accountHolder}`);
	if (details.bankName) parts.push(`Banco: ${details.bankName}`);
	return parts.join(' · ');
}

export function formatDeliveryMethodsForBot(
	methods: DeliveryMethod[],
	currencySymbol = '$'
): string {
	const enabled = methods.filter((m) => m.enabled);
	if (enabled.length === 0) return '';
	return enabled
		.map((m) => {
			const details: string[] = [formatDeliveryCostLabel(m, currencySymbol)];
			if (m.requiresAddress) details.push('requiere dirección');
			if (m.locationOrZone) details.push(m.locationOrZone);
			if (m.instructions) details.push(m.instructions);
			return `${m.name} (${details.join(' · ')})`;
		})
		.join(' | ');
}

export function formatPaymentMethodsForBot(methods: PaymentMethod[]): string {
	const enabled = methods.filter((m) => m.enabled);
	if (enabled.length === 0) return '';
	return enabled
		.map((m) => {
			const confirmationLabel =
				m.confirmationMode === 'automatic'
					? 'confirmación automática de pedido'
					: 'comprobación manual';
			const details: string[] = [confirmationLabel];
			if (m.type === 'bank_transfer') {
				const bankSummary = formatBankDetailsSummary(m.bankDetails);
				if (bankSummary) details.push(bankSummary);
			}
			if (m.instructions) details.push(m.instructions);
			return `${m.name} (${details.join(' · ')})`;
		})
		.join(' | ');
}
