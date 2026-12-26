import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { addRecipeLineSchema } from '#lib/schemas/recipe-line.schema';
import { saveRecipeOperationalCostsSchema } from '#lib/schemas/recipe-operational-costs.schema';
import { createItemSchema, updateItemSchema } from '#lib/schemas/item.schema';
import * as inventoryActions from '../_actions';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { activeBusiness } = await parent();
	const { itemService, recipeService } = getServices();

	const now = new Date();
	await itemService.reconcileBusinessExpiredStock(activeBusiness.id, now);

	const [
		items,
		recipeSummaries,
		addRecipeLineForm,
		recipeCostsForm,
		createItemForm,
		editRecipeItemForm
	] = await Promise.all([
		itemService.listItems(activeBusiness.id),
		recipeService.getAllRecipeSummaries(activeBusiness.id),
		superValidate(zod4(addRecipeLineSchema)),
		superValidate(zod4(saveRecipeOperationalCostsSchema)),
		superValidate(zod4(createItemSchema)),
		superValidate(zod4(updateItemSchema))
	]);

	const selectedParam = url.searchParams.get('item');
	const defaultItem =
		items.find((i) => i.id === selectedParam) ??
		items.find((i) => i.replenishmentMode === 'make' || i.replenishmentMode === 'both') ??
		items[0] ??
		null;

	const selectedRecipeTree = defaultItem
		? await recipeService.getRecipeTree(activeBusiness.id, defaultItem.id)
		: null;

	return {
		items,
		recipeSummaries,
		selectedRecipeTree,
		addRecipeLineForm,
		recipeCostsForm,
		createItemForm,
		editRecipeItemForm
	};
};

export const actions: Actions = {
	...inventoryActions
};
