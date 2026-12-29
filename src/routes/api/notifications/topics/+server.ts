import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getDb } from '#lib/server/db/index';
import { getServices } from '#lib/server/container';
import { businesses } from '#lib/server/db/schema';
import { buildTopicUsageMap } from '#lib/features/ai/domain/agent-flow.entity';
import {
	getEffectiveNotificationTopics,
	normalizeNotificationTopic,
	slugifyTopicName,
	type NotificationTopic
} from '#lib/features/notifications/domain/notification-topic.entity';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}
	const businessId = url.searchParams.get('businessId');
	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, ['integrations', 'messages', 'agents']);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	return json({
		success: true,
		topics: getEffectiveNotificationTopics(activeBusiness.settings)
	});
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
	if (!businessId || !Array.isArray(body.topics)) {
		return json({ error: 'businessId y topics (array) son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, ['integrations', 'agents']);
	if (!access.ok) return access.response;

	const db = getDb();
	const existing = await db.query.businesses.findFirst({
		where: eq(businesses.id, businessId)
	});
	if (!existing) {
		return json({ error: 'Negocio no encontrado' }, { status: 404 });
	}

	const seenIds = new Set<string>();
	const sanitized: NotificationTopic[] = [];
	for (const raw of body.topics) {
		const normalized = normalizeNotificationTopic(raw);
		if (!normalized) continue;
		let uniqueId = normalized.id;
		let suffix = 2;
		while (seenIds.has(uniqueId)) {
			uniqueId = `${normalized.id}-${suffix++}`;
		}
		seenIds.add(uniqueId);
		sanitized.push({ ...normalized, id: uniqueId });
	}

	// Evitar eliminar categorías de notificación que estén referenciadas en algún flujo del negocio
	const { agentFlowService } = getServices();
	const flows = await agentFlowService.listFlows(businessId);
	const usageMap = buildTopicUsageMap(flows);
	const nextIds = new Set(sanitized.map((t) => t.id));
	const existingTopics = getEffectiveNotificationTopics(existing.settings);
	for (const [usedTopicId, flowNames] of Object.entries(usageMap)) {
		if (!nextIds.has(usedTopicId)) {
			const topicName = existingTopics.find((t) => t.id === usedTopicId)?.name ?? usedTopicId;
			return json(
				{
					error: `No se puede eliminar la notificación "${topicName}" porque está en uso en: ${flowNames.join(', ')}.`
				},
				{ status: 409 }
			);
		}
	}

	const nextSettings = {
		...(existing.settings || {}),
		notificationTopics: sanitized
	};

	await db
		.update(businesses)
		.set({ settings: nextSettings })
		.where(eq(businesses.id, businessId));

	return json({ success: true, topics: sanitized });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
	const rawName = typeof body.name === 'string' ? body.name.trim() : '';
	if (!businessId || !rawName) {
		return json({ error: 'businessId y name son requeridos' }, { status: 400 });
	}

	const access = await requireBusinessApiAccess(locals, businessId, ['integrations', 'agents']);
	if (!access.ok) return access.response;

	const db = getDb();
	const existing = await db.query.businesses.findFirst({
		where: eq(businesses.id, businessId)
	});
	if (!existing) {
		return json({ error: 'Negocio no encontrado' }, { status: 404 });
	}

	const currentTopics = getEffectiveNotificationTopics(existing.settings);
	const baseSlug = slugifyTopicName(rawName) || `topic-${Date.now()}`;
	let id = baseSlug;
	let suffix = 2;
	while (currentTopics.some((t) => t.id === id)) {
		id = `${baseSlug}-${suffix++}`;
	}

	const created = normalizeNotificationTopic({
		id,
		slug: baseSlug,
		name: rawName,
		color: body.color,
		priority: body.priority,
		description: body.description,
		allowAiTrigger: body.allowAiTrigger === true,
		enabled: true
	});

	if (!created) {
		return json({ error: 'Datos de notificación inválidos' }, { status: 400 });
	}

	const nextTopics = [...currentTopics, created];
	const nextSettings = {
		...(existing.settings || {}),
		notificationTopics: nextTopics
	};

	await db
		.update(businesses)
		.set({ settings: nextSettings })
		.where(eq(businesses.id, businessId));

	return json({ success: true, topic: created, topics: nextTopics });
};
