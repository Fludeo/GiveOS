import {
	getActiveUsableStock,
	isImmediateShelfLife,
	type Item,
	type ReplenishmentMode,
	type ShelfLifePolicy,
	type UnitOfMeasure
} from '#lib/features/items/domain/item.entity';
import {
	getVariantDirectStockSummary,
	hasVariantDirectStockTracking,
	type OrderItemConfiguration,
	type ProductOptionGroup
} from './product-options.entity';

export const ORDER_STATUSES = ['unconfirmed', 'pending', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
	unconfirmed: 'Por confirmar',
	pending: 'En producción',
	completed: 'Entregada',
	cancelled: 'Cancelada'
};

export const PAYMENT_STATUSES = ['pending', 'partially_paid', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
	pending: 'Sin Pagar',
	partially_paid: 'Pago Parcial',
	paid: 'Pagado'
};

export const ORDER_ITEM_FULFILLMENT_TYPES = ['immediate', 'preorder'] as const;
export type OrderItemFulfillmentType = (typeof ORDER_ITEM_FULFILLMENT_TYPES)[number];

export interface DraftOrderLine {
	key: string;
	salesProductId: string;
	productName: string;
	productCode: string;
	isCombo: boolean;
	quantity: number;
	unitPrice: number;
	fulfillmentType: OrderItemFulfillmentType;
	deliveryDate: string;
	notes: string;
	configuration?: OrderItemConfiguration | null;
}

export const FULFILLMENT_TYPE_LABELS: Record<OrderItemFulfillmentType, string> = {
	immediate: 'Entrega en el momento',
	preorder: 'Pedido por encargo'
};

export const ORDER_ITEM_STATUSES = ['pending_delivery', 'ready', 'delivered', 'cancelled'] as const;
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];

export const ORDER_ITEM_STATUS_LABELS: Record<OrderItemStatus, string> = {
	pending_delivery: 'En preparación',
	ready: 'Listo para entregar',
	delivered: 'Entregado',
	cancelled: 'Cancelado'
};

export type ForecastHorizon =
	| 'today'
	| '1d'
	| '2d'
	| '3d'
	| '4d'
	| '5d'
	| '6d'
	| '7d'
	| 'week'
	| 'all';

import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/shared/kernel/timezone';
export { DEFAULT_BUSINESS_TIMEZONE };

/**
 * Convierte una fecha a un índice entero de día calendario en la zona horaria IANA indicada
 * (independiente de la zona horaria del servidor/contenedor Docker).
 */
function getCalendarDayIndexInTimeZone(date: Date, timeZone: string): number {
	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(date);

		const year = Number(parts.find((p) => p.type === 'year')?.value);
		const month = Number(parts.find((p) => p.type === 'month')?.value);
		const day = Number(parts.find((p) => p.type === 'day')?.value);
		if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
			return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
		}
	} catch {
		// Fallback seguro si el entorno no reconoce la zona horaria
	}
	return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/**
 * Determina si una orden con cierta fecha de entrega corresponde al día/horizonte seleccionado,
 * evaluado siempre en la zona horaria del negocio (evita corrimientos en servidores UTC):
 * - 'all': incluye todas las órdenes activas.
 * - 'today' / '1d': órdenes para hoy (o vencidas/sin fecha asignada).
 * - '2d'..'7d': órdenes programadas específicamente para ese día (hoy + (N - 1) días).
 */
export function doesOrderMatchHorizon(
	deliveryDate: Date | string | null | undefined,
	horizon: ForecastHorizon,
	referenceDate: Date = new Date(),
	timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): boolean {
	if (horizon === 'all') return true;

	const todayIndex = getCalendarDayIndexInTimeZone(referenceDate, timeZone);

	if (horizon === 'today' || horizon === '1d') {
		if (!deliveryDate) return true;
		const parsed = new Date(deliveryDate);
		if (Number.isNaN(parsed.getTime())) return true;
		const deliveryIndex = getCalendarDayIndexInTimeZone(parsed, timeZone);
		return deliveryIndex <= todayIndex;
	}

	if (horizon === 'week') {
		if (!deliveryDate) return true;
		const parsed = new Date(deliveryDate);
		if (Number.isNaN(parsed.getTime())) return true;
		const deliveryIndex = getCalendarDayIndexInTimeZone(parsed, timeZone);
		return deliveryIndex - todayIndex <= 6;
	}

	if (typeof horizon === 'string' && horizon.endsWith('d')) {
		const days = parseInt(horizon, 10);
		if (!Number.isNaN(days) && days > 1) {
			if (!deliveryDate) return false;
			const parsed = new Date(deliveryDate);
			if (Number.isNaN(parsed.getTime())) return false;
			const deliveryIndex = getCalendarDayIndexInTimeZone(parsed, timeZone);
			return deliveryIndex - todayIndex === days - 1;
		}
	}

	return true;
}

