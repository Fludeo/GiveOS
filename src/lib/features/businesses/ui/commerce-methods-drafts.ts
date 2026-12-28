import {
	DELIVERY_METHOD_TYPE_META,
	PAYMENT_METHOD_TYPE_META,
	resolvePaymentConfirmationMode,
	slugifyMethodName,
	type BankTransferDetails,
	type DeliveryMethod,
	type DeliveryMethodCostMode,
	type DeliveryMethodType,
	type PaymentConfirmationMode,
	type PaymentMethod,
	type PaymentMethodType
} from '../domain/commerce-methods.entity';

export interface DeliveryDraft {
	type: DeliveryMethodType;
	name: string;
	costMode: DeliveryMethodCostMode;
	costInput: string;
	requiresAddress: boolean;
	locationOrZone: string;
	instructions: string;
}

export interface PaymentDraft {
	type: PaymentMethodType;
	name: string;
	confirmationMode: PaymentConfirmationMode;
	alias: string;
	cbuCvu: string;
	accountHolder: string;
	bankName: string;
	instructions: string;
}

export function createEmptyDeliveryDraft(type: DeliveryMethodType): DeliveryDraft {
	const meta = DELIVERY_METHOD_TYPE_META[type];
	return {
		type,
		name: type === 'custom' ? '' : meta.label,
		costMode: meta.defaultCostMode,
		costInput: '',
		requiresAddress: meta.defaultRequiresAddress,
		locationOrZone: '',
		instructions: ''
	};
}

export function deliveryMethodToDraft(method: DeliveryMethod): DeliveryDraft {
	return {
		type: method.type,
		name: method.name,
		costMode: method.costMode,
		costInput:
			method.costMode === 'fixed' && typeof method.cost === 'number'
				? String(method.cost)
				: '',
		requiresAddress: method.requiresAddress,
		locationOrZone: method.locationOrZone ?? '',
		instructions: method.instructions ?? ''
	};
}

export function createEmptyPaymentDraft(type: PaymentMethodType): PaymentDraft {
	const meta = PAYMENT_METHOD_TYPE_META[type];
	return {
		type,
		name: type === 'custom' ? '' : meta.label,
		confirmationMode: meta.defaultConfirmationMode,
		alias: '',
		cbuCvu: '',
		accountHolder: '',
		bankName: '',
		instructions: ''
	};
}

export function paymentMethodToDraft(method: PaymentMethod): PaymentDraft {
	return {
		type: method.type,
		name: method.name,
		confirmationMode: resolvePaymentConfirmationMode(method.type, method.confirmationMode),
		alias: method.bankDetails?.alias ?? '',
		cbuCvu: method.bankDetails?.cbuCvu ?? '',
		accountHolder: method.bankDetails?.accountHolder ?? '',
		bankName: method.bankDetails?.bankName ?? '',
		instructions: method.instructions ?? ''
	};
}

export function applyDeliveryTypeChange(
	draft: DeliveryDraft,
	nextType: DeliveryMethodType,
	isNew: boolean
): void {
	const prevMeta = DELIVERY_METHOD_TYPE_META[draft.type];
	const nextMeta = DELIVERY_METHOD_TYPE_META[nextType];
	draft.type = nextType;
	draft.requiresAddress = nextMeta.defaultRequiresAddress;
	draft.costMode = nextMeta.defaultCostMode;
	if (isNew && (!draft.name.trim() || draft.name.trim() === prevMeta.label)) {
		draft.name = nextType === 'custom' ? '' : nextMeta.label;
	}
}

export function applyPaymentTypeChange(
	draft: PaymentDraft,
	nextType: PaymentMethodType,
	isNew: boolean
): void {
	const prevMeta = PAYMENT_METHOD_TYPE_META[draft.type];
	const nextMeta = PAYMENT_METHOD_TYPE_META[nextType];
	draft.type = nextType;
	draft.confirmationMode = resolvePaymentConfirmationMode(nextType, draft.confirmationMode);
	if (isNew && (!draft.name.trim() || draft.name.trim() === prevMeta.label)) {
		draft.name = nextType === 'custom' ? '' : nextMeta.label;
	}
}

export function buildBankDetailsFromDraft(draft: PaymentDraft): BankTransferDetails | undefined {
	if (draft.type !== 'bank_transfer') return undefined;
	const alias = draft.alias.trim();
	const cbuCvu = draft.cbuCvu.trim();
	const accountHolder = draft.accountHolder.trim();
	const bankName = draft.bankName.trim();
	if (!alias && !cbuCvu && !accountHolder && !bankName) return undefined;
	return {
		...(alias ? { alias } : {}),
		...(cbuCvu ? { cbuCvu } : {}),
		...(accountHolder ? { accountHolder } : {}),
		...(bankName ? { bankName } : {})
	};
}

export function parseFixedCost(raw: string): number {
	const normalized = raw.replace(',', '.').trim();
	if (!normalized) return 0;
	const value = Number(normalized);
	return Number.isFinite(value) && value >= 0 ? Number(value.toFixed(2)) : 0;
}

export function generateUniqueId(
	name: string,
	fallbackPrefix: string,
	existingIds: Set<string>
): string {
	const base = slugifyMethodName(name) || `${fallbackPrefix}-${Date.now()}`;
	let candidate = base;
	let suffix = 2;
	while (existingIds.has(candidate)) {
		candidate = `${base}-${suffix++}`;
	}
	return candidate;
}

export async function putCommerceMethodsPayload(
	body: {
		businessId: string;
		deliveryMethods?: DeliveryMethod[];
		paymentMethods?: PaymentMethod[];
	},
	fallbackError: string
): Promise<{ deliveryMethods?: DeliveryMethod[]; paymentMethods?: PaymentMethod[] }> {
	const res = await fetch('/api/businesses/commerce-methods', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	const result = await res.json().catch(() => ({}));
	if (!res.ok || !result.success) {
		throw new Error(result.error || fallbackError);
	}
	return result;
}
