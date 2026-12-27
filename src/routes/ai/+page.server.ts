import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const tabParam = url.searchParams.get('tab');
	const targetPath = tabParam === 'personality' ? '/ai/config' : '/ai/flows';

	const next = new URL(targetPath, url);
	for (const [k, v] of url.searchParams.entries()) {
		if (k !== 'tab') {
			next.searchParams.set(k, v);
		}
	}

	throw redirect(302, `${next.pathname}${next.search}`);
};
