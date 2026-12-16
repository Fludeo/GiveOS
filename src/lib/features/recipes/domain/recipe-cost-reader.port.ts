export interface IRecipeCostReader {
	getEstimatedUnitCost(businessId: string, itemId: string): Promise<number>;
}
