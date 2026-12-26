import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { createItemSchema, updateItemSchema } from '#lib/schemas/item.schema';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import * as inventoryActions from '../_actions';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { activeBusiness } = await parent();
	const { itemService, recipeService, orderService } = getServices();

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [items, recipeSummaries, rawMaterialAtpMap, createItemForm, adjustItemForm, addStockBatchForm] =
		await Promise.all([
			itemService.listItems(activeBusiness.id),
			recipeService.getAllRecipeSummaries(activeBusiness.id),
			orderService.getRawMaterialAtpMap(activeBusiness.id, now),
			superValidate(zod4(createItemSchema)),
			superValidate(zod4(updateItemSchema)),
			superValidate(zod4(addStockBatchSchema))
		]);

	return {
		items,
		recipeSummaries,
		rawMaterialAtpMap,
		restockItemId: url.searchParams.get('restock'),
		createItemForm,
		adjustItemForm,
		addStockBatchForm
	};
};

export const actions: Actions = {
	...inventoryActions
};
