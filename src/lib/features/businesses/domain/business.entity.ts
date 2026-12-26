import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
import type { DeliveryMethod, PaymentMethod } from './commerce-methods.entity';
import type { MemberSection } from './permissions';

export const BUSINESS_ROLES = ['owner', 'admin', 'member'] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface TimeBlock {
	open: string;
	close: string;
}

export type OperationalCostType = 'active' | 'passive';

export interface OperationalCostResource {
	id: string;
	name: string;
	type: OperationalCostType;
	ratePerHour: number;
}

export interface BusinessSettings {
	operationalCosts?: OperationalCostResource[];
	currencySymbol?: string;
	/** Zona horaria IANA del negocio (ej. "America/Argentina/Buenos_Aires") */
	timezone?: string;
	/** Categorías de notificación custom del negocio */
	notificationTopics?: NotificationTopic[];
	/** Métodos de entrega configurados para la tienda pública y el bot */
	deliveryMethods?: DeliveryMethod[];
	/** Métodos de pago configurados para la tienda pública y el bot */
	paymentMethods?: PaymentMethod[];
	integrations?: {
		whatsapp?: {
			provider?: 'zernio';
			status: 'connected' | 'disconnected';
			phone?: string | null;
			pushName?: string | null;
			connectedAt?: string | null;
			disconnectedAt?: string | null;
			// Metadatos específicos de Zernio (Sandbox / Producción)
			zernioMode?: 'sandbox' | 'production';
			zernioProfileId?: string | null;
			zernioAccountId?: string | null;
			zernioSandboxPhone?: string | null;
			zernioSandboxNumber?: string | null;
			zernioTemplateName?: string | null;
			zernioTemplateLanguage?: string | null;
		};
		bot?: {
			enabled: boolean;
			systemPrompt?: string;
			catalogMode?: 'all' | 'selected';
			allowedProductIds?: string[];
			paymentInstructions?: string;
			toneLevel?: 1 | 2 | 3 | 4;
			useEmojis?: boolean;
			responseDelaySeconds?: number;
			customRules?: string;
			aiProvider?: 'ollama' | 'gemini';
			allowAudio?: boolean;
			transcribeAudio?: boolean;
			maxAudioDurationSeconds?: number;
			allowImages?: boolean;
			allowVideos?: boolean;
			manualReplyPauseMinutes?: number;
			pauseOnHumanAttention?: boolean;
			updatedAt?: string;
		};
		mcp?: {
			enabled: boolean;
			keyHash?: string | null;
			keyHint?: string | null;
			createdAt?: string | null;
			expiresAt?: string | null;
		};
	};
}

export interface DaySchedule {
	day: DayKey;
	label: string;
	shortLabel: string;
	enabled: boolean;
	blocks: TimeBlock[];
}

export interface Business {
	id: string;
	name: string;
	slug: string | null;
	description: string;
	whatsapp: string;
	/** JSON serializado de DaySchedule[] (o texto legible) */
	openingHours: string;
	settings?: BusinessSettings | null;
	createdAt: Date;
}

export interface UserBusinessMembership {
	business: Business;
	role: BusinessRole;
	permissions: MemberSection[];
	isActive: boolean;
	joinedAt: Date;
}

export interface BusinessTeamMember {
	userId: string;
	businessId: string;
	name: string;
	email: string;
	isStaffAccount: boolean;
	staffUsername: string | null;
	role: BusinessRole;
	permissions: MemberSection[];
	isActive: boolean;
	joinedAt: Date;
}

export interface CreateStaffMemberInput {
	name: string;
	username: string;
	password: string;
	role: Exclude<BusinessRole, 'owner'>;
	permissions?: MemberSection[];
}

export interface UpdateTeamMemberInput {
	name?: string;
	role?: Exclude<BusinessRole, 'owner'>;
	permissions?: MemberSection[];
	isActive?: boolean;
}

export interface CreateBusinessForUserInput {
	userId: string;
	name: string;
	slug: string;
	description: string;
	whatsapp: string;
	openingHours: string;
	settings?: BusinessSettings | null;
}

export interface UpdateBusinessInput {
	name?: string;
	slug?: string | null;
	description?: string;
	whatsapp?: string;
	openingHours?: string;
	settings?: BusinessSettings | null;
}

export function createDefaultWeeklySchedule(): DaySchedule[] {
	return [
		{
			day: 'mon',
			label: 'Lunes',
			shortLabel: 'Lun',
			enabled: true,
			blocks: [{ open: '09:00', close: '18:00' }]
		},
		{
			day: 'tue',
			label: 'Martes',
			shortLabel: 'Mar',
			enabled: true,
			blocks: [{ open: '09:00', close: '18:00' }]
		},
		{
			day: 'wed',
			label: 'Miércoles',
			shortLabel: 'Mié',
			enabled: true,
			blocks: [{ open: '09:00', close: '18:00' }]
		},
		{
			day: 'thu',
			label: 'Jueves',
			shortLabel: 'Jue',
			enabled: true,
			blocks: [{ open: '09:00', close: '18:00' }]
		},
		{
			day: 'fri',
			label: 'Viernes',
			shortLabel: 'Vie',
			enabled: true,
			blocks: [{ open: '09:00', close: '18:00' }]
		},
		{
			day: 'sat',
			label: 'Sábado',
			shortLabel: 'Sáb',
			enabled: true,
			blocks: [{ open: '09:00', close: '13:00' }]
		},
		{
			day: 'sun',
			label: 'Domingo',
			shortLabel: 'Dom',
			enabled: false,
			blocks: [{ open: '09:00', close: '13:00' }]
		}
	];
}

