import type {
	CreateProductionOrderInput,
	ProductionOrder,
	ProductionOrderStatus,
	UpdateProductionOrderInput
} from './production-order.entity';

export interface ProductionOrderFilter {
	statuses?: ProductionOrderStatus[];
	itemId?: string;
	planningBatchId?: string;
	parentProductionOrderId?: string;
}

export interface IProductionOrderRepository {
	findByBusiness(businessId: string, filter?: ProductionOrderFilter): Promise<ProductionOrder[]>;
	findOpenByBusiness(businessId: string): Promise<ProductionOrder[]>;
	findById(id: string, businessId: string): Promise<ProductionOrder | null>;
	findByIdForUpdate(id: string, businessId: string): Promise<ProductionOrder | null>;
	create(input: CreateProductionOrderInput): Promise<ProductionOrder>;
	createMany(inputs: CreateProductionOrderInput[]): Promise<ProductionOrder[]>;
	update(
		id: string,
		businessId: string,
		input: UpdateProductionOrderInput
	): Promise<ProductionOrder | null>;
}
