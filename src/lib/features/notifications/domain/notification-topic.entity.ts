export const NOTIFICATION_TOPIC_COLORS = [
	'rose',
	'amber',
	'indigo',
	'violet',
	'sky',
	'emerald',
	'slate'
] as const;

export type NotificationTopicColor = (typeof NOTIFICATION_TOPIC_COLORS)[number];
export type NotificationTopicPriority = 'normal' | 'high';

export interface NotificationTopic {
	id: string;
	slug: string;
	name: string;
	color: NotificationTopicColor;
	priority: NotificationTopicPriority;
	description?: string;
	allowAiTrigger?: boolean;
	enabled: boolean;
}

export const NOTIFICATION_TOPIC_COLOR_STYLES: Record<
	NotificationTopicColor,
	{ dot: string; badge: string; border: string; label: string }
> = {
	rose: {
		dot: 'bg-rose-500',
		badge: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
		border: 'border-rose-500/40',
		label: 'Rojo'
	},
	amber: {
		dot: 'bg-amber-500',
		badge: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
		border: 'border-amber-500/40',
		label: 'Ámbar'
	},
	indigo: {
		dot: 'bg-indigo-500',
		badge: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
		border: 'border-indigo-500/40',
		label: 'Índigo'
	},
	violet: {
		dot: 'bg-violet-500',
		badge: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
		border: 'border-violet-500/40',
		label: 'Violeta'
	},
	sky: {
		dot: 'bg-sky-500',
		badge: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
		border: 'border-sky-500/40',
		label: 'Celeste'
	},
	emerald: {
		dot: 'bg-emerald-500',
		badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
		border: 'border-emerald-500/40',
		label: 'Esmeralda'
	},
	slate: {
		dot: 'bg-slate-500',
		badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
		border: 'border-slate-500/40',
		label: 'Gris'
	}
};

export const DEFAULT_NOTIFICATION_TOPICS: NotificationTopic[] = [
	{
		id: 'human_attention',
		slug: 'atencion-humana',
		name: 'Atención humana',
		color: 'indigo',
		priority: 'high',
		description: 'El cliente solicita hablar con una persona o requiere asistencia manual.',
		allowAiTrigger: true,
		enabled: true
	},
	{
		id: 'complaint',
		slug: 'reclamo',
		name: 'Reclamo',
		color: 'rose',
		priority: 'high',
		description: 'El cliente expresa un problema, queja o disconformidad con un pedido.',
		allowAiTrigger: true,
		enabled: true
	},
	{
		id: 'quote',
		slug: 'presupuesto',
		name: 'Presupuesto',
		color: 'amber',
		priority: 'normal',
		description: 'Solicitud de cotización o pedido personalizado.',
		allowAiTrigger: false,
		enabled: true
	}
];

export function slugifyTopicName(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}

export function isValidTopicColor(value: unknown): value is NotificationTopicColor {
	return (
		typeof value === 'string' &&
		(NOTIFICATION_TOPIC_COLORS as readonly string[]).includes(value)
	);
}

export function normalizeNotificationTopic(raw: unknown): NotificationTopic | null {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;
	const name = typeof item.name === 'string' ? item.name.trim() : '';
	if (!name) return null;

	const rawId = typeof item.id === 'string' ? item.id.trim() : '';
	const slug =
		typeof item.slug === 'string' && item.slug.trim()
			? slugifyTopicName(item.slug)
			: slugifyTopicName(name);
	const id = rawId || slug || `topic-${Date.now()}`;

	const color: NotificationTopicColor = isValidTopicColor(item.color) ? item.color : 'indigo';
	const priority: NotificationTopicPriority = item.priority === 'high' ? 'high' : 'normal';
	const description =
		typeof item.description === 'string' && item.description.trim()
			? item.description.trim().slice(0, 200)
			: undefined;

	return {
		id,
		slug: slug || id,
		name: name.slice(0, 60),
		color,
		priority,
		...(description ? { description } : {}),
		allowAiTrigger: item.allowAiTrigger === true,
		enabled: item.enabled !== false
	};
}

export function getEffectiveNotificationTopics(
	settings?: { notificationTopics?: NotificationTopic[] } | null
): NotificationTopic[] {
	const list = settings?.notificationTopics;
	if (Array.isArray(list) && list.length > 0) {
		const normalized = list
			.map((item) => normalizeNotificationTopic(item))
			.filter((t): t is NotificationTopic => t !== null);
		if (normalized.length > 0) return normalized;
	}
	return DEFAULT_NOTIFICATION_TOPICS.map((t) => ({ ...t }));
}
