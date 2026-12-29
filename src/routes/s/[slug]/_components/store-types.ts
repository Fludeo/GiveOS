import type { PriceTier } from '#lib/features/orders/domain/order.entity';
import type { getBusinessOpenStatus } from '#lib/features/businesses/domain/business.entity';

export interface StoreProduct {
	id: string;
	name: string;
	description: string;
	salePrice: number;
	isCombo: boolean;
	pricingTiers: PriceTier[];
}

export interface StoreCartItem {
	product: StoreProduct;
	quantity: number;
	unitPrice: number;
	subtotal: number;
	discountPct: number;
}

export type StoreOpenStatus = ReturnType<typeof getBusinessOpenStatus>;