export function validateWeeklySchedule(schedule: DaySchedule[]): string | null {
	const enabledDays = schedule.filter((d) => d.enabled);
	if (enabledDays.length === 0) {
		return 'Debes habilitar al menos un día de atención.';
	}

	for (const day of enabledDays) {
		if (!day.blocks || day.blocks.length === 0) {
			return `El día ${day.label} está abierto pero no tiene bloques horarios configurados.`;
		}
		for (let i = 0; i < day.blocks.length; i++) {
			const block = day.blocks[i];
			if (!block.open || !block.close) {
				return `Completa la hora de inicio y fin en el bloque #${i + 1} de ${day.label}.`;
			}
			if (block.open >= block.close) {
				return `En ${day.label} (bloque #${i + 1}), la hora de cierre (${block.close}) debe ser posterior a la de apertura (${block.open}).`;
			}
		}
	}

	return null;
}

export function parseWeeklySchedule(raw: string): DaySchedule[] | null {
	if (!raw || !raw.trim().startsWith('[')) return null;
	try {
		const parsed = JSON.parse(raw);
		if (Array.isArray(parsed)) return parsed as DaySchedule[];
		return null;
	} catch {
		return null;
	}
}

export function formatWeeklyScheduleSummary(raw: string): string {
	const schedule = parseWeeklySchedule(raw);
	if (!schedule) return raw;

	const enabled = schedule.filter((d) => d.enabled && d.blocks.length > 0);
	if (enabled.length === 0) return 'Sin horarios configurados';

	return enabled
		.map((d) => {
			const ranges = d.blocks.map((b) => `${b.open}–${b.close}`).join(', ');
			return `${d.shortLabel}: ${ranges}`;
		})
		.join(' · ');
}

const JS_DAY_TO_KEY: Record<number, DayKey> = {
	0: 'sun',
	1: 'mon',
	2: 'tue',
	3: 'wed',
	4: 'thu',
	5: 'fri',
	6: 'sat'
};

const WEEKDAY_SHORT_TO_KEY: Record<string, DayKey> = {
	Sun: 'sun',
	Mon: 'mon',
	Tue: 'tue',
	Wed: 'wed',
	Thu: 'thu',
	Fri: 'fri',
	Sat: 'sat'
};

const DEFAULT_OPEN_STATUS_TIMEZONE = 'America/Argentina/Buenos_Aires';

export function getBusinessOpenStatus(
	rawOpeningHours: string,
	now: Date = new Date(),
	timeZone: string = DEFAULT_OPEN_STATUS_TIMEZONE
): {
	isOpen: boolean;
	todayKey: DayKey;
	activeBlock: TimeBlock | null;
} {
	let todayKey: DayKey = JS_DAY_TO_KEY[now.getDay()] ?? 'mon';
	let currentHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

	try {
		const tz = timeZone?.trim() || DEFAULT_OPEN_STATUS_TIMEZONE;
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			weekday: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).formatToParts(now);

		const weekdayStr = parts.find((p) => p.type === 'weekday')?.value;
		const rawHour = parts.find((p) => p.type === 'hour')?.value;
		const rawMin = parts.find((p) => p.type === 'minute')?.value;
		if (weekdayStr && WEEKDAY_SHORT_TO_KEY[weekdayStr]) {
			todayKey = WEEKDAY_SHORT_TO_KEY[weekdayStr];
		}
		if (rawHour && rawMin) {
			const normalizedHour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
			currentHm = `${normalizedHour}:${rawMin.padStart(2, '0')}`;
		}
	} catch {
		// Fallback a hora local del proceso si la zona horaria no es válida
	}

	const schedule = parseWeeklySchedule(rawOpeningHours);
	if (!schedule) {
		return { isOpen: false, todayKey, activeBlock: null };
	}

	const todaySchedule = schedule.find((d) => d.day === todayKey);
	if (!todaySchedule || !todaySchedule.enabled || todaySchedule.blocks.length === 0) {
		return { isOpen: false, todayKey, activeBlock: null };
	}

	for (const block of todaySchedule.blocks) {
		if (block.open && block.close && currentHm >= block.open && currentHm <= block.close) {
			return { isOpen: true, todayKey, activeBlock: block };
		}
	}

	return { isOpen: false, todayKey, activeBlock: null };
}
