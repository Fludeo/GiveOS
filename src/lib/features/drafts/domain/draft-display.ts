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

/**
 * Genera un título legible para la tarjeta del borrador a partir de la acción y el nombre/objetivo,
 * sin gastar tokens pidiéndoselo al modelo de IA.
 */
export function getDraftEntryTitle(entry: DraftEntry): string {
	const actionLabel = DRAFT_ACTION_LABELS[entry.action] || entry.action;
	const data = entry.data || {};
	let orderSubject: string | null = null;
	if (entry.entityType === 'order') {
		const lines = Array.isArray(data.lines) ? data.lines : [];
		const isDirectSale =
			lines.length > 0 && lines.every((l: any) => l?.fulfillmentType === 'immediate');
		const customer = typeof data.customerName === 'string' ? data.customerName.trim() : '';
		if (isDirectSale) {
			orderSubject = customer ? `Venta directa — ${customer}` : 'Venta directa (Mostrador)';
		} else if (customer) {
			orderSubject = `Pedido de ${customer}`;
		}
	}
	const subject =
		data.name ||
		orderSubject ||
		data.customerName ||
		data.parentRef ||
		entry.targetId ||
		DRAFT_ENTITY_LABELS[entry.entityType];

	return `${actionLabel}: ${subject}`;
}

const FIELD_LABELS: Record<string, string> = {
	// Pedido / Orden
	customerName: 'Cliente',
	lines: 'Productos',
	deliveryDate: 'Fecha y hora de entrega',
	paymentStatus: 'Estado de pago',
	paidAmount: 'Seña / Abonado',
	status: 'Estado',
	notes: 'Notas',

	// Ítem / Insumo / Receta
	name: 'Nombre',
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
	quantity: 'Cantidad',
	unit: 'Unidad',

	// Producto de venta
	salePrice: 'Precio de venta',
	description: 'Descripción',
	isShortcut: 'Acceso rápido',
	isActive: 'Activo',
	components: 'Composición',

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
	const normalized = value.trim().replace(' ', 'T');
	const parsed = new Date(normalized);
	if (isNaN(parsed.getTime())) return value;

	return new Intl.DateTimeFormat('es-AR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(parsed);
}

export interface DraftLineDisplayInfo {
	productName: string;
	quantity: number;
	unitPrice: number | null;
	fulfillmentLabel: string | null;
	optionsSummary: string | null;
	notes: string | null;
	missingOptions: string[];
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
	const optionsSummary =
		typeof line?.configuration?.summaryText === 'string' &&
		line.configuration.summaryText.trim().length > 0
			? line.configuration.summaryText.trim()
			: null;
	const rawNotes =
		typeof line?.notes === 'string' && line.notes.trim().length > 0 ? line.notes.trim() : null;
	const notes =
		rawNotes && optionsSummary && rawNotes === optionsSummary ? null : rawNotes;
	const missingOptions = Array.isArray(line?.missingOptions)
		? line.missingOptions.map((m: unknown) => String(m)).filter(Boolean)
		: [];

	return {
		productName,
		quantity,
		unitPrice,
		fulfillmentLabel,
		optionsSummary,
		notes,
		missingOptions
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
						d.missingOptions.length > 0 ? `Falta: ${d.missingOptions.join(', ')}` : null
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
					primary: `${ing.quantity ?? '?'} ${UNIT_LABELS[ing.unit] || ing.unit || ''} de ${ing.componentRef || 'ingrediente'}`,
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

		if (key === 'deliveryDate') {
			results.push({ key, label, kind: 'badge', text: formatDeliveryDate(value) });
			continue;
		}

		if (key === 'paymentStatus') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: PAYMENT_STATUS_LABELS[String(value)] || String(value)
			});
			continue;
		}

		if (key === 'status') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: ORDER_STATUS_LABELS[String(value)] || String(value)
			});
			continue;
		}

		if (key === 'replenishmentMode') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: REPLENISHMENT_MODE_LABELS[String(value)] || String(value)
			});
			continue;
		}

		if (key === 'lotSizingMode') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: LOT_SIZING_MODE_LABELS[String(value) as LotSizingMode] || String(value)
			});
			continue;
		}

		if (key === 'batchMode') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: BATCH_MODE_LABELS[String(value)] || String(value)
			});
			continue;
		}

		if (key === 'shelfLifePolicy') {
			const policy = (SHELF_LIFE_POLICIES as readonly string[]).includes(String(value))
				? (String(value) as ShelfLifePolicy)
				: 'none';
			const shelfVal =
				typeof data.shelfLifeValue === 'number' && Number.isFinite(data.shelfLifeValue)
					? data.shelfLifeValue
					: null;
			results.push({
				key,
				label,
				kind: 'badge',
				text: formatShelfLifeLabel(policy, shelfVal)
			});
			continue;
		}

		if (key === 'shelfLifeValue') {
			if (data.shelfLifePolicy) continue;
			results.push({
				key,
				label,
				kind: 'badge',
				text: String(value)
			});
			continue;
		}

		if (key === 'baseUnit' || key === 'unit') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: UNIT_LABELS[String(value)] || String(value)
			});
			continue;
		}

		if (key === 'paidAmount' || key === 'referenceCost' || key === 'salePrice') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: formatMoney(value, currencySymbol)
			});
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

		if (typeof value === 'boolean') {
			results.push({
				key,
				label,
				kind: 'badge',
				text: value ? 'Sí' : 'No'
			});
			continue;
		}

		results.push({
			key,
			label,
			kind: 'badge',
			text: typeof value === 'object' ? JSON.stringify(value) : String(value)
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