/**
 * Línea de la tabla intermedia `sales_product_items` que vincula un Producto Comercial
 * con uno o varios ítems de inventario (insumos o elaboraciones) para soportar productos simples y combos.
 */
export interface SalesProductItemRow {
	id: string;
	salesProductId: string;
	itemId: string;
	quantity: number;
}

export interface SalesProductComponentWithItem extends SalesProductItemRow {
	item: Item | null;
	lineRecipeCost: number;
}

/**
 * Escala de precios / descuento por cantidad para un producto comercial.
 */
export interface PriceTier {
	minQuantity: number;
	type: 'percentage' | 'fixed_price';
	value: number;
}

export function calculateEffectiveUnitPrice(
	salePrice: number,
	quantity: number,
	tiers: PriceTier[] = []
): {
	unitPrice: number;
	discountPct: number;
	appliedTier: PriceTier | null;
} {
	if (!tiers || tiers.length === 0 || quantity <= 0) {
		return { unitPrice: salePrice, discountPct: 0, appliedTier: null };
	}

	const eligible = [...tiers]
		.filter((t) => quantity >= t.minQuantity && t.minQuantity > 0)
		.sort((a, b) => b.minQuantity - a.minQuantity);

	if (eligible.length === 0) {
		return { unitPrice: salePrice, discountPct: 0, appliedTier: null };
	}

	const bestTier = eligible[0];
	let unitPrice = salePrice;
	let discountPct = 0;

	if (bestTier.type === 'percentage') {
		discountPct = Math.max(0, Math.min(100, Number(bestTier.value) || 0));
		unitPrice = Number((salePrice * (1 - discountPct / 100)).toFixed(2));
	} else if (bestTier.type === 'fixed_price') {
		unitPrice = Math.max(0, Number(bestTier.value) || 0);
		discountPct = salePrice > 0 ? Number((((salePrice - unitPrice) / salePrice) * 100).toFixed(1)) : 0;
	}

	return { unitPrice, discountPct, appliedTier: bestTier };
}

/**
 * Producto comercial disponible para la venta en Órdenes (simple o combo).
 */
export type SalesProductFulfillmentMode = 'stock' | 'jit';

export interface SalesProduct {
	id: string;
	businessId: string;
	code: string;
	name: string;
	salePrice: number;
	description: string | null;
	isActive: boolean;
	isShortcut: boolean;
	defaultFulfillmentMode?: SalesProductFulfillmentMode;
	directStock?: number | null;
	directCost?: number | null;
	pricingTiers?: PriceTier[] | string | null;
	optionGroups?: ProductOptionGroup[] | null;
	createdAt: Date;
}

export interface SalesProductWithItems extends Omit<SalesProduct, 'pricingTiers' | 'optionGroups'> {
	pricingTiers: PriceTier[];
	optionGroups: ProductOptionGroup[];
	components: SalesProductComponentWithItem[];
	estimatedRecipeCost: number;
	isCombo: boolean;
}

/**
 * Indica si el producto comercial controla stock directo (sin componentes de inventario vinculados).
 */
export function hasDirectStockTracking(
	product: SalesProductWithItems | null | undefined
): boolean {
	if (!product) return false;
	if (product.components && product.components.length > 0) return false;
	return typeof product.directStock === 'number' && Number.isFinite(product.directStock);
}

/**
 * Indica si el producto comercial controla stock mediante componentes de inventario/BOM
 * o mediante stock directo en el propio producto de venta.
 * Si no tiene componentes vinculados ni stock directo, se vende libremente sin descuento ni bloqueo de stock.
 */
export function hasProductStockTracking(
	product: SalesProductWithItems | null | undefined
): boolean {
	return Boolean(
		(product?.components && product.components.length > 0) ||
			hasDirectStockTracking(product) ||
			hasVariantDirectStockTracking(product)
	);
}

/**
 * Calcula el stock comercial disponible para un producto (simple, combo o stock directo):
 * - Si tiene componentes de inventario: evalúa el inventario físico utilizable (no vencido ni descartado)
 *   de sus componentes divididos por la cantidad requerida (cuello de botella).
 *   Los componentes con vida útil `'immediate'` siempre tienen `0` de stock físico en mostrador.
 * - Si no tiene componentes y usa stock directo: devuelve `directStock` (>= 0).
 */
