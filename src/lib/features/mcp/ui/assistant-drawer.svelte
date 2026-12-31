<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import {
		loadVoiceSettings,
		matchesVoiceShortcut
	} from '#lib/components/ui/voice-hold-helpers';
	import type { DraftScope, DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import AssistantDraftPanel from './assistant-draft-panel.svelte';
	import AssistantDrawerHeader from './assistant-drawer-header.svelte';
	import AssistantChatMessages, {
		type AssistantChatMessage
	} from './assistant-chat-messages.svelte';
	import AssistantSessionHistory, {
		type AssistantSessionSummary
	} from './assistant-session-history.svelte';
	import {
		deleteAssistantSession,
		fetchAssistantDrafts,
		fetchAssistantSessionDetail,
		fetchAssistantSessions,
		formatDraftCommitSummaryToast,
		postAssistantChat,
		postAssistantDraftAction
	} from './assistant-api';
	import { resolveAssistantSection } from '#lib/features/mcp/domain/assistant-sections';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import Send from '@lucide/svelte/icons/send';

	let {
		businessId,
		sidebarCollapsed = false,
		isOpen = $bindable(false),
		hideMobileTrigger = false,
		currencySymbol = '$'
	}: {
		businessId: string;
		sidebarCollapsed?: boolean;
		isOpen?: boolean;
		hideMobileTrigger?: boolean;
		currencySymbol?: string;
	} = $props();

	let showHistory = $state(false);
	let showVoiceSettings = $state(false);
	let isFullscreen = $state(true);
	let showDraftPanel = $state(false);

	let messages = $state<AssistantChatMessage[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let drawerInputEl = $state<HTMLInputElement | null>(null);

	let sessions = $state<AssistantSessionSummary[]>([]);
	let activeSessionId = $state<string | null>(null);

	const LAYOUT_STORAGE_KEY = 'giveos_assistant_layout_v1';
	let pendingVoiceStart = $state<'ptt' | 'lock' | null>(null);

	$effect(() => {
		if (typeof window === 'undefined') return;
		try {
			const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw);
			if (typeof parsed.isFullscreen === 'boolean') {
				isFullscreen = parsed.isFullscreen;
			}
		} catch {
			// Ignorar
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const onOpenAssistant = (event: Event) => {
			const custom = event as CustomEvent<{ prompt?: string }>;
			isOpen = true;
			if (typeof custom.detail?.prompt === 'string' && custom.detail.prompt.trim()) {
				inputText = custom.detail.prompt;
			}
			void tick().then(() => {
				drawerInputEl?.focus();
			});
		};
		window.addEventListener('giveos:open-assistant', onOpenAssistant);
		return () => {
			window.removeEventListener('giveos:open-assistant', onOpenAssistant);
		};
	});

	function saveLayoutPrefs() {
		if (typeof window === 'undefined') return;
		try {
			localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ isFullscreen }));
		} catch {
			// Ignorar
		}
	}

	function toggleFullscreen() {
		isFullscreen = !isFullscreen;
		saveLayoutPrefs();
	}

	let loadingSessions = $state(false);
	let activeDrafts = $state<DraftSummaryStatus[]>([]);
	let selectedScope = $state<DraftScope | null>(null);
	let loadingDraft = $state(false);
	let committingDraft = $state(false);
	let selectedAiProvider = $state<'gemini' | 'ollama'>('gemini');

	const currentRoute = $derived(page.url.pathname);
	const currentSection = $derived(resolveAssistantSection(currentRoute));
	const focusedDraft = $derived<DraftSummaryStatus | null>(
		(selectedScope ? activeDrafts.find((d) => d.draft.scope === selectedScope) : undefined) ??
			activeDrafts[0] ??
			null
	);
	const draftCount = $derived(activeDrafts.reduce((acc, d) => acc + d.totalEntries, 0));
	const hasDraft = $derived(draftCount > 0 && focusedDraft !== null);

	function applyActiveDrafts(nextDrafts: DraftSummaryStatus[], preferredScope?: DraftScope | null) {
		activeDrafts = nextDrafts;
		if (preferredScope && nextDrafts.some((d) => d.draft.scope === preferredScope)) {
			selectedScope = preferredScope;
		} else if (selectedScope && nextDrafts.some((d) => d.draft.scope === selectedScope)) {
			// Mantener selección actual si sigue existiendo
		} else {
			selectedScope = nextDrafts[0]?.draft.scope ?? null;
		}
		if (nextDrafts.length === 0) {
			showDraftPanel = false;
		}
	}

	async function openDrawer(focusInput = false) {
		isOpen = true;
		if (focusInput) {
			await tick();
			drawerInputEl?.focus();
		}
	}

	function closeDrawer() {
		isOpen = false;
		showHistory = false;
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && isOpen) {
			if (showHistory) {
				showHistory = false;
				return;
			}
			closeDrawer();
			return;
		}
		if (!isOpen && !e.repeat) {
			const { pttShortcut: ptt, lockShortcut: lock } = loadVoiceSettings();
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
		const _biz = businessId;
		if (!_biz) return;
		untrack(() => {
			messages = [];
			activeSessionId = null;
			sessions = [];
			activeDrafts = [];
			selectedScope = null;
			showDraftPanel = false;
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

	function isNearBottom(): boolean {
		if (!chatContainer) return true;
		return chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight < 140;
	}

	async function scrollToBottom(smooth = false) {
		await tick();
		if (!chatContainer) return;
		if (smooth) {
			chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
		} else {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	const draftSessionId = $derived(activeSessionId ? `assistant:${activeSessionId}` : null);

	async function refreshDraft() {
		if (!businessId) return;
		if (!draftSessionId) {
			applyActiveDrafts([]);
			return;
		}
		loadingDraft = true;
		try {
			const res = await fetchAssistantDrafts(businessId, draftSessionId, selectedScope);
			if (res.activeDrafts.length > 0) {
				applyActiveDrafts(res.activeDrafts, selectedScope);
			} else if (res.summary && res.summary.totalEntries > 0) {
				applyActiveDrafts([res.summary], res.summary.draft.scope);
			} else {
				applyActiveDrafts([]);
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
			sessions = await fetchAssistantSessions(businessId);
		} catch {
			// silencioso
		} finally {
			loadingSessions = false;
		}
	}

	async function openSession(id: string) {
		try {
			const session = await fetchAssistantSessionDetail(businessId, id);
			if (!session) return;
			activeSessionId = session.id;
			messages = session.messages;
			showHistory = false;
			selectedScope = null;
			await refreshDraft();
			await scrollToBottom();
		} catch {
			toast.error('No se pudo cargar la conversación');
		}
	}

	async function deleteSession(id: string) {
		try {
			const ok = await deleteAssistantSession(businessId, id);
			if (ok) {
				sessions = sessions.filter((s) => s.id !== id);
				if (activeSessionId === id) {
					activeSessionId = null;
					messages = [];
					applyActiveDrafts([]);
				}
			}
		} catch {
			toast.error('No se pudo eliminar la conversación');
		}
	}

	function startNewChat() {
		activeSessionId = null;
		messages = [];
		applyActiveDrafts([]);
		showHistory = false;
		requestAnimationFrame(() => drawerInputEl?.focus());
	}

	async function handleSend(customText?: string) {
		const text = (customText ?? inputText).trim();
		if (!text || isSending) return;

		const wasInputFocused =
			typeof document !== 'undefined' && document.activeElement === drawerInputEl;
		const historyForApi = messages.map((m) => ({ role: m.role, text: m.text }));
		messages = [
			...messages,
			{
				id: `u_${Date.now()}`,
				role: 'user',
				text,
				createdAt: new Date().toISOString(),
				animateReveal: true
			}
		];
		if (!customText) inputText = '';
		isSending = true;
		if (wasInputFocused) {
			requestAnimationFrame(() => drawerInputEl?.focus());
		}
		await scrollToBottom(true);

		let shouldAutoScroll = true;
		try {
			const data = await postAssistantChat({
				businessId,
				messageText: text,
				chatHistory: historyForApi,
				currentRoute,
				assistantSessionId: activeSessionId,
				persistSession: true,
				activeDraftScope: selectedScope ?? focusedDraft?.draft.scope ?? null,
				...(dev ? { aiProvider: selectedAiProvider } : {})
			});

			if (data.assistantSessionId) {
				activeSessionId = data.assistantSessionId;
			}
			if (Array.isArray(data.output?.activeDrafts)) {
				applyActiveDrafts(data.output.activeDrafts, data.output.focusedScope ?? null);
			} else if (data.output?.draftSummary && data.output.draftSummary.totalEntries > 0) {
				applyActiveDrafts([data.output.draftSummary], data.output.draftSummary.draft.scope);
			}
			shouldAutoScroll = isNearBottom();
			messages = [
				...messages,
				{
					id: `a_${Date.now()}`,
					role: 'assistant',
					text: data.output?.replyText || 'Listo.',
					createdAt: new Date().toISOString(),
					durationMs: data.durationMs,
					toolsExecuted: data.output?.toolsExecuted ?? [],
					animateReveal: true
				}
			];
			loadSessions();
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
		} catch (err: any) {
			shouldAutoScroll = isNearBottom();
			toast.error(err?.message || 'Error al enviar mensaje');
		} finally {
			isSending = false;
			if (shouldAutoScroll) await scrollToBottom(true);
		}
	}

	async function handleDraftAction(
		action: 'commit' | 'clear' | 'remove_entry',
		entryId?: string,
		targetDraftOverride?: DraftSummaryStatus
	) {
		const targetDraft = targetDraftOverride ?? focusedDraft;
		if (!targetDraft) return;
		const targetScope = targetDraft.draft.scope;
		if (action === 'commit') committingDraft = true;
		try {
			const data = await postAssistantDraftAction({
				businessId,
				sessionId: draftSessionId,
				draftId: targetDraft.draft.id || undefined,
				scope: targetScope,
				action,
				...(entryId ? { entryId } : {})
			});
			if (Array.isArray(data.activeDrafts)) {
				applyActiveDrafts(data.activeDrafts, action === 'remove_entry' ? targetScope : null);
			} else if (data.summary && data.summary.totalEntries > 0) {
				applyActiveDrafts([data.summary], data.summary.draft.scope);
			} else {
				applyActiveDrafts([]);
			}
			if (action === 'commit') {
				toast.success(formatDraftCommitSummaryToast(targetScope, data.commitResult));
			}
			if (action === 'clear') toast.success('Borrador vaciado');
		} catch (err: any) {
			toast.error(err?.message || 'Error al actualizar el borrador');
		} finally {
			committingDraft = false;
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if !isOpen}
	<!-- Acceso fijo abajo a la derecha (solo botón circular con gradiente primario → secundario) -->
	<div
		transition:scale={{ start: 0.85, duration: 160, easing: cubicOut }}
		class="fixed bottom-5 right-5 z-40 items-end justify-end {hideMobileTrigger
			? 'hidden lg:flex'
			: 'flex'}"
		role="region"
		aria-label="Acceso rápido al asistente"
	>
		<svg aria-hidden="true" class="pointer-events-none absolute size-0">
			<defs>
				<linearGradient id="assistant-sparkles-grad" x1="0%" y1="0%" x2="100%" y2="100%">
					<stop offset="0%" stop-color="var(--primary)" />
					<stop offset="100%" stop-color="var(--secondary)" />
				</linearGradient>
			</defs>
		</svg>
		<button
			type="button"
			onclick={() => openDrawer(true)}
			aria-label="Abrir asistente"
			title="Abrir asistente"
			class="group relative flex size-12 items-center justify-center rounded-full border border-border/70 bg-card/95 text-foreground shadow-xl backdrop-blur-md transition-all duration-200 hover:scale-105 hover:border-primary hover:bg-primary hover:text-primary-foreground active:scale-95 cursor-pointer"
		>
			<ScanFace
				class="size-5.5 transition-all duration-200 [stroke:url(#assistant-sparkles-grad)] group-hover:scale-110 group-hover:[stroke:currentColor]"
			/>
			{#if draftCount > 0}
				<span
					class="absolute -top-1 -right-1 flex size-4.5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground shadow-sm transition-colors group-hover:bg-primary-foreground group-hover:text-primary"
				>
					{draftCount}
				</span>
			{/if}
		</button>
	</div>
{:else}
	<!-- Backdrop cuando está en modo panel lateral compacto en desktop -->
	{#if !isFullscreen}
		<button
			type="button"
			transition:fade={{ duration: 150, easing: cubicOut }}
			aria-label="Cerrar asistente"
			onclick={closeDrawer}
			class="fixed inset-0 z-40 bg-background/40 backdrop-blur-[2px]"
		></button>
	{/if}

	<!-- Asistente minimalista: pantalla completa o panel lateral -->
	<div
		in:fly={{
			x: isFullscreen ? 0 : 24,
			y: isFullscreen ? 12 : 0,
			duration: 200,
			easing: cubicOut
		}}
		out:fade={{ duration: 140, easing: cubicOut }}
		class={isFullscreen
			? 'fixed inset-0 z-50 flex flex-col bg-background'
			: 'fixed inset-0 z-50 flex flex-col bg-background lg:inset-y-4 lg:left-auto lg:right-4 lg:w-[460px] lg:max-w-[calc(100vw-2rem)] lg:rounded-2xl lg:border lg:border-border lg:shadow-2xl lg:overflow-hidden'}
		role="dialog"
		aria-modal="true"
		aria-label="Asistente GiveOS"
	>
		<AssistantDrawerHeader
			isDev={dev}
			{selectedAiProvider}
			{hasDraft}
			{draftCount}
			{showDraftPanel}
			{showHistory}
			{showVoiceSettings}
			{isFullscreen}
			onSelectAiProvider={(p) => (selectedAiProvider = p)}
			onNewChat={startNewChat}
			onToggleHistory={() => (showHistory = !showHistory)}
			onToggleDraftPanel={() => (showDraftPanel = !showDraftPanel)}
			onToggleVoiceSettings={() => (showVoiceSettings = !showVoiceSettings)}
			onToggleFullscreen={toggleFullscreen}
			onClose={closeDrawer}
		/>

		<!-- Área principal dividida: Chat centrado + Panel derecho opcional de Borrador -->
		<div class="relative flex flex-1 min-h-0 overflow-hidden">
			<!-- Columna de Chat -->
			<div class="relative flex flex-1 min-w-0 flex-col">
				<AssistantSessionHistory
					open={showHistory}
					loading={loadingSessions}
					{sessions}
					{activeSessionId}
					onOpenSession={openSession}
					onDeleteSession={deleteSession}
				/>

				<AssistantChatMessages
					variant="drawer"
					{messages}
					isThinking={isSending}
					thinkingLabel="Pensando..."
					emptyTitle="¿En qué te ayudo hoy?"
					emptySubtitle={`${currentSection.label} · Preguntá, creá pedidos, recetas o insumos`}
					suggestions={currentSection.suggestions.slice(0, 4).map((s) => ({ label: s, prompt: s }))}
					showCopyButton={true}
					{activeDrafts}
					{currencySymbol}
					{committingDraft}
					reviewOpen={showDraftPanel}
					bind:scrollContainer={chatContainer}
					onSelectSuggestion={handleSend}
					onSelectDraftScope={(s) => (selectedScope = s)}
					onRemoveDraftEntry={(d, entryId) => handleDraftAction('remove_entry', entryId, d)}
					onReviewDraft={(d) => {
						selectedScope = d.draft.scope;
						showDraftPanel = !showDraftPanel;
					}}
					onCommitDraft={(d) => handleDraftAction('commit', undefined, d)}
					onClearDraft={(d) => handleDraftAction('clear', undefined, d)}
				/>

				<!-- Píldora inferior flotante (estilo Preguntame) -->
				<div class="shrink-0 px-4 sm:px-6 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
					<div class="mx-auto w-full max-w-2xl">
						<form
							class="flex items-center gap-2 rounded-full border border-border/90 bg-card px-4 py-1.5 shadow-md transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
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
								placeholder="Preguntame"
								class="h-10 flex-1 border-0 bg-transparent px-1 text-base sm:text-sm shadow-none focus-visible:ring-0"
							/>

							{#if inputText.trim()}
								<button
									type="button"
									transition:scale={{ start: 0.85, duration: 150, easing: cubicOut }}
									onclick={() => handleSend()}
									disabled={isSending}
									class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
									aria-label="Enviar mensaje"
								>
									<Send class="size-4" />
								</button>
							{/if}

							<VoiceHoldButton
								bind:value={inputText}
								bind:autoStartMode={pendingVoiceStart}
								bind:showSettings={showVoiceSettings}
								enableShortcuts={true}
								showSettingsButton={false}
								popoverPlacement="top"
								onSubmit={handleSend}
							/>
						</form>
					</div>
				</div>
			</div>

			<!-- Panel derecho: Borrador con los cambios (en fullscreen desktop va lado a lado; en mobile o compacto cubre con botón volver) -->
			{#if hasDraft && focusedDraft && showDraftPanel}
				<aside
					transition:fly={{ x: 24, duration: 200, easing: cubicOut }}
					class={isFullscreen
						? 'absolute inset-0 z-30 bg-background lg:static lg:inset-auto lg:w-[380px] xl:w-[420px] lg:shrink-0 lg:border-l lg:border-border'
						: 'absolute inset-0 z-30 bg-background'}
					aria-label="Panel de borrador"
				>
					<AssistantDraftPanel
						draftSummary={focusedDraft}
						{activeDrafts}
						{loadingDraft}
						{committingDraft}
						{currencySymbol}
						onSelectScope={(s) => (selectedScope = s)}
						onRefresh={refreshDraft}
						onAction={handleDraftAction}
						onClose={() => (showDraftPanel = false)}
					/>
				</aside>
			{/if}
		</div>
	</div>
{/if}
