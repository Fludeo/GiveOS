<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { toast } from '#lib/components/ui/toast';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import ChatOrderSidePanel from './_components/chat-order-side-panel.svelte';
	import ChatActionModals from './_components/chat-action-modals.svelte';
	import ChatPageHeaderActions from './_components/chat-page-header-actions.svelte';
	import ChatConversationList from './_components/chat-conversation-list.svelte';
	import ChatHeaderBar from './_components/chat-header-bar.svelte';
	import ChatMessageThread from './_components/chat-message-thread.svelte';
	import ChatComposer from './_components/chat-composer.svelte';
	import ChatManualTransitionModal from './_components/chat-manual-transition-modal.svelte';
	import {
		buildConversations,
		formatPauseUntilLabel,
		formatPhoneNumber,
		getConversationAttention as computeConversationAttention,
		getOrderStatusMeta,
		normalizeSearchText,
		type AlertEntry,
		type Conversation,
		type ConversationFilter,
		type PauseEntry,
		type RegisteredCustomerSummary,
		type TopicAlertSummary
	} from './_components/chat-workspace.helpers';
	import type {
		ChatFlowManualTransition,
		ChatFlowStateSummary,
		ChatOrderDraftSummary
	} from '#lib/features/messaging/domain/chat.entity';
	import type { ChatEvent } from '#lib/features/messaging/domain/chat-event.entity';
	import { DEFAULT_BOT_PROMPT } from '#lib/features/ai/domain/bot-prompt.constants';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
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
	let pausedSessionsMap = $state<Record<string, PauseEntry>>({});
	let sessionAlertsMap = $state<Record<string, AlertEntry>>({});
	let registeredCustomers = $state<RegisteredCustomerSummary[]>([]);
	let nowMs = $state(Date.now());
	let pauseMenuOpen = $state(false);
	const initialMsgFilter = readUrlParam('filter');
	let conversationFilter = $state<ConversationFilter>(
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
	function getCustomerForPhone(phoneVal: string) {
		return (
			registeredCustomers.find((c) => phonesMatch(c.phoneNormalized || c.phone, phoneVal)) ?? null
		);
	}

	const conversations = $derived.by<Conversation[]>(() =>
		buildConversations(messages, customContactNames, registeredCustomers)
	);

	function getConversationPauseEntry(phone: string): PauseEntry | null {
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

	function getConversationDraft(phone: string): ChatOrderDraftSummary | null {
		return activeOrderDrafts.find((d) => phonesMatch(d.phone, phone)) ?? null;
	}

	function getConversationTopicAlert(phone: string): TopicAlertSummary | null {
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
				const label = formatPauseUntilLabel(nowMs, result.botPausedUntil, result.botPausedAt);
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
		return computeConversationAttention(conv, unconfirmedOrders);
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

	const activeManualTransitions = $derived(displayedFlowState?.manualTransitions ?? []);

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
		<ChatPageHeaderActions
			{activeConversation}
			{mobileView}
			{isActiveChatBotPaused}
			activePausedUntil={activeConversation ? getConversationPausedUntil(activeConversation.phone) : null}
			activePausedAt={activeConversation ? getConversationPausedAt(activeConversation.phone) : null}
			{nowMs}
			{isTogglingBotControl}
			{manualPauseQuickMinutes}
			bind:pauseMenuOpen
			{showOrderPanel}
			{activeUnconfirmedOrder}
			{activeDraft}
			activeChatEventsCount={activeChatEvents.length}
			{isConnected}
			{isResolvingStatus}
			{status}
			{phone}
			canManageIntegrations={Boolean(data.canManageIntegrations)}
			{botEnabled}
			{isSavingBotSettings}
			onSetBotPause={setActiveChatBotPause}
			onToggleOrderPanel={() => (showOrderPanel = !showOrderPanel)}
			onToggleBot={handleToggleBot}
		/>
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
			<ChatConversationList
				{mobileView}
				bind:contactSearch
				bind:showNewChatInput
				bind:newChatPhone
				bind:conversationFilter
				{ordersAttentionCount}
				{alertsCount}
				{pausedCount}
				{draftsCount}
				{filteredConversations}
				{matchingRegisteredCustomers}
				{newChatMatchingCustomers}
				activeConversationPhone={activeConversation?.phone ?? null}
				{nowMs}
				getAttention={getConversationAttention}
				getTopicAlert={getConversationTopicAlert}
				isBotPaused={isConversationBotPaused}
				getPausedAt={getConversationPausedAt}
				getPausedUntil={getConversationPausedUntil}
				getDraft={getConversationDraft}
				onSelectConversation={(conv) => {
					selectedRecipient = conv.phone;
					mobileView = 'chat';
					if (isWideDesktop()) {
						showOrderPanel = true;
					}
					if (conv.unreadCount > 0) {
						handleMarkAllAsRead(conv);
					}
				}}
				onStartNewChat={handleStartNewChat}
				onOpenCustomerChat={openCustomerChat}
			/>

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
						<ChatHeaderBar
							{activeConversation}
							{isActiveChatBotPaused}
							{isTogglingBotControl}
							{manualPauseQuickMinutes}
							{activeUnconfirmedOrder}
							{activeDraft}
							activeChatEventsCount={activeChatEvents.length}
							{activeAlert}
							{isAcknowledgingAlert}
							{displayedFlowState}
							{activeFlowState}
							{isResettingFlowState}
							onMobileBack={() => {
								mobileView = 'list';
								showOrderPanel = false;
							}}
							onOpenRenameModal={openRenameModal}
							onSetBotPause={setActiveChatBotPause}
							onToggleOrderPanel={() => (showOrderPanel = !showOrderPanel)}
							onAcknowledgeAlert={handleAcknowledgeAlert}
							onResetFlowState={handleResetFlowState}
							onMarkAllAsRead={(conv) => {
								handleMarkAllAsRead(conv);
								toast.success(
									'Leídos',
									`Mensajes de ${conv.contactName} marcados como vistos.`
								);
							}}
							onOpenClearChatModal={() => (showClearChatModal = true)}
						/>

						<ChatMessageThread
							{activeConversation}
							{activeDraft}
							{highlightedMessageId}
							bind:scrollContainer={chatScrollContainer}
							onOpenOrderPanel={() => (showOrderPanel = true)}
							onMarkAsRead={handleMarkAsRead}
						/>

						<ChatComposer
							{activeManualTransitions}
							{isAdvancingFlow}
							bind:replyText
							{isSending}
							onTriggerManualTransition={openOrAdvanceManualTransition}
							onSendMessage={handleSendMessage}
						/>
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

<ChatManualTransitionModal
	bind:pendingManualTransition
	bind:manualTransitionValues
	{isAdvancingFlow}
	onConfirm={handleAdvanceManualFlow}
/>
