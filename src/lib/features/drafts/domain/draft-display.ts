import {
	formatShelfLifeLabel,
	LOT_SIZING_MODE_LABELS,
	SHELF_LIFE_POLICIES,
	type LotSizingMode,
	type ShelfLifePolicy
} from '#lib/features/items/domain/item.entity';
import {
	DRAFT_ACTION_LABELS,
	DRAFT_ENTITY_LABELS,
	type DraftEntry
} from './draft.entity';
import { formatSmartDateTime } from '#lib/utils/format-date';

const KNOWN_ENTRY_ID_PREFIXES = [
	'sales_product:',
	'recipe_line:',
	'agent_flow:',
	'customer:',
	'order:',
	'item:'
];

const GENERIC_ENTRY_SLUGS = new Set([
	'actual',
	'nuevo',
	'nueva',
	'new',
	'draft',
	'item',
	'order',
	'customer',
	'product',
	'sales_product',
	'recipe_line',
	'agent_flow',
	'entry'
]);

function nonEmptyString(val: unknown): string | null {
	if (typeof val !== 'string') return null;
	const trimmed = val.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function normalizeRefKey(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
}

/**
 * Convierte un entryId simbólico (ej. "item:harina-0000") en una etiqueta legible ("Harina 0000").
 * Devuelve null si el slug es numérico, genérico o parece un UUID.
 */
export function humanizeDraftEntryId(entryId?: string | null): string | null {
	const raw = nonEmptyString(entryId);
	if (!raw) return null;
	const lower = raw.toLowerCase();
	let rest = raw;
	for (const prefix of KNOWN_ENTRY_ID_PREFIXES) {
		if (lower.startsWith(prefix)) {
			rest = raw.slice(prefix.length);
			break;
		}
	}
	const trimmed = rest.trim();
	if (!trimmed) return null;
	if (/^\d+$/.test(trimmed)) return null;
	if (/^[0-9a-f-]{20,}$/i.test(trimmed)) return null;
	if (GENERIC_ENTRY_SLUGS.has(trimmed.toLowerCase())) return null;

	const spaced = trimmed.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
	if (!spaced || GENERIC_ENTRY_SLUGS.has(spaced.toLowerCase())) return null;
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Resuelve una referencia simbólica (`itemRef`, `componentRef`, `parentRef`) contra las demás
 * entradas del mismo borrador para mostrar siempre el nombre real en lugar del slug interno.
 */
export function resolveDraftRefLabel(
	rawRef: unknown,
	entries?: DraftEntry[] | null,
	fallback = 'Ítem'
): string {
	const raw = nonEmptyString(rawRef);
	if (!raw) return fallback;

	const lower = raw.toLowerCase();
	const norm = normalizeRefKey(raw);

	if (Array.isArray(entries) && entries.length > 0) {
		const match = entries.find((e) => {
			if (e.entryId.toLowerCase() === lower) return true;
			if (e.targetId && e.targetId.toLowerCase() === lower) return true;
			const name = nonEmptyString(e.data?.name);
			if (name && normalizeRefKey(name) === norm) return true;
			const previewName = nonEmptyString(e.targetPreview?.name);
			if (previewName && normalizeRefKey(previewName) === norm) return true;
			return false;
		});
		if (match) {
			return (
				nonEmptyString(match.data?.name) ||
				nonEmptyString(match.targetPreview?.name) ||
				humanizeDraftEntryId(match.entryId) ||
				raw
			);
		}
	}

	if (raw.includes(':')) {
		return humanizeDraftEntryId(raw) || raw;
	}
	return raw;
}

export function getDraftEntrySubject(entry: DraftEntry): string {
	const data = entry.data || {};
	let orderSubject: string | null = null;
	if (entry.entityType === 'order') {
		const lines = Array.isArray(data.lines) ? data.lines : [];
		const isDirectSale =
			lines.length > 0 && lines.every((l: any) => l?.fulfillmentType === 'immediate');
		const customer = nonEmptyString(data.customerName) || nonEmptyString(entry.targetPreview?.name) || '';
		if (isDirectSale) {
			orderSubject = customer ? `Venta directa — ${customer}` : 'Venta directa (Mostrador)';
		} else if (customer) {
			orderSubject = `Pedido de ${customer}`;
		}
	}
	return (
		nonEmptyString(data.name) ||
		nonEmptyString(data.title) ||
		nonEmptyString(data.itemName) ||
		nonEmptyString(data.productName) ||
		orderSubject ||
		nonEmptyString(data.customerName) ||
		nonEmptyString(entry.targetPreview?.name) ||
		resolveDraftRefLabel(data.parentRef, undefined, '') ||
		humanizeDraftEntryId(entry.entryId) ||
		nonEmptyString(entry.targetId) ||
		DRAFT_ENTITY_LABELS[entry.entityType]
	);
}

/**
 * Resumen ultra-breve opcional para la vista compacta/sticky.
 */
export function getDraftEntryShortSummary(entry: DraftEntry, currencySymbol = '$'): string | null {
	const data = entry.data || {};
	switch (entry.entityType) {
		case 'sales_product':
			return typeof data.salePrice === 'number'
				? `${currencySymbol}${data.salePrice.toLocaleString('es-AR')}`
				: null;
		case 'item': {
			const parts: string[] = [];
			if (data.replenishmentMode) {
				parts.push(formatDraftScalarValue('replenishmentMode', data.replenishmentMode, currencySymbol));
			}
			if (data.baseUnit) {
				parts.push(formatDraftScalarValue('baseUnit', data.baseUnit, currencySymbol));
			}
			return parts.length > 0 ? parts.join(' · ') : null;
		}
		case 'agent_flow':
			return Array.isArray(data.states) ? `${data.states.length} estados` : null;
		case 'customer':
			return nonEmptyString(data.phone);
		case 'order':
			return Array.isArray(data.lines)
				? `${data.lines.length} ${data.lines.length === 1 ? 'producto' : 'productos'}`
				: null;
		case 'recipe_line':
			return data.quantity !== undefined && data.quantity !== null
				? `${data.quantity} ${data.unit ? formatDraftScalarValue('unit', data.unit, currencySymbol) : ''}`.trim()
				: null;
	}
}

/**
 * Genera un título legible para la tarjeta del borrador a partir de la acción y el nombre/objetivo,
 * sin gastar tokens pidiéndoselo al modelo de IA.
 */
export function getDraftEntryTitle(entry: DraftEntry): string {
	const actionLabel = DRAFT_ACTION_LABELS[entry.action] || entry.action;
	const subject = getDraftEntrySubject(entry);
	return `${actionLabel}: ${subject}`;
}

const FIELD_LABELS: Record<string, string> = {
	// Pedido / Orden
	customerName: 'Cliente',
	customerRef: 'Cliente asociado',
	customerPhone: 'Teléfono',
	lines: 'Productos',
	deliveryDate: 'Fecha y hora de entrega',
	paymentStatus: 'Estado de pago',
	paidAmount: 'Seña / Abonado',
	totalAmount: 'Total',
	status: 'Estado',
	notes: 'Notas',

	// Ítem / Insumo / Receta
	name: 'Nombre',
	code: 'Código',
	replenishmentMode: '¿Cómo se obtiene?',
	baseUnit: 'Unidad',
	referenceCost: 'Costo de referencia',
	purchaseQuantity: 'Cantidad de compra',
	yieldQuantity: 'Rendimiento',
	currentStock: 'Stock inicial',
	minStock: 'Stock mínimo',
	prepTimeMinutes: 'Preparación (min)',
	passiveTimeMinutes: 'Cocción / reposo (min)',
	lotSizingMode: 'Regla de loteo',
	batchStep: 'Paso de lote',
	minBatchQuantity: 'Mínimo inicial',
	isPhantom: 'Sub-receta al vuelo',
	batchMode: 'Modalidad de lote',
	shelfLifePolicy: 'Vida útil / Conservación',
	shelfLifeValue: 'Duración de vida útil',
	ingredients: 'Ingredientes',

	// Línea de receta
	parentRef: 'Elaboración',
	componentRef: 'Ingrediente',
	parentName: 'Elaboración',
	componentName: 'Ingrediente',
	quantity: 'Cantidad',
	unit: 'Unidad',

	// Producto de venta
	salePrice: 'Precio de venta',
	directCost: 'Costo directo',
	directStock: 'Stock directo',
	description: 'Descripción',
	isShortcut: 'Acceso rápido',
	isActive: 'Activo',
	components: 'Composición',
	componentsCount: 'Componentes',
	optionGroups: 'Opciones y variantes',
	optionGroupsCount: 'Grupos de opciones',

	// Cliente
	phone: 'Teléfono',
	email: 'Email',

	// Flujo del bot
	initialStateId: 'Estado inicial',
	states: 'Estados del flujo',
	statesCount: 'Estados',

	// Eliminación / Otros
	reason: 'Motivo',
	targetId: 'Registro a modificar',
	productRef: 'Producto',
	unitPrice: 'Precio unitario',
	fulfillmentType: 'Modalidad',
	itemRef: 'Artículo / Receta'
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
	pending: 'Pendiente de pago',
	partially_paid: 'Pago parcial (seña)',
	paid: 'Pagado'
};

const ORDER_STATUS_LABELS: Record<string, string> = {
	unconfirmed: 'Sin confirmar',
	pending: 'Pendiente',
	in_progress: 'En preparación',
	completed: 'Completado',
	delivered: 'Entregado',
	cancelled: 'Cancelado'
};

const REPLENISHMENT_MODE_LABELS: Record<string, string> = {
	buy: 'Compra',
	make: 'Producción',
	both: 'Ambos'
};

const UNIT_LABELS: Record<string, string> = {
	g: 'g',
	kg: 'kg',
	ml: 'ml',
	l: 'l',
	unit: 'unidad(es)'
};

const FULFILLMENT_LABELS: Record<string, string> = {
	immediate: 'Entrega inmediata',
	preorder: 'Encargo'
};

const BATCH_MODE_LABELS: Record<string, string> = {
	fixed_batch: 'Por tanda fija',
	divisible: 'Divisible por unidad'
};

export function getDraftFieldLabel(fieldPath: string): string {
	if (FIELD_LABELS[fieldPath]) return FIELD_LABELS[fieldPath];

	// Rutas anidadas como "lines.0.productRef" o "ingredients.1.quantity"
	const parts = fieldPath.split('.').filter((p) => !/^\d+$/.test(p));
	if (parts.length > 0) {
		const mapped = parts.map((p) => FIELD_LABELS[p] ?? p);
		return mapped.join(' → ');
	}

	return fieldPath;
}

function formatMoney(value: unknown, currencySymbol: string): string {
	const num = Number(value);
	if (!Number.isFinite(num)) return String(value);
	return `${currencySymbol}${num.toLocaleString('es-AR')}`;
}

function formatDeliveryDate(value: unknown): string {
	if (typeof value !== 'string' || !value.trim()) return String(value ?? '');
	return formatSmartDateTime(value.trim(), { fallback: value });
}

const OPTION_GROUP_TYPE_LABELS: Record<string, string> = {
	single_select: 'Selección única',
	multi_select: 'Selección múltiple',
	text_input: 'Campo de texto'
};

export function formatDraftScalarValue(
	key: string,
	value: unknown,
	currencySymbol = '$',
	contextData?: Record<string, any>
): string {
	if (value === undefined || value === null || value === '') return '—';
	if (key === 'deliveryDate') return formatDeliveryDate(value);
	if (key === 'paymentStatus') return PAYMENT_STATUS_LABELS[String(value)] || String(value);
	if (key === 'status') return ORDER_STATUS_LABELS[String(value)] || String(value);
	if (key === 'replenishmentMode') return REPLENISHMENT_MODE_LABELS[String(value)] || String(value);
	if (key === 'lotSizingMode') {
		return LOT_SIZING_MODE_LABELS[String(value) as LotSizingMode] || String(value);
	}
	if (key === 'batchMode') return BATCH_MODE_LABELS[String(value)] || String(value);
	if (key === 'fulfillmentType') return FULFILLMENT_LABELS[String(value)] || String(value);
	if (key === 'shelfLifePolicy') {
		const policy = (SHELF_LIFE_POLICIES as readonly string[]).includes(String(value))
			? (String(value) as ShelfLifePolicy)
			: 'none';
		const shelfVal =
			typeof contextData?.shelfLifeValue === 'number' && Number.isFinite(contextData.shelfLifeValue)
				? contextData.shelfLifeValue
				: null;
		return formatShelfLifeLabel(policy, shelfVal);
	}
	if (key === 'baseUnit' || key === 'unit') {
		return UNIT_LABELS[String(value)] || String(value);
	}
	if (
		key === 'paidAmount' ||
		key === 'referenceCost' ||
		key === 'salePrice' ||
		key === 'directCost' ||
		key === 'unitPrice' ||
		key === 'totalAmount'
	) {
		return formatMoney(value, currencySymbol);
	}
	if (key === 'prepTimeMinutes' || key === 'passiveTimeMinutes') {
		return `${value} min`;
	}
	if (typeof value === 'boolean') return value ? 'Sí' : 'No';
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}

export function formatOptionGroupSummary(
	group: any,
	currencySymbol = '$'
): { primary: string; secondary?: string } {
	const name = String(group?.name || 'Grupo');
	const typeLabel = OPTION_GROUP_TYPE_LABELS[String(group?.type)] || String(group?.type || '');
	const reqLabel = group?.required ? 'Requerido' : 'Opcional';
	const primary = `${name} (${[typeLabel, reqLabel].filter(Boolean).join(' · ')})`;

	if (group?.type === 'text_input') {
		const parts: string[] = [];
		if (group?.placeholder) parts.push(`Ej: ${group.placeholder}`);
		if (typeof group?.maxLength === 'number') parts.push(`Máx. ${group.maxLength} car.`);
		if (typeof group?.priceDelta === 'number' && group.priceDelta > 0) {
			parts.push(`+${formatMoney(group.priceDelta, currencySymbol)}`);
		}
		return { primary, secondary: parts.length > 0 ? parts.join(' · ') : 'Texto libre' };
	}

	const options = Array.isArray(group?.options) ? group.options : [];
	const optTexts = options
		.filter((o: any) => o?.isActive !== false)
		.map((o: any) => {
			const label = String(o?.label || 'Opción');
			const price = Number(o?.price) || 0;
			if (group?.type === 'single_select' && group?.priceMode === 'override') {
				return `${label} (${formatMoney(price, currencySymbol)})`;
			}
			return price > 0 ? `${label} (+${formatMoney(price, currencySymbol)})` : `${label} (incluido)`;
		});
	return {
		primary,
		secondary: optTexts.length > 0 ? optTexts.join(' · ') : 'Sin opciones cargadas'
	};
}

export interface DraftLineDisplayInfo {
	productName: string;
	quantity: number;
	unitPrice: number | null;
	fulfillmentLabel: string | null;
	optionsSummary: string | null;
	notes: string | null;
	missingOptions: string[];
	pendingOptionalOptions: string[];
}

export function resolveDraftLineProductName(line: any): string {
	const candidates = [
		line?.productName,
		line?.productRef,
		line?.name,
		line?.title,
		line?.salesProductId
	];
	for (const c of candidates) {
		if (typeof c === 'string' && c.trim().length > 0) {
			return c.trim();
		}
	}
	return 'Producto';
}

export function extractDraftLineDisplay(line: any): DraftLineDisplayInfo {
	const productName = resolveDraftLineProductName(line);
	const qtyNum = Number(line?.quantity);
	const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
	const priceNum = Number(line?.unitPrice);
	const unitPrice =
		line?.unitPrice !== undefined && line?.unitPrice !== null && Number.isFinite(priceNum)
			? priceNum
			: null;
	const fulfillmentLabel = line?.fulfillmentType
		? FULFILLMENT_LABELS[line.fulfillmentType] || String(line.fulfillmentType)
		: null;
	let optionsSummary: string | null =
		typeof line?.configuration?.summaryText === 'string' &&
		line.configuration.summaryText.trim().length > 0
			? line.configuration.summaryText.trim()
			: null;
	if (!optionsSummary && Array.isArray(line?.configuration?.selections) && line.configuration.selections.length > 0) {
		const parts = line.configuration.selections
			.map((sel: any) => {
				if (!sel || typeof sel !== 'object') return null;
				const gName = String(sel.groupName || sel.groupId || '').trim();
				const val =
					Array.isArray(sel.selectedOptions) && sel.selectedOptions.length > 0
						? sel.selectedOptions
								.map((o: any) => String(o?.label || o?.name || o?.optionId || '').trim())
								.filter(Boolean)
								.join(', ')
						: typeof sel.textValue === 'string' && sel.textValue.trim()
							? sel.textValue.trim()
							: '';
				if (!val) return null;
				return gName ? `${gName}: ${val}` : val;
			})
			.filter(Boolean);
		if (parts.length > 0) {
			optionsSummary = parts.join(' · ');
		}
	}
	if (!optionsSummary && Array.isArray(line?.selectedOptions) && line.selectedOptions.length > 0) {
		const parts = line.selectedOptions
			.map((sel: any) => {
				if (!sel || typeof sel !== 'object') return null;
				const gName = String(sel.groupName || sel.groupId || '').trim();
				const val = Array.isArray(sel.values) && sel.values.length > 0
					? sel.values.map((v: unknown) => String(v).trim()).filter(Boolean).join(', ')
					: typeof sel.textValue === 'string' && sel.textValue.trim()
						? sel.textValue.trim()
						: '';
				if (!val) return null;
				return gName ? `${gName}: ${val}` : val;
			})
			.filter(Boolean);
		if (parts.length > 0) {
			optionsSummary = parts.join(' · ');
		}
	}
	const rawNotes =
		typeof line?.notes === 'string' && line.notes.trim().length > 0 ? line.notes.trim() : null;
	const notes =
		rawNotes && optionsSummary && rawNotes === optionsSummary
			? null
			: rawNotes && optionsSummary && rawNotes.startsWith(`${optionsSummary} · `)
				? rawNotes.slice(optionsSummary.length + 3).trim() || null
				: rawNotes;
	const missingOptions = Array.isArray(line?.missingOptions)
		? line.missingOptions.map((m: unknown) => String(m)).filter(Boolean)
		: [];
	const pendingOptionalOptions = Array.isArray(line?.pendingOptionalOptions)
		? line.pendingOptionalOptions.map((m: unknown) => String(m)).filter(Boolean)
		: [];

	return {
		productName,
		quantity,
		unitPrice,
		fulfillmentLabel,
		optionsSummary,
		notes,
		missingOptions,
		pendingOptionalOptions
	};
}

export interface FormattedDraftField {
	key: string;
	label: string;
	kind: 'badge' | 'list' | 'text';
	text?: string;
	items?: Array<{ primary: string; secondary?: string }>;
}

export function formatDraftEntryFields(
	entry: DraftEntry,
	currencySymbol = '$'
): FormattedDraftField[] {
	const data = entry.data || {};
	const results: FormattedDraftField[] = [];

	// Evitamos repetir el título principal (name / customerName) si ya aparece en el encabezado de la tarjeta
	const titleAlreadyShown = Boolean(data.name || data.customerName);

	for (const [key, value] of Object.entries(data)) {
		if (value === undefined || value === null || value === '') continue;
		if (titleAlreadyShown && (key === 'name' || key === 'customerName')) continue;

		const label = getDraftFieldLabel(key);

		if (key === 'lines' && Array.isArray(value)) {
			results.push({
				key,
				label,
				kind: 'list',
				items: value.map((line: any) => {
					const d = extractDraftLineDisplay(line);
					const price =
						d.unitPrice !== null ? ` · ${formatMoney(d.unitPrice, currencySymbol)} c/u` : '';
					const primary = `${d.quantity}× ${d.productName}${price}${d.fulfillmentLabel ? ` (${d.fulfillmentLabel})` : ''}`;
					const secondaryParts = [
						d.optionsSummary,
						d.notes,
						d.missingOptions.length > 0 ? `Falta: ${d.missingOptions.join(', ')}` : null,
						d.pendingOptionalOptions.length > 0
							? `Opcional: ${d.pendingOptionalOptions.join(', ')}`
							: null
					].filter(Boolean);
					return {
						primary,
						secondary: secondaryParts.length > 0 ? secondaryParts.join(' · ') : undefined
					};
				})
			});
			continue;
		}

		if (key === 'ingredients' && Array.isArray(value)) {
			results.push({
				key,
				label,
				kind: 'list',
				items: value.map((ing: any) => ({
					primary: `${ing.quantity ?? '?'} ${UNIT_LABELS[ing.unit] || ing.unit || ''} de ${ing.componentRef || ing.itemName || ing.name || ing.itemId || 'ingrediente'}`,
					secondary: ing.notes ? String(ing.notes) : undefined
				}))
			});
			continue;
		}

		if (key === 'components' && Array.isArray(value)) {
			results.push({
				key,
				label,
				kind: 'list',
				items: value.map((comp: any) => ({
					primary: `${comp.quantity ?? 1}× ${comp.itemRef || 'ítem'}`
				}))
			});
			continue;
		}

		if (key === 'optionGroups' && Array.isArray(value)) {
			results.push({
				key,
				label,
				kind: 'list',
				items: value.map((group: any) => formatOptionGroupSummary(group, currencySymbol))
			});
			continue;
		}

		if (key === 'shelfLifeValue' && data.shelfLifePolicy) {
			continue;
		}

		if (key === 'notes' || key === 'description') {
			results.push({
				key,
				label,
				kind: 'text',
				text: String(value)
			});
			continue;
		}

		results.push({
			key,
			label,
			kind: 'badge',
			text: formatDraftScalarValue(key, value, currencySymbol, data)
		});
	}

	return results;
}

const OPTIONAL_HINTS_BY_ENTITY: Record<
	string,
	Array<{ key: string; label: string }>
> = {
	'item:buy': [
		{ key: 'currentStock', label: 'Stock inicial' },
		{ key: 'minStock', label: 'Stock mínimo' },
		{ key: 'notes', label: 'Notas' }
	],
	'item:make': [
		{ key: 'ingredients', label: 'Ingredientes' },
		{ key: 'lotSizingMode', label: 'Regla de loteo' },
		{ key: 'shelfLifePolicy', label: 'Vida útil / conservación' },
		{ key: 'prepTimeMinutes', label: 'Tiempo activo' },
		{ key: 'passiveTimeMinutes', label: 'Tiempo pasivo / horno' },
		{ key: 'currentStock', label: 'Stock inicial' },
		{ key: 'notes', label: 'Notas' }
	],
	'item:both': [
		{ key: 'ingredients', label: 'Ingredientes' },
		{ key: 'referenceCost', label: 'Costo de compra' },
		{ key: 'lotSizingMode', label: 'Regla de loteo' },
		{ key: 'shelfLifePolicy', label: 'Vida útil / conservación' },
		{ key: 'currentStock', label: 'Stock inicial' },
		{ key: 'notes', label: 'Notas' }
	],
	sales_product: [
		{ key: 'components', label: 'Vincular a receta/stock' },
		{ key: 'description', label: 'Descripción' },
		{ key: 'isShortcut', label: 'Acceso rápido' }
	],
	order: [
		{ key: 'paidAmount', label: 'Seña / pago' },
		{ key: 'notes', label: 'Notas' }
	]
};

export function getOptionalDraftHints(entry: DraftEntry): string[] {
	if (entry.action !== 'create') return [];
	const data = entry.data || {};
	const lookupKey =
		entry.entityType === 'item'
			? `item:${data.replenishmentMode === 'make' || data.replenishmentMode === 'both' ? data.replenishmentMode : 'buy'}`
			: entry.entityType;

	const candidates = OPTIONAL_HINTS_BY_ENTITY[lookupKey];
	if (!candidates) return [];

	return candidates
		.filter(({ key }) => {
			const val = data[key];
			if (val === undefined || val === null || val === '' || val === false) return true;
			if (Array.isArray(val) && val.length === 0) return true;
			if (typeof val === 'number' && val === 0) return true;
			return false;
		})
		.map(({ label }) => label);
}
