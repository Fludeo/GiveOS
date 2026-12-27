<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { Input } from '#lib/components/ui/input';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Activity from '@lucide/svelte/icons/activity';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import X from '@lucide/svelte/icons/x';
	import Send from '@lucide/svelte/icons/send';
	import Check from '@lucide/svelte/icons/check';
	import CheckCheck from '@lucide/svelte/icons/check-check';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Bot from '@lucide/svelte/icons/bot';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import Clock from '@lucide/svelte/icons/clock';
	import Calendar from '@lucide/svelte/icons/calendar';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import Hand from '@lucide/svelte/icons/hand';
	import Play from '@lucide/svelte/icons/play';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Popover, PopoverTrigger, PopoverContent } from '#lib/components/ui/popover';
	import { Switch } from '#lib/components/ui/switch';
	import { toast } from '#lib/components/ui/toast';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import {
		formatSmartDate,
		formatSmartDateTime,
		formatConversationTime,
		formatFullDateTime,
		formatRelativeDistance
	} from '#lib/utils/format-date';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import { formatWeeklyScheduleSummary } from '#lib/features/businesses/domain/business.entity';
	import ChatOrderSidePanel from './_components/chat-order-side-panel.svelte';
	import ChatActionModals from './_components/chat-action-modals.svelte';
	import { extractDraftLineDisplay } from '#lib/features/drafts/domain/draft-display';
	import type {
		ChatFlowManualTransition,
		ChatFlowStateSummary,
		ChatMessageAttachment,
		ChatOrderDraftSummary
	} from '#lib/features/messaging/domain/chat.entity';
	import type { ChatEvent } from '#lib/features/messaging/domain/chat-event.entity';
	import { DEFAULT_BOT_PROMPT } from '#lib/features/ai/domain/bot-prompt.constants';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		phonesMatch,
		type WhatsAppMessage,
		type WhatsAppSessionStatus
	} from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
	import {
		matchesCustomerQuery,
		normalizeCustomerPhone,
		phonesMatchCustomer
	} from '#lib/features/customers/domain/customer.entity';

	let { data }: PageProps = $props();

	let showClearChatModal = $state(false);
	let isClearingChat = $state(false);

	// Estado reactivo de la sesión
	let status = $state<WhatsAppSessionStatus>('disconnected');
	let phone = $state<string | null>(null);
	let pushName = $state<string | null>(null);
	let messages = $state<WhatsAppMessage[]>([]);
	let isResolvingStatus = $state(true);

	let isSending = $state(false);
	let replyText = $state('');
	let selectedRecipient = $state<string>('');
	let lastAppliedChatParam = $state<string>('');
	let contactSearch = $state<string>(readUrlParam('q') ?? '');
	let showNewChatInput = $state(false);
	let newChatPhone = $state('');

	// Estado del Bot de Ventas IA y Pedidos No Confirmados
	let botEnabled = $state(false);
	let botPrompt = $state(DEFAULT_BOT_PROMPT);
	let isSavingBotSettings = $state(false);

	let unconfirmedOrders = $state<any[]>([]);
	let allChatOrders = $state<any[]>([]);
	let chatEvents = $state<ChatEvent[]>([]);
	let highlightedMessageId = $state<string | null>(null);
	let highlightTimeout: ReturnType<typeof setTimeout> | null = null;
	let activeOrderDrafts = $state<ChatOrderDraftSummary[]>([]);
	let sessionFlowStates = $state<ChatFlowStateSummary[]>([]);
	let pausedSessionsMap = $state<
		Record<string, { pausedAt: string | null; pausedUntil: string | null }>
	>({});
	let sessionAlertsMap = $state<
		Record<string, { topicId: string; alertAt: string | null; acknowledgedAt: string | null }>
	>({});
	let registeredCustomers = $state<
		Array<{ id: string; code: string; name: string; phone: string; phoneNormalized: string }>
	>([]);
	let nowMs = $state(Date.now());
	let pauseMenuOpen = $state(false);
	const initialMsgFilter = readUrlParam('filter');
	let conversationFilter = $state<'all' | 'alerts' | 'paused' | 'drafts' | 'orders'>(
		initialMsgFilter === 'alerts' ||
			initialMsgFilter === 'paused' ||
			initialMsgFilter === 'drafts' ||
			initialMsgFilter === 'orders'
			? initialMsgFilter
			: 'all'
	);
	let isTogglingBotControl = $state(false);
	let isResettingFlowState = $state(false);
	let isAdvancingFlow = $state<string | null>(null);
	let pendingManualTransition = $state<ChatFlowManualTransition | null>(null);
	let manualTransitionValues = $state<Record<string, string>>({});
	let isAcknowledgingAlert = $state(false);
	let failedMediaUrls = $state<Record<string, boolean>>({});
	let mobileView = $state<'list' | 'chat'>('list');
	let showOrderPanel = $state(false);
	let showConfirmOrderModal = $state(false);

	function isWideDesktop(): boolean {
		return typeof window !== 'undefined' && window.innerWidth >= 1280;
	}

	$effect(() => {
		if (isWideDesktop()) {
			showOrderPanel = true;
		}
	});
	let selectedOrderToConfirm = $state<any | null>(null);
	let confirmPaidAmount = $state<number>(0);
	let sendWhatsAppConfirm = $state(true);
	let isConfirmingOrder = $state(false);

	let showRejectOrderModal = $state(false);
	let selectedOrderToReject = $state<any | null>(null);
	let rejectReason = $state('');
	let sendWhatsAppReject = $state(true);
	let isRejectingOrder = $state(false);

	let showRenameModal = $state(false);
	let renameContactInput = $state('');
	let isRenamingContact = $state(false);
	let customContactNames = $state<Record<string, string>>({});

	let chatScrollContainer = $state<HTMLDivElement | null>(null);

	const unconfirmedCount = $derived(unconfirmedOrders.length);
	const isConnected = $derived(status === 'connected' && !!phone);

	// Sincronizar estado inicial desde el servidor
	$effect(() => {
		if (data.initialWhatsAppSession) {
			status = data.initialWhatsAppSession.status || 'disconnected';
			phone = data.initialWhatsAppSession.phone || null;
			pushName = data.initialWhatsAppSession.pushName || null;

			// Deduplicar mensajes iniciales por id
			const seen = new Set<string>();
			messages = (data.initialWhatsAppSession.messages || []).filter((m) => {
				if (!m.id || seen.has(m.id)) return false;
				seen.add(m.id);
				return true;
			});
		}
		if (data.botSettings) {
			botEnabled = data.botSettings.enabled;
			if (data.botSettings.systemPrompt) {
				botPrompt = data.botSettings.systemPrompt;
			}
		}
		if (data.unconfirmedOrders) {
			unconfirmedOrders = data.unconfirmedOrders;
		}
		if (data.chatOrders) {
			allChatOrders = data.chatOrders;
		}
		if (data.chatEvents) {
			chatEvents = data.chatEvents;
		}
		if (data.activeOrderDrafts) {
			activeOrderDrafts = data.activeOrderDrafts;
		}
		if (data.sessionFlowStates) {
			sessionFlowStates = data.sessionFlowStates;
		}
		if (data.pausedSessions) {
			const map: Record<string, { pausedAt: string | null; pausedUntil: string | null }> = {};
			for (const ps of data.pausedSessions) {
				map[ps.phone] = {
					pausedAt: ps.botPausedAt ?? null,
					pausedUntil: (ps as any).botPausedUntil ?? null
				};
			}
			pausedSessionsMap = map;
		}
		if (data.sessionAlerts) {
			const alertMap: Record<
				string,
				{ topicId: string; alertAt: string | null; acknowledgedAt: string | null }
			> = {};
			for (const sa of data.sessionAlerts) {
				alertMap[sa.phone] = {
					topicId: sa.topicId,
					alertAt: sa.alertAt,
					acknowledgedAt: sa.acknowledgedAt ?? null
				};
			}
			sessionAlertsMap = alertMap;
		}
		if (data.customers) {
			registeredCustomers = data.customers;
		}
		if (data.initialChatParam && data.initialChatParam !== lastAppliedChatParam) {
			const target = data.initialChatParam;
			lastAppliedChatParam = target;
			const matchedMsg = (data.initialWhatsAppSession?.messages || []).find((m) =>
				phonesMatch(m.from, target)
			);
			selectedRecipient = matchedMsg ? matchedMsg.from : target;
			mobileView = 'chat';
			if (isWideDesktop()) showOrderPanel = true;
		}

		const timer = setTimeout(() => {
			isResolvingStatus = false;
		}, 700);

		return () => clearTimeout(timer);
	});

	// Tick cada 30s para expirar pausas temporales automáticamente en UI
	$effect(() => {
		if (typeof window === 'undefined') return;
		const id = setInterval(() => {
			nowMs = Date.now();
		}, 30_000);
		return () => clearInterval(id);
	});

	// Conectar a EventSource SSE para eventos en tiempo real
	$effect(() => {
		if (typeof window === 'undefined') return;

		const es = new EventSource(`/api/realtime?business=${data.activeBusiness.id}`);

		es.addEventListener('whatsapp:status', (e) => {
			try {
				const payload = JSON.parse(e.data);
				status = payload.status;
				phone = payload.phone ?? null;
				pushName = payload.pushName ?? null;
				if (status === 'connected') {
					isResolvingStatus = false;
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:message', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const msg = payload.message as WhatsAppMessage;
				if (!messages.some((m) => m.id === msg.id)) {
					messages = [msg, ...messages];
					if (!msg.fromMe && !selectedRecipient && isDesktopViewport()) {
						selectedRecipient = msg.from;
					}
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:unconfirmed_order_created', (e) => {
			try {
				const payload = JSON.parse(e.data);
				if (payload.order) {
					if (payload.order.status === 'unconfirmed') {
						unconfirmedOrders = [
							payload.order,
							...unconfirmedOrders.filter((o: any) => o.id !== payload.order.id)
						];
					}
					allChatOrders = [
						payload.order,
						...allChatOrders.filter((o: any) => o.id !== payload.order.id)
					];
					if (isWideDesktop()) showOrderPanel = true;
				}
			} catch (_) {}
		});

		es.addEventListener('chat:event_created', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const ev = payload.event as ChatEvent | undefined;
				if (ev?.id) {
					chatEvents = [ev, ...chatEvents.filter((item) => item.id !== ev.id)].slice(0, 600);
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:order_resolved', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const resolvedOrderId = payload.orderId;
				if (resolvedOrderId) {
					unconfirmedOrders = unconfirmedOrders.filter((o: any) => o.id !== resolvedOrderId);
					allChatOrders = allChatOrders.map((o: any) =>
						o.id === resolvedOrderId
							? {
									...o,
									status: payload.status || o.status,
									paidAmount:
										typeof payload.paidAmount === 'number' ? payload.paidAmount : o.paidAmount,
									paymentStatus: payload.paymentStatus || o.paymentStatus
								}
							: o
					);
					if (selectedOrderToConfirm?.id === resolvedOrderId) {
						showConfirmOrderModal = false;
						selectedOrderToConfirm = null;
					}
					if (selectedOrderToReject?.id === resolvedOrderId) {
						showRejectOrderModal = false;
						selectedOrderToReject = null;
					}
				}
				if (payload.phone) {
					const rawPhone = String(payload.phone);
					const clean = rawPhone.replace(/\D/g, '') || rawPhone;
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:draft_updated', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '');
				if (!phoneKey) return;
				if (payload.draft) {
					activeOrderDrafts = [
						payload.draft as ChatOrderDraftSummary,
						...activeOrderDrafts.filter((d) => !phonesMatch(d.phone, phoneKey))
					];
					if (selectedRecipient && phonesMatch(selectedRecipient, phoneKey) && isWideDesktop()) {
						showOrderPanel = true;
					}
				} else {
					activeOrderDrafts = activeOrderDrafts.filter((d) => !phonesMatch(d.phone, phoneKey));
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:bot_pause_changed', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '');
				if (!phoneKey) return;
				const next = { ...pausedSessionsMap };
				if (payload.botPaused) {
					next[phoneKey] = {
						pausedAt: payload.botPausedAt || new Date().toISOString(),
						pausedUntil: payload.botPausedUntil ?? null
					};
				} else {
					for (const k of Object.keys(next)) {
						if (phonesMatch(k, phoneKey)) delete next[k];
					}
				}
				pausedSessionsMap = next;
			} catch (_) {}
		});

		es.addEventListener('whatsapp:custom_notification', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '');
				const topicId = String(payload.topicId || '');
				if (!phoneKey || !topicId) return;
				sessionAlertsMap = {
					...sessionAlertsMap,
					[phoneKey]: {
						topicId,
						alertAt: new Date().toISOString(),
						acknowledgedAt: null
					}
				};
			} catch (_) {}
		});

		es.addEventListener('whatsapp:alert_updated', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '');
				if (!phoneKey) return;
				const next = { ...sessionAlertsMap };
				for (const k of Object.keys(next)) {
					if (phonesMatch(k, phoneKey)) delete next[k];
				}
				if (payload.topicId) {
					next[phoneKey] = {
						topicId: String(payload.topicId),
						alertAt: payload.alertAt ?? null,
						acknowledgedAt: payload.acknowledgedAt ?? null
					};
				}
				sessionAlertsMap = next;
			} catch (_) {}
		});

		es.addEventListener('whatsapp:flow_state_updated', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '');
				if (!phoneKey) return;
				const nextFlowState = payload.flowState as ChatFlowStateSummary | null;
				if (nextFlowState) {
					const idx = sessionFlowStates.findIndex((s) => phonesMatch(s.phone, phoneKey));
					if (idx >= 0) {
						sessionFlowStates[idx] = nextFlowState;
						sessionFlowStates = [...sessionFlowStates];
					} else {
						sessionFlowStates = [nextFlowState, ...sessionFlowStates];
					}
				} else {
					sessionFlowStates = sessionFlowStates.filter((s) => !phonesMatch(s.phone, phoneKey));
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:session_read', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const cleanTarget = (payload.phone || '').replace(/\D/g, '');
				if (cleanTarget) {
					let changed = false;
					for (const m of messages) {
						if (!m.fromMe && !m.isRead && phonesMatch(m.from, cleanTarget)) {
							m.isRead = true;
							changed = true;
						}
					}
					if (changed) {
						messages = [...messages];
					}
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:contact_updated', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const phoneKey = String(payload.phone || '').trim();
				const nextName = String(payload.name || '').trim();
				if (!phoneKey || !nextName) return;

				const nextNames = { ...customContactNames, [phoneKey]: nextName };
				for (const k of Object.keys(nextNames)) {
					if (phonesMatch(k, phoneKey)) {
						nextNames[k] = nextName;
					}
				}
				customContactNames = nextNames;

				const phoneNorm = normalizeCustomerPhone(phoneKey);
				if (phoneNorm) {
					const existingIdx = registeredCustomers.findIndex((c) =>
						phonesMatch(c.phoneNormalized || c.phone, phoneKey)
					);
					const nextEntry = {
						id: String(payload.customerId || (existingIdx >= 0 ? registeredCustomers[existingIdx].id : phoneNorm)),
						code: String(payload.customerCode || (existingIdx >= 0 ? registeredCustomers[existingIdx].code : '')),
						name: nextName,
						phone: existingIdx >= 0 ? registeredCustomers[existingIdx].phone || phoneKey : phoneKey,
						phoneNormalized: phoneNorm
					};
					if (existingIdx >= 0) {
						registeredCustomers[existingIdx] = nextEntry;
						registeredCustomers = [...registeredCustomers];
					} else {
						registeredCustomers = [nextEntry, ...registeredCustomers];
					}
				}
			} catch (_) {}
		});

		return () => {
			es.close();
		};
	});

	// Agrupar mensajes en conversaciones por número de teléfono
	interface Conversation {
		phone: string;
		channel: string;
		contactName: string;
		lastMessage: WhatsAppMessage;
		unreadCount: number;
		messages: WhatsAppMessage[];
	}

	function getCustomerForPhone(phoneVal: string) {
		return (
			registeredCustomers.find((c) => phonesMatch(c.phoneNormalized || c.phone, phoneVal)) ?? null
		);
	}

	const conversations = $derived.by<Conversation[]>(() => {
		const map = new Map<string, Conversation>();
		const seenMsgIdsByConv = new Map<string, Set<string>>();

		for (const msg of messages) {
			const phoneKey = msg.from;
			let conv = map.get(phoneKey);
			let seenIds = seenMsgIdsByConv.get(phoneKey);
			if (!conv || !seenIds) {
				const customName = customContactNames[phoneKey];
				const linkedCustomer = getCustomerForPhone(phoneKey);
				const linkedHasLetters = Boolean(
					linkedCustomer?.name && /[a-zA-Z\u00C0-\u024F]/.test(linkedCustomer.name)
				);
				conv = {
					phone: phoneKey,
					channel: msg.channel || 'whatsapp',
					contactName:
						customName ||
						(linkedHasLetters ? linkedCustomer!.name : '') ||
						(msg.fromMe ? phoneKey : msg.senderName || phoneKey),
					lastMessage: msg,
					unreadCount: 0,
					messages: []
				};
				map.set(phoneKey, conv);
				seenIds = new Set<string>();
				seenMsgIdsByConv.set(phoneKey, seenIds);
			}

			// Evitar mensajes duplicados por ID dentro de la conversación
			if (msg.id && seenIds.has(msg.id)) {
				continue;
			}
			if (msg.id) {
				seenIds.add(msg.id);
			}

			const customName = customContactNames[phoneKey];
			const linkedCustomer = getCustomerForPhone(phoneKey);
			const linkedHasLetters = Boolean(
				linkedCustomer?.name && /[a-zA-Z\u00C0-\u024F]/.test(linkedCustomer.name)
			);
			if (customName) {
				conv.contactName = customName;
			} else if (linkedHasLetters) {
				conv.contactName = linkedCustomer!.name;
			} else if (!msg.fromMe && msg.senderName && conv.contactName === conv.phone) {
				conv.contactName = msg.senderName;
			}

			if (!msg.fromMe && !msg.isRead) {
				conv.unreadCount += 1;
			}

			conv.messages.push(msg);
		}

		const list = Array.from(map.values());
		list.sort((a, b) => b.lastMessage.timestamp - a.lastMessage.timestamp);

		for (const conv of list) {
			conv.messages.sort((a, b) => a.timestamp - b.timestamp);
		}

		return list;
	});

	function getConversationPauseEntry(
		phone: string
	): { pausedAt: string | null; pausedUntil: string | null } | null {
		const matchedKey = Object.keys(pausedSessionsMap).find((k) => phonesMatch(k, phone));
		if (!matchedKey) return null;
		const entry = pausedSessionsMap[matchedKey];
		if (!entry) return null;
		if (entry.pausedUntil) {
			const untilMs = new Date(entry.pausedUntil).getTime();
			if (!Number.isNaN(untilMs) && untilMs <= nowMs) {
				return null;
			}
		}
		return entry;
	}

	function isConversationBotPaused(phone: string): boolean {
		return Boolean(getConversationPauseEntry(phone));
	}

	function getConversationPausedAt(phone: string): string | null {
		return getConversationPauseEntry(phone)?.pausedAt ?? null;
	}

	function getConversationPausedUntil(phone: string): string | null {
		return getConversationPauseEntry(phone)?.pausedUntil ?? null;
	}

	function formatPauseUntilLabel(pausedUntil?: string | null, pausedAt?: string | null): string {
		if (!pausedUntil) {
			return formatElapsedSince(pausedAt);
		}
		const until = new Date(pausedUntil);
		if (Number.isNaN(until.getTime())) {
			return formatElapsedSince(pausedAt);
		}
		const diffMins = Math.max(1, Math.ceil((until.getTime() - nowMs) / 60_000));
		const hhmm = until.toLocaleTimeString('es-AR', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		});
		if (diffMins <= 180) {
			return `hasta ${hhmm} (${diffMins}m)`;
		}
		return `hasta hoy ${hhmm}`;
	}

	function getConversationDraft(phone: string): ChatOrderDraftSummary | null {
		return activeOrderDrafts.find((d) => phonesMatch(d.phone, phone)) ?? null;
	}

	function getConversationTopicAlert(
		phone: string
	): { topic: NotificationTopic; acknowledged: boolean } | null {
		const matchedKey = Object.keys(sessionAlertsMap).find((k) => phonesMatch(k, phone));
		if (!matchedKey) return null;
		const entry = sessionAlertsMap[matchedKey];
		const topicId = entry?.topicId;
		if (!topicId) return null;
		const topics = (data.notificationTopics ?? []) as NotificationTopic[];
		const topic = topics.find((t) => t.id === topicId) ?? null;
		if (!topic) return null;
		return {
			topic,
			acknowledged: Boolean(entry.acknowledgedAt)
		};
	}

	function formatElapsedSince(iso?: string | null): string {
		return formatRelativeDistance(iso, '');
	}

	const alertsCount = $derived(
		conversations.filter((c) => {
			const alert = getConversationTopicAlert(c.phone);
			return Boolean(alert && !alert.acknowledged);
		}).length
	);
	const pausedCount = $derived(
		conversations.filter((c) => isConversationBotPaused(c.phone)).length
	);
	const draftsCount = $derived(
		conversations.filter((c) => !!getConversationDraft(c.phone)).length
	);
	const ordersAttentionCount = $derived(
		conversations.filter((c) => !!getConversationAttention(c)).length
	);

	$effect(() => {
		syncUrlParams(
			{
				filter: conversationFilter,
				q: contactSearch.trim() || null
			},
			{ filter: 'all' }
		);
	});

	function isDesktopViewport(): boolean {
		return typeof window !== 'undefined' && window.innerWidth >= 768;
	}

	function getLocalDayKey(timestamp: number): string {
		const d = new Date(timestamp);
		return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
	}

	function normalizeSearchText(text: string): string {
		return text
			.toLowerCase()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.trim();
	}

	// Filtrar conversaciones por filtro rápido y término de búsqueda
	const filteredConversations = $derived.by<Conversation[]>(() => {
		let list = conversations;
		if (conversationFilter === 'alerts') {
			list = list.filter((c) => {
				const alert = getConversationTopicAlert(c.phone);
				return Boolean(alert && !alert.acknowledged);
			});
		} else if (conversationFilter === 'paused') {
			list = list.filter((c) => isConversationBotPaused(c.phone));
		} else if (conversationFilter === 'drafts') {
			list = list.filter((c) => !!getConversationDraft(c.phone));
		} else if (conversationFilter === 'orders') {
			list = list.filter((c) => !!getConversationAttention(c));
		}

		if (!contactSearch.trim()) return list;
		const term = normalizeSearchText(contactSearch);
		const termDigits = normalizeCustomerPhone(contactSearch);
		return list.filter((c) => {
			const linked = getCustomerForPhone(c.phone);
			const matchText =
				normalizeSearchText(c.contactName).includes(term) ||
				normalizeSearchText(c.lastMessage.text).includes(term) ||
				(linked ? normalizeSearchText(linked.name).includes(term) : false) ||
				(linked ? normalizeSearchText(linked.code).includes(term) : false);
			const phoneNorm = normalizeCustomerPhone(c.phone);
			const matchDigits =
				termDigits.length >= 2 &&
				(phoneNorm.includes(termDigits) ||
					(termDigits.length >= 7 && phonesMatchCustomer(phoneNorm, termDigits)));
			const matchCustomer = linked ? matchesCustomerQuery(linked, contactSearch) : false;
			return matchText || matchDigits || matchCustomer;
		});
	});

	const matchingRegisteredCustomers = $derived.by(() => {
		const q = contactSearch.trim();
		if (!q) return [];
		return registeredCustomers
			.filter((c) => {
				const phoneNorm = c.phoneNormalized || normalizeCustomerPhone(c.phone);
				if (phoneNorm.length < 6) return false;
				if (!matchesCustomerQuery(c, q)) return false;
				return !filteredConversations.some((conv) => phonesMatch(conv.phone, phoneNorm));
			})
			.slice(0, 6);
	});

	const newChatMatchingCustomers = $derived.by(() => {
		const q = newChatPhone.trim();
		if (!q) return [];
		return registeredCustomers
			.filter((c) => {
				const phoneNorm = c.phoneNormalized || normalizeCustomerPhone(c.phone);
				return phoneNorm.length >= 6 && matchesCustomerQuery(c, q);
			})
			.slice(0, 5);
	});

	function openCustomerChat(customer: { name: string; phone: string; phoneNormalized: string }) {
		const clean = customer.phoneNormalized || normalizeCustomerPhone(customer.phone);
		if (!clean) return;
		const existing = conversations.find((c) => phonesMatch(c.phone, clean));
		const targetPhone = existing ? existing.phone : clean;
		customContactNames = { ...customContactNames, [targetPhone]: customer.name };
		selectedRecipient = targetPhone;
		mobileView = 'chat';
		contactSearch = '';
		newChatPhone = '';
		showNewChatInput = false;
		if (isWideDesktop()) showOrderPanel = true;
	}

	// Conversación actualmente seleccionada (si el destinatario es nuevo y no tiene mensajes, sintetiza un hilo vacío en lugar de caer al chat de otro cliente)
	const activeConversation = $derived.by<Conversation | null>(() => {
		if (!selectedRecipient) return null;
		const existing = conversations.find((c) => phonesMatch(c.phone, selectedRecipient));
		if (existing) return existing;
		const customName = customContactNames[selectedRecipient];
		const linkedCustomer = getCustomerForPhone(selectedRecipient);
		return {
			phone: selectedRecipient,
			channel: 'whatsapp',
			contactName: customName || linkedCustomer?.name || formatPhoneNumber(selectedRecipient),
			lastMessage: {
				id: '',
				from: selectedRecipient,
				text: '',
				fromMe: true,
				timestamp: Date.now(),
				isRead: true
			} as WhatsAppMessage,
			unreadCount: 0,
			messages: []
		};
	});

	const activeAlert = $derived(
		activeConversation ? getConversationTopicAlert(activeConversation.phone) : null
	);

	// Pedido pendiente de confirmación correspondiente al chat activo
	const activeUnconfirmedOrder = $derived.by<any | null>(() => {
		if (!activeConversation) return null;
		return (
			unconfirmedOrders.find((ord: any) =>
				phonesMatch(ord.transactionId, activeConversation.phone)
			) ?? null
		);
	});

	// Todos los pedidos históricos y activos vinculados a este chat (cualquier estado)
	const activeChatOrders = $derived.by<any[]>(() => {
		if (!activeConversation) return [];
		return allChatOrders.filter((ord: any) =>
			phonesMatch(ord.transactionId, activeConversation.phone)
		);
	});

	// Eventos persistentes (transiciones, reglas, pausas, equipo, pedidos, custom) del chat activo
	const activeChatEvents = $derived.by<ChatEvent[]>(() => {
		if (!activeConversation) return [];
		return chatEvents.filter((ev) => phonesMatch(ev.customerPhone, activeConversation.phone));
	});

	function jumpToMessage(messageId: string) {
		if (!messageId) return;
		if (!isWideDesktop()) {
			showOrderPanel = false;
		}
		const escapedId =
			typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
				? CSS.escape(messageId)
				: messageId.replace(/"/g, '\\"');
		const selector = `[data-message-id="${escapedId}"]`;
		const target =
			(chatScrollContainer?.querySelector(selector) as HTMLElement | null) ??
			(typeof document !== 'undefined' ? (document.querySelector(selector) as HTMLElement | null) : null);
		if (!target) {
			toast.info(
				'Mensaje fuera del historial cargado',
				'Este evento corresponde a un mensaje anterior al rango visible.'
			);
			return;
		}
		target.scrollIntoView({ behavior: 'smooth', block: 'center' });
		highlightedMessageId = messageId;
		if (highlightTimeout) clearTimeout(highlightTimeout);
		highlightTimeout = setTimeout(() => {
			if (highlightedMessageId === messageId) {
				highlightedMessageId = null;
			}
			highlightTimeout = null;
		}, 2600);
	}

	// Otros pedidos de este chat (excluyendo el que ya se muestra arriba como principal)
	const activeChatHistoryOrders = $derived.by<any[]>(() =>
		activeChatOrders.filter((ord: any) => ord.id !== activeUnconfirmedOrder?.id)
	);

	function getOrderStatusMeta(orderStatus: string): { label: string; badgeClass: string } {
		switch (orderStatus) {
			case 'unconfirmed':
				return {
					label: 'Por confirmar',
					badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
				};
			case 'pending':
				return {
					label: 'En producción',
					badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300'
				};
			case 'completed':
				return {
					label: 'Completado',
					badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
				};
			case 'cancelled':
				return {
					label: 'Rechazado',
					badgeClass: 'border-destructive/30 bg-destructive/10 text-destructive'
				};
			default:
				return {
					label: orderStatus,
					badgeClass: 'border-border bg-muted text-muted-foreground'
				};
		}
	}

	// Borrador de pedido activo correspondiente al chat activo
	const activeDraft = $derived<ChatOrderDraftSummary | null>(
		activeConversation ? getConversationDraft(activeConversation.phone) : null
	);

	const isActiveChatBotPaused = $derived<boolean>(
		activeConversation ? isConversationBotPaused(activeConversation.phone) : false
	);

	const activeFlowState = $derived<ChatFlowStateSummary | null>(
		activeConversation
			? (sessionFlowStates.find((s) => phonesMatch(s.phone, activeConversation.phone)) ?? null)
			: null
	);

	const displayedFlowState = $derived(
		activeFlowState ??
			(activeConversation && data.defaultFlowInitialState
				? {
						...data.defaultFlowInitialState,
						phone: activeConversation.phone,
						channel: 'whatsapp' as const,
						updatedAt: ''
					}
				: null)
	);

	const manualPauseQuickMinutes = $derived(
		data.botSettings?.manualReplyPauseMinutes && data.botSettings.manualReplyPauseMinutes > 0
			? data.botSettings.manualReplyPauseMinutes
			: 30
	);

	async function setActiveChatBotPause(
		paused: boolean,
		options?: { mode?: 'minutes' | 'end_of_day'; durationMinutes?: number }
	) {
		if (!activeConversation || isTogglingBotControl) return;
		isTogglingBotControl = true;
		pauseMenuOpen = false;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/bot-control', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					contactId: activeConversation.phone,
					channel: activeConversation.channel || 'whatsapp',
					paused,
					mode: options?.mode,
					durationMinutes: options?.durationMinutes
				})
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudo cambiar el control del bot');
			}
			const nextMap = { ...pausedSessionsMap };
			if (paused) {
				nextMap[activeConversation.phone] = {
					pausedAt: result.botPausedAt || new Date().toISOString(),
					pausedUntil: result.botPausedUntil ?? null
				};
				const label = formatPauseUntilLabel(result.botPausedUntil, result.botPausedAt);
				toast.info(
					'Bot pausado',
					`El bot quedó pausado ${label} en el chat de ${activeConversation.contactName}.`
				);
			} else {
				for (const k of Object.keys(nextMap)) {
					if (phonesMatch(k, activeConversation.phone)) delete nextMap[k];
				}
				toast.success(
					'Bot reanudado',
					`El asistente volvió a atender el chat de ${activeConversation.contactName}.`
				);
			}
			pausedSessionsMap = nextMap;
		} catch (e: any) {
			toast.error('Error', e.message || 'No se pudo actualizar el estado del bot.');
		} finally {
			isTogglingBotControl = false;
		}
	}

	// Determina si una conversación tiene un pedido pendiente o comprobante enviado
	function getConversationAttention(conv: Conversation) {
		const clean = conv.phone.replace(/\D/g, '') || conv.phone;
		const order = unconfirmedOrders.find((ord: any) =>
			phonesMatch(ord.transactionId, conv.phone)
		);

		if (!order) return null;

		const hasProofSubmitted = conv.messages.some((m) => {
				if (m.fromMe) return false;
				const t = m.text.toLowerCase();
				return (
					t.includes('comprobante') ||
					t.includes('transferí') ||
					t.includes('transferido') ||
					t.includes('ya pagué') ||
					t.includes('adjunto') ||
					t.includes('pago enviado')
				);
			});

		return {
			order,
			hasProofSubmitted
		};
	}

	// Seleccionar automáticamente la primera conversación SOLO en desktop (>= md) para no marcar leídos en mobile sin abrir el chat
	$effect(() => {
		if (!selectedRecipient && conversations.length > 0 && isDesktopViewport()) {
			selectedRecipient = conversations[0].phone;
		}
	});

	// Auto-marcar como leído solo cuando el chat está efectivamente visible (desktop o mobileView === 'chat')
	$effect(() => {
		const targetRecipient = selectedRecipient;
		const isChatOpen = mobileView === 'chat' || isDesktopViewport();
		if (!targetRecipient || !isChatOpen) return;
		const conv = conversations.find((c) => phonesMatch(c.phone, targetRecipient));
		if (conv && conv.unreadCount > 0) {
			handleMarkAllAsRead(conv);
		}
	});

	// Auto-scroll al final del chat al abrir, cambiar de conversación, abrir vista móvil o recibir mensajes
	$effect(() => {
		const recipient = selectedRecipient;
		const view = mobileView;
		const msgs = activeConversation?.messages;
		const count = msgs?.length ?? 0;
		const lastMsgId = count > 0 ? msgs![count - 1]?.id : null;
		const container = chatScrollContainer;
		if (!recipient || count === 0 || !container) return;
		// En móvil, esperar a que la vista del chat esté visible
		if (view === 'list' && !isDesktopViewport()) return;
		void lastMsgId;

		const scrollToBottom = () => {
			if (chatScrollContainer) {
				chatScrollContainer.scrollTop = chatScrollContainer.scrollHeight;
			}
		};

		requestAnimationFrame(() => {
			scrollToBottom();
			requestAnimationFrame(scrollToBottom);
		});
		const timer = setTimeout(scrollToBottom, 120);
		return () => clearTimeout(timer);
	});

	async function handleToggleBot(newVal?: boolean) {
		const targetStatus = typeof newVal === 'boolean' ? newVal : !botEnabled;
		botEnabled = targetStatus;
		isSavingBotSettings = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/bot/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					enabled: targetStatus
				})
			});
			const result = await res.json();
			if (result.success) {
				toast.success(
					targetStatus ? 'Bot activado' : 'Bot pausado',
					targetStatus
						? 'El bot responderá automáticamente a los mensajes de WhatsApp.'
						: 'El bot fue pausado. Ahora puedes responder manualmente.'
				);
			} else {
				botEnabled = !targetStatus;
				toast.error('Error al actualizar bot', result.error || 'No se pudo guardar la configuración.');
			}
		} catch (e: any) {
			botEnabled = !targetStatus;
			toast.error('Error de red', e.message || 'No se pudo conectar con el servidor.');
		} finally {
			isSavingBotSettings = false;
		}
	}

	function openConfirmOrderModal(order: any) {
		selectedOrderToConfirm = order;
		confirmPaidAmount = order.totalAmount;
		showConfirmOrderModal = true;
	}

	async function handleConfirmOrder() {
		const orderToConfirm = selectedOrderToConfirm;
		if (!orderToConfirm) return;
		isConfirmingOrder = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/orders/confirm', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					orderId: orderToConfirm.id,
					paidAmount: Number(confirmPaidAmount) || orderToConfirm.totalAmount,
					sendWhatsApp: sendWhatsAppConfirm
				})
			});
			const result = await res.json();
			if (result.success) {
				toast.success(
					'¡Pedido confirmado!',
					`La orden #${orderToConfirm.orderNumber} pasó a estado confirmado.`
				);
				unconfirmedOrders = unconfirmedOrders.filter((o) => o.id !== orderToConfirm.id);
				showConfirmOrderModal = false;
				selectedOrderToConfirm = null;
			} else {
				toast.error('Error al confirmar pedido', result.error || 'No se pudo confirmar.');
			}
		} catch (e: any) {
			toast.error('Error al confirmar pedido', e.message || 'Error de red.');
		} finally {
			isConfirmingOrder = false;
		}
	}

	function openRejectOrderModal(order: any) {
		selectedOrderToReject = order;
		rejectReason = '';
		showRejectOrderModal = true;
	}

	async function handleRejectOrder() {
		const orderToReject = selectedOrderToReject;
		if (!orderToReject) return;
		isRejectingOrder = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/orders/reject', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					orderId: orderToReject.id,
					reason: rejectReason.trim(),
					sendWhatsApp: sendWhatsAppReject
				})
			});
			const result = await res.json();
			if (result.success) {
				toast.info(
					'Pedido cancelado',
					`La orden #${orderToReject.orderNumber} fue rechazada con éxito.`
				);
				unconfirmedOrders = unconfirmedOrders.filter((o) => o.id !== orderToReject.id);
				showRejectOrderModal = false;
				selectedOrderToReject = null;
			} else {
				toast.error('Error al rechazar pedido', result.error || 'No se pudo rechazar.');
			}
		} catch (e: any) {
			toast.error('Error al rechazar pedido', e.message || 'Error de red.');
		} finally {
			isRejectingOrder = false;
		}
	}

	async function handleSendMessage(e?: Event) {
		if (e) e.preventDefault();
		const text = replyText.trim();
		const target = selectedRecipient;
		if (!text || !target || isSending) return;

		isSending = true;
		try {
			const activeChannel =
				conversations.find((c) => c.phone === target)?.channel || 'whatsapp';
			const res = await fetch('/api/integrations/whatsapp/send', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					to: target,
					text,
					channel: activeChannel
				})
			});
			const result = await res.json();
			if (result.success) {
				replyText = '';
			} else {
				toast.error('Error al enviar', result.error || 'No se pudo enviar el mensaje.');
			}
		} catch (e: any) {
			toast.error('Error al enviar', e.message || 'Error de red.');
		} finally {
			isSending = false;
		}
	}

	async function handleMarkAsRead(msg: WhatsAppMessage) {
		msg.isRead = true;
		messages = [...messages];
		try {
			await fetch('/api/integrations/whatsapp/read', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					messageKey: msg.key,
					messageId: msg.id,
					messageIds: msg.id ? [msg.id] : undefined,
					phone: msg.from
				})
			});
		} catch (e) {
			console.error('[handleMarkAsRead] Error:', e);
		}
	}

	async function handleMarkAllAsRead(conv: Conversation) {
		const unreadMsgs = conv.messages.filter((m) => !m.fromMe && !m.isRead);
		if (unreadMsgs.length === 0) return;

		for (const m of unreadMsgs) {
			m.isRead = true;
		}
		messages = [...messages];

		const messageIds = unreadMsgs.map((m) => m.id).filter(Boolean);

		try {
			const res = await fetch('/api/integrations/whatsapp/read', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					phone: conv.phone,
					messageIds
				})
			});
			if (!res.ok) {
				console.error('[handleMarkAllAsRead] Error HTTP del servidor:', res.status);
			}
		} catch (e) {
			console.error('[handleMarkAllAsRead] Error de red:', e);
		}
	}

	async function handleClearChat() {
		if (!activeConversation) return;
		const targetPhone = activeConversation.phone;
		isClearingChat = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/clear', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					phone: targetPhone
				})
			});
			const result = await res.json();
			if (result.success) {
				messages = messages.filter((m) => m.from !== targetPhone);
				toast.success('Chat vaciado', 'El historial del chat fue borrado con éxito.');
				showClearChatModal = false;
			} else {
				toast.error('Error al vaciar chat', result.error || 'No se pudo borrar el historial.');
			}
		} catch (e: any) {
			toast.error('Error', e.message || 'Error de conexión.');
		} finally {
			isClearingChat = false;
		}
	}

	function handleStartNewChat() {
		const clean = newChatPhone.replace(/\D/g, '');
		if (clean.length < 8) {
			toast.error('Número inválido', 'Ingresa un número de WhatsApp con código de país/área.');
			return;
		}
		selectedRecipient = clean;
		mobileView = 'chat';
		newChatPhone = '';
		showNewChatInput = false;
	}

	function formatPhoneNumber(p: string): string {
		const clean = p.replace(/\D/g, '');
		if (clean.startsWith('549') && clean.length >= 13) {
			return `+54 9 ${clean.slice(3, 5)} ${clean.slice(5, 9)}-${clean.slice(9)}`;
		}
		return `+${clean}`;
	}

	const activeManualTransitions = $derived(displayedFlowState?.manualTransitions ?? []);

	function formatTime(timestamp: number): string {
		const d = new Date(timestamp);
		return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}

	async function handleResetFlowState() {
		if (!activeConversation || isResettingFlowState) return;
		const targetPhone = activeFlowState?.phone || activeConversation.phone;
		isResettingFlowState = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/flow-reset', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					contactId: targetPhone,
					channel: 'whatsapp'
				})
			});
			const result = await res.json();
			if (res.ok && result.success) {
				sessionFlowStates = sessionFlowStates.filter((s) => !phonesMatch(s.phone, targetPhone));
				const nextAlerts = { ...sessionAlertsMap };
				for (const k of Object.keys(nextAlerts)) {
					if (phonesMatch(k, targetPhone)) delete nextAlerts[k];
				}
				sessionAlertsMap = nextAlerts;
				toast.success('Flujo reiniciado', 'El cliente volverá al estado inicial en su próximo mensaje.');
			} else {
				toast.error('Error al reiniciar', result.error || 'No se pudo reiniciar el estado.');
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo reiniciar el estado.');
		} finally {
			isResettingFlowState = false;
		}
	}

	function openOrAdvanceManualTransition(tr: ChatFlowManualTransition) {
		if (!tr.inputFields || tr.inputFields.length === 0) {
			void handleAdvanceManualFlow(tr.id);
			return;
		}
		const initialValues: Record<string, string> = {};
		for (const f of tr.inputFields) {
			initialValues[f.key] = '';
		}
		manualTransitionValues = initialValues;
		pendingManualTransition = tr;
	}

	async function handleAdvanceManualFlow(
		transitionId: string,
		variables?: Record<string, string>
	): Promise<boolean> {
		if (!activeConversation || isAdvancingFlow) return false;
		const targetPhone = activeFlowState?.phone || activeConversation.phone;
		isAdvancingFlow = transitionId;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/flow-advance', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					contactId: targetPhone,
					transitionId,
					channel: 'whatsapp',
					...(variables ? { variables } : {})
				})
			});
			const result = await res.json();
			if (res.ok && result.success) {
				if (result.flowState) {
					const idx = sessionFlowStates.findIndex((s) => phonesMatch(s.phone, targetPhone));
					if (idx >= 0) {
						sessionFlowStates[idx] = result.flowState;
						sessionFlowStates = [...sessionFlowStates];
					} else {
						sessionFlowStates = [result.flowState, ...sessionFlowStates];
					}
				} else {
					sessionFlowStates = sessionFlowStates.filter((s) => !phonesMatch(s.phone, targetPhone));
				}
				const nextAlerts = { ...sessionAlertsMap };
				for (const k of Object.keys(nextAlerts)) {
					if (phonesMatch(k, targetPhone) && !nextAlerts[k].acknowledgedAt) {
						nextAlerts[k] = { ...nextAlerts[k], acknowledgedAt: new Date().toISOString() };
					}
				}
				sessionAlertsMap = nextAlerts;
				toast.success(
					result.flowState ? 'Flujo avanzado' : 'Flujo reiniciado',
					result.flowState
						? result.autoResponded
							? `Se avanzó a "${result.flowState?.stateName ?? 'nuevo estado'}" y el bot respondió al cliente.`
							: `Se avanzó a "${result.flowState?.stateName ?? 'nuevo estado'}".`
						: result.autoResponded
							? 'Se respondió al cliente y la conversación volvió al inicio del flujo.'
							: 'La conversación volvió al inicio del flujo.'
				);
				return true;
			} else {
				toast.error('No se pudo avanzar', result.error || 'Error al avanzar el estado del flujo.');
				return false;
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo avanzar el estado del flujo.');
			return false;
		} finally {
			isAdvancingFlow = null;
		}
	}

	async function handleAcknowledgeAlert(nextAcknowledged = true) {
		if (!activeConversation || !activeAlert || isAcknowledgingAlert) return;
		const targetPhone = activeConversation.phone;
		isAcknowledgingAlert = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/alert-ack', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					contactId: targetPhone,
					channel: 'whatsapp',
					acknowledged: nextAcknowledged
				})
			});
			const result = await res.json();
			if (res.ok && result.success) {
				const next = { ...sessionAlertsMap };
				for (const k of Object.keys(next)) {
					if (phonesMatch(k, targetPhone)) {
						next[k] = {
							...next[k],
							acknowledgedAt: nextAcknowledged
								? (result.acknowledgedAt ?? new Date().toISOString())
								: null
						};
					}
				}
				sessionAlertsMap = next;
			}
		} catch (_) {
		} finally {
			isAcknowledgingAlert = false;
		}
	}

	function getMessageAttachments(msg: WhatsAppMessage): ChatMessageAttachment[] {
		const raw = msg?.key?.attachments;
		return Array.isArray(raw) ? (raw as ChatMessageAttachment[]) : [];
	}

	function resolveMediaUrl(url: string): string {
		if (!url) return '';
		if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) {
			return url;
		}
		try {
			const parsed = new URL(url);
			const host = parsed.hostname.toLowerCase();
			if (host === 'zernio.com' || host.endsWith('.zernio.com')) {
				return `/api/messages/media?url=${encodeURIComponent(url)}`;
			}
		} catch {
			// URL relativa o no estándar: usar directo
		}
		return url;
	}

	function isAttachmentPlaceholderOnly(
		text: string,
		attachments: ChatMessageAttachment[]
	): boolean {
		if (attachments.length === 0) return false;
		const cleaned = text
			.replace(/\[(Imagen|Audio|Video|Archivo|Sticker)\]/g, '')
			.trim();
		return cleaned.length === 0;
	}

	function openRenameModal() {
		if (!activeConversation) return;
		renameContactInput = activeConversation.contactName;
		showRenameModal = true;
	}

	async function handleSaveContactName() {
		if (!activeConversation) return;
		const targetPhone = activeConversation.phone;
		const newName = renameContactInput.trim();
		if (!newName) return;

		isRenamingContact = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/chat/rename', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					phone: targetPhone,
					name: newName
				})
			});
			const result = await res.json();
			if (result.success) {
				customContactNames[targetPhone] = newName;
				customContactNames = { ...customContactNames };
				toast.success('Nombre actualizado', `El contacto ahora se llama "${newName}".`);
				showRenameModal = false;
			} else {
				toast.error('Error al renombrar', result.error || 'No se pudo guardar.');
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo guardar.');
		} finally {
			isRenamingContact = false;
		}
	}
