import type { CreateStockLossInput, StockLoss, StockLossReason } from './stock-loss.entity';

export interface IStockLossRepository {
	create(input: CreateStockLossInput): Promise<StockLoss>;
	createIfNotExists(input: CreateStockLossInput): Promise<StockLoss | null>;
	findByBusiness(
		businessId: string,
		filter?: {
			itemId?: string;
			reason?: StockLossReason;
			from?: Date;
			to?: Date;
		}
	): Promise<StockLoss[]>;
	findById(id: string, businessId: string): Promise<StockLoss | null>;
}
