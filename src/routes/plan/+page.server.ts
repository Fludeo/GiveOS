import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const next = new URL('/settings', url);
	for (const [k, v] of url.searchParams.entries()) {
		next.searchParams.set(k, v);
	}
	next.searchParams.set('tab', 'plan');

	throw redirect(302, `${next.pathname}${next.search}`);
};