</script>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="messages"
	title="Mensajes"
	description="Atención por WhatsApp y pedidos en tiempo real."
	unconfirmedOrdersCount={unconfirmedCount}
	hideMobileHeader={mobileView === 'chat' && Boolean(activeConversation)}
	hideMobileDock={mobileView === 'chat' && Boolean(activeConversation)}
	fullBleed={true}
>
	{#snippet headerActions()}
		<div class="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
			<!-- Acciones del chat activo afuera arriba a la derecha: Tomar control + Ver pedido/borrador -->
			{#if activeConversation}
				<div class="flex items-center gap-1.5 {mobileView === 'list' ? 'hidden md:flex' : 'flex'}">
					{#if isActiveChatBotPaused}
						{@const activePausedUntil = getConversationPausedUntil(activeConversation.phone)}
						{@const activePausedAt = getConversationPausedAt(activeConversation.phone)}
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={isTogglingBotControl}
							onclick={() => setActiveChatBotPause(false)}
							class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25"
							title="El bot está pausado ({formatPauseUntilLabel(activePausedUntil, activePausedAt)}). Haz clic para reanudarlo ahora."
						>
							<Play class="size-3.5 shrink-0" />
							<span class="hidden sm:inline">
								Reanudar ({formatPauseUntilLabel(activePausedUntil, activePausedAt)})
							</span>
							<span class="sm:hidden">Reanudar</span>
						</Button>
					{:else}
						<Popover bind:open={pauseMenuOpen}>
							<PopoverTrigger>
								{#snippet child({ props })}
									<Button
										{...props}
										type="button"
										variant="outline"
										size="sm"
										disabled={isTogglingBotControl}
										class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer border-border text-muted-foreground hover:text-foreground"
										title="Pausar el bot en esta conversación"
									>
										<Hand class="size-3.5 shrink-0" />
										<span>Pausar bot</span>
										<ChevronDown class="size-3 opacity-70" />
									</Button>
								{/snippet}
							</PopoverTrigger>
							<PopoverContent class="w-56 p-1.5" align="end">
								<button
									type="button"
									onclick={() =>
										setActiveChatBotPause(true, {
											mode: 'minutes',
											durationMinutes: manualPauseQuickMinutes
										})}
									class="w-full text-left rounded-md px-2.5 py-2 hover:bg-muted transition-colors cursor-pointer"
								>
									<div class="text-xs font-semibold text-foreground">
										Pausar {manualPauseQuickMinutes} min
									</div>
									<div class="text-[11px] text-muted-foreground">
										Se reanuda automáticamente
									</div>
								</button>
								<button
									type="button"
									onclick={() => setActiveChatBotPause(true, { mode: 'end_of_day' })}
									class="w-full text-left rounded-md px-2.5 py-2 hover:bg-muted transition-colors cursor-pointer"
								>
									<div class="text-xs font-semibold text-foreground">
										Pausar hasta fin del día
									</div>
									<div class="text-[11px] text-muted-foreground">
										Se reanuda hoy a las 23:59
									</div>
								</button>
							</PopoverContent>
						</Popover>
					{/if}

					{#if activeUnconfirmedOrder}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
								? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
								: 'border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10'}"
							onclick={() => (showOrderPanel = !showOrderPanel)}
							title={showOrderPanel ? 'Ocultar panel de pedido' : 'Ver pedido'}
						>
							<ReceiptText class="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
							<span>Pedido</span>
							{#if showOrderPanel}
								<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
							{:else}
								<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
							{/if}
						</Button>
					{:else if activeDraft}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
								? 'bg-primary/15 border-primary/40 text-primary'
								: 'border-primary/30 text-primary hover:bg-primary/10'}"
							onclick={() => (showOrderPanel = !showOrderPanel)}
							title={showOrderPanel ? 'Ocultar borrador' : 'Ver y editar borrador'}
						>
							<FilePenLine class="size-3.5 shrink-0" />
							<span>Borrador ({activeDraft.items.length})</span>
							{#if showOrderPanel}
								<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
							{:else}
								<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
							{/if}
						</Button>
					{:else}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs gap-1.5 px-2.5 font-semibold cursor-pointer {showOrderPanel
								? 'bg-muted border-border text-foreground'
								: 'border-border text-muted-foreground hover:text-foreground'}"
							onclick={() => (showOrderPanel = !showOrderPanel)}
							title={showOrderPanel ? 'Ocultar eventos del chat' : 'Ver eventos del chat'}
						>
							<Activity class="size-3.5 shrink-0" />
							<span>
								{activeChatEvents.length > 0
									? `Eventos (${activeChatEvents.length})`
									: 'Eventos'}
							</span>
							{#if showOrderPanel}
								<PanelRightClose class="hidden xl:inline size-3.5 opacity-70" />
							{:else}
								<PanelRightOpen class="hidden xl:inline size-3.5 opacity-70" />
							{/if}
						</Button>
					{/if}
				</div>
			{/if}

			<!-- Estado global de WhatsApp (oculto en mobile cuando estás dentro de un chat para no saturar) -->
			{#if isConnected}
				<div class="items-center gap-1.5 sm:gap-2 {mobileView === 'chat' && activeConversation ? 'hidden lg:flex' : 'flex'}">
					{#if activeConversation}
						<div class="hidden h-5 w-px bg-border lg:block"></div>
					{/if}
					<div class="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-xs">
						<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
						<span class="hidden sm:inline font-mono text-[11px] font-bold text-emerald-700 dark:text-success/90">+{phone}</span>
						<span class="sm:hidden text-[11px] font-semibold text-emerald-700 dark:text-success/90">En línea</span>
					</div>

					{#if data.canManageIntegrations}
						<div class="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-muted/60 border border-border text-xs">
							<Bot class="size-3.5 {botEnabled ? 'text-primary' : 'text-muted-foreground'}" />
							<span class="text-[11px] font-semibold text-foreground">
								Bot {botEnabled ? 'ON' : 'OFF'}
							</span>
							<Switch
								checked={botEnabled}
								disabled={isSavingBotSettings}
								onCheckedChange={handleToggleBot}
								aria-label="Activar o pausar bot de WhatsApp"
							/>
						</div>

						<Button
							type="button"
							variant="ghost"
							size="sm"
							href="/settings?tab=integrations"
							class="text-xs h-8 px-2 text-muted-foreground hover:text-foreground gap-1"
							title="Configuración de WhatsApp"
							aria-label="Configuración de WhatsApp"
						>
							<Settings2 class="size-4 sm:size-3.5" />
							<span class="hidden xl:inline">Ajustes</span>
						</Button>
					{/if}
				</div>
			{:else if status === 'connecting' || isResolvingStatus}
				<div class="flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-xs">
					<Loader2 class="size-3 animate-spin text-amber-600 dark:text-amber-400" />
					<span class="text-[11px] font-medium text-amber-700 dark:text-amber-400">
						{phone ? `Conectando (+${phone})...` : 'Conectando WhatsApp...'}
					</span>
				</div>
			{/if}
		</div>
	{/snippet}

	{#if isResolvingStatus && !isConnected && (status === 'connecting' || data.hasConfiguredSession)}
		<!-- LOADER ELEGANTE MIENTRAS SE COMPRUEBA / CONECTA EL ESTADO -->
		<div class="flex flex-1 min-h-0 w-full items-center justify-center bg-card">
			<div class="text-center space-y-4 max-w-sm px-4">
				<div class="flex size-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-success dark:text-success/90 mx-auto shadow-xs">
					<Loader2 class="size-7 animate-spin" />
				</div>
				<div class="space-y-1.5">
					<h3 class="text-base font-semibold text-foreground">Conectando con WhatsApp...</h3>
					<p class="text-xs text-muted-foreground leading-relaxed">
						Comprobando sesión y sincronizando mensajes en tiempo real.
					</p>
				</div>
			</div>
		</div>
	{:else if !isConnected && !data.hasConfiguredSession && messages.length === 0}
		<!-- ESTADO VACÍO: WHATSAPP NO CONECTADO -->
		<div class="flex flex-1 min-h-0 items-center justify-center overflow-y-auto">
			<div class="mx-auto max-w-xl py-16 px-4 text-center space-y-6">
				<div class="flex size-20 items-center justify-center rounded-3xl bg-emerald-500/10 mx-auto shadow-xs">
					<svg class="size-10 fill-[#25D366] text-[#25D366]" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
						<path fill="#25D366" d="M12.004 2C6.48 2 2 6.48 2 12c0 1.83.498 3.55 1.364 5.035L2 22l5.12-1.33A9.957 9.957 0 0012.004 22c5.523 0 10.004-4.48 10.004-10S17.527 2 12.004 2zm5.827 14.185c-.244.686-1.42 1.309-1.96 1.353-.51.042-1.157.062-3.738-.974-3.13-1.258-5.114-4.444-5.27-4.65-.157-.207-1.264-1.684-1.264-3.212 0-1.528.8-2.28 1.083-2.589.284-.31.623-.387.83-.387.208 0 .416.002.599.012.193.01.45.074.704.64.265.592.906 2.215.986 2.378.08.163.133.354.026.568-.106.213-.16.347-.318.533-.16.186-.337.416-.48.558-.16.158-.328.33-.14.653.187.324.832 1.371 1.786 2.222 1.228 1.094 2.263 1.433 2.586 1.593.324.16.513.134.704-.085.191-.22.822-.958 1.042-1.286.22-.328.44-.274.743-.162.304.112 1.93.91 2.261 1.074.33.164.55.244.63.382.08.138.08.802-.164 1.488z"/>
					</svg>
				</div>

				<div class="space-y-2">
					<h2 class="text-xl sm:text-2xl font-bold text-foreground">WhatsApp no está conectado</h2>
					<p class="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
						Para recibir y responder los mensajes de tus clientes y permitir que el bot con IA tome pedidos automáticamente, primero debes vincular tu número de WhatsApp.
					</p>
				</div>

				{#if data.canManageIntegrations}
					<div class="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
						<Button
							href="/settings?tab=integrations"
							class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 h-10 px-5 shadow-xs cursor-pointer"
						>
							<Settings2 class="size-4" />
							<span>Ir a Configurar WhatsApp</span>
							<ArrowRight class="size-4" />
						</Button>
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<!-- CHAT WORKSPACE FULL-BLEED: SIN PADDING HORIZONTAL, MASTER-DETAIL MOBILE + MULTI-COLUMNA DESKTOP -->
		<div class="flex flex-1 min-h-0 w-full bg-card overflow-hidden">
			<!-- COLUMNA IZQUIERDA: LISTA DE CONVERSACIONES (Full-width en mobile lista, oculta en mobile chat) -->
			<div
				class="{mobileView === 'chat'
					? 'hidden md:flex'
					: 'flex'} w-full md:w-80 lg:w-88 shrink-0 md:border-r border-border flex-col bg-muted/10 h-full"
			>
				<!-- Barra de búsqueda y Nuevo Chat -->
				<div class="p-3 border-b border-border space-y-2 shrink-0">
					<div class="flex items-center gap-2">
						<div class="relative flex-1">
							<Search class="absolute left-3 top-3 sm:top-2.5 size-4 sm:size-3.5 text-muted-foreground" />
							<Input
								type="search"
								inputmode="search"
								placeholder="Buscar chat o número..."
								bind:value={contactSearch}
								class="pl-9 sm:pl-8 h-10 sm:h-8 text-base sm:text-xs bg-background"
							/>
							{#if contactSearch}
								<button
									type="button"
									onclick={() => (contactSearch = '')}
									aria-label="Limpiar búsqueda"
									class="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
								>
									<X class="size-4 sm:size-3.5" />
								</button>
							{/if}
						</div>
						<Button
							type="button"
							variant="outline"
							size="icon"
							class="size-10 sm:size-8 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (showNewChatInput = !showNewChatInput)}
							title="Iniciar chat con nuevo número"
							aria-label="Iniciar chat con nuevo número"
						>
							<Plus class="size-4" />
						</Button>
					</div>

					{#if showNewChatInput}
						<div class="p-2.5 rounded-xl border border-border bg-card space-y-2 animate-in fade-in">
							<label for="new-phone-input" class="text-[11px] font-semibold text-muted-foreground">
								Buscar cliente por nombre o ingresar número:
							</label>
							<div class="flex gap-1.5">
								<Input
									id="new-phone-input"
									type="text"
									placeholder="Ej: María o 5491122334455"
									bind:value={newChatPhone}
									class="h-10 sm:h-8 text-base sm:text-xs"
								/>
								<Button
									type="button"
									size="sm"
									class="h-10 sm:h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
									onclick={handleStartNewChat}
								>
									Abrir
								</Button>
							</div>
							{#if newChatMatchingCustomers.length > 0}
								<div class="divide-y divide-border/40 rounded-lg border border-border/60 bg-background">
									{#each newChatMatchingCustomers as cust (cust.id)}
										<button
											type="button"
											onclick={() => openCustomerChat(cust)}
											class="w-full px-2.5 py-2 sm:py-1.5 text-left hover:bg-muted/50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
										>
											<span class="text-xs font-semibold text-foreground truncate">{cust.name}</span>
											<span class="text-[10px] font-mono text-muted-foreground shrink-0">
												{formatPhoneNumber(cust.phoneNormalized || cust.phone)}
											</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
					{#if alertsCount > 0 || ordersAttentionCount > 0 || pausedCount > 0 || draftsCount > 0 || conversationFilter !== 'all'}
						<div class="flex items-center gap-1.5 flex-wrap pt-1">
							<button
								type="button"
								onclick={() => (conversationFilter = 'all')}
								class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer {conversationFilter === 'all'
									? 'bg-foreground text-background'
									: 'bg-muted text-muted-foreground hover:text-foreground'}"
							>
								Todos
							</button>
							{#if ordersAttentionCount > 0 || conversationFilter === 'orders'}
								<button
									type="button"
									onclick={() => (conversationFilter = conversationFilter === 'orders' ? 'all' : 'orders')}
									class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'orders'
										? 'bg-amber-600 text-white'
										: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25'}"
								>
									<ReceiptText class="size-3 sm:size-2.5" />
									<span>Pedidos ({ordersAttentionCount})</span>
								</button>
							{/if}
							{#if alertsCount > 0 || conversationFilter === 'alerts'}
								<button
									type="button"
									onclick={() => (conversationFilter = conversationFilter === 'alerts' ? 'all' : 'alerts')}
									class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'alerts'
										? 'bg-rose-600 text-white'
										: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'}"
								>
									<CircleAlert class="size-3 sm:size-2.5" />
									<span>Alertas ({alertsCount})</span>
								</button>
							{/if}
							{#if pausedCount > 0 || conversationFilter === 'paused'}
								<button
									type="button"
									onclick={() => (conversationFilter = conversationFilter === 'paused' ? 'all' : 'paused')}
									class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'paused'
										? 'bg-indigo-600 text-white'
										: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25'}"
								>
									<Hand class="size-3 sm:size-2.5" />
									<span>Pausados ({pausedCount})</span>
								</button>
							{/if}
							{#if draftsCount > 0 || conversationFilter === 'drafts'}
								<button
									type="button"
									onclick={() => (conversationFilter = conversationFilter === 'drafts' ? 'all' : 'drafts')}
									class="h-8 sm:h-6.5 px-2.5 rounded-full text-[11px] sm:text-[10px] font-semibold transition-colors cursor-pointer flex items-center gap-1 {conversationFilter === 'drafts'
										? 'bg-primary text-primary-foreground'
										: 'bg-primary/15 text-primary hover:bg-primary/25'}"
								>
									<FilePenLine class="size-3 sm:size-2.5" />
									<span>Borradores ({draftsCount})</span>
								</button>
							{/if}
						</div>
					{/if}
				</div>
				<div class="flex-1 min-h-0 overflow-y-auto divide-y divide-border/40">
					{#if filteredConversations.length === 0 && matchingRegisteredCustomers.length === 0}
						<div class="p-8 text-center text-xs text-muted-foreground space-y-1">
							<p class="font-medium text-foreground">No hay conversaciones</p>
							<p class="text-[11px]">Cuando tus clientes escriban por WhatsApp aparecerán aquí.</p>
						</div>
					{:else}
						{#each filteredConversations as conv (conv.phone)}
							{@const isSelected = activeConversation?.phone === conv.phone}
							{@const attention = getConversationAttention(conv)}
							{@const convDraft = getConversationDraft(conv.phone)}
							{@const convBotPaused = isConversationBotPaused(conv.phone)}
							{@const convPausedAt = getConversationPausedAt(conv.phone)}
							{@const convPausedUntil = getConversationPausedUntil(conv.phone)}
							{@const convAlert = getConversationTopicAlert(conv.phone)}
							<button
								type="button"
								onclick={() => {
									selectedRecipient = conv.phone;
									mobileView = 'chat';
									if (isWideDesktop()) {
										showOrderPanel = true;
									}
									if (conv.unreadCount > 0) {
										handleMarkAllAsRead(conv);
									}
								}}
								class="w-full text-left p-3.5 sm:p-3 transition-colors flex items-start gap-3 cursor-pointer {isSelected
									? 'bg-muted/80 border-l-3 border-tertiary'
									: 'hover:bg-muted/40'} {attention?.hasProofSubmitted ? 'bg-amber-500/5' : ''}"
							>
								<!-- Avatar con Iniciales y Badge Flotante de Atención -->
								<div class="relative shrink-0">
									<div
										class="flex size-10 sm:size-9 items-center justify-center rounded-full {attention?.hasProofSubmitted ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 font-bold' : 'bg-muted text-foreground font-bold'} text-xs"
									>
										{conv.contactName.charAt(0).toUpperCase()}
									</div>
									{#if attention?.hasProofSubmitted}
										<span
											class="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs animate-bounce"
											title="Comprobante enviado - Requiere atención"
										>
											<ReceiptText class="size-2.5" />
										</span>
									{:else if attention}
										<span
											class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs"
											title="Pedido pendiente de confirmación"
										>
											<Clock class="size-2" />
										</span>
									{:else if convBotPaused}
										<span
											class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-xs"
											title="Bot pausado · {formatPauseUntilLabel(convPausedUntil, convPausedAt)}"
										>
											<Hand class="size-2" />
										</span>
									{:else if convDraft}
										<span
											class="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
											title="Borrador de pedido en curso"
										>
											<FilePenLine class="size-2" />
										</span>
									{/if}
								</div>

								<div class="flex-1 min-w-0 space-y-1">
									<div class="flex items-center justify-between gap-1">
										<span class="text-xs font-bold text-foreground truncate">
											{conv.contactName === conv.phone
												? formatPhoneNumber(conv.phone)
												: conv.contactName}
										</span>
										<span
											class="text-[10px] text-muted-foreground whitespace-nowrap"
											title={formatFullDateTime(conv.lastMessage.timestamp)}
										>
											{formatConversationTime(conv.lastMessage.timestamp)}
										</span>
									</div>

									{#if convAlert}
										{@const alertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[convAlert.topic.color]}
										<div class="flex items-center gap-1">
											{#if convAlert.acknowledged}
												<span
													class="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-1.5 py-0 text-[9.5px] font-medium text-muted-foreground"
													title="Alerta atendida"
												>
													<Check class="size-2.5" />
													<span>{convAlert.topic.name}</span>
												</span>
											{:else}
												<span
													class="inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[9.5px] font-medium {alertStyle.badge}"
												>
													<span class="size-1.5 rounded-full {alertStyle.dot}"></span>
													<span>{convAlert.topic.name}</span>
												</span>
											{/if}
										</div>
									{/if}

									<div class="flex items-center justify-between gap-2">
										<p class="text-[11px] text-muted-foreground truncate">
											{#if conv.lastMessage.fromMe}
												<span class="text-amber-700 dark:text-tertiary font-semibold">
													{conv.lastMessage.isBot
														? 'Bot IA'
														: conv.lastMessage.senderName &&
															  conv.lastMessage.senderName !== 'Yo (GiveOS)'
															? conv.lastMessage.senderName
															: 'Equipo'}:
												</span>
											{/if}
											{conv.lastMessage.text}
										</p>

										{#if conv.unreadCount > 0}
											<span
												class="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-tertiary text-[10px] font-bold text-tertiary-foreground shadow-xs"
											>
												{conv.unreadCount}
											</span>
										{/if}
									</div>
								</div>
							</button>
						{/each}
						{#if matchingRegisteredCustomers.length > 0}
							<div class="px-3 py-1.5 bg-muted/30 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
								Clientes registrados
							</div>
							{#each matchingRegisteredCustomers as cust (cust.id)}
								<button
									type="button"
									onclick={() => openCustomerChat(cust)}
									class="w-full text-left p-3 hover:bg-muted/40 transition-colors flex items-center gap-3 cursor-pointer"
								>
									<div class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-bold text-xs">
										{cust.name.charAt(0).toUpperCase()}
									</div>
									<div class="flex-1 min-w-0">
										<div class="flex items-center justify-between gap-1">
											<span class="text-xs font-bold text-foreground truncate">{cust.name}</span>
											{#if cust.code}
												<span class="text-[10px] font-mono text-muted-foreground shrink-0">{cust.code}</span>
											{/if}
										</div>
										<p class="text-[11px] font-mono text-muted-foreground truncate">
											{formatPhoneNumber(cust.phoneNormalized || cust.phone)}
										</p>
									</div>
								</button>
							{/each}
						{/if}
					{/if}
				</div>
			</div>

			<!-- CONTENEDOR DE LA CONVERSACIÓN ACTIVA: CHAT + PANEL LATERAL/DRAWER DE ORDEN -->
			<div
				class="{mobileView === 'list'
					? 'hidden md:flex'
					: 'flex'} flex-1 min-w-0 flex-row bg-background h-full overflow-hidden"
			>
				{#if !activeConversation}
					<div class="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-3">
						<div class="flex size-14 items-center justify-center rounded-2xl bg-muted/50 text-muted-foreground/60">
							<MessageSquare class="size-7" />
						</div>
						<div class="space-y-1">
							<p class="text-sm font-semibold text-foreground">Selecciona una conversación</p>
							<p class="text-xs max-w-sm">
								Elige un contacto de la izquierda o inicia una conversación para ver los mensajes.
							</p>
						</div>
					</div>
				{:else}
					<!-- SUB-COLUMNA DEL CHAT (flex-1) -->
					<div class="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
						<!-- Header del Chat Activo (shrink-0) -->
						<div class="border-b border-border bg-muted/20 shrink-0">
							<div class="p-2.5 sm:px-4 flex items-center justify-between gap-2">
								<div class="flex items-center gap-2 min-w-0">
									<Button
										type="button"
										variant="ghost"
										size="icon"
										class="size-9 shrink-0 md:hidden cursor-pointer"
										onclick={() => {
											mobileView = 'list';
											showOrderPanel = false;
										}}
										aria-label="Volver a conversaciones"
										title="Volver a conversaciones"
									>
										<ArrowLeft class="size-4.5" />
									</Button>
									<div
										class="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-bold text-xs text-emerald-700 dark:text-success/90"
									>
										{activeConversation.contactName.charAt(0).toUpperCase()}
									</div>
									<div class="min-w-0">
										<div class="flex items-center gap-1.5">
											<span class="text-xs font-bold text-foreground truncate">
												{activeConversation.contactName}
											</span>
											<button
												type="button"
												class="text-muted-foreground hover:text-foreground cursor-pointer p-0.5 rounded"
												onclick={openRenameModal}
												title="Editar nombre del contacto"
											>
												<Pencil class="size-3" />
											</button>
										</div>
										<p class="text-[10px] text-muted-foreground font-mono truncate">
											{formatPhoneNumber(activeConversation.phone)}
										</p>
									</div>
								</div>

								<div class="flex items-center gap-1.5 shrink-0">
									<!-- Controles rápidos visibles en mobile/tablet (< lg) cuando AppShell oculta su header -->
									<div class="flex items-center gap-1 lg:hidden">
										{#if isActiveChatBotPaused}
											<Button
												type="button"
												variant="outline"
												size="sm"
												disabled={isTogglingBotControl}
												onclick={() => setActiveChatBotPause(false)}
												class="h-8 px-2 text-[11px] gap-1 font-semibold bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 cursor-pointer"
												title="Reanudar bot en este chat"
											>
												<Play class="size-3.5 shrink-0" />
												<span>Reanudar</span>
											</Button>
										{:else}
											<Button
												type="button"
												variant="outline"
												size="icon"
												disabled={isTogglingBotControl}
												onclick={() =>
													setActiveChatBotPause(true, {
														mode: 'minutes',
														durationMinutes: manualPauseQuickMinutes
													})}
												class="size-8 border-border text-muted-foreground hover:text-foreground cursor-pointer"
												title="Pausar bot {manualPauseQuickMinutes} min"
												aria-label="Pausar bot {manualPauseQuickMinutes} minutos"
											>
												<Hand class="size-3.5" />
											</Button>
										{/if}

										{#if activeUnconfirmedOrder}
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="h-8 px-2 text-[11px] gap-1 font-semibold border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300 cursor-pointer"
												onclick={() => (showOrderPanel = !showOrderPanel)}
											>
												<ReceiptText class="size-3.5 shrink-0" />
												<span>Pedido</span>
											</Button>
										{:else if activeDraft}
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="h-8 px-2 text-[11px] gap-1 font-semibold border-primary/40 bg-primary/10 text-primary cursor-pointer"
												onclick={() => (showOrderPanel = !showOrderPanel)}
											>
												<FilePenLine class="size-3.5 shrink-0" />
												<span>{activeDraft.items.length}</span>
											</Button>
										{:else}
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="h-8 px-2 text-[11px] gap-1 font-semibold cursor-pointer"
												onclick={() => (showOrderPanel = !showOrderPanel)}
												title="Ver eventos del chat"
											>
												<Activity class="size-3.5 shrink-0" />
												<span>{activeChatEvents.length > 0 ? activeChatEvents.length : 'Eventos'}</span>
											</Button>
										{/if}
									</div>

									{#if activeAlert}
										{@const activeAlertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[activeAlert.topic.color]}
										{#if activeAlert.acknowledged}
											<button
												type="button"
												disabled={isAcknowledgingAlert}
												onclick={() => handleAcknowledgeAlert(false)}
												class="hidden sm:inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer disabled:opacity-50"
												title="Atendida · Clic para marcar nuevamente como sin atender"
											>
												<Check class="size-2.5" />
												<span class="truncate max-w-[100px]">{activeAlert.topic.name}</span>
											</button>
										{:else}
											<button
												type="button"
												disabled={isAcknowledgingAlert}
												onclick={() => handleAcknowledgeAlert(true)}
												class="hidden sm:inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80 cursor-pointer disabled:opacity-50 {activeAlertStyle.badge}"
												title="Clic para marcar como atendida"
											>
												<span class="size-1.5 rounded-full {activeAlertStyle.dot}"></span>
												<span class="truncate max-w-[100px]">{activeAlert.topic.name}</span>
												<Check class="size-3 ml-0.5 opacity-75" />
											</button>
										{/if}
									{/if}

									{#if displayedFlowState}
										<div class="hidden sm:flex items-center gap-1 pl-1 pr-1 py-0.5 rounded-md border border-border/70 bg-background/70 max-w-[220px]">
											<Popover>
												<PopoverTrigger>
													{#snippet child({ props })}
														<button
															{...props}
															type="button"
															class="flex flex-col items-end justify-center min-w-0 px-1.5 py-0.5 rounded hover:bg-muted/70 transition-colors cursor-pointer text-right"
															title="Ver historial del flujo en este chat"
														>
															<span class="text-[11px] font-semibold text-foreground leading-tight truncate max-w-full">
																{displayedFlowState.stateName}
															</span>
															<span class="text-[9px] text-muted-foreground/60 leading-none truncate max-w-full">
																{displayedFlowState.flowName}
															</span>
														</button>
													{/snippet}
												</PopoverTrigger>
												<PopoverContent align="end" class="w-80 max-w-[calc(100vw-2rem)] p-3">
													{@render flowTracePopoverBody(displayedFlowState)}
												</PopoverContent>
											</Popover>
											<button
												type="button"
												disabled={isResettingFlowState || !activeFlowState}
												onclick={handleResetFlowState}
												class="p-1 rounded text-muted-foreground/70 hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-default"
												title={activeFlowState
													? 'Reiniciar estado del flujo al inicio'
													: 'Ya está en el estado inicial del flujo principal'}
												aria-label="Reiniciar estado del flujo al inicio"
											>
												<RefreshCw class="size-3 {isResettingFlowState ? 'animate-spin' : ''}" />
											</button>
										</div>
									{/if}

									{#if activeConversation && activeConversation.unreadCount > 0}
										<Button
											type="button"
											variant="outline"
											size="sm"
											class="h-8 text-xs gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
											onclick={() => {
												handleMarkAllAsRead(activeConversation);
												toast.success(
													'Leídos',
													`Mensajes de ${activeConversation.contactName} marcados como vistos.`
												);
											}}
										>
											<CheckCheck class="size-3.5" />
											<span class="hidden sm:inline">Marcar leído</span>
										</Button>
									{/if}

									{#if activeConversation.messages.length > 0}
										<Button
											type="button"
											variant="ghost"
											size="sm"
											class="h-8 px-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1 cursor-pointer"
											onclick={() => (showClearChatModal = true)}
											title="Vaciar mensajes de este chat"
										>
											<Trash2 class="size-3.5" />
											<span class="hidden sm:inline">Vaciar</span>
										</Button>
									{/if}
								</div>
							</div>

							<!-- Barra compacta de estado de flujo y alerta visible en mobile (< sm) -->
							{#if displayedFlowState || activeAlert}
								<div class="flex sm:hidden items-center justify-between gap-2 border-t border-border/50 bg-background/60 px-3 py-1.5 text-[11px]">
									{#if displayedFlowState}
										<div class="flex items-center gap-1 min-w-0">
											<Popover>
												<PopoverTrigger>
													{#snippet child({ props })}
														<button
															{...props}
															type="button"
															class="flex items-center gap-1.5 min-w-0 rounded px-1 py-0.5 hover:bg-muted/70 transition-colors cursor-pointer"
															title="Ver historial del flujo"
														>
															<span class="text-muted-foreground shrink-0">Flujo:</span>
															<span class="font-semibold text-foreground truncate">
																{displayedFlowState.stateName}
															</span>
														</button>
													{/snippet}
												</PopoverTrigger>
												<PopoverContent align="start" class="w-80 max-w-[calc(100vw-2rem)] p-3">
													{@render flowTracePopoverBody(displayedFlowState)}
												</PopoverContent>
											</Popover>
											<button
												type="button"
												disabled={isResettingFlowState || !activeFlowState}
												onclick={handleResetFlowState}
												class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-35 cursor-pointer shrink-0"
												title="Reiniciar flujo al inicio"
												aria-label="Reiniciar flujo al inicio"
											>
												<RefreshCw class="size-3 {isResettingFlowState ? 'animate-spin' : ''}" />
											</button>
										</div>
									{:else}
										<div></div>
									{/if}

									{#if activeAlert}
										{@const mobileAlertStyle = NOTIFICATION_TOPIC_COLOR_STYLES[activeAlert.topic.color]}
										<button
											type="button"
											disabled={isAcknowledgingAlert}
											onclick={() => handleAcknowledgeAlert(!activeAlert.acknowledged)}
											class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium shrink-0 cursor-pointer {activeAlert.acknowledged
												? 'border-border bg-muted/60 text-muted-foreground'
												: mobileAlertStyle.badge}"
										>
											{#if activeAlert.acknowledged}
												<Check class="size-2.5" />
											{:else}
												<span class="size-1.5 rounded-full {mobileAlertStyle.dot}"></span>
											{/if}
											<span class="truncate max-w-[110px]">{activeAlert.topic.name}</span>
										</button>
									{/if}
								</div>
							{/if}
						</div>

						<!-- Resumen de Borrador en curso fijado arriba del hilo -->
						{#if activeDraft}
							<div class="shrink-0 border-b border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs">
								<div class="flex flex-wrap items-start justify-between gap-2">
									<div class="min-w-0 flex-1 space-y-1">
										<div class="flex items-center gap-2">
											<FilePenLine class="size-3.5 text-primary shrink-0" />
											<span class="font-bold text-foreground">Borrador en curso</span>
											<span class="font-mono font-bold text-foreground">
												${activeDraft.estimatedTotal.toLocaleString('es-AR')}
											</span>
										</div>
										{#if activeDraft.items.length > 0}
											<div class="text-[11px] text-foreground/90 flex flex-wrap gap-x-3 gap-y-0.5">
												{#each activeDraft.items as item}
													{@const lineDisplay = extractDraftLineDisplay(item)}
													<div class="inline-flex flex-wrap items-baseline gap-x-1.5">
														<span>· {item.quantity}× {item.productName}</span>
														{#if lineDisplay.optionsSummary}
															<span class="text-[10px] text-primary/90">({lineDisplay.optionsSummary})</span>
														{/if}
														{#if lineDisplay.notes}
															<span class="text-[10px] text-muted-foreground italic">· {lineDisplay.notes}</span>
														{/if}
													</div>
												{/each}
											</div>
										{/if}
										{#if activeDraft.missingFields.length > 0}
											<p class="text-[11px] text-amber-700 dark:text-amber-300">
												Falta: {activeDraft.missingFields.join(', ')}
											</p>
										{:else}
											<p class="text-[11px] text-emerald-700 dark:text-emerald-400">
												Datos completos · esperando comprobante o confirmación manual
											</p>
										{/if}
									</div>
									<Button
										type="button"
										size="sm"
										variant="outline"
										class="h-8 sm:h-7 px-2.5 text-xs sm:text-[11px] font-semibold cursor-pointer shrink-0"
										onclick={() => (showOrderPanel = true)}
									>
										Editar borrador
									</Button>
								</div>
							</div>
						{/if}

						<!-- Área de Mensajes del Chat con Scroll (flex-1 min-h-0 overflow-y-auto) -->
						<div
							bind:this={chatScrollContainer}
							class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-muted/5 flex flex-col"
						>
							{#if activeConversation.messages.length === 0}
								<div class="flex flex-1 flex-col items-center justify-center py-12 text-center space-y-2 text-muted-foreground">
									<div class="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
										<MessageSquare class="size-6" />
									</div>
									<p class="text-sm font-semibold text-foreground">
										Nuevo chat con {activeConversation.contactName}
									</p>
									<p class="text-xs max-w-xs">
										Aún no hay mensajes con este número ({formatPhoneNumber(activeConversation.phone)}). Escribe abajo para iniciar la conversación.
									</p>
								</div>
							{/if}
							{#each activeConversation.messages as msg, i (`${msg.id}_${i}`)}
								{@const showDayDivider =
									i === 0 ||
									getLocalDayKey(activeConversation.messages[i - 1].timestamp) !==
										getLocalDayKey(msg.timestamp)}
								{#if showDayDivider}
									<div class="flex justify-center py-1">
										<span
											class="rounded-full border border-border/60 bg-background/90 px-3 py-0.5 text-[10px] font-semibold text-muted-foreground shadow-2xs"
											title={formatFullDateTime(msg.timestamp)}
										>
											{formatSmartDate(msg.timestamp)}
										</span>
									</div>
								{/if}
								{@const attachments = getMessageAttachments(msg)}
								{@const hasImageAttachment = attachments.some((a) => a.type === 'image' || a.type === 'sticker')}
								<div
									data-message-id={msg.id}
									class="flex flex-col {msg.fromMe ? 'items-end' : 'items-start'}"
								>
									<div
										class="max-w-[85%] sm:max-w-lg lg:max-w-xl rounded-2xl text-xs shadow-2xs relative group overflow-hidden transition-all duration-300 {highlightedMessageId === msg.id
											? 'ring-2 ring-primary ring-offset-2 ring-offset-background'
											: ''} {hasImageAttachment
											? 'p-0'
											: 'p-3 space-y-1.5'} {msg.fromMe
											? msg.isBot
												? 'bg-zinc-900 text-zinc-50 dark:bg-zinc-800 dark:border dark:border-zinc-700 dark:text-zinc-100 rounded-tr-xs'
												: 'border border-yellow-400 bg-background/80 text-foreground dark:border-yellow-400/80 rounded-tr-xs'
											: 'bg-card border border-border text-foreground rounded-tl-xs'}"
									>
										{#if msg.fromMe}
											<div class="flex items-center gap-1.5 text-[10px] font-semibold {hasImageAttachment ? 'px-3 pt-2 pb-1' : ''} {msg.isBot ? 'text-zinc-300' : 'text-muted-foreground'}">
												{#if msg.isBot}
													<Bot class="size-3 text-tertiary" />
													<span>Bot IA</span>
												{:else}
													<span>
														{msg.senderName && msg.senderName !== 'Yo (GiveOS)'
															? msg.senderName
															: 'Equipo'}
													</span>
												{/if}
											</div>
										{/if}

										{#if attachments.length > 0}
											<div class="flex flex-col {hasImageAttachment ? 'gap-0.5' : 'gap-1.5 mb-1.5'}">
												{#each attachments as att, attIdx (`${msg.id}-att-${attIdx}`)}
													{@const proxyUrl = resolveMediaUrl(att.url)}
													{#if att.type === 'image' || att.type === 'sticker'}
														{#if failedMediaUrls[att.url]}
															<div
																class="px-3 py-2 bg-muted/40 text-[11px] text-muted-foreground"
															>
																Imagen expirada o no disponible
															</div>
														{:else}
															<a
																href={proxyUrl}
																target="_blank"
																rel="noopener noreferrer"
																class="block overflow-hidden"
																title="Abrir imagen en tamaño completo"
															>
																<img
																	src={proxyUrl}
																	alt={att.filename || 'Imagen'}
																	class="block max-w-[260px] max-h-[280px] w-full object-cover"
																	loading="lazy"
																	onerror={() => {
																		failedMediaUrls = { ...failedMediaUrls, [att.url]: true };
																	}}
																/>
															</a>
														{/if}
													{:else if att.type === 'audio'}
														<audio controls preload="metadata" src={proxyUrl} class="max-w-[240px] h-9">
															Tu navegador no soporta audio.
														</audio>
													{:else if att.type === 'video'}
														<video
															controls
															preload="metadata"
															src={proxyUrl}
															class="max-w-[260px] max-h-[240px] rounded-lg"
														>
															<track kind="captions" />
														</video>
													{:else}
														<a
															href={proxyUrl}
															target="_blank"
															rel="noopener noreferrer"
															class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/60 bg-background/60 text-xs font-medium hover:bg-background transition-colors truncate max-w-[240px]"
														>
															<ReceiptText class="size-3.5 shrink-0" />
															<span class="truncate">{att.filename || 'Abrir archivo'}</span>
														</a>
													{/if}
												{/each}
											</div>
										{/if}

										{#if !isAttachmentPlaceholderOnly(msg.text, attachments)}
											{#if msg.key?.isAudioTranscript}
												<div class="text-xs text-muted-foreground italic leading-relaxed select-text break-words pt-0.5 {hasImageAttachment ? 'px-3 pt-1.5' : ''}">
													<span class="not-italic font-medium text-[10px] uppercase tracking-wide opacity-75 mr-1">Transcripción:</span>{msg.text}
												</div>
											{:else}
												<div class="leading-relaxed select-text break-words [&_strong]:font-bold [&_ul]:my-1 [&_ol]:my-1 [&_p]:mb-1.5 [&_p:last-child]:mb-0 {hasImageAttachment ? 'px-3 pt-1.5' : ''}">
													{@html renderSimpleMarkdown(msg.text)}
												</div>
											{/if}
										{/if}

										<div
											class="flex items-center justify-end gap-1.5 text-[10px] {hasImageAttachment ? 'px-3 py-1.5' : 'pt-0.5'} {msg.fromMe
												? msg.isBot
													? 'text-zinc-400'
													: 'text-tertiary-foreground/75'
												: 'text-muted-foreground'}"
										>
											<span title={formatFullDateTime(msg.timestamp)}>{formatTime(msg.timestamp)}</span>
											{#if msg.fromMe}
												<CheckCheck class="size-3.5 {msg.isBot ? 'text-zinc-400' : 'text-tertiary-foreground/80'}" />
											{:else if !msg.isRead}
												<button
													type="button"
													class="opacity-0 group-hover:opacity-100 hover:underline cursor-pointer text-success dark:text-success/90"
													onclick={() => handleMarkAsRead(msg)}
												>
													Leído
												</button>
											{/if}
										</div>
									</div>
								</div>
							{/each}
						</div>

						<!-- Barra Inferior de Composición y Respuestas Rápidas (shrink-0) -->
						<div class="p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-3 border-t border-border bg-background space-y-2 shrink-0">
							{#if activeManualTransitions.length > 0}
								<div class="flex flex-wrap items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/5 px-2.5 py-1.5">
									<span class="text-[10px] font-semibold text-violet-700 dark:text-violet-300 shrink-0">
										Avanzar flujo:
									</span>
									{#each activeManualTransitions as tr (tr.id)}
										{@const hasCommitDraft = (tr.actions ?? []).some((a) => a.type === 'commit_draft')}
										{@const hasDiscardDraft = (tr.actions ?? []).some((a) => a.type === 'discard_draft')}
										<button
											type="button"
											disabled={isAdvancingFlow !== null}
											onclick={() => openOrAdvanceManualTransition(tr)}
											title={`Avanzar a "${tr.targetName}"`}
											class="inline-flex h-8 sm:h-6 items-center gap-1 rounded-full border px-3 sm:px-2.5 text-xs sm:text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 {hasCommitDraft
												? 'border-emerald-500/40 bg-emerald-600 hover:bg-emerald-700'
												: hasDiscardDraft
													? 'border-destructive/40 bg-destructive hover:bg-destructive/90'
													: 'border-violet-500/40 bg-violet-600 hover:bg-violet-700'}"
										>
											{#if isAdvancingFlow === tr.id}
												<Loader2 class="size-3 animate-spin" />
											{:else}
												<ArrowRight class="size-3" />
											{/if}
											<span>{tr.label}</span>
										</button>
									{/each}
								</div>
							{/if}

							<!-- Input de Texto y Botón Enviar -->
							<form onsubmit={handleSendMessage} class="flex items-center gap-2">
								<Input
									placeholder="Escribe un mensaje..."
									bind:value={replyText}
									enterkeyhint="send"
									class="h-11 sm:h-9 text-base sm:text-sm"
									disabled={isSending}
								/>
								<Button
									type="submit"
									size="sm"
									class="h-11 sm:h-9 px-4 bg-tertiary hover:bg-tertiary/90 text-tertiary-foreground font-semibold gap-1.5 shrink-0 cursor-pointer"
									disabled={!replyText.trim() || isSending}
									aria-label="Enviar mensaje"
								>
									{#if isSending}
										<RefreshCw class="size-4 sm:size-3.5 animate-spin" />
									{:else}
										<Send class="size-4 sm:size-3.5" />
										<span class="hidden sm:inline">Enviar</span>
									{/if}
								</Button>
							</form>
						</div>
					</div>

					<!-- PANEL DERECHO ADAPTATIVO: DRAWER OVERLAY EN < xl, SIDEBAR FIJA EN xl+ -->
					<ChatOrderSidePanel
						open={showOrderPanel}
						businessId={data.activeBusiness.id}
						currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
						catalogProducts={data.catalogProducts}
						activeConversationPhone={activeConversation.phone}
						{activeUnconfirmedOrder}
						{activeDraft}
						{activeChatOrders}
						{activeChatEvents}
						activeMessages={activeConversation.messages}
						{formatPhoneNumber}
						{getOrderStatusMeta}
						onClose={() => (showOrderPanel = false)}
						onOpenRejectOrderModal={openRejectOrderModal}
						onOpenConfirmOrderModal={openConfirmOrderModal}
						onJumpToMessage={jumpToMessage}
						onDraftUpdated={(updated) => {
							activeOrderDrafts = [
								updated,
								...activeOrderDrafts.filter((d) => !phonesMatch(d.phone, updated.phone))
							];
						}}
						onDraftConverted={(order) => {
							const draftPhone = activeDraft?.phone;
							if (draftPhone) {
								activeOrderDrafts = activeOrderDrafts.filter(
									(d) => !phonesMatch(d.phone, draftPhone)
								);
							}
							if (order) {
								allChatOrders = [
									order,
									...allChatOrders.filter((o: any) => o.id !== order.id)
								];
							}
						}}
						onDraftDiscarded={() => {
							const draftPhone = activeDraft?.phone;
							if (draftPhone) {
								activeOrderDrafts = activeOrderDrafts.filter(
									(d) => !phonesMatch(d.phone, draftPhone)
								);
							}
						}}
					/>
				{/if}
			</div>
		</div>
	{/if}
</AppShell>

<ChatActionModals
	bind:showRenameModal
	bind:renameContactInput
	{isRenamingContact}
	onSaveContactName={handleSaveContactName}
	bind:showClearChatModal
	{isClearingChat}
	onClearChat={handleClearChat}
	bind:showConfirmOrderModal
	{selectedOrderToConfirm}
	bind:confirmPaidAmount
	bind:sendWhatsAppConfirm
	{isConfirmingOrder}
	onConfirmOrder={handleConfirmOrder}
	bind:showRejectOrderModal
	{selectedOrderToReject}
	bind:rejectReason
	bind:sendWhatsAppReject
	{isRejectingOrder}
	onRejectOrder={handleRejectOrder}
/>

{#if pendingManualTransition}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onclick={(e) => {
			if (e.target === e.currentTarget && isAdvancingFlow === null) {
				pendingManualTransition = null;
			}
		}}
	>
		<form
			onsubmit={async (e) => {
				e.preventDefault();
				if (!pendingManualTransition) return;
				const ok = await handleAdvanceManualFlow(
					pendingManualTransition.id,
					manualTransitionValues
				);
				if (ok) {
					pendingManualTransition = null;
					manualTransitionValues = {};
				}
			}}
			class="w-full max-w-full sm:max-w-md max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl overflow-hidden"
		>
			<div class="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
				<div>
					<h3 class="text-sm font-bold text-foreground">{pendingManualTransition.label}</h3>
					<p class="text-[11px] text-muted-foreground">
						Avanzar a: <strong>{pendingManualTransition.targetName}</strong>
					</p>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-9 sm:size-8"
					onclick={() => (pendingManualTransition = null)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="flex-1 overflow-y-auto p-5 space-y-3">
				{#each pendingManualTransition.inputFields ?? [] as field (field.key)}
					<div class="space-y-1">
						<label
							for={`manual-field-${field.key}`}
							class="block text-xs font-semibold text-foreground"
						>
							{field.label}{field.required ? ' *' : ''}
						</label>
						<Input
							id={`manual-field-${field.key}`}
							type={field.applyToDraftUnitPrice ? 'number' : 'text'}
							step={field.applyToDraftUnitPrice ? 'any' : undefined}
							min={field.applyToDraftUnitPrice ? '0' : undefined}
							required={field.required === true}
							placeholder={field.placeholder ?? ''}
							value={manualTransitionValues[field.key] ?? ''}
							oninput={(e) => {
								manualTransitionValues = {
									...manualTransitionValues,
									[field.key]: e.currentTarget.value
								};
							}}
						/>
						{#if field.applyToDraftUnitPrice}
							<p class="text-[10px] text-muted-foreground">
								Este valor actualizará y bloqueará el precio unitario en el borrador del pedido.
							</p>
						{/if}
					</div>
				{/each}
			</div>

			<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:py-3.5">
				<Button
					type="button"
					variant="outline"
					size="sm"
					class="h-10 sm:h-8"
					disabled={isAdvancingFlow !== null}
					onclick={() => (pendingManualTransition = null)}
				>
					Cancelar
				</Button>
				<Button
					type="submit"
					size="sm"
					disabled={isAdvancingFlow !== null}
					class="h-10 sm:h-8 bg-violet-600 hover:bg-violet-700 text-white"
				>
					{#if isAdvancingFlow === pendingManualTransition.id}
						<Loader2 class="size-3.5 mr-1.5 animate-spin" />
					{/if}
					Confirmar y avanzar
				</Button>
			</div>
		</form>
	</div>
{/if}

{#snippet flowTracePopoverBody(flowState: ChatFlowStateSummary)}
	{@const events = [...(flowState.trace ?? [])].reverse()}
	<div class="space-y-2.5 text-xs">
		<div class="flex items-start justify-between gap-2 border-b border-border/70 pb-2">
			<div class="min-w-0">
				<p class="font-semibold text-foreground truncate">{flowState.stateName}</p>
				<p class="text-[11px] text-muted-foreground truncate">{flowState.flowName}</p>
			</div>
			<span class="shrink-0 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
				{events.length} {events.length === 1 ? 'evento' : 'eventos'}
			</span>
		</div>

		{#if events.length === 0}
			<p class="rounded-lg border border-dashed border-border bg-muted/20 p-2.5 text-[11px] text-muted-foreground leading-relaxed">
				Todavía no hay transiciones registradas en esta conversación.
			</p>
		{:else}
			<div class="max-h-72 overflow-y-auto space-y-2 pr-0.5">
				{#each events as ev, idx (`${ev.at}-${ev.toStateId}-${idx}`)}
					{@const modeMeta =
						ev.mode === 'ai'
							? { label: 'IA', cls: 'border-primary/30 bg-primary/10 text-primary' }
							: ev.mode === 'deterministic'
								? { label: 'Regla', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
								: ev.mode === 'manual'
									? { label: 'Manual', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' }
									: { label: 'Sistema', cls: 'border-border bg-muted/60 text-muted-foreground' }}
					<div class="rounded-lg border border-border/70 bg-muted/20 p-2 space-y-1">
						<div class="flex items-center justify-between gap-2">
							<span class="inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide {modeMeta.cls}">
								{modeMeta.label}
							</span>
							<span class="text-[10px] text-muted-foreground font-mono" title={formatFullDateTime(ev.at)}>
								{formatSmartDateTime(ev.at)}
							</span>
						</div>
						<div class="flex flex-wrap items-center gap-1 text-[11px] font-medium text-foreground leading-snug">
							{#if ev.fromStateName}
								<span class="text-muted-foreground">{ev.fromStateName}</span>
								<ArrowRight class="size-3 text-muted-foreground shrink-0" />
							{/if}
							<span>{ev.toStateName}</span>
						</div>
						{#if ev.trigger}
							<p class="text-[10px] text-muted-foreground leading-snug break-words">
								{ev.trigger}
							</p>
						{/if}
						{#if ev.actions && ev.actions.length > 0}
							<div class="flex flex-wrap gap-1 pt-0.5">
								{#each ev.actions as actLabel, ai (`${idx}-act-${ai}`)}
									<span class="rounded border border-border/80 bg-background px-1.5 py-0.5 text-[10px] text-foreground/85">
										{actLabel}
									</span>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}
