export interface PlanFeatures {
	whatsappBot: boolean;
	assistantChat: boolean;
	customAgentFlows: boolean;
	mcpEnabled: boolean;
	audioTranscription: boolean;
	mediaHandling: boolean;
	monthlyAiCredits: number;
	maxBusinesses: number | null;
	maxTeamMembers: number | null;
	maxAgentFlows: number | null;
	maxMessagingChannels: number | null;
}

export type BooleanFeatureKey =
	| 'whatsappBot'
	| 'assistantChat'
	| 'customAgentFlows'
	| 'mcpEnabled'
	| 'audioTranscription'
	| 'mediaHandling';

export type LimitFeatureKey =
	| 'maxBusinesses'
	| 'maxTeamMembers'
	| 'maxAgentFlows'
	| 'maxMessagingChannels';

export const DEFAULT_PLAN_FEATURES: PlanFeatures = {
	whatsappBot: false,
	assistantChat: true,
	customAgentFlows: false,
	mcpEnabled: false,
	audioTranscription: false,
	mediaHandling: false,
	monthlyAiCredits: 500,
	maxBusinesses: 1,
	maxTeamMembers: 2,
	maxAgentFlows: 1,
	maxMessagingChannels: 0
};

export interface PlanFeatureDefinition {
	key: keyof PlanFeatures;
	label: string;
	kind: 'boolean' | 'limit';
	description: string;
}

export const PLAN_FEATURE_DEFINITIONS: readonly PlanFeatureDefinition[] = [
	{
		key: 'whatsappBot',
		label: 'Bot de WhatsApp',
		kind: 'boolean',
		description: 'Respuestas automáticas con IA en WhatsApp'
	},
	{
		key: 'assistantChat',
		label: 'Asistente Interno IA',
		kind: 'boolean',
		description: 'Asistente de gestión dentro del panel'
	},
	{
		key: 'customAgentFlows',
		label: 'Flujos de Agente',
		kind: 'boolean',
		description: 'Editor visual y múltiples flujos conversacionales'
	},
	{
		key: 'mcpEnabled',
		label: 'Integración MCP',
		kind: 'boolean',
		description: 'Acceso externo por API Key / protocolo MCP'
	},
	{
		key: 'audioTranscription',
		label: 'Transcripción de Audios',
		kind: 'boolean',
		description: 'Entiende notas de voz de clientes'
	},
	{
		key: 'mediaHandling',
		label: 'Imágenes y Comprobantes',
		kind: 'boolean',
		description: 'Procesa comprobantes y fotos en el bot'
	},
	{
		key: 'monthlyAiCredits',
		label: 'Créditos IA / mes',
		kind: 'limit',
		description: 'Cuota mensual incluida en cada ciclo'
	},
	{
		key: 'maxBusinesses',
		label: 'Máx. sucursales',
		kind: 'limit',
		description: 'Cantidad de negocios/sucursales (vacío = ilimitado)'
	},
	{
		key: 'maxTeamMembers',
		label: 'Máx. miembros de equipo',
		kind: 'limit',
		description: 'Usuarios por negocio (vacío = ilimitado)'
	},
	{
		key: 'maxAgentFlows',
		label: 'Máx. flujos de agente',
		kind: 'limit',
		description: 'Flujos creados por negocio (vacío = ilimitado)'
	},
	{
		key: 'maxMessagingChannels',
		label: 'Máx. canales de mensajería',
		kind: 'limit',
		description: 'Canales conectados por negocio (WhatsApp, Instagram, etc.; 0 = sin bot, vacío = ilimitado)'
	}
] as const;

function normalizeLimit(value: unknown, fallback: number | null): number | null {
	if (value === null || value === '') return null;
	if (value === undefined) return fallback;
	const num = Number(value);
	if (!Number.isFinite(num) || num < 0) return fallback;
	return Math.floor(num);
}

export function parsePlanFeatures(raw: unknown): PlanFeatures {
	const obj =
		raw && typeof raw === 'object' && !Array.isArray(raw)
			? (raw as Record<string, unknown>)
			: {};

	const monthlyRaw = Number(obj.monthlyAiCredits);
	const monthlyAiCredits =
		Number.isFinite(monthlyRaw) && monthlyRaw >= 0
			? Math.floor(monthlyRaw)
			: DEFAULT_PLAN_FEATURES.monthlyAiCredits;

	const whatsappBot =
		typeof obj.whatsappBot === 'boolean'
			? obj.whatsappBot
			: DEFAULT_PLAN_FEATURES.whatsappBot;

	return {
		whatsappBot,
		assistantChat:
			typeof obj.assistantChat === 'boolean'
				? obj.assistantChat
				: DEFAULT_PLAN_FEATURES.assistantChat,
		customAgentFlows:
			typeof obj.customAgentFlows === 'boolean'
				? obj.customAgentFlows
				: DEFAULT_PLAN_FEATURES.customAgentFlows,
		mcpEnabled:
			typeof obj.mcpEnabled === 'boolean'
				? obj.mcpEnabled
				: DEFAULT_PLAN_FEATURES.mcpEnabled,
		audioTranscription:
			typeof obj.audioTranscription === 'boolean'
				? obj.audioTranscription
				: DEFAULT_PLAN_FEATURES.audioTranscription,
		mediaHandling:
			typeof obj.mediaHandling === 'boolean'
				? obj.mediaHandling
				: DEFAULT_PLAN_FEATURES.mediaHandling,
		monthlyAiCredits,
		maxBusinesses: normalizeLimit(obj.maxBusinesses, DEFAULT_PLAN_FEATURES.maxBusinesses),
		maxTeamMembers: normalizeLimit(obj.maxTeamMembers, DEFAULT_PLAN_FEATURES.maxTeamMembers),
		maxAgentFlows: normalizeLimit(obj.maxAgentFlows, DEFAULT_PLAN_FEATURES.maxAgentFlows),
		maxMessagingChannels: normalizeLimit(
			obj.maxMessagingChannels,
			whatsappBot ? 1 : DEFAULT_PLAN_FEATURES.maxMessagingChannels
		)
	};
}

export function mergePlanFeatures(
	base: PlanFeatures,
	overrides?: Partial<PlanFeatures> | null
): PlanFeatures {
	if (!overrides || typeof overrides !== 'object') return base;
	return parsePlanFeatures({
		...base,
		...overrides
	});
}
