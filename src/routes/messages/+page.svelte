<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import MessageSquare from '@lucide/svelte/icons/message-square';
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
	import ChatConnectionEmptyState from './_components/chat-connection-empty-state.svelte';
	import {
		buildConversations,
		filterConversationsList,
		findMatchingRegisteredCustomers,
		findNewChatMatchingCustomers,
		formatPauseUntilLabel,
		formatPhoneNumber,
		getActivePauseEntry,
		getActiveTopicAlert,
		getConversationAttention as computeConversationAttention,
		getOrderStatusMeta,
		type AlertEntry,
		type Conversation,
		type ConversationFilter,
		type PauseEntry,
		type RegisteredCustomerSummary,
		type TopicAlertSummary
	} from './_components/chat-workspace.helpers';
	import {
		acknowledgeChatAlert,
		advanceChatManualFlow,
		clearChatHistory,
		confirmChatOrder,
		markChatMessagesRead,
		rejectChatOrder,
		renameChatContact,
		resetChatFlowState,
		sendChatMessage,
		setChatBotControl,
		updateBotSettings
	} from './_components/chat-api';
	import {
		acknowledgeAlertsForPhone,
		applyContactRename,
		connectChatRealtime,
		upsertAlertEntry,
		upsertFlowState,
		upsertPausedSession
	} from './_components/chat-realtime';
	import type {
		ChatFlowManualTransition,
		ChatFlowStateSummary,
		ChatOrderDraftSummary
	} from '#lib/features/messaging/domain/chat.entity';
	import type { ChatEvent } from '#lib/features/messaging/domain/chat-event.entity';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		phonesMatch,
		type WhatsAppMessage,
		type WhatsAppSessionStatus
	} from '#lib/features/integrations/whatsapp/domain/whatsapp.entity';
	import { normalizeCustomerPhone } from '#lib/features/customers/domain/customer.entity';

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

	function isDesktopViewport(): boolean {
		return typeof window !== 'undefined' && window.innerWidth >= 768;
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
	const notificationTopics = $derived((data.notificationTopics ?? []) as NotificationTopic[]);

	// Sincronizar estado inicial desde el servidor
	$effect(() => {
		if (data.initialWhatsAppSession) {
			status = data.initialWhatsAppSession.status || 'disconnected';
			phone = data.initialWhatsAppSession.phone || null;
			pushName = data.initialWhatsAppSession.pushName || null;

			const seen = new Set<string>();
			messages = (data.initialWhatsAppSession.messages || []).filter((m) => {
				if (!m.id || seen.has(m.id)) return false;
				seen.add(m.id);
				return true;
			});
		}
		if (data.botSettings) {
			botEnabled = data.botSettings.enabled;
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
			const map: Record<string, PauseEntry> = {};
			for (const ps of data.pausedSessions) {
				map[ps.phone] = {
					pausedAt: ps.botPausedAt ?? null,
					pausedUntil: (ps as any).botPausedUntil ?? null
				};
			}
			pausedSessionsMap = map;
		}
		if (data.sessionAlerts) {
			const alertMap: Record<string, AlertEntry> = {};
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

		return connectChatRealtime(data.activeBusiness.id, {
			onStatus: (payload) => {
				status = payload.status;
				phone = payload.phone ?? null;
				pushName = payload.pushName ?? null;
				if (status === 'connected') isResolvingStatus = false;
			},
			onMessage: (msg) => {
				if (!messages.some((m) => m.id === msg.id)) {
					messages = [msg, ...messages];
					if (!msg.fromMe && !selectedRecipient && isDesktopViewport()) {
						selectedRecipient = msg.from;
					}
				}
			},
			onUnconfirmedOrderCreated: (order) => {
				if (order.status === 'unconfirmed') {
					unconfirmedOrders = [
						order,
						...unconfirmedOrders.filter((o: any) => o.id !== order.id)
					];
				}
				allChatOrders = [order, ...allChatOrders.filter((o: any) => o.id !== order.id)];
				if (isWideDesktop()) showOrderPanel = true;
			},
			onChatEventCreated: (ev) => {
				chatEvents = [ev, ...chatEvents.filter((item) => item.id !== ev.id)].slice(0, 600);
			},
			onOrderResolved: (payload) => {
				const resolvedOrderId = payload.orderId;
				if (!resolvedOrderId) return;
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
			},
			onDraftUpdated: (phoneKey, draft) => {
				if (draft) {
					activeOrderDrafts = [
						draft,
						...activeOrderDrafts.filter((d) => !phonesMatch(d.phone, phoneKey))
					];
					if (selectedRecipient && phonesMatch(selectedRecipient, phoneKey) && isWideDesktop()) {
						showOrderPanel = true;
					}
				} else {
					activeOrderDrafts = activeOrderDrafts.filter((d) => !phonesMatch(d.phone, phoneKey));
				}
			},
			onBotPauseChanged: ({ phoneKey, botPaused, botPausedAt, botPausedUntil }) => {
				pausedSessionsMap = upsertPausedSession(
					pausedSessionsMap,
					phoneKey,
					botPaused,
					botPausedAt,
					botPausedUntil
				);
			},
			onCustomNotification: (phoneKey, topicId) => {
				sessionAlertsMap = {
					...sessionAlertsMap,
					[phoneKey]: {
						topicId,
						alertAt: new Date().toISOString(),
						acknowledgedAt: null
					}
				};
			},
			onAlertUpdated: (phoneKey, entry) => {
				sessionAlertsMap = upsertAlertEntry(sessionAlertsMap, phoneKey, entry);
			},
			onFlowStateUpdated: (phoneKey, nextFlowState) => {
				sessionFlowStates = upsertFlowState(sessionFlowStates, phoneKey, nextFlowState);
			},
			onSessionRead: (cleanTarget) => {
				let changed = false;
				for (const m of messages) {
					if (!m.fromMe && !m.isRead && phonesMatch(m.from, cleanTarget)) {
						m.isRead = true;
						changed = true;
					}
				}
				if (changed) messages = [...messages];
			},
			onContactUpdated: ({ phoneKey, nextName, customerId, customerCode }) => {
				const patched = applyContactRename({
					phoneKey,
					nextName,
					customerId,
					customerCode,
					customContactNames,
					registeredCustomers
				});
				customContactNames = patched.customContactNames;
				registeredCustomers = patched.registeredCustomers;
			}
		});
	});

	function getCustomerForPhone(phoneVal: string) {
		return (
			registeredCustomers.find((c) => phonesMatch(c.phoneNormalized || c.phone, phoneVal)) ?? null
		);
	}

	const conversations = $derived.by<Conversation[]>(() =>
		buildConversations(messages, customContactNames, registeredCustomers)
	);

	function getConversationPauseEntry(phoneVal: string): PauseEntry | null {
		return getActivePauseEntry(pausedSessionsMap, phoneVal, nowMs);
	}

	function isConversationBotPaused(phoneVal: string): boolean {
		return Boolean(getConversationPauseEntry(phoneVal));
	}

	function getConversationPausedAt(phoneVal: string): string | null {
		return getConversationPauseEntry(phoneVal)?.pausedAt ?? null;
	}

	function getConversationPausedUntil(phoneVal: string): string | null {
		return getConversationPauseEntry(phoneVal)?.pausedUntil ?? null;
	}

	function getConversationDraft(phoneVal: string): ChatOrderDraftSummary | null {
		return activeOrderDrafts.find((d) => phonesMatch(d.phone, phoneVal)) ?? null;
	}

	function getConversationTopicAlert(phoneVal: string): TopicAlertSummary | null {
		return getActiveTopicAlert(sessionAlertsMap, phoneVal, notificationTopics);
	}

	function getConversationAttention(conv: Conversation) {
		return computeConversationAttention(conv, unconfirmedOrders);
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

	const filteredConversations = $derived.by<Conversation[]>(() =>
		filterConversationsList({
			conversations,
			filter: conversationFilter,
			search: contactSearch,
			registeredCustomers,
			unconfirmedOrders,
			pausedSessionsMap,
			sessionAlertsMap,
			activeOrderDrafts,
			notificationTopics,
			nowMs
		})
	);

	const matchingRegisteredCustomers = $derived.by(() =>
		findMatchingRegisteredCustomers(registeredCustomers, filteredConversations, contactSearch)
	);

	const newChatMatchingCustomers = $derived.by(() =>
		findNewChatMatchingCustomers(registeredCustomers, newChatPhone)
	);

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

	// Conversación actualmente seleccionada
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
	const activeUnconfirmedOrder = $derived.by<any | null>(() => {
		if (!activeConversation) return null;
		return (
			unconfirmedOrders.find((ord: any) =>
				phonesMatch(ord.transactionId, activeConversation.phone)
			) ?? null
		);
	});
	const activeChatOrders = $derived.by<any[]>(() => {
		if (!activeConversation) return [];
		return allChatOrders.filter((ord: any) =>
			phonesMatch(ord.transactionId, activeConversation.phone)
		);
	});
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
	const activeManualTransitions = $derived(displayedFlowState?.manualTransitions ?? []);

	async function setActiveChatBotPause(
		paused: boolean,
		options?: { mode?: 'minutes' | 'end_of_day'; durationMinutes?: number }
	) {
		if (!activeConversation || isTogglingBotControl) return;
		isTogglingBotControl = true;
		pauseMenuOpen = false;
		try {
			const { ok, data: result } = await setChatBotControl({
				businessId: data.activeBusiness.id,
				contactId: activeConversation.phone,
				channel: activeConversation.channel || 'whatsapp',
				paused,
				mode: options?.mode,
				durationMinutes: options?.durationMinutes
			});
			if (!ok || !result.success) {
				throw new Error(result.error || 'No se pudo cambiar el control del bot');
			}
			pausedSessionsMap = upsertPausedSession(
				pausedSessionsMap,
				activeConversation.phone,
				paused,
				result.botPausedAt,
				result.botPausedUntil
			);
			if (paused) {
				const label = formatPauseUntilLabel(nowMs, result.botPausedUntil, result.botPausedAt);
				toast.info(
					'Bot pausado',
					`El bot quedó pausado ${label} en el chat de ${activeConversation.contactName}.`
				);
			} else {
				toast.success(
					'Bot reanudado',
					`El asistente volvió a atender el chat de ${activeConversation.contactName}.`
				);
			}
		} catch (e: any) {
			toast.error('Error', e.message || 'No se pudo actualizar el estado del bot.');
		} finally {
			isTogglingBotControl = false;
		}
	}

	// Seleccionar automáticamente la primera conversación SOLO en desktop (>= md)
	$effect(() => {
		if (!selectedRecipient && conversations.length > 0 && isDesktopViewport()) {
			selectedRecipient = conversations[0].phone;
		}
	});

	// Auto-marcar como leído solo cuando el chat está efectivamente visible
	$effect(() => {
		const targetRecipient = selectedRecipient;
		const isChatOpen = mobileView === 'chat' || isDesktopViewport();
		if (!targetRecipient || !isChatOpen) return;
		const conv = conversations.find((c) => phonesMatch(c.phone, targetRecipient));
		if (conv && conv.unreadCount > 0) {
			handleMarkAllAsRead(conv);
		}
	});

	// Auto-scroll al final del chat
	$effect(() => {
		const recipient = selectedRecipient;
		const view = mobileView;
		const msgs = activeConversation?.messages;
		const count = msgs?.length ?? 0;
		const lastMsgId = count > 0 ? msgs![count - 1]?.id : null;
		const container = chatScrollContainer;
		if (!recipient || count === 0 || !container) return;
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
			const { data: result } = await updateBotSettings({
				businessId: data.activeBusiness.id,
				enabled: targetStatus
			});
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
			const { data: result } = await confirmChatOrder({
				businessId: data.activeBusiness.id,
				orderId: orderToConfirm.id,
				paidAmount: Number(confirmPaidAmount) || orderToConfirm.totalAmount,
				sendWhatsApp: sendWhatsAppConfirm
			});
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
			const { data: result } = await rejectChatOrder({
				businessId: data.activeBusiness.id,
				orderId: orderToReject.id,
				reason: rejectReason.trim(),
				sendWhatsApp: sendWhatsAppReject
			});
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
			const { data: result } = await sendChatMessage({
				businessId: data.activeBusiness.id,
				to: target,
				text,
				channel: activeChannel
			});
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
			await markChatMessagesRead({
				businessId: data.activeBusiness.id,
				messageKey: msg.key,
				messageId: msg.id,
				messageIds: msg.id ? [msg.id] : undefined,
				phone: msg.from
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

		try {
			const res = await markChatMessagesRead({
				businessId: data.activeBusiness.id,
				phone: conv.phone,
				messageIds: unreadMsgs.map((m) => m.id).filter(Boolean)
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
			const { data: result } = await clearChatHistory({
				businessId: data.activeBusiness.id,
				phone: targetPhone
			});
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

	async function handleResetFlowState() {
		if (!activeConversation || isResettingFlowState) return;
		const targetPhone = activeFlowState?.phone || activeConversation.phone;
		isResettingFlowState = true;
		try {
			const { ok, data: result } = await resetChatFlowState({
				businessId: data.activeBusiness.id,
				contactId: targetPhone,
				channel: 'whatsapp'
			});
			if (ok && result.success) {
				sessionFlowStates = upsertFlowState(sessionFlowStates, targetPhone, null);
				sessionAlertsMap = upsertAlertEntry(sessionAlertsMap, targetPhone, null);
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
		const hasInputFields = Boolean(tr.inputFields && tr.inputFields.length > 0);
		const needsConfirmation = tr.requireConfirmation !== false;
		if (!hasInputFields && !needsConfirmation) {
			void handleAdvanceManualFlow(tr.id);
			return;
		}
		const initialValues: Record<string, string> = {};
		for (const f of tr.inputFields ?? []) {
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
			const { ok, data: result } = await advanceChatManualFlow({
				businessId: data.activeBusiness.id,
				contactId: targetPhone,
				transitionId,
				channel: 'whatsapp',
				...(variables ? { variables } : {})
			});
			if (ok && result.success) {
				sessionFlowStates = upsertFlowState(sessionFlowStates, targetPhone, result.flowState ?? null);
				sessionAlertsMap = acknowledgeAlertsForPhone(
					sessionAlertsMap,
					targetPhone,
					true,
					new Date().toISOString(),
					true
				);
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
			const { ok, data: result } = await acknowledgeChatAlert({
				businessId: data.activeBusiness.id,
				contactId: targetPhone,
				channel: 'whatsapp',
				acknowledged: nextAcknowledged
			});
			if (ok && result.success) {
				sessionAlertsMap = acknowledgeAlertsForPhone(
					sessionAlertsMap,
					targetPhone,
					nextAcknowledged,
					result.acknowledgedAt
				);
			}
		} catch {
			// Ignorar errores silenciosos de acuse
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
			const { data: result } = await renameChatContact({
				businessId: data.activeBusiness.id,
				phone: targetPhone,
				name: newName
			});
			if (result.success) {
				customContactNames = { ...customContactNames, [targetPhone]: newName };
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
		<ChatConnectionEmptyState
			mode="connecting"
			canManageIntegrations={Boolean(data.canManageIntegrations)}
		/>
	{:else if !isConnected && !data.hasConfiguredSession && messages.length === 0}
		<ChatConnectionEmptyState
			mode="disconnected"
			canManageIntegrations={Boolean(data.canManageIntegrations)}
		/>
	{:else}
		<!-- CHAT WORKSPACE FULL-BLEED -->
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
							currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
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
	currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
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
