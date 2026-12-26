import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const tabParam = url.searchParams.get('tab');
	const selectedItem = url.searchParams.get('item');

	let targetPath = '/inventory/stock';
	if (tabParam === 'products') {
		targetPath = '/products';
	} else if (tabParam === 'production') {
		targetPath = '/production';
	} else if (tabParam === 'recipes' || tabParam === 'bom' || (!tabParam && selectedItem)) {
		targetPath = '/inventory/recipes';
	} else if (tabParam === 'costs') {
		targetPath = '/inventory/costs';
	} else if (tabParam === 'losses') {
		targetPath = '/inventory/losses';
	}

	const next = new URL(targetPath, url);
	for (const [k, v] of url.searchParams.entries()) {
		if (k !== 'tab') {
			next.searchParams.set(k, v);
		}
	}

	throw redirect(302, `${next.pathname}${next.search}`);
};