export function getProductAvailableStock(
	product: SalesProductWithItems | null | undefined,
	now: Date = new Date()
): number {
	if (!product) return 0;
	if (!product.components || product.components.length === 0) {
		if (hasDirectStockTracking(product)) {
			return Math.max(0, Number(product.directStock!.toFixed(4)));
		}
		if (hasVariantDirectStockTracking(product)) {
			return getVariantDirectStockSummary(product.optionGroups);
		}
		return 0;
	}
	let minQty = Infinity;
	let validComponents = 0;
	for (const comp of product.components) {
		if (comp.quantity <= 0) continue;
		validComponents++;
		if (!comp.item) return 0;
		if (isImmediateShelfLife(comp.item)) return 0;
		const stock = getActiveUsableStock(comp.item, now);
		const avail = Math.floor((stock + 1e-9) / comp.quantity);
		if (avail < minQty) minQty = avail;
	}
	if (validComponents === 0) return 0;
	return minQty === Infinity ? 0 : Math.max(0, minQty);
}

export interface SalesProductComponentInput {
	itemId: string;
	quantity: number;
}

export interface CreateSalesProductInput {
	businessId: string;
	code?: string;
	name: string;
	salePrice: number;
	description?: string | null;
	isActive?: boolean;
	isShortcut?: boolean;
	defaultFulfillmentMode?: SalesProductFulfillmentMode;
	directStock?: number | null;
	directCost?: number | null;
	pricingTiers?: PriceTier[];
	optionGroups?: ProductOptionGroup[];
	components: SalesProductComponentInput[];
}

export interface UpdateSalesProductInput {
	name?: string;
	salePrice?: number;
	description?: string | null;
	isActive?: boolean;
	isShortcut?: boolean;
	defaultFulfillmentMode?: SalesProductFulfillmentMode;
	directStock?: number | null;
	directCost?: number | null;
	pricingTiers?: PriceTier[];
	optionGroups?: ProductOptionGroup[];
	components?: SalesProductComponentInput[];
}

export interface ProductAvailabilityInfo {
	shelfStock: number;
	maxProducibleNow: number;
	hasImmediateComponent: boolean;
	atpWarningMaterials: string[];
}

export interface RawMaterialAtpInfo {
	activeStock: number;
	committedQty: number;
	availableToPromise: number;
}

export interface OrderItem {
	id: string;
	orderId: string;
	salesProductId: string;
	productName: string;
	quantity: number;
	unitPrice: number;
	unitCost?: number;
	fulfillmentType: OrderItemFulfillmentType;
	status: OrderItemStatus;
	deliveryDate?: Date | null;
	notes: string | null;
	configuration?: OrderItemConfiguration | null;
}

export interface Order {
	id: string;
	businessId: string;
	orderNumber: string;
	customerId?: string | null;
	customerName: string;
	customerPhone?: string | null;
	status: OrderStatus;
	paymentStatus: PaymentStatus;
	totalAmount: number;
	paidAmount: number;
	deliveryDate: Date | null;
	notes: string | null;
	transactionId?: string | null;
	createdAt: Date;
	updatedAt: Date;
}

export interface OrderWithItems extends Order {
	items: OrderItem[];
}

export interface CreateOrderLineInput {
	salesProductId: string;
	quantity: number;
	unitPrice?: number;
	fulfillmentType: OrderItemFulfillmentType;
	deliveryDate?: Date | null;
	notes?: string | null;
	configuration?: OrderItemConfiguration | null;
}

export interface CreateOrderInput {
	businessId: string;
	customerId?: string | null;
	customerName?: string;
	customerPhone?: string | null;
	status?: OrderStatus;
	paymentStatus?: PaymentStatus;
	paidAmount?: number;
	deliveryDate?: Date | null;
	notes?: string | null;
	transactionId?: string | null;
	lines: CreateOrderLineInput[];
}

export interface PreorderForecastLine {
	itemId: string;
	code: string;
	name: string;
	replenishmentMode: ReplenishmentMode;
	baseUnit: UnitOfMeasure;
	currentStock: number;
	minStock: number;
	requiredQuantity: number;
	projectedBalance: number;
	deficitQuantity: number;
	isShortage: boolean;
	isBelowMinStock?: boolean;
	shelfLifePolicy?: ShelfLifePolicy;
	shelfLifeValue?: number | null;
	prepTimeMinutes?: number;
	passiveTimeMinutes?: number;
	isPrepTimeScalable?: boolean;
	yieldQuantity?: number;
	batchesNeededForDeficit?: number;
	laborMinutesForDeficit?: number;
	laborMinutesTotalDemand?: number;
	laborCostForDeficit?: number;
	laborCostTotalDemand?: number;
	committedQty?: number;
	availableToPromise?: number;
}

export type PreorderSubAssemblyLine = PreorderForecastLine;
export type PreorderRawMaterialLine = PreorderForecastLine;

