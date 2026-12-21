import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getDb } from '#lib/server/db';
import { assistantSessions } from '#lib/server/db/schema';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const sessionId = url.searchParams.get('sessionId');
	const access = await requireBusinessApiAccess(locals, businessId, 'assistant');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	if (!locals.user) return json({ error: 'No autorizado' }, { status: 401 });
	const db = getDb();

	if (sessionId) {
		const [session] = await db
			.select()
			.from(assistantSessions)
			.where(
				and(
					eq(assistantSessions.id, sessionId),
					eq(assistantSessions.businessId, activeBusiness.id),
					eq(assistantSessions.userId, locals.user.id)
				)
			)
			.limit(1);

		if (!session) {
			return json({ error: 'Conversación no encontrada' }, { status: 404 });
		}
		return json({ success: true, session });
	}

	const rows = await db
		.select({
			id: assistantSessions.id,
			title: assistantSessions.title,
			updatedAt: assistantSessions.updatedAt,
			createdAt: assistantSessions.createdAt,
			messages: assistantSessions.messages
		})
		.from(assistantSessions)
		.where(
			and(
				eq(assistantSessions.businessId, activeBusiness.id),
				eq(assistantSessions.userId, locals.user.id)
			)
		)
		.orderBy(desc(assistantSessions.updatedAt))
		.limit(30);

	return json({
		success: true,
		sessions: rows.map((r) => ({
			id: r.id,
			title: r.title,
			messagesCount: Array.isArray(r.messages) ? r.messages.length : 0,
			updatedAt: r.updatedAt,
			createdAt: r.createdAt
		}))
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, action = 'create', sessionId, title } = body;
	const access = await requireBusinessApiAccess(locals, businessId, 'assistant');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	if (!locals.user) return json({ error: 'No autorizado' }, { status: 401 });
	const db = getDb();

	if (action === 'delete') {
		if (!sessionId) {
			return json({ error: 'sessionId es requerido' }, { status: 400 });
		}
		await db
			.delete(assistantSessions)
			.where(
				and(
					eq(assistantSessions.id, sessionId),
					eq(assistantSessions.businessId, activeBusiness.id),
					eq(assistantSessions.userId, locals.user.id)
				)
			);
		return json({ success: true, deletedId: sessionId });
	}

	const [created] = await db
		.insert(assistantSessions)
		.values({
			businessId: activeBusiness.id,
			userId: locals.user.id,
			title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : 'Nueva conversación',
			messages: []
		})
		.returning();

	return json({ success: true, session: created });
};
