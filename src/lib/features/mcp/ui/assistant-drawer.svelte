<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import { resolveAssistantSection } from '#lib/features/mcp/domain/assistant-sections';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Send from '@lucide/svelte/icons/send';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import History from '@lucide/svelte/icons/history';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import Layers from '@lucide/svelte/icons/layers';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Zap from '@lucide/svelte/icons/zap';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';

	interface ChatMsg {
		id: string;
		role: 'user' | 'assistant';
		text: string;
		createdAt?: string;
		durationMs?: number;
	}

	interface SessionSummary {
		id: string;
		title: string;
		messagesCount: number;
		updatedAt: string;
	}

	let {
		businessId,
		sidebarCollapsed = false,
		isOpen = $bindable(false),
		hideMobileTrigger = false
	}: {
		businessId: string;
		sidebarCollapsed?: boolean;
		isOpen?: boolean;
		hideMobileTrigger?: boolean;
	} = $props();

	let isHoveringTrigger = $state(false);
	let showHistory = $state(false);
	let showVoiceSettings = $state(false);
	let draftMinimized = $state(false);

	let messages = $state<ChatMsg[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let drawerInputEl = $state<HTMLInputElement | null>(null);
	let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;

	let sessions = $state<SessionSummary[]>([]);
	let activeSessionId = $state<string | null>(null);

	type AssistantDockPosition = 'bottom-center' | 'top-center' | 'bottom-left';
	const LAYOUT_STORAGE_KEY = 'giveos_assistant_layout_v1';
	let dockPosition = $state<AssistantDockPosition>('bottom-center');
	let isWide = $state(false);
	let pendingVoiceStart = $state<'ptt' | 'lock' | null>(null);

	$effect(() => {
		if (typeof window === 'undefined') return;
		try {
			const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw);
			if (
				parsed.dockPosition === 'bottom-center' ||
				parsed.dockPosition === 'top-center' ||
				parsed.dockPosition === 'bottom-left'
			) {
				dockPosition = parsed.dockPosition;
			}
			if (typeof parsed.isWide === 'boolean') {
				isWide = parsed.isWide;
			}
		} catch {
			// Ignorar
		}
	});

	function saveLayoutPrefs() {
		if (typeof window === 'undefined') return;
		try {
			localStorage.setItem(
				LAYOUT_STORAGE_KEY,
				JSON.stringify({ dockPosition, isWide })
			);
		} catch {
			// Ignorar
		}
	}

	function cycleDockPosition() {
		const order: AssistantDockPosition[] = ['bottom-center', 'top-center', 'bottom-left'];
		const next = order[(order.indexOf(dockPosition) + 1) % order.length];
		dockPosition = next;
		saveLayoutPrefs();
	}

	function toggleWide() {
		isWide = !isWide;
		saveLayoutPrefs();
	}

	const dockPositionClass = $derived(
		dockPosition === 'top-center'
			? 'lg:top-4 lg:bottom-auto lg:left-1/2 lg:-translate-x-1/2'
			: dockPosition === 'bottom-left'
				? sidebarCollapsed
					? 'lg:bottom-4 lg:top-auto lg:left-[6rem] lg:translate-x-0'
					: 'lg:bottom-4 lg:top-auto lg:left-[17rem] xl:left-[19rem] lg:translate-x-0'
				: 'lg:bottom-4 lg:top-auto lg:left-1/2 lg:-translate-x-1/2'
	);

	const dockWidthClass = $derived(isWide ? 'lg:w-[500px]' : 'lg:w-[340px]');
	let loadingSessions = $state(false);

	let draftSummary = $state<DraftSummaryStatus | null>(null);
	let loadingDraft = $state(false);
	let committingDraft = $state(false);

	let selectedAiProvider = $state<'gemini' | 'ollama'>('gemini');

	const currentRoute = $derived(page.url.pathname);
	const currentSection = $derived(resolveAssistantSection(currentRoute));
	const draftEntries = $derived(draftSummary?.draft?.payload?.entries ?? []);
	const draftCount = $derived(draftSummary?.totalEntries ?? 0);
	const hasDraft = $derived(draftCount > 0 && draftEntries.length > 0);

	function handleTriggerEnter() {
		if (hoverLeaveTimer) {
			clearTimeout(hoverLeaveTimer);
			hoverLeaveTimer = null;
		}
		isHoveringTrigger = true;
	}

	function handleTriggerLeave() {
		if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
		hoverLeaveTimer = setTimeout(() => {
			isHoveringTrigger = false;
			hoverLeaveTimer = null;
		}, 260);
	}

	async function openDrawer(focusInput = false) {
		if (hoverLeaveTimer) {
			clearTimeout(hoverLeaveTimer);
			hoverLeaveTimer = null;
		}
		isHoveringTrigger = false;
		isOpen = true;
		if (focusInput) {
			await tick();
			drawerInputEl?.focus();
		}
	}

	function closeDrawer() {
		isOpen = false;
		isHoveringTrigger = false;
		showHistory = false;
	}

	function matchesVoiceShortcut(e: KeyboardEvent, combo: string): boolean {
		if (!combo) return false;
		const parts = combo.split('+').map((p) => p.trim().toLowerCase());
		const needCtrl = parts.includes('ctrl') || parts.includes('control');
		const needAlt = parts.includes('alt');
		const needShift = parts.includes('shift');
		const needMeta = parts.includes('meta');
		const mainKey = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta'].includes(p));
		if (!mainKey) return false;
		if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift || e.metaKey !== needMeta) {
			return false;
		}
		const eventKey = e.code === 'Space' ? 'space' : e.key.toLowerCase();
		return eventKey === mainKey;
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && isOpen) {
			closeDrawer();
			return;
		}
		if (!isOpen && !isHoveringTrigger && !e.repeat) {
			let ptt = 'Ctrl+Space';
			let lock = 'Ctrl+Shift+Space';
			try {
				const raw = localStorage.getItem('giveos_voice_settings_v2');
				if (raw) {
					const parsed = JSON.parse(raw);
					if (typeof parsed.pttShortcut === 'string' && parsed.pttShortcut.trim()) ptt = parsed.pttShortcut;
					if (typeof parsed.lockShortcut === 'string' && parsed.lockShortcut.trim()) lock = parsed.lockShortcut;
				}
			} catch {
				// Ignorar
			}
			if (matchesVoiceShortcut(e, lock)) {
				e.preventDefault();
				pendingVoiceStart = 'lock';
				openDrawer(true);
			} else if (matchesVoiceShortcut(e, ptt)) {
				e.preventDefault();
				pendingVoiceStart = 'ptt';
				openDrawer(true);
			}
		}
	}

	$effect(() => {
		return () => {
			if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
		};
	});

	$effect(() => {
		const _biz = businessId;
		if (!_biz) return;
		untrack(() => {
			messages = [];
			activeSessionId = null;
			sessions = [];
			draftSummary = null;
		});
	});

	$effect(() => {
		if (isOpen) {
			untrack(() => {
				refreshDraft();
				loadSessions();
				window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
				scrollToBottom();
			});
		}
	});

	async function scrollToBottom() {
		await tick();
		if (chatContainer) {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	const draftSessionId = $derived(activeSessionId ? `assistant:${activeSessionId}` : null);

	async function refreshDraft() {
		if (!businessId) return;
		if (!draftSessionId) {
			draftSummary = null;
			return;
		}
		loadingDraft = true;
		try {
			const res = await fetch(
				`/api/assistant/draft?businessId=${encodeURIComponent(businessId)}&sessionId=${encodeURIComponent(draftSessionId)}`
			);
			if (res.ok) {
				const data = await res.json();
				draftSummary = data.summary ?? null;
			}
		} catch {
			// silencioso
		} finally {
			loadingDraft = false;
		}
	}

	async function loadSessions() {
		if (!businessId) return;
		loadingSessions = true;
		try {
			const res = await fetch(`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}`);
			if (res.ok) {
				const data = await res.json();
				sessions = Array.isArray(data.sessions) ? data.sessions : [];
			}
		} catch {
			// silencioso
		} finally {
			loadingSessions = false;
		}
	}

	async function openSession(id: string) {
		try {
			const res = await fetch(
				`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}&sessionId=${encodeURIComponent(id)}`
			);
			if (!res.ok) return;
			const data = await res.json();
			activeSessionId = data.session.id;
			messages = Array.isArray(data.session.messages) ? data.session.messages : [];
			showHistory = false;
			await refreshDraft();
			await scrollToBottom();
		} catch {
			toast.error('No se pudo cargar la conversación');
		}
	}

	async function deleteSession(id: string) {
		try {
			const res = await fetch('/api/assistant/sessions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, action: 'delete', sessionId: id })
			});
			if (res.ok) {
				sessions = sessions.filter((s) => s.id !== id);
				if (activeSessionId === id) {
					activeSessionId = null;
					messages = [];
					draftSummary = null;
				}
			}
		} catch {
			toast.error('No se pudo eliminar la conversación');
		}
	}

	function startNewChat() {
		activeSessionId = null;
		messages = [];
		draftSummary = null;
		showHistory = false;
	}

	async function handleSend(customText?: string) {
		const text = (customText ?? inputText).trim();
		if (!text || isSending) return;

		const wasInputFocused =
			typeof document !== 'undefined' && document.activeElement === drawerInputEl;
		const historyForApi = messages.map((m) => ({ role: m.role, text: m.text }));
		messages = [
			...messages,
			{ id: `u_${Date.now()}`, role: 'user', text, createdAt: new Date().toISOString() }
		];
		if (!customText) inputText = '';
		isSending = true;
		if (wasInputFocused) {
			requestAnimationFrame(() => drawerInputEl?.focus());
		}
		await scrollToBottom();

		try {
			const res = await fetch('/api/assistant/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					messageText: text,
					chatHistory: historyForApi,
					currentRoute,
					assistantSessionId: activeSessionId,
					persistSession: true,
					...(dev ? { aiProvider: selectedAiProvider } : {})
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Error al consultar al asistente');

			if (data.assistantSessionId) {
				activeSessionId = data.assistantSessionId;
			}
			if (data.output?.draftSummary) {
				draftSummary = data.output.draftSummary;
				if ((data.output.draftSummary?.totalEntries ?? 0) > 0) {
					draftMinimized = false;
				}
			}
			messages = [
				...messages,
				{
					id: `a_${Date.now()}`,
					role: 'assistant',
					text: data.output?.replyText || 'Listo.',
					createdAt: new Date().toISOString(),
					durationMs: data.durationMs
				}
			];
			loadSessions();
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
		} catch (err: any) {
			toast.error(err?.message || 'Error al enviar mensaje');
		} finally {
			isSending = false;
			await scrollToBottom();
		}
	}

	async function handleDraftAction(action: 'commit' | 'clear' | 'remove_entry', entryId?: string) {
		if (action === 'commit') committingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					sessionId: draftSessionId,
					action,
					...(entryId ? { entryId } : {})
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Error en el borrador');
			if (data.summary) draftSummary = data.summary;
			if (action === 'commit') toast.success('Borrador confirmado y guardado');
			if (action === 'clear') toast.success('Borrador vaciado');
		} catch (err: any) {
			toast.error(err?.message || 'Error al actualizar el borrador');
		} finally {
			committingDraft = false;
		}
	}

	const ENTITY_LABELS: Record<string, string> = {
		item: 'Insumo / Receta',
		recipe_line: 'Ingrediente',
		sales_product: 'Producto',
		order: 'Pedido / Venta',
		agent_flow: 'Flujo del Bot'
	};

	function getFlowStateName(states: any[], targetId: string): string {
		const found = states.find((s) => s?.id === targetId);
		return found?.name || targetId;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if !isOpen}
	<!-- Acceso discreto según posición guardada (en mobile se abre desde el dock central) -->
	<div
		class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 items-end justify-center {hideMobileTrigger
			? 'hidden lg:flex'
			: 'flex'} {dockPositionClass}"
		role="region"
		aria-label="Acceso rápido al asistente"
		onmouseenter={handleTriggerEnter}
		onmouseleave={handleTriggerLeave}
	>
		{#if !isHoveringTrigger}
			<button
				type="button"
				onclick={() => openDrawer(true)}
				aria-label="Abrir asistente"
				title="Abrir asistente"
				class="group relative flex items-center gap-2 rounded-full border border-border/70 bg-card/95 px-3.5 py-2 text-xs font-semibold text-foreground shadow-xl backdrop-blur-md transition-all duration-200 hover:scale-105 hover:border-primary/50 active:scale-95 cursor-pointer"
			>
				<Sparkles class="size-4 text-primary transition-transform duration-200 group-hover:scale-110" />
				<span>Asistente</span>
				{#if draftCount > 0}
					<span
						class="flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
					>
						{draftCount}
					</span>
				{/if}
			</button>
		{:else}
			<div class="flex max-w-[calc(100vw-2rem)] items-center gap-2 {dockWidthClass}">
				<form
					class="flex min-w-0 flex-1 items-center rounded-full border border-border/70 bg-card/95 p-1.5 shadow-xl backdrop-blur-md transition-all duration-200"
					onsubmit={(e) => {
						e.preventDefault();
						openDrawer(false);
						handleSend();
					}}
				>
					<Input
						bind:value={inputText}
						onfocus={() => openDrawer(true)}
						placeholder="Escribí o hablá..."
						class="h-8 flex-1 border-0 bg-transparent px-2.5 text-xs shadow-none focus-visible:ring-0"
					/>
				</form>
				<button
					type="button"
					onclick={() => {
						openDrawer(false);
						handleSend();
					}}
					disabled={isSending || !inputText.trim()}
					class="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-primary text-primary-foreground shadow-xl transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
					aria-label="Enviar mensaje"
				>
					<Send class="size-4" />
				</button>
				<VoiceHoldButton
					bind:value={inputText}
					enableShortcuts={true}
					showSettingsButton={true}
					popoverPlacement={dockPosition === 'top-center' ? 'bottom' : 'top'}
					onSubmit={() => {
						openDrawer(false);
						handleSend();
					}}
				/>
			</div>
		{/if}
	</div>
{:else}
	<!-- Backdrop solo en mobile para cerrar tocando afuera -->
	<button
		type="button"
		aria-label="Cerrar asistente"
		onclick={closeDrawer}
		class="fixed inset-0 z-40 bg-background/60 backdrop-blur-[2px] lg:hidden"
	></button>

	<!-- Panel derecho independiente: Borrador activo (solo visible si tiene elementos) -->
	{#if hasDraft && draftSummary}
		<section
			class="fixed top-3 inset-x-3 z-50 flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-2xl backdrop-blur-md transition-all lg:top-auto lg:left-auto lg:bottom-4 lg:right-4 lg:z-40 lg:w-[340px] lg:max-w-[calc(100vw-2rem)] {draftMinimized
				? ''
				: 'max-h-[34vh] lg:max-h-[75vh]'}"
			aria-label="Borrador activo"
		>
				<div class="flex items-center justify-between px-3 py-2 {draftMinimized ? '' : 'border-b border-border/60'}">
					<button
						type="button"
						onclick={() => (draftMinimized = !draftMinimized)}
						class="flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
					>
						<Layers class="size-3.5 text-primary" />
						<span>Borrador</span>
						<Badge variant="outline" class="text-[10px]">{draftCount}</Badge>
					</button>
					<div class="flex items-center gap-1">
						{#if !draftMinimized}
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-6 cursor-pointer"
								onclick={refreshDraft}
								disabled={loadingDraft}
								title="Actualizar borrador"
							>
								<RefreshCw class="size-3 {loadingDraft ? 'animate-spin' : ''}" />
							</Button>
						{/if}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (draftMinimized = !draftMinimized)}
							title={draftMinimized ? 'Mostrar borrador' : 'Esconder borrador'}
						>
							<span>{draftMinimized ? 'Mostrar' : 'Esconder'}</span>
							{#if draftMinimized}
								<ChevronDown class="size-3.5" />
							{:else}
								<ChevronUp class="size-3.5" />
							{/if}
						</Button>
					</div>
				</div>

				{#if !draftMinimized}
					<div class="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
						{#each draftEntries as entry (entry.entryId)}
							{@const issue = draftSummary.pendingQuestionsSummary.find(
								(p) => p.entryId === entry.entryId
							)}
							<div class="rounded-xl border border-border/70 bg-background/80 p-2.5 space-y-1">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<span class="text-[10px] uppercase tracking-wide text-muted-foreground">
											{ENTITY_LABELS[entry.entityType] ?? entry.entityType} · {entry.action}
										</span>
										<p class="font-semibold text-foreground truncate">
											{entry.data?.name || entry.data?.customerName || entry.entryId}
										</p>
									</div>
									<div class="flex items-center gap-1 shrink-0">
										{#if issue}
											<AlertCircle class="size-3.5 text-amber-500" />
										{:else}
											<CheckCircle2 class="size-3.5 text-emerald-500" />
										{/if}
										<button
											type="button"
											onclick={() => handleDraftAction('remove_entry', entry.entryId)}
											class="text-muted-foreground hover:text-destructive cursor-pointer"
											title="Quitar del borrador"
										>
											<X class="size-3.5" />
										</button>
									</div>
								</div>

								{#if entry.entityType === 'order' && entry.data}
									{@const orderData = entry.data}
									{@const orderLines = Array.isArray(orderData.lines) ? orderData.lines : []}
									{@const computedTotal =
										typeof orderData.totalAmount === 'number'
											? orderData.totalAmount
											: orderLines.reduce(
													(acc: number, l: any) =>
														acc + (Number(l.quantity) || 1) * (Number(l.unitPrice) || 0),
													0
												)}
									<div class="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[11px]">
										<div class="flex flex-wrap items-center gap-1">
											{#if orderData.fulfillmentType}
												<Badge variant="secondary" class="h-4 px-1.5 text-[9px]">
													{orderData.fulfillmentType === 'immediate' ? 'Mostrador' : 'Encargo'}
												</Badge>
											{/if}
											{#if orderData.paymentStatus}
												<Badge variant="outline" class="h-4 px-1.5 text-[9px]">
													{orderData.paymentStatus === 'paid'
														? 'Pagado'
														: orderData.paymentStatus === 'partial'
															? 'Señado'
															: 'Pendiente de pago'}
												</Badge>
											{/if}
										</div>

										{#if orderData.deliveryDate}
											<div class="flex items-center justify-between gap-2 text-muted-foreground">
												<span>Entrega:</span>
												<span class="font-medium text-foreground">{orderData.deliveryDate}</span>
											</div>
										{/if}
										{#if orderData.customerPhone}
											<div class="flex items-center justify-between gap-2 text-muted-foreground">
												<span>Teléfono:</span>
												<span class="font-medium text-foreground">{orderData.customerPhone}</span>
											</div>
										{/if}

										{#if orderLines.length > 0}
											<div class="space-y-1 rounded-md bg-muted/40 p-1.5">
												{#each orderLines as line, idx (`${entry.entryId}-line-${idx}`)}
													<div class="flex items-start justify-between gap-2">
														<div class="min-w-0">
															<span class="font-medium text-foreground">
																{line.quantity ?? 1}× {line.productName || line.name || line.salesProductId || 'Producto'}
															</span>
															{#if line.notes}
																<p class="text-[10px] text-muted-foreground italic">{line.notes}</p>
															{/if}
														</div>
														{#if typeof line.unitPrice === 'number' && line.unitPrice > 0}
															<span class="shrink-0 font-mono text-[10px] text-foreground">
																${((Number(line.quantity) || 1) * line.unitPrice).toLocaleString('es-AR')}
															</span>
														{/if}
													</div>
												{/each}
												{#if computedTotal > 0}
													<div class="flex items-center justify-between border-t border-border/50 pt-1 text-[11px] font-semibold text-foreground">
														<span>Total</span>
														<span class="font-mono">${computedTotal.toLocaleString('es-AR')}</span>
													</div>
												{/if}
											</div>
										{/if}

										{#if orderData.notes}
											<p class="rounded-md bg-muted/30 px-2 py-1 text-[10px] text-muted-foreground leading-snug">
												<span class="font-medium text-foreground">Notas:</span> {orderData.notes}
											</p>
										{/if}
									</div>
								{:else if entry.entityType === 'agent_flow' && Array.isArray(entry.data?.states)}
									{@const flowStates = entry.data.states}
									{@const totalTransitions = flowStates.reduce(
										(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
										0
									)}
									{#if entry.data?.description}
										<p class="text-[11px] text-muted-foreground line-clamp-2">
											{entry.data.description}
										</p>
									{/if}
									<div class="flex items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
										<GitBranch class="size-3 text-primary shrink-0" />
										<span>
											{flowStates.length} {flowStates.length === 1 ? 'estado' : 'estados'} · {totalTransitions}
											{totalTransitions === 1 ? 'transición' : 'transiciones'}
										</span>
									</div>
									<div class="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5">
										{#each flowStates as st (st.id)}
											<div class="rounded-md bg-muted/50 px-2 py-1.5 space-y-1">
												<div class="flex items-center justify-between gap-1.5">
													<div class="flex items-center gap-1 min-w-0">
														{#if st.mode === 'static'}
															<MessageSquareText class="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
														{:else}
															<Bot class="size-3 text-primary shrink-0" />
														{/if}
														<span class="font-medium text-[11px] text-foreground truncate">
															{st.name || st.id}
														</span>
													</div>
													<div class="flex items-center gap-1 shrink-0">
														{#if st.mode === 'static'}
															<Badge variant="outline" class="text-[9px] px-1.5 py-0 h-4 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
																Estático
															</Badge>
														{/if}
														{#if st.id === entry.data?.initialStateId}
															<Badge variant="secondary" class="text-[9px] px-1.5 py-0 h-4">
																Inicio
															</Badge>
														{/if}
													</div>
												</div>
												{#if st.mode === 'static' && st.staticMessage}
													<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug italic">
														"{st.staticMessage}"
													</p>
												{:else if st.objective}
													<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug">
														{st.objective}
													</p>
												{/if}
												{#if Array.isArray(st.transitions) && st.transitions.length > 0}
													<div class="space-y-0.5 pt-0.5">
														{#each st.transitions as tr (tr.id ?? `${st.id}-${tr.targetId}-${tr.when}`)}
															<div class="flex items-start gap-1 text-[10px] text-muted-foreground">
																{#if tr.mode === 'deterministic'}
																	<Zap class="size-2.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
																{:else}
																	<ArrowRight class="size-2.5 mt-0.5 shrink-0 text-primary" />
																{/if}
																<span class="min-w-0 leading-snug">
																	<span class="font-medium text-foreground">
																		{tr.targetType === 'flow'
																			? `Flujo: ${tr.targetId}`
																			: getFlowStateName(flowStates, tr.targetId)}
																	</span>
																	{#if tr.mode === 'deterministic' && Array.isArray(tr.patterns) && tr.patterns.length > 0}
																		<span class="text-emerald-700 dark:text-emerald-300">
																			[{tr.patterns.join(', ')}]
																		</span>
																	{:else if tr.when}
																		<span> — {tr.when}</span>
																	{/if}
																</span>
															</div>
														{/each}
													</div>
												{/if}
											</div>
										{/each}
									</div>
								{:else if entry.data && typeof entry.data === 'object'}
									{@const labels: Record<string, string> = {
										code: 'Código',
										description: 'Descripción',
										price: 'Precio',
										salePrice: 'Precio',
										unitPrice: 'Precio unit.',
										cost: 'Costo',
										unitCost: 'Costo unit.',
										unit: 'Unidad',
										baseUnit: 'Unidad',
										stock: 'Stock',
										currentStock: 'Stock',
										minStock: 'Stock mín.',
										category: 'Categoría',
										yieldQuantity: 'Rendimiento',
										yieldUnit: 'Unidad rend.',
										isActive: 'Activo',
										trackStock: 'Controla stock',
										recipeId: 'Receta'
									}}
									{@const detailEntries = Object.entries(entry.data).filter(
										([k, v]) =>
											k !== 'name' &&
											k !== 'title' &&
											k !== 'ingredients' &&
											v !== null &&
											v !== undefined &&
											v !== '' &&
											typeof v !== 'object'
									)}
									{@const ingredientsList = Array.isArray(entry.data.ingredients)
										? entry.data.ingredients
										: []}
									{#if detailEntries.length > 0 || ingredientsList.length > 0}
										<div class="mt-1.5 space-y-1 border-t border-border/60 pt-1.5 text-[11px]">
											{#each detailEntries as [key, val] (`${entry.entryId}-${key}`)}
												<div class="flex items-start justify-between gap-2 text-muted-foreground">
													<span class="shrink-0">{labels[key] ?? key}:</span>
													<span class="text-right font-medium text-foreground break-words">
														{#if typeof val === 'boolean'}
															{val ? 'Sí' : 'No'}
														{:else if typeof val === 'number' && /price|cost|amount/i.test(key)}
															${val.toLocaleString('es-AR')}
														{:else}
															{String(val)}
														{/if}
													</span>
												</div>
											{/each}
											{#if ingredientsList.length > 0}
												<div class="mt-1 space-y-0.5 rounded-md bg-muted/40 p-1.5">
													<p class="text-[10px] font-semibold text-foreground">Ingredientes ({ingredientsList.length})</p>
													{#each ingredientsList as ing, idx (`${entry.entryId}-ing-${idx}`)}
														<div class="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
															<span class="truncate text-foreground">{ing.itemName || ing.name || ing.itemId || 'Insumo'}</span>
															<span class="shrink-0 font-mono">{ing.quantity ?? ''} {ing.unit ?? ''}</span>
														</div>
													{/each}
												</div>
											{/if}
										</div>
									{/if}
								{/if}

								{#if issue}
									<p class="text-[11px] text-amber-600 dark:text-amber-400">
										Falta: {issue.issues.map((i) => i.message).join('; ')}
									</p>
								{/if}
							</div>
						{/each}
					</div>

					<div class="flex items-center gap-2 border-t border-border/60 p-2.5">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs cursor-pointer"
							onclick={() => handleDraftAction('clear')}
							disabled={committingDraft}
						>
							<Trash2 class="size-3.5 mr-1" />
							Vaciar
						</Button>
						<Button
							type="button"
							size="sm"
							class="h-8 flex-1 text-xs cursor-pointer"
							onclick={() => handleDraftAction('commit')}
							disabled={committingDraft || !draftSummary.readyToCommit}
						>
							<CheckCircle2 class="size-3.5 mr-1" />
							{committingDraft ? 'Guardando...' : 'Confirmar todo'}
						</Button>
					</div>
				{/if}
		</section>
	{/if}

	<!-- Asistente minimalista flotante -->
	<aside
		class="pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 lg:inset-x-auto lg:z-40 lg:max-w-[calc(100vw-2rem)] {dockPositionClass} {dockWidthClass} {dockPosition === 'top-center'
			? 'lg:flex-col-reverse'
			: 'lg:flex-col'}"
		role="region"
		aria-label="Asistente global"
	>
		<!-- Tarjeta compacta de chat / historial -->
		<div
			class="pointer-events-auto w-full rounded-2xl border border-border/70 bg-card/95 shadow-2xl backdrop-blur-md overflow-hidden"
		>
			<!-- Header mínimo en una línea -->
			<div class="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5 text-[11px]">
				<div class="flex items-center gap-1">
					<Sparkles class="size-3.5 text-primary shrink-0 mr-1" />
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="hidden lg:inline-flex size-6 cursor-pointer {isWide ? 'bg-primary/15 text-primary' : ''}"
						onclick={toggleWide}
						title={isWide ? 'Hacer más compacto' : 'Hacer más ancho'}
						aria-label={isWide ? 'Hacer más compacto' : 'Hacer más ancho'}
					>
						{#if isWide}
							<Minimize2 class="size-3" />
						{:else}
							<Maximize2 class="size-3" />
						{/if}
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="hidden lg:inline-flex size-6 cursor-pointer"
						onclick={cycleDockPosition}
						title={dockPosition === 'bottom-center'
							? 'Posición: abajo centro (clic para mover arriba)'
							: dockPosition === 'top-center'
								? 'Posición: arriba centro (clic para mover abajo izquierda)'
								: 'Posición: abajo izquierda (clic para mover abajo centro)'}
						aria-label="Cambiar posición del asistente"
					>
						{#if dockPosition === 'top-center'}
							<svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<rect width="18" height="18" x="3" y="3" rx="2" />
								<path d="M8 8h8" />
							</svg>
						{:else if dockPosition === 'bottom-left'}
							<svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<rect width="18" height="18" x="3" y="3" rx="2" />
								<path d="M7 14h6" />
								<path d="M7 17h4" />
							</svg>
						{:else}
							<svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<rect width="18" height="18" x="3" y="3" rx="2" />
								<path d="M8 16h8" />
							</svg>
						{/if}
					</Button>
				</div>

				<div class="flex items-center gap-0.5">
					{#if dev}
						<div class="inline-flex rounded-md border border-border/70 bg-muted/40 p-0.5 text-[10px] mr-0.5">
							<button
								type="button"
								onclick={() => (selectedAiProvider = 'gemini')}
								class="rounded px-1.5 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'gemini'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Gemini
							</button>
							<button
								type="button"
								onclick={() => (selectedAiProvider = 'ollama')}
								class="rounded px-1.5 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'ollama'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Ollama
							</button>
						</div>
					{/if}

					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-6 cursor-pointer {showVoiceSettings
							? 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary'
							: ''}"
						onclick={() => (showVoiceSettings = !showVoiceSettings)}
						title="Configurar comandos y atajos de voz"
						aria-label="Configurar comandos y atajos de voz"
						aria-pressed={showVoiceSettings}
					>
						<Settings2 class="size-3.5" />
					</Button>

					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-6 cursor-pointer {showHistory
							? 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary'
							: ''}"
						onclick={() => (showHistory = !showHistory)}
						title="Historial"
						aria-label="Historial"
						aria-pressed={showHistory}
					>
						<History class="size-3.5" />
					</Button>

					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-6 cursor-pointer"
						onclick={startNewChat}
						title="Nueva conversación"
						aria-label="Nueva conversación"
					>
						<Plus class="size-3.5" />
					</Button>

					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-6 cursor-pointer"
						onclick={closeDrawer}
						title="Cerrar asistente"
						aria-label="Cerrar asistente"
					>
						<X class="size-3.5" />
					</Button>
				</div>
			</div>

			{#if showHistory}
				<div class="max-h-52 overflow-y-auto p-2 space-y-1">
					{#if loadingSessions}
						<p class="px-2 py-2 text-xs text-muted-foreground">Cargando...</p>
					{:else if sessions.length === 0}
						<p class="px-2 py-2 text-xs text-muted-foreground">Sin conversaciones guardadas.</p>
					{:else}
						{#each sessions as sess (sess.id)}
							<div
								class="group flex items-center justify-between gap-1 rounded-md px-2 py-1 text-xs transition {activeSessionId ===
								sess.id
									? 'bg-primary/15 text-primary font-semibold'
									: 'hover:bg-muted/70'}"
							>
								<button
									type="button"
									onclick={() => openSession(sess.id)}
									class="flex-1 truncate text-left cursor-pointer"
									title={sess.title}
								>
									{sess.title}
								</button>
								<button
									type="button"
									onclick={() => deleteSession(sess.id)}
									class="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive cursor-pointer"
									title="Eliminar"
								>
									<Trash2 class="size-3.5" />
								</button>
							</div>
						{/each}
					{/if}
				</div>
			{:else if messages.length > 0 || isSending}
				<div
					bind:this={chatContainer}
					class="max-h-[42vh] lg:max-h-52 overflow-y-auto p-2.5 space-y-1.5 text-xs"
				>
					{#each messages as msg (msg.id)}
						<div class="flex {msg.role === 'user' ? 'justify-end' : 'justify-start'}">
							<div
								class="max-w-[88%] rounded-xl px-2.5 py-1.5 text-xs leading-relaxed {msg.role === 'user'
									? 'bg-primary/10 text-foreground'
									: 'bg-secondary/60 text-foreground'}"
							>
								{#if msg.role === 'assistant'}
									<div class="prose prose-xs dark:prose-invert max-w-none">
										{@html renderSimpleMarkdown(msg.text)}
									</div>
								{:else}
									<p class="whitespace-pre-wrap">{msg.text}</p>
								{/if}
							</div>
						</div>
					{/each}
					{#if isSending}
						<div class="flex justify-start">
							<div class="rounded-xl bg-secondary/60 px-2.5 py-1.5 text-xs text-muted-foreground">
								Pensando...
							</div>
						</div>
					{/if}
				</div>
			{:else if currentSection.suggestions.length > 0}
				<div class="flex flex-wrap justify-center gap-1.5 p-2.5">
					{#each currentSection.suggestions.slice(0, 3) as sug (sug)}
						<button
							type="button"
							onclick={() => handleSend(sug)}
							class="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-[11px] text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
						>
							{sug}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Píldora inferior compacta de entrada + Botón enviar y Micrófono separados afuera a la derecha -->
		<div class="pointer-events-auto flex w-full items-center gap-2">
			<form
				class="flex min-w-0 flex-1 items-center rounded-full border border-border/70 bg-card/95 p-1.5 shadow-xl backdrop-blur-md"
				onsubmit={(e) => {
					e.preventDefault();
					handleSend();
				}}
			>
				<Input
					bind:ref={drawerInputEl}
					bind:value={inputText}
					onkeydown={(e) => {
						if (e.key === 'Escape') closeDrawer();
					}}
					placeholder="Escribí o hablá..."
					class="h-8 flex-1 border-0 bg-transparent px-2.5 text-xs shadow-none focus-visible:ring-0"
				/>
			</form>
			<button
				type="button"
				onclick={() => handleSend()}
				disabled={isSending || !inputText.trim()}
				class="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-primary text-primary-foreground shadow-xl transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
				aria-label="Enviar mensaje"
			>
				<Send class="size-4" />
			</button>
			<VoiceHoldButton
				bind:value={inputText}
				bind:autoStartMode={pendingVoiceStart}
				bind:showSettings={showVoiceSettings}
				enableShortcuts={true}
				showSettingsButton={false}
				popoverPlacement={dockPosition === 'top-center' ? 'bottom' : 'top'}
				onSubmit={handleSend}
			/>
		</div>
	</aside>
{/if}

<style>
	.assistant-fade-top {
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.25) 18%,
			rgba(0, 0, 0, 0.85) 45%,
			black 70%,
			black 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.25) 18%,
			rgba(0, 0, 0, 0.85) 45%,
			black 70%,
			black 100%
		);
	}
</style>
