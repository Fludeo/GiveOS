import type { PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';

export const load: PageServerLoad = async ({ parent }) => {
	const { activeBusiness } = await parent();
	const { itemService } = getServices();

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);
	const stockLosses = await itemService.listStockLosses(activeBusiness.id, { limit: 200 });

	return {
		stockLosses
	};
};
