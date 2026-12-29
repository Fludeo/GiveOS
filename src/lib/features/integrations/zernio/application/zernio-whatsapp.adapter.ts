import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index';
import { getServices } from '#lib/server/container';
import { businesses, chatMessages } from '#lib/server/db/schema';
import {
	JOB_QUEUES,
	JobRateLimitError,
	type IJobQueue
} from '#lib/shared/kernel';
import type { BusinessSettings } from '#lib/features/businesses/domain/business.entity';
import { getChatService } from '#lib/features/messaging/application/chat.service';
import {
	contactsMatch,
	type ChannelSessionInfo,
	type ChatMessage,
	type ChatMessageAttachment,
	type ChatMessageAttachmentType,
	type ChatMessageKey
} from '#lib/features/messaging/domain/chat.entity';
import type { ChatActorInfo } from '#lib/features/messaging/domain/chat-event.entity';
import type { MessagingChannelPort } from '#lib/features/messaging/domain/messaging-channel.port';
import { DrizzleChatRepository } from '#lib/features/messaging/infrastructure/drizzle-chat.repository';
import { formatMarkdownForWhatsApp } from '#lib/features/ai/domain/bot-message-formatter';
import { getZernioApiKey, getZernioClient, isZernioConfigured } from '../infrastructure/zernio-client';
import {
	DEFAULT_BOT_CONFIG,
	formatAudioDurationLimitLabel,
	normalizeMaxAudioDurationSeconds
} from '#lib/features/ai/domain/bot-config.entity';
import { transcribeAudioWithGemini } from '#lib/features/ai/infrastructure/gemini-ai-provider';

export interface ZernioSandboxStartResult {
	sandboxNumber: string | null;
	accountId: string;
	phone: string;
	templateName: string | null;
	templateLanguage: string | null;
	status: 'pending' | 'active';
}

export interface ZernioSandboxStatusResult {
	active: boolean;
	status: string;
	phoneE164?: string | null;
	accountId?: string | null;
	sandboxNumber?: string | null;
}

export interface ZernioOutboundMessageJob {
	businessId: string;
	toContact: string;
	text: string;
	isBot: boolean;
	idempotencyKey: string;
	localMessageId: string;
}

const inFlightZernioMessageIds = new Set<string>();

function parseRetryAfterHeader(raw: unknown): number | null {
	if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
		return Math.ceil(raw);
	}
	if (typeof raw === 'string' && raw.trim()) {
		const asNum = Number(raw.trim());
		if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);
		const parsedDate = Date.parse(raw.trim());
		if (Number.isFinite(parsedDate)) {
			const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
			if (diffSec > 0) return diffSec;
		}
	}
	return null;
}

export function extractZernioRateLimitError(resOrErr: any): JobRateLimitError | null {
	if (!resOrErr) return null;
	const status =
		resOrErr?.response?.status ??
		resOrErr?.status ??
		resOrErr?.statusCode ??
		resOrErr?.error?.status ??
		resOrErr?.error?.statusCode;
	const code = resOrErr?.error?.code ?? resOrErr?.code;
	const message =
		resOrErr?.error?.error ??
		resOrErr?.error?.message ??
		resOrErr?.message ??
		'Zernio rate limit reached (429)';

	const isRateLimited =
		status === 429 ||
		code === 'rate_limited' ||
		(typeof message === 'string' && /\b429\b|rate[_\s-]?limit/i.test(message));

	if (!isRateLimited) return null;

	const headerVal =
		resOrErr?.response?.headers?.get?.('retry-after') ??
		resOrErr?.response?.headers?.['retry-after'] ??
		resOrErr?.headers?.get?.('retry-after') ??
		resOrErr?.headers?.['retry-after'] ??
		resOrErr?.error?.retryAfter ??
		resOrErr?.retryAfter;

	const retryAfterSeconds = parseRetryAfterHeader(headerVal) ?? 15;
	return new JobRateLimitError(String(message), retryAfterSeconds);
}

export class ZernioWhatsAppAdapter implements MessagingChannelPort {
	readonly channelId = 'whatsapp' as const;
	private readonly chatRepository = new DrizzleChatRepository();
	private sessionCache = new Map<string, ChannelSessionInfo>();
	private jobQueue?: IJobQueue;

	configureJobQueue(queue: IJobQueue): void {
		this.jobQueue = queue;
	}

	private buildSessionInfo(
		businessId: string,
		wa?: NonNullable<BusinessSettings['integrations']>['whatsapp']
	): ChannelSessionInfo {
		const isConnected = wa?.status === 'connected' && Boolean(wa?.zernioAccountId);
		const phone = wa?.phone || wa?.zernioSandboxPhone || wa?.zernioSandboxNumber || null;

		return {
			businessId,
			channel: 'whatsapp',
			status: isConnected ? 'connected' : 'disconnected',
			phone,
			pushName:
				wa?.pushName ||
				(wa?.zernioMode === 'sandbox' ? 'Zernio WhatsApp Sandbox' : 'Zernio WhatsApp'),
			qr: null,
			connectedAt: wa?.connectedAt || null,
			messages: []
		};
	}

