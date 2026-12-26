import type { Actions, PageServerLoad } from './$types';
import * as inventoryActions from '../_actions';

export const load: PageServerLoad = async ({ parent }) => {
	await parent();
	return {};
};

export const actions: Actions = {
	...inventoryActions
};
