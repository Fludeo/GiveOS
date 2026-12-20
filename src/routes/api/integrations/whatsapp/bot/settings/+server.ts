import { json, type RequestHandler } from '@sveltejs/kit';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getDb } from '#lib/server/db/index';
import { businesses } from '#lib/server/db/schema';
import { eq } from 'drizzle-orm';
import {
	GLOBAL_BOT_SYSTEM_PROMPT,
	normalizeBotResponseDelaySeconds,
	normalizeManualReplyPauseMinutes,
	normalizeMaxAudioDurationSeconds,
	type BotToneLevel
} from '#lib/features/ai/domain/bot-config.entity';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'No autorizado' }, { status: 401 });
	}

	const body = await request.json().catch(() => ({}));
	const {
		businessId,
		enabled,
		systemPrompt,
		catalogMode,
		allowedProductIds,
		paymentInstructions,
		toneLevel,
		useEmojis,
		responseDelaySeconds,
		customRules,
		aiProvider,
		allowAudio,
		allowImages,
		allowVideos,
		maxAudioDurationSeconds,
		manualReplyPauseMinutes,
		pauseOnHumanAttention
	} = body;

	if (!businessId) {
		return json({ error: 'businessId requerido' }, { status: 400 });
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const db = getDb();
	const existing = await db.query.businesses.findFirst({
		where: eq(businesses.id, businessId)
	});

	if (!existing) {
		return json({ error: 'Negocio no encontrado' }, { status: 404 });
	}

	const currentSettings = existing.settings || {};
	const currentIntegrations = currentSettings.integrations || {};
	const existingBot = currentIntegrations.bot || { enabled: false };

	const nextPaymentInstructions =
		typeof paymentInstructions === 'string'
			? paymentInstructions.trim()
			: existingBot.paymentInstructions || '';

	const nextToneLevel: BotToneLevel =
		toneLevel === 1 || toneLevel === 2 || toneLevel === 3 || toneLevel === 4
			? toneLevel
			: (existingBot.toneLevel ?? 2);

	const nextUseEmojis =
		typeof useEmojis === 'boolean' ? useEmojis : (existingBot.useEmojis ?? false);

	const nextResponseDelaySeconds =
		responseDelaySeconds !== undefined && responseDelaySeconds !== null
			? normalizeBotResponseDelaySeconds(responseDelaySeconds)
			: normalizeBotResponseDelaySeconds(existingBot.responseDelaySeconds);

	const nextCustomRules =
		typeof customRules === 'string' ? customRules.trim() : existingBot.customRules || '';

	const isLocalDev = process.env.NODE_ENV !== 'production';
	const nextAiProvider =
		isLocalDev && (aiProvider === 'ollama' || aiProvider === 'gemini')
			? aiProvider
			: existingBot.aiProvider;

	const nextAllowAudio =
		typeof allowAudio === 'boolean'
			? allowAudio
			: (existingBot.allowAudio ?? existingBot.transcribeAudio ?? true);

	const nextAllowImages =
		typeof allowImages === 'boolean' ? allowImages : (existingBot.allowImages ?? true);

	const nextAllowVideos =
		typeof allowVideos === 'boolean' ? allowVideos : (existingBot.allowVideos ?? false);

	const nextMaxAudioDurationSeconds =
		maxAudioDurationSeconds !== undefined && maxAudioDurationSeconds !== null
			? normalizeMaxAudioDurationSeconds(maxAudioDurationSeconds)
			: normalizeMaxAudioDurationSeconds(existingBot.maxAudioDurationSeconds);

	const nextManualReplyPauseMinutes =
		manualReplyPauseMinutes !== undefined && manualReplyPauseMinutes !== null
			? normalizeManualReplyPauseMinutes(manualReplyPauseMinutes)
			: normalizeManualReplyPauseMinutes(existingBot.manualReplyPauseMinutes);

	const nextPauseOnHumanAttention =
		typeof pauseOnHumanAttention === 'boolean'
			? pauseOnHumanAttention
			: (existingBot.pauseOnHumanAttention ?? false);

	const updatedBot = {
		enabled: typeof enabled === 'boolean' ? enabled : (existingBot.enabled ?? false),
		systemPrompt:
			typeof systemPrompt === 'string' && systemPrompt.trim()
				? systemPrompt.trim()
				: existingBot.systemPrompt || GLOBAL_BOT_SYSTEM_PROMPT,
		catalogMode:
			catalogMode === 'selected' || catalogMode === 'all'
				? catalogMode
				: existingBot.catalogMode || 'all',
		allowedProductIds: Array.isArray(allowedProductIds)
			? allowedProductIds.filter((id): id is string => typeof id === 'string')
			: existingBot.allowedProductIds || [],
		paymentInstructions: nextPaymentInstructions,
		toneLevel: nextToneLevel,
		useEmojis: nextUseEmojis,
		responseDelaySeconds: nextResponseDelaySeconds,
		customRules: nextCustomRules,
		allowAudio: nextAllowAudio,
		transcribeAudio: nextAllowAudio,
		maxAudioDurationSeconds: nextMaxAudioDurationSeconds,
		allowImages: nextAllowImages,
		allowVideos: nextAllowVideos,
		manualReplyPauseMinutes: nextManualReplyPauseMinutes,
		pauseOnHumanAttention: nextPauseOnHumanAttention,
		...(nextAiProvider ? { aiProvider: nextAiProvider } : {}),
		updatedAt: new Date().toISOString()
	};

	const updatedSettings = {
		...currentSettings,
		integrations: {
			...currentIntegrations,
			bot: updatedBot
		}
	};

	await db
		.update(businesses)
		.set({ settings: updatedSettings })
		.where(eq(businesses.id, businessId));

	return json({
		success: true,
		botSettings: updatedBot
	});
};
