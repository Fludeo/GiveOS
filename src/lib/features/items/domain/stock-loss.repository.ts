import type { CreateStockLossInput, StockLoss, StockLossReason } from './stock-loss.entity';

export interface StockLossQueryOptions {
	itemId?: string;
	reason?: StockLossReason;
	from?: Date;
	to?: Date;
	limit?: number;
}

export interface IStockLossRepository {
	create(input: CreateStockLossInput): Promise<StockLoss>;
	createIfNotExists(input: CreateStockLossInput): Promise<StockLoss | null>;
	findByBusiness(businessId: string, options?: StockLossQueryOptions): Promise<StockLoss[]>;
	findById(id: string, businessId: string): Promise<StockLoss | null>;
	findByIdempotencyKey?(businessId: string, idempotencyKey: string): Promise<StockLoss | null>;
}
