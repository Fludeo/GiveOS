import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const tabParam = url.searchParams.get('tab');
	const flowParam = url.searchParams.get('flow')?.trim();

	let targetPath = '/ai/flows';
	if (tabParam === 'personality') {
		targetPath = '/ai/config';
	} else if (flowParam) {
		targetPath = `/ai/flows/${encodeURIComponent(flowParam)}`;
	}

	const next = new URL(targetPath, url);
	for (const [k, v] of url.searchParams.entries()) {
		if (k !== 'tab' && k !== 'flow') {
			next.searchParams.set(k, v);
		}
	}

	throw redirect(302, `${next.pathname}${next.search}`);
};
