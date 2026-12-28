import {
	formatExpirationCountdown,
	getNextExpiringBatch,
	getShelfLifePolicy,
	getShelfLifeValue,
	isBatchExpiringSoon,
	isImmediateShelfLife,
	isPhantomItem,
	type Item,
	type ShelfLifePolicy
} from '#lib/features/items/domain/item.entity';

export interface RawMaterialAtpInfo {
	activeStock: number;
	committedQty: number;
	availableToPromise: number;
}

export interface StockRecipeSummary {
	directComponentsCount: number;
	estimatedUnitCost: number;
}

export type StockFilterType = 'all' | 'buy' | 'make' | 'both';

export interface StockItemViewModel {
	isPhantom: boolean;
	isImmediate: boolean;
	shelfPolicy: ShelfLifePolicy;
	shelfValue: number | null;
	isLow: boolean;
	nextExpiring: ReturnType<typeof getNextExpiringBatch>;
	isPastExpiry: boolean;
	isExpiringSoon: boolean;
	expirationCountdown: string | null;
	recipeSummary: StockRecipeSummary | undefined;
	latestBatch: NonNullable<Item['batches']>[number] | null;
	rawAtp: RawMaterialAtpInfo | undefined;
	hasCommittedAtp: boolean;
	isAtpLow: boolean;
}

export function isLowStockItem(item: Item): boolean {
	if (isImmediateShelfLife(item) || isPhantomItem(item)) return false;
	return item.minStock > 0 && item.currentStock <= item.minStock;
}

export function isExpiringSoonItem(item: Item): boolean {
	if (isImmediateShelfLife(item) || isPhantomItem(item)) return false;
	const next = getNextExpiringBatch(item);
	if (!next) return false;
	return isBatchExpiringSoon(next.batch.expiresAt) || next.hoursRemaining <= 0;
}

export function buildStockItemViewModel(
	item: Item,
	recipeSummaries: Record<string, StockRecipeSummary>,
	rawMaterialAtpMap: Record<string, RawMaterialAtpInfo>
): StockItemViewModel {
	const isPhantom = isPhantomItem(item);
	const isImmediate = isImmediateShelfLife(item);
	const shelfPolicy = item.replenishmentMode !== 'buy' ? getShelfLifePolicy(item) : 'none';
	const shelfValue = item.replenishmentMode !== 'buy' ? getShelfLifeValue(item) : null;
	const isLow = isLowStockItem(item);
	const nextExpiring = !isImmediate && !isPhantom ? getNextExpiringBatch(item) : null;
	const isPastExpiry = Boolean(nextExpiring && nextExpiring.hoursRemaining <= 0);
	const isExpiringSoon = Boolean(
		nextExpiring && !isPastExpiry && isBatchExpiringSoon(nextExpiring.batch.expiresAt)
	);
	const expirationCountdown = nextExpiring
		? formatExpirationCountdown(nextExpiring.batch.expiresAt)
		: null;
	const recipeSummary = recipeSummaries[item.id];
	const latestBatch =
		item.batches && item.batches.length > 0 ? item.batches[item.batches.length - 1] : null;
	const rawAtp = item.replenishmentMode !== 'make' ? rawMaterialAtpMap[item.id] : undefined;
	const hasCommittedAtp = Boolean(rawAtp && rawAtp.committedQty > 0);
	const isAtpLow = Boolean(
		rawAtp &&
			(rawAtp.availableToPromise <= 0 ||
				(item.minStock > 0 && rawAtp.availableToPromise <= item.minStock))
	);

	return {
		isPhantom,
		isImmediate,
		shelfPolicy,
		shelfValue,
		isLow,
		nextExpiring,
		isPastExpiry,
		isExpiringSoon,
		expirationCountdown,
		recipeSummary,
		latestBatch,
		rawAtp,
		hasCommittedAtp,
		isAtpLow
	};
}
