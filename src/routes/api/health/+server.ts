import { json, type RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler = async () => {
	return json({ ok: true, status: 'healthy' }, { status: 200 });
};