	getSessionInfo(businessId: string): ChannelSessionInfo {
		const cached = this.sessionCache.get(businessId);
		if (cached) return cached;

		return {
			businessId,
			channel: 'whatsapp',
			status: 'disconnected',
			phone: null,
			pushName: null,
			qr: null,
			connectedAt: null,
			messages: []
		};
	}

	async getSessionInfoAsync(businessId: string): Promise<ChannelSessionInfo> {
		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});

		const info = this.buildSessionInfo(businessId, biz?.settings?.integrations?.whatsapp);
		this.sessionCache.set(businessId, info);
		return info;
	}

	private async updateBusinessWhatsAppSettings(
		businessId: string,
		patch: Partial<NonNullable<NonNullable<BusinessSettings['integrations']>['whatsapp']>>
	): Promise<NonNullable<NonNullable<BusinessSettings['integrations']>['whatsapp']>> {
		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});

		const currentSettings: BusinessSettings = (biz?.settings as BusinessSettings) || {};
		const currentWa = currentSettings.integrations?.whatsapp || { status: 'disconnected' as const };
		const nextWa = {
			...currentWa,
			...patch,
			provider: 'zernio' as const
		};

		const nextSettings: BusinessSettings = {
			...currentSettings,
			integrations: {
				...currentSettings.integrations,
				whatsapp: nextWa
			}
		};

		await db.update(businesses).set({ settings: nextSettings }).where(eq(businesses.id, businessId));

		const info = this.buildSessionInfo(businessId, nextWa);
		this.sessionCache.set(businessId, info);

		getChatService().broadcast(businessId, {
			type: 'whatsapp:status',
			businessId,
			status: info.status,
			phone: info.phone,
			pushName: info.pushName
		});

		return nextWa;
	}

	/**
	 * Inicia la activación del Sandbox compartido de Zernio para un número en formato E.164 (ej. +54911...).
	 */
	async startSandboxSession(businessId: string, phoneE164: string): Promise<ZernioSandboxStartResult> {
		const cleaned = phoneE164.trim();
		if (!/^\+\d{8,15}$/.test(cleaned)) {
			throw new Error('Ingresa un número de teléfono válido en formato E.164 (ej. +5491123456789).');
		}

		const zernio = getZernioClient();

		// 1. Obtener sandbox accountId y template
		const numbersRes: any = await zernio.phonenumbers.listPhoneNumbers();
		if (numbersRes?.error) {
			throw new Error(
				numbersRes.error?.error || numbersRes.error?.message || 'Error consultando números en Zernio.'
			);
		}
		const sandbox = numbersRes?.data?.sandbox;
		if (!sandbox?.accountId) {
			throw new Error('El sandbox de WhatsApp no está habilitado en tu cuenta de Zernio.');
		}

		// 2. Iniciar sesión sandbox (Zernio envía el template sandbox_start al teléfono)
		const startedRes: any = await zernio.whatsappsandbox.createWhatsAppSandboxSession({
			body: { phone: cleaned } as any
		});
		if (startedRes?.error) {
			throw new Error(
				startedRes.error?.error ||
					startedRes.error?.message ||
					'No se pudo iniciar la sesión sandbox en Zernio.'
			);
		}

		const started = startedRes?.data || {};
		const sandboxNumber: string | null = started.sandboxNumber || sandbox.phoneNumber || null;
		const templateName: string | null = sandbox.template?.name || null;
		const templateLanguage: string | null = sandbox.template?.language || 'en';

		await this.updateBusinessWhatsAppSettings(businessId, {
			status: 'disconnected',
			zernioMode: 'sandbox',
			zernioAccountId: sandbox.accountId,
			zernioSandboxPhone: cleaned,
			zernioSandboxNumber: sandboxNumber,
			zernioTemplateName: templateName,
			zernioTemplateLanguage: templateLanguage,
			phone: cleaned.replace(/\D/g, ''),
			pushName: 'Zernio WhatsApp Sandbox'
		});

		return {
			sandboxNumber,
			accountId: sandbox.accountId,
			phone: cleaned,
			templateName,
			templateLanguage,
			status: started.status === 'active' ? 'active' : 'pending'
		};
	}

	/**
	 * Verifica si el usuario ya respondió el mensaje del Sandbox para marcar la sesión como activa.
	 */
	async checkSandboxSession(businessId: string): Promise<ZernioSandboxStatusResult> {
		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		const wa = biz?.settings?.integrations?.whatsapp;

		const zernio = getZernioClient();
		const sessionsRes: any = await zernio.whatsappsandbox.listWhatsAppSandboxSessions();
		if (sessionsRes?.error) {
			throw new Error(
				sessionsRes.error?.error ||
					sessionsRes.error?.message ||
					'Error consultando sesiones sandbox en Zernio.'
			);
		}

		const sessions: any[] = sessionsRes?.data?.sessions || [];
		const matched =
			sessions.find((s) => wa?.zernioSandboxPhone && contactsMatch(s.phoneE164, wa.zernioSandboxPhone)) ||
			sessions[0];

		if (!matched) {
			return {
				active: false,
				status: 'not_found',
				accountId: wa?.zernioAccountId || null,
				sandboxNumber: wa?.zernioSandboxNumber || null
			};
		}

		const isActive = matched.status === 'active';
		if (isActive) {
			// Asegurar que tenemos accountId y template del sandbox
			let accountId = wa?.zernioAccountId || null;
			let templateName = wa?.zernioTemplateName || null;
			let templateLanguage = wa?.zernioTemplateLanguage || null;

			if (!accountId) {
				const numbersRes: any = await zernio.phonenumbers.listPhoneNumbers();
				const sandbox = numbersRes?.data?.sandbox;
				if (sandbox?.accountId) {
					accountId = sandbox.accountId;
					templateName = sandbox.template?.name || templateName;
					templateLanguage = sandbox.template?.language || templateLanguage;
				}
			}

			await this.updateBusinessWhatsAppSettings(businessId, {
				status: 'connected',
				zernioMode: 'sandbox',
				zernioAccountId: accountId,
				zernioSandboxPhone: matched.phoneE164 || wa?.zernioSandboxPhone || null,
				zernioTemplateName: templateName,
				zernioTemplateLanguage: templateLanguage,
				phone: (matched.phoneE164 || wa?.zernioSandboxPhone || '').replace(/\D/g, ''),
				pushName: 'Zernio WhatsApp Sandbox',
				connectedAt: new Date().toISOString()
			});
		}

		return {
			active: isActive,
			status: matched.status || 'pending',
			phoneE164: matched.phoneE164 || wa?.zernioSandboxPhone || null,
			accountId: wa?.zernioAccountId || null,
			sandboxNumber: wa?.zernioSandboxNumber || null
		};
	}

	async disconnect(businessId: string): Promise<void> {
		await this.updateBusinessWhatsAppSettings(businessId, {
			status: 'disconnected',
			disconnectedAt: new Date().toISOString()
		});
	}

	/**
	 * Inicia el flujo Hosted Embedded Signup de Zernio para conectar el WhatsApp Business del cliente.
	 * - `onboarding: 'business_app'` (default): Coexistencia con QR en la app WhatsApp Business.
	 * - `onboarding: 'api'`: Solo Cloud API (sin app en el teléfono).
	 */
	async startHostedConnect(params: {
		businessId: string;
		redirectUrl: string;
		onboarding?: 'business_app' | 'api';
		brandName?: string;
		primaryColor?: string;
	}): Promise<{ authUrl: string; profileId: string; state?: string }> {
		const {
			businessId,
			redirectUrl,
			onboarding = 'business_app',
			brandName = 'GiveOS',
			primaryColor = '#16A34A'
		} = params;

		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		if (!biz) {
			throw new Error('Negocio no encontrado.');
		}

		const zernio = getZernioClient();
		let profileId = biz.settings?.integrations?.whatsapp?.zernioProfileId || null;

		if (!profileId) {
			const createdRes: any = await zernio.profiles.createProfile({
				body: { name: biz.name || `Negocio ${businessId}` } as any
			});
			if (createdRes?.error || !createdRes?.data?.profile?._id) {
				throw new Error(
					createdRes?.error?.error ||
						createdRes?.error?.message ||
						'No se pudo crear el perfil en Zernio.'
				);
			}
			profileId = createdRes.data.profile._id as string;

			await this.updateBusinessWhatsAppSettings(businessId, {
				zernioProfileId: profileId
			});
		}

		const cleanBrand = brandName.trim().slice(0, 60) || 'GiveOS';
		const connectRes: any = await zernio.connect.getConnectUrl({
			path: { platform: 'whatsapp' },
			query: {
				profileId,
				redirect_url: redirectUrl,
				onboarding,
				signup: 'hosted',
				language: 'es',
				brandName: cleanBrand,
				primaryColor
			} as any
		});

		if (connectRes?.error || !connectRes?.data?.authUrl) {
			throw new Error(
				connectRes?.error?.error ||
					connectRes?.error?.message ||
					'No se pudo generar el enlace de conexión de WhatsApp en Zernio.'
			);
		}

		return {
			authUrl: connectRes.data.authUrl as string,
			profileId,
			state: connectRes.data.state as string | undefined
		};
	}

	/**
	 * Guarda la cuenta de WhatsApp conectada al volver del callback de Zernio Hosted Embedded Signup.
	 */
	async completeHostedConnect(params: {
		businessId: string;
		profileId?: string | null;
		accountId: string;
		username?: string | null;
	}): Promise<void> {
		const cleanPhone = (params.username || '').replace(/\D/g, '') || null;

		await this.updateBusinessWhatsAppSettings(params.businessId, {
			status: 'connected',
			zernioMode: 'production',
			zernioProfileId: params.profileId || undefined,
			zernioAccountId: params.accountId,
			phone: cleanPhone,
			pushName: params.username || 'WhatsApp Business (Zernio)',
			connectedAt: new Date().toISOString()
		});
	}

	/**
	 * Busca el conversationId de Zernio para un contacto en BD (rawKey) o consultando el inbox de Zernio.
	 */
	private async resolveZernioConversationId(
		businessId: string,
		accountId: string,
		toContact: string
	): Promise<string | null> {
		// 1. Buscar en mensajes recientes guardados en PostgreSQL
		const recentMsgs = await this.chatRepository.getConversationsWithMessages(businessId, 'whatsapp');
		for (const msg of recentMsgs) {
			if (contactsMatch(msg.from, toContact) && typeof msg.key?.zernioConversationId === 'string') {
				return msg.key.zernioConversationId;
			}
		}

		// 2. Fallback: consultar conversaciones activas en el inbox de Zernio
		try {
			const zernio = getZernioClient();
			const convRes: any = await zernio.messages.listInboxConversations({
				query: { status: 'active', limit: 50 } as any
			});
			const list: any[] = convRes?.data?.data || [];
			const found = list.find(
				(c) =>
					(!accountId || c.accountId === accountId) &&
					(contactsMatch(c.participantId, toContact) ||
						contactsMatch(c.participantPhone, toContact) ||
						contactsMatch(c.participantName, toContact))
			);
			if (found?.id) {
				return found.id;
			}
		} catch (err) {
			console.warn('[ZernioWhatsAppAdapter] No se pudo listar conversaciones activas:', err);
		}

		return null;
	}

	async sendMessage(
		businessId: string,
		toContact: string,
		text: string,
		isBot = false,
		actor?: ChatActorInfo
	): Promise<ChatMessage> {
		if (!isZernioConfigured()) {
			throw new Error('ZERNIO_API_KEY no está configurada en el servidor.');
		}

		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		const wa = biz?.settings?.integrations?.whatsapp;

		if (!wa?.zernioAccountId || wa.status !== 'connected') {
			throw new Error(
				'WhatsApp (Zernio) no está conectado para este negocio. Activa el Sandbox o conecta tu número en Configuración.'
			);
		}

		const cleanPhone = toContact.replace(/\D/g, '');
		const idempotencyKey = randomUUID();

		// Si la cola de trabajos está activa, persistimos el mensaje y encolamos el envío regulado al rate de Zernio
		if (this.jobQueue?.isStarted()) {
			const msgObj = await this.chatRepository.saveOutgoingMessage({
				businessId,
				channel: 'whatsapp',
				toPhone: cleanPhone || toContact,
				text,
				isBot,
				actorUserId: actor?.userId ?? null,
				actorName: actor?.name ?? null,
				rawKey: {
					zernioAccountId: wa.zernioAccountId,
					idempotencyKey,
					queued: true,
					fromMe: true
				}
			});

			getChatService().broadcast(businessId, {
				type: 'whatsapp:message',
				businessId,
				channel: 'whatsapp',
				message: msgObj
			});

			await this.jobQueue.enqueue<ZernioOutboundMessageJob>(
				JOB_QUEUES.ZERNIO_SEND_MESSAGE,
				{
					businessId,
					toContact: cleanPhone || toContact,
					text,
					isBot,
					idempotencyKey,
					localMessageId: msgObj.id
				},
				{
					priority: isBot ? 5 : 10,
					groupId: businessId,
					retryLimit: 5,
					retryDelaySeconds: 5,
					retryBackoff: true
				}
			);

			return msgObj;
		}

		// Fallback directo cuando no hay worker de cola iniciado (ej. invocación directa en tests)
		const delivered = await this.deliverQueuedMessage({
			businessId,
			toContact: cleanPhone || toContact,
			text,
			isBot,
			idempotencyKey,
			localMessageId: ''
		});

		const msgObj = await this.chatRepository.saveOutgoingMessage({
			businessId,
			channel: 'whatsapp',
			toPhone: cleanPhone || toContact,
			text,
			isBot,
			actorUserId: actor?.userId ?? null,
			actorName: actor?.name ?? null,
			messageId: delivered.messageId,
			rawKey: {
				zernioConversationId: delivered.conversationId,
				zernioAccountId: wa.zernioAccountId,
				zernioMessageId: delivered.messageId || null,
				idempotencyKey,
				fromMe: true
			}
		});

		getChatService().broadcast(businessId, {
			type: 'whatsapp:message',
			businessId,
			channel: 'whatsapp',
			message: msgObj
		});

		return msgObj;
	}

	/**
	 * Ejecuta el envío efectivo a la API de Zernio usando la `idempotencyKey` fija del job.
	 * Invocado por el worker regulado (`zernio.send_message`) o como fallback directo.
	 */
	async deliverQueuedMessage(
		job: ZernioOutboundMessageJob
	): Promise<{ conversationId: string | null; messageId?: string }> {
		if (!isZernioConfigured()) {
			throw new Error('ZERNIO_API_KEY no está configurada en el servidor.');
		}

		const db = getDb();
		const biz = await db.query.businesses.findFirst({
			where: eq(businesses.id, job.businessId)
		});
		const wa = biz?.settings?.integrations?.whatsapp;

		if (!wa?.zernioAccountId || wa.status !== 'connected') {
			throw new Error(
				'WhatsApp (Zernio) no está conectado para este negocio. Envío cancelado.'
			);
		}

		const zernio = getZernioClient();
		const accountId = wa.zernioAccountId;
		const whatsappFormattedText = formatMarkdownForWhatsApp(job.text);
		let conversationId = await this.resolveZernioConversationId(
			job.businessId,
			accountId,
			job.toContact
		);
		let zernioMessageId: string | undefined;

		if (conversationId) {
			let sentRes: any;
			try {
				sentRes = await zernio.messages.sendInboxMessage({
					path: { conversationId },
					headers: { 'Idempotency-Key': job.idempotencyKey } as any,
					body: {
						accountId,
						message: whatsappFormattedText
					} as any
				});
			} catch (err) {
				const rlErr = extractZernioRateLimitError(err);
				if (rlErr) throw rlErr;
				throw err;
			}

			if (!sentRes?.error) {
				zernioMessageId = sentRes?.data?.data?.messageId || sentRes?.data?.messageId;
			} else {
				const rlErr = extractZernioRateLimitError(sentRes);
				if (rlErr) throw rlErr;

				const errMsg =
					sentRes.error?.error || sentRes.error?.message || 'Error enviando mensaje en Zernio';
				console.warn('[ZernioWhatsAppAdapter] sendInboxMessage falló:', errMsg);

				// Si falló por ventana cerrada / conversación inexistente y hay template, intentar abrir con template
				if (wa.zernioTemplateName) {
					const opened = await this.openConversationWithTemplate(
						accountId,
						job.toContact,
						wa.zernioTemplateName,
						wa.zernioTemplateLanguage || 'en'
					);
					conversationId = opened.conversationId;
					zernioMessageId = opened.messageId;
				} else {
					throw new Error(errMsg);
				}
			}
		} else {
			if (!wa.zernioTemplateName) {
				throw new Error(
					'No existe una conversación activa con este contacto (ventana de 24h cerrada) y no hay un template configurado en Zernio.'
				);
			}
			const opened = await this.openConversationWithTemplate(
				accountId,
				job.toContact,
				wa.zernioTemplateName,
				wa.zernioTemplateLanguage || 'en'
			);
			conversationId = opened.conversationId;
			zernioMessageId = opened.messageId;
		}

		// Enriquecer el mensaje ya persistido con los IDs reales devueltos por Zernio
		if (job.localMessageId) {
			await db
				.update(chatMessages)
				.set({
					rawKey: {
						zernioConversationId: conversationId,
						zernioAccountId: accountId,
						zernioMessageId: zernioMessageId || null,
						idempotencyKey: job.idempotencyKey,
						queued: false,
						fromMe: true
					}
				})
				.where(eq(chatMessages.id, job.localMessageId))
				.catch((err) => {
					console.warn('[ZernioWhatsAppAdapter] No se pudo actualizar rawKey del mensaje:', err);
				});
		}

		return { conversationId, messageId: zernioMessageId };
	}

	private async openConversationWithTemplate(
		accountId: string,
		toContact: string,
		templateName: string,
		templateLanguage: string
	): Promise<{ conversationId: string | null; messageId?: string }> {
		const zernio = getZernioClient();
		const participantId = toContact.startsWith('+') ? toContact : toContact.replace(/\D/g, '');

		let openedRes: any;
		try {
			openedRes = await zernio.messages.createInboxConversation({
				body: {
					accountId,
					participantId,
					templateName,
					templateLanguage,
					templateParams: []
				} as any
			});
		} catch (err) {
			const rlErr = extractZernioRateLimitError(err);
			if (rlErr) throw rlErr;
			throw err;
		}

		if (openedRes?.error) {
			const rlErr = extractZernioRateLimitError(openedRes);
			if (rlErr) throw rlErr;
			throw new Error(
				openedRes.error?.error ||
					openedRes.error?.message ||
					'No se pudo iniciar la conversación en Zernio con el template.'
			);
		}

		return {
			conversationId: openedRes?.data?.data?.conversationId || openedRes?.data?.conversationId || null,
			messageId: openedRes?.data?.data?.messageId || openedRes?.data?.messageId
		};
	}

	/**
	 * Procesa un webhook entrante de Zernio (`message.received`) y dispara el flujo agnóstico de ChatService + Bot IA.
	 */
	async handleIncomingWebhook(payload: any): Promise<{ handled: boolean; reason?: string }> {
		const eventType = payload?.event || payload?.type;

		// Manejar desconexión desde el teléfono (Coexistencia -> Desconectar en WhatsApp Business)
		if (eventType === 'account.disconnected') {
			const accId =
				payload?.data?.accountId || payload?.data?.account?._id || payload?.accountId;
			if (accId) {
				const bizId = await this.resolveBusinessIdByAccountId(accId);
				if (bizId) {
					await this.disconnect(bizId);
					return { handled: true, reason: 'Cuenta desconectada desde Meta/WhatsApp' };
				}
			}
			return { handled: false, reason: 'account.disconnected sin negocio coincidente' };
		}

		if (eventType && eventType !== 'message.received') {
			return { handled: false, reason: `Evento ignorado: ${eventType}` };
		}

		const data = payload?.data || payload;
		const message = data?.message || data;
		const platform = (
			data?.platform ||
			message?.platform ||
			data?.account?.platform ||
			''
		).toLowerCase();

		if (platform && platform !== 'whatsapp') {
			return { handled: false, reason: `Plataforma no-WhatsApp ignorada: ${platform}` };
		}

		// Ignorar mensajes salientes propios reflejados en webhook
		const direction = (message?.direction || data?.direction || '').toLowerCase();
		if (
			direction === 'outbound' ||
			direction === 'outgoing' ||
			message?.fromMe === true ||
			message?.isEcho === true
		) {
			return { handled: false, reason: 'Mensaje saliente ignorado' };
		}

		const sender = message?.sender || data?.sender || {};
		const accountId: string | undefined =
			data?.accountId ||
			data?.account?.accountId ||
			data?.account?.id ||
			data?.account?._id ||
			payload?.account?.accountId ||
			payload?.account?.id ||
			payload?.account?._id ||
			message?.accountId;
		const conversationId: string | undefined =
			message?.conversationId ||
			data?.conversationId ||
			data?.conversation?.id ||
			payload?.conversation?.id;
		const rawPhone: string =
			sender?.phoneNumber ||
			sender?.id ||
			sender?.phone ||
			data?.participantId ||
			message?.from ||
			message?.senderId ||
			'';
		const senderName: string =
			sender?.name ||
			sender?.whatsappUsername ||
			sender?.username ||
			data?.participantName ||
			message?.senderName ||
			rawPhone.replace(/\D/g, '') ||
			'Cliente';
		const text: string =
			(typeof message?.text === 'string' ? message.text : '') ||
			(typeof message?.body === 'string' ? message.body : '') ||
			(typeof message?.content === 'string' ? message.content : '') ||
			'';
		const messageId: string | undefined =
			message?.id || message?.platformMessageId || message?._id || data?.messageId || payload?.id;

		const rawAttachments: any[] = Array.isArray(message?.attachments)
			? message.attachments
			: Array.isArray(data?.attachments)
				? data.attachments
				: [];

		const attachments: ChatMessageAttachment[] = rawAttachments
			.map((att): ChatMessageAttachment | null => {
				const url = typeof att?.url === 'string' ? att.url.trim() : '';
				if (!url) return null;
				const rawType = String(att?.type || '').toLowerCase();
				const mime = typeof att?.mimeType === 'string' ? att.mimeType.toLowerCase() : '';
				let type: ChatMessageAttachmentType = 'document';
				if (rawType === 'image' || mime.startsWith('image/')) type = 'image';
				else if (rawType === 'audio' || rawType === 'voice' || mime.startsWith('audio/')) type = 'audio';
				else if (rawType === 'video' || mime.startsWith('video/')) type = 'video';
				else if (rawType === 'sticker') type = 'sticker';
				else if (rawType === 'document' || rawType === 'file') type = 'document';
				return {
					type,
					url,
					mimeType: typeof att?.mimeType === 'string' ? att.mimeType : null,
					filename:
						typeof att?.filename === 'string'
							? att.filename
							: typeof att?.name === 'string'
								? att.name
								: null
				};
			})
			.filter((a): a is ChatMessageAttachment => a !== null);

		const attachmentFallbackLabel = (() => {
			if (attachments.length === 0) return '';
			const labels: Record<ChatMessageAttachmentType, string> = {
				image: '[Imagen]',
				audio: '[Audio]',
				video: '[Video]',
				document: '[Archivo]',
				sticker: '[Sticker]'
			};
			return attachments.map((a) => labels[a.type]).join(' ');
		})();

		let normalizedText = text.trim() || attachmentFallbackLabel;

		if (!rawPhone || !normalizedText) {
			return { handled: false, reason: 'Payload sin remitente ni contenido' };
		}

		const businessId = await this.resolveBusinessIdByAccountId(accountId);
		if (!businessId) {
			console.warn(
				`[ZernioWhatsAppAdapter] Webhook recibido para accountId=${accountId}, pero ningún negocio coincide.`
			);
			return { handled: false, reason: 'Negocio no encontrado para este accountId' };
		}

		const cleanPhone = rawPhone.replace(/\D/g, '') || rawPhone;
		const timestamp = message?.timestamp ? new Date(message.timestamp).getTime() : Date.now();

		const db = getDb();

		// Deduplicación temprana ANTES de descargar/transcribir audios o disparar el bot
		if (messageId) {
			if (inFlightZernioMessageIds.has(messageId)) {
				return { handled: false, reason: 'duplicate_in_flight' };
			}
			const existingMsg = await db.query.chatMessages.findFirst({
				where: eq(chatMessages.id, messageId),
				columns: { id: true }
			});
			if (existingMsg) {
				return { handled: false, reason: 'duplicate_message' };
			}
			inFlightZernioMessageIds.add(messageId);
		}

		try {
		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, businessId)
		});
		const botConfig = {
			...DEFAULT_BOT_CONFIG,
			...(business?.settings?.integrations?.bot || {})
		};

		let isAudioTranscript = false;
		let skipBotFallbackMessage: string | null = null;

		const hasVideo = attachments.some((a) => a.type === 'video');
		const hasImage = attachments.some((a) => a.type === 'image');
		const firstAudio = attachments.find((a) => a.type === 'audio');
		const rawAudioMeta = rawAttachments.find((att: any) => {
			const rawType = String(att?.type || '').toLowerCase();
			const mime = typeof att?.mimeType === 'string' ? att.mimeType.toLowerCase() : '';
			return rawType === 'audio' || rawType === 'voice' || mime.startsWith('audio/');
		});
		const audioDurationSec = Number(
			rawAudioMeta?.duration ?? rawAudioMeta?.seconds ?? message?.duration ?? NaN
		);
		const audioAllowed = botConfig.allowAudio !== false && botConfig.transcribeAudio !== false;

		if (hasVideo && !text.trim() && botConfig.allowVideos === false) {
			skipBotFallbackMessage =
				botConfig.rejectVideoMessage?.trim() || DEFAULT_BOT_CONFIG.rejectVideoMessage!;
		} else if (hasImage && !text.trim() && botConfig.allowImages === false) {
			skipBotFallbackMessage =
				botConfig.rejectImageMessage?.trim() || DEFAULT_BOT_CONFIG.rejectImageMessage!;
		} else if (firstAudio && !text.trim() && !audioAllowed) {
			skipBotFallbackMessage =
				botConfig.rejectAudioMessage?.trim() || DEFAULT_BOT_CONFIG.rejectAudioMessage!;
		} else if (firstAudio && !text.trim() && audioAllowed) {
			const maxAudioSec = normalizeMaxAudioDurationSeconds(botConfig.maxAudioDurationSeconds);
			const tooLongMessage = `Solo podemos recibir audios de menos de ${formatAudioDurationLimitLabel(maxAudioSec)}. Por favor enviá un audio más corto o escribinos por texto.`;
			// WhatsApp OGG/Opus promedia ~4 KB/s; usamos 6 KB/s de margen si el webhook no trae duración explícita
			const maxBytes = Math.max(64 * 1024, maxAudioSec * 6 * 1024);

			if (Number.isFinite(audioDurationSec) && audioDurationSec > maxAudioSec) {
				skipBotFallbackMessage = tooLongMessage;
			} else {
				const ent = await getServices().entitlementService.getEntitlementsForBusiness(businessId);
				if (ent && ent.wallet.totalRemaining <= 0) {
					console.warn(
						`[ZernioWhatsAppAdapter] Créditos IA agotados para business=${businessId}; omitiendo transcripción de audio.`
					);
				} else {
				const zernioApiKey = getZernioApiKey();
				if (zernioApiKey) {
					try {
						const mediaRes = await fetch(firstAudio.url, {
							headers: { Authorization: `Bearer ${zernioApiKey}` }
						});
						if (mediaRes.ok) {
							const contentLen = Number(mediaRes.headers.get('content-length') || '0');
							if (contentLen > maxBytes) {
								skipBotFallbackMessage = tooLongMessage;
							} else {
								const audioBuffer = Buffer.from(await mediaRes.arrayBuffer());
								if (audioBuffer.byteLength > maxBytes) {
									skipBotFallbackMessage = tooLongMessage;
								} else {
									const mime =
										firstAudio.mimeType ||
										mediaRes.headers.get('content-type') ||
										'audio/ogg';
									const transcribed = await transcribeAudioWithGemini({
										audioBuffer,
										mimeType: mime,
										businessId
									});
									if (transcribed?.text) {
										normalizedText = transcribed.text;
										isAudioTranscript = true;
									}
								}
							}
						}
					} catch (err) {
						console.warn('[ZernioWhatsAppAdapter] Error descargando/transcribiendo audio:', err);
					}
				}
				}
			}
		}

		const savedMsg = await this.chatRepository.saveIncomingMessage({
			businessId,
			channel: 'whatsapp',
			customerPhone: cleanPhone,
			senderName,
			text: normalizedText,
			timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
			messageId,
			rawKey: {
				zernioConversationId: conversationId || null,
				zernioAccountId: accountId || null,
				zernioMessageId: messageId || null,
				fromMe: false,
				...(attachments.length > 0 ? { attachments } : {}),
				...(isAudioTranscript ? { isAudioTranscript: true } : {})
			}
		});

		const chatService = getChatService();
		chatService.broadcast(businessId, {
			type: 'whatsapp:message',
			businessId,
			channel: 'whatsapp',
			message: savedMsg
		});

		try {
			const hasProfileName = Boolean(
				senderName && senderName.trim() && senderName.trim() !== cleanPhone
			);
			const upsertRes = await getServices().customerService.upsertCustomerByPhone({
				businessId,
				phone: cleanPhone,
				name: hasProfileName ? senderName.trim() : cleanPhone,
				overwriteName: false,
				source: 'whatsapp',
				nameSource: hasProfileName ? 'whatsapp_profile' : 'phone_fallback'
			});
			if (upsertRes?.created) {
				chatService.broadcast(businessId, {
					type: 'whatsapp:contact_updated',
					businessId,
					channel: 'whatsapp',
					phone: cleanPhone,
					name: upsertRes.customer.name,
					customerId: upsertRes.customer.id,
					customerCode: upsertRes.customer.code
				});
			}
		} catch (customerErr) {
			console.warn('[ZernioWhatsAppAdapter] No se pudo auto-registrar cliente:', customerErr);
		}

		if (skipBotFallbackMessage) {
			const isPaused = await chatService.isSessionBotPaused(businessId, cleanPhone, 'whatsapp');
			if (botConfig.enabled && !isPaused) {
				void this.sendMessage(businessId, cleanPhone, skipBotFallbackMessage, true).catch((err) => {
					console.error('[ZernioWhatsAppAdapter] Error enviando fallback de media:', err);
				});
			}
		} else {
			// Delegar al Bot de IA agnóstico al canal
			chatService.scheduleBotResponse({
				businessId,
				channel: 'whatsapp',
				customerPhone: cleanPhone,
				customerName: senderName
			});
		}

		return { handled: true };
		} finally {
			if (messageId) {
				inFlightZernioMessageIds.delete(messageId);
			}
		}
	}

	private async resolveBusinessIdByAccountId(accountId?: string): Promise<string | null> {
		const db = getDb();
		const allBusinesses = await db.query.businesses.findMany();

		if (accountId) {
			const exact = allBusinesses.find(
				(b) => b.settings?.integrations?.whatsapp?.zernioAccountId === accountId
			);
			return exact ? exact.id : null;
		}

		// Solo usar fallback si el webhook no trajo accountId
		const sandboxBiz = allBusinesses.find(
			(b) => b.settings?.integrations?.whatsapp?.zernioMode === 'sandbox'
		);
		return sandboxBiz ? sandboxBiz.id : null;
	}

	async markSessionAsRead(
		businessId: string,
		contactId: string,
		messageIds?: string[]
	): Promise<boolean> {
		const cleanPhone = contactId.replace(/\D/g, '') || contactId;
		await this.chatRepository.markSessionAsRead(businessId, cleanPhone, messageIds, 'whatsapp');
		getChatService().broadcast(businessId, {
			type: 'whatsapp:session_read',
			businessId,
			channel: 'whatsapp',
			phone: cleanPhone
		});
		return true;
	}

	async markAsRead(
		businessId: string,
		_messageKey?: ChatMessageKey,
		messageId?: string
	): Promise<boolean> {
		if (messageId) {
			await this.chatRepository.markMessageAsRead(businessId, messageId);
		}
		return true;
	}

	async clearChatHistory(businessId: string, contactId: string): Promise<void> {
		const cleanPhone = contactId.replace(/\D/g, '') || contactId;
		await this.chatRepository.clearChatHistory(businessId, cleanPhone, 'whatsapp');
		getChatService().broadcast(businessId, {
			type: 'whatsapp:message_cleared',
			businessId,
			channel: 'whatsapp',
			phone: cleanPhone
		});
	}
}

const globalForZernio = globalThis as unknown as {
	_zernioWhatsAppAdapter?: ZernioWhatsAppAdapter;
};

export function getZernioWhatsAppAdapter(): ZernioWhatsAppAdapter {
	if (!globalForZernio._zernioWhatsAppAdapter) {
		globalForZernio._zernioWhatsAppAdapter = new ZernioWhatsAppAdapter();
	} else {
		Object.setPrototypeOf(globalForZernio._zernioWhatsAppAdapter, ZernioWhatsAppAdapter.prototype);
	}
	return globalForZernio._zernioWhatsAppAdapter;
}