export interface PreorderForecastSummary {
	horizon?: ForecastHorizon;
	pendingOrdersCount: number;
	pendingPreorderLinesCount: number;
	productDemands: Array<{
		itemId: string;
		code: string;
		name: string;
		baseUnit: UnitOfMeasure;
		totalOrderedQty: number;
		currentProductStock: number;
		projectedBalance: number;
		deficitQuantity: number;
		isShortage: boolean;
		shelfLifePolicy?: ShelfLifePolicy;
		shelfLifeValue?: number | null;
		prepTimeMinutes?: number;
		passiveTimeMinutes?: number;
		isPrepTimeScalable?: boolean;
		yieldQuantity?: number;
		batchesNeededForDeficit?: number;
		laborMinutesForDeficit?: number;
		laborMinutesTotalDemand?: number;
		laborCostForDeficit?: number;
		laborCostTotalDemand?: number;
	}>;
	subAssemblyForecast: PreorderForecastLine[];
	rawMaterialForecast: PreorderRawMaterialLine[];
	totalLaborMinutesForDeficit: number;
	totalLaborMinutesTotalDemand: number;
	totalActiveMinutesForDeficit: number;
	totalPassiveMinutesForDeficit: number;
	criticalPathMinutesForDeficit: number;
	totalLaborCostForDeficit?: number;
	totalLaborCostTotalDemand?: number;
}

export function generateNextSalesProductCode(existingCodes: string[]): string {
	const prefix = 'VTA';
	const regex = /^VTA-(\d+)$/i;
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

export function generateNextOrderNumber(existingNumbers: string[]): string {
	const prefix = 'ORD';
	const regex = /^ORD-(\d+)$/i;
	let maxNumber = 0;

	for (const numStr of existingNumbers) {
		const match = numStr.trim().match(regex);
		if (match) {
			const num = parseInt(match[1], 10);
			if (Number.isFinite(num) && num > maxNumber) {
				maxNumber = num;
			}
		}
	}

	return `${prefix}-${String(maxNumber + 1).padStart(4, '0')}`;
}

export function computeOrderStatusFromItems(
	items: Array<{ status: OrderItemStatus }>,
	currentStatus?: OrderStatus
): OrderStatus {
	if (currentStatus === 'unconfirmed') return 'unconfirmed';
	if (currentStatus === 'cancelled') return 'cancelled';
	const activeItems = items.filter((i) => i.status !== 'cancelled');
	if (activeItems.length === 0) return 'cancelled';
	const hasNotDelivered = activeItems.some(
		(i) => i.status === 'pending_delivery' || i.status === 'ready'
	);
	return hasNotDelivered ? 'pending' : 'completed';
}

export function isOrderReadyToDeliver(order: {
	status?: OrderStatus;
	items: Array<{ status: OrderItemStatus }>;
}): boolean {
	if (order.status === 'completed' || order.status === 'cancelled' || order.status === 'unconfirmed') {
		return false;
	}
	const activeItems = order.items.filter((i) => i.status !== 'cancelled');
	if (activeItems.length === 0) return false;
	return (
		activeItems.every((i) => i.status === 'ready' || i.status === 'delivered') &&
		activeItems.some((i) => i.status === 'ready')
	);
}

/**
 * Indica si una orden activa o entregada todavía tiene saldo pendiente de cobro.
 */
export function hasOrderPendingBalance(order: {
	status: OrderStatus;
	paymentStatus: PaymentStatus;
	totalAmount: number;
	paidAmount: number;
}): boolean {
	if (order.status === 'cancelled') return false;
	if (order.paymentStatus === 'paid') return false;
	return order.totalAmount - order.paidAmount > 0.01;
}

export function computePaymentStatus(
	totalAmount: number,
	paidAmount: number,
	explicitStatus?: PaymentStatus
): { paymentStatus: PaymentStatus; normalizedPaidAmount: number } {
	if (totalAmount <= 0) {
		return { paymentStatus: 'paid', normalizedPaidAmount: 0 };
	}
	if (explicitStatus === 'paid') {
		return { paymentStatus: 'paid', normalizedPaidAmount: totalAmount };
	}
	if (explicitStatus === 'pending' && (!paidAmount || paidAmount <= 0)) {
		return { paymentStatus: 'pending', normalizedPaidAmount: 0 };
	}
	const clamped = Math.max(0, Math.min(totalAmount, paidAmount));
	if (clamped <= 0) {
		return { paymentStatus: 'pending', normalizedPaidAmount: 0 };
	}
	if (clamped >= totalAmount - 0.009) {
		return { paymentStatus: 'paid', normalizedPaidAmount: totalAmount };
	}
	return { paymentStatus: 'partially_paid', normalizedPaidAmount: clamped };
}
