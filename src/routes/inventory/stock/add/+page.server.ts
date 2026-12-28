import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import { addStockBatchAction } from '../../_actions/add-stock-batch.action';
import { deleteStockBatchAction } from '../../_actions/delete-stock-batch.action';
import { discardStockAction } from '../../_actions/discard-stock.action';
import { sanitizeReturnTo } from '../../_components/stock-add-url';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { activeBusiness } = await parent();
	const { itemService, recipeService } = getServices();

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [items, recipeSummaries, addStockBatchForm] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		superValidate(zod4(addStockBatchSchema))
	]);

	const rawQty = url.searchParams.get('qty');
	const parsedQty = rawQty !== null && rawQty.trim() !== '' ? Number(rawQty) : NaN;
	const initialQty: number | '' =
		Number.isFinite(parsedQty) && parsedQty > 0 ? Number(parsedQty.toFixed(2)) : '';

	const initialTab: 'intake' | 'batches' =
		url.searchParams.get('tab') === 'batches' ? 'batches' : 'intake';

	return {
		items,
		recipeSummaries,
		addStockBatchForm,
		initialItemId: url.searchParams.get('item'),
		initialQty,
		initialTab,
		returnTo: sanitizeReturnTo(url.searchParams.get('returnTo'))
	};
};

export const actions: Actions = {
	addStockBatch: addStockBatchAction,
	deleteStockBatch: deleteStockBatchAction,
	discardStock: discardStockAction
};
