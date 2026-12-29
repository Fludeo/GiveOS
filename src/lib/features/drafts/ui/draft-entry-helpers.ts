import type { DraftEntry } from '#lib/features/drafts/domain/draft.entity';
import {
	formatDraftScalarValue,
	getDraftFieldLabel
} from '#lib/features/drafts/domain/draft-display';

export interface DraftScalarRow {
	key: string;
	label: string;
	value: string;
	oldValue: string | null;
	highlight?: boolean;
	mono?: boolean;
}

export const ENTITY_SHORT_LABELS: Record<string, string> = {
	item: 'Insumo / Receta',
	recipe_line: 'Ingrediente',
	sales_product: 'Producto',
	order: 'Pedido',
	customer: 'Cliente',
	agent_flow: 'Flujo del Bot'
};

export const OPTION_GROUP_TYPE_LABELS: Record<string, string> = {
	single_select: 'Selección única',
	multi_select: 'Selección múltiple',
	text_input: 'Campo de texto'
};

export const ACTION_BADGE_CLASSES: Record<string, string> = {
	create: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
	update: 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300',
	delete: 'border-destructive/40 bg-destructive/10 text-destructive'
};

export const ICON_BOX_CLASSES: Record<string, string> = {
	create: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
	update: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
	delete: 'bg-destructive/15 text-destructive'
};

export const KNOWN_SCALAR_KEYS = new Set([
	'name',
	'customerName',
	'customerPhone',
	'customerRef',
	'deliveryDate',
	'paymentStatus',
	'paidAmount',
	'status',
	'notes',
	'description',
	'replenishmentMode',
	'baseUnit',
	'referenceCost',
	'purchaseQuantity',
	'yieldQuantity',
	'currentStock',
	'minStock',
	'prepTimeMinutes',
	'passiveTimeMinutes',
	'lotSizingMode',
	'batchStep',
	'minBatchQuantity',
	'isPhantom',
	'batchMode',
	'shelfLifePolicy',
	'shelfLifeValue',
	'parentRef',
	'componentRef',
	'quantity',
	'unit',
	'salePrice',
	'directCost',
	'directStock',
	'isShortcut',
	'isActive',
	'phone',
	'email',
	'reason',
	'initialStateId'
]);

export function formatDraftMoney(val: unknown, currencySymbol: string): string {
	const num = Number(val);
	if (!Number.isFinite(num)) return String(val ?? '0');
	return `${currencySymbol}${num.toLocaleString('es-AR')}`;
}

export function hasDraftScalarDiff(
	entry: DraftEntry,
	currentValues: Record<string, any> | null,
	key: string,
	nextVal: unknown
): boolean {
	if (entry.action !== 'update' || !currentValues) return false;
	if (!(key in currentValues)) return false;
	const prevVal = currentValues[key];
	return String(prevVal ?? '') !== String(nextVal ?? '');
}

export function buildDraftScalarRows(
	entry: DraftEntry,
	data: Record<string, any>,
	currentValues: Record<string, any> | null,
	currencySymbol: string,
	keys: string[],
	skipUnchanged = false
): DraftScalarRow[] {
	const rows: DraftScalarRow[] = [];
	for (const key of keys) {
		if (key === 'shelfLifeValue' && data.shelfLifePolicy) continue;
		const nextVal = data[key];
		if (nextVal === undefined || nextVal === null || nextVal === '') continue;
		if (typeof nextVal === 'object') continue;
		const changed = hasDraftScalarDiff(entry, currentValues, key, nextVal);
		if (
			skipUnchanged &&
			entry.action === 'update' &&
			currentValues &&
			key in currentValues &&
			!changed
		) {
			continue;
		}
		rows.push({
			key,
			label: getDraftFieldLabel(key),
			value: formatDraftScalarValue(key, nextVal, currencySymbol, data),
			oldValue: changed
				? formatDraftScalarValue(
						key,
						currentValues?.[key],
						currencySymbol,
						currentValues ?? undefined
					)
				: null,
			highlight: key === 'salePrice' || key === 'referenceCost' || key === 'totalAmount',
			mono: key === 'phone'
		});
	}
	return rows;
}

export function buildDeletePreviewRows(
	entry: DraftEntry,
	currentValues: Record<string, any> | null,
	currencySymbol: string
): DraftScalarRow[] {
	if (entry.action !== 'delete' || !currentValues) return [];
	const order = [
		'salePrice',
		'referenceCost',
		'replenishmentMode',
		'baseUnit',
		'currentStock',
		'phone',
		'email',
		'deliveryDate',
		'totalAmount',
		'status',
		'componentsCount',
		'optionGroupsCount',
		'statesCount'
	];
	return order
		.filter(
			(k) =>
				currentValues[k] !== undefined && currentValues[k] !== null && currentValues[k] !== ''
		)
		.slice(0, 6)
		.map((k) => ({
			key: k,
			label: getDraftFieldLabel(k),
			value: formatDraftScalarValue(k, currentValues[k], currencySymbol, currentValues),
			oldValue: null
		}));
}

export function buildFallbackScalarRows(
	entry: DraftEntry,
	data: Record<string, any>,
	currentValues: Record<string, any> | null,
	currencySymbol: string
): DraftScalarRow[] {
	if (entry.action === 'delete') return [];
	const rendered = new Set<string>();
	if (entry.entityType === 'sales_product') {
		['name', 'salePrice', 'directCost', 'directStock', 'isActive', 'isShortcut', 'description'].forEach(
			(k) => rendered.add(k)
		);
	} else if (entry.entityType === 'item') {
		[
			'name',
			'replenishmentMode',
			'baseUnit',
			'shelfLifePolicy',
			'shelfLifeValue',
			'isPhantom',
			'referenceCost',
			'purchaseQuantity',
			'yieldQuantity',
			'currentStock',
			'minStock',
			'prepTimeMinutes',
			'passiveTimeMinutes',
			'lotSizingMode',
			'batchStep',
			'minBatchQuantity',
			'notes'
		].forEach((k) => rendered.add(k));
	} else if (entry.entityType === 'customer') {
		['name', 'phone', 'email', 'notes'].forEach((k) => rendered.add(k));
	} else if (entry.entityType === 'recipe_line') {
		['parentRef', 'componentRef', 'quantity', 'unit', 'notes'].forEach((k) => rendered.add(k));
	} else if (entry.entityType === 'order') {
		[
			'customerName',
			'customerRef',
			'customerPhone',
			'deliveryDate',
			'paymentStatus',
			'paidAmount',
			'status',
			'notes',
			'totalAmount',
			'fulfillmentType'
		].forEach((k) => rendered.add(k));
	} else if (entry.entityType === 'agent_flow') {
		['name', 'description', 'initialStateId'].forEach((k) => rendered.add(k));
	}
	return Object.entries(data)
		.filter(
			([k, v]) =>
				!rendered.has(k) &&
				v !== undefined &&
				v !== null &&
				v !== '' &&
				typeof v !== 'object' &&
				(KNOWN_SCALAR_KEYS.has(k) || !k.startsWith('_'))
		)
		.map(([k, v]) => ({
			key: k,
			label: getDraftFieldLabel(k),
			value: formatDraftScalarValue(k, v, currencySymbol, data),
			oldValue: hasDraftScalarDiff(entry, currentValues, k, v)
				? formatDraftScalarValue(
						k,
						currentValues?.[k],
						currencySymbol,
						currentValues ?? undefined
					)
				: null
		}));
}
