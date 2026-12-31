<script lang="ts">
	import { tick } from 'svelte';
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { toast } from '#lib/components/ui/toast';
	import {
		createEmptyDraftSummary,
		type DraftScope,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import type { McpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
	import AssistantChatMessages, {
		type AssistantChatMessage
	} from '#lib/features/mcp/ui/assistant-chat-messages.svelte';
	import AssistantDraftScopeTabs from '#lib/features/mcp/ui/assistant-draft-scope-tabs.svelte';
	import AssistantMcpModal from '#lib/features/mcp/ui/assistant-mcp-modal.svelte';
	import {
		fetchAssistantDrafts,
		formatDraftCommitSummaryToast,
		postAssistantChat,
		postAssistantDraftAction
	} from '#lib/features/mcp/ui/assistant-api';
	import AssistantPageDraftColumn from './_components/assistant-page-draft-column.svelte';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import Send from '@lucide/svelte/icons/send';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Layers from '@lucide/svelte/icons/layers';
	import Terminal from '@lucide/svelte/icons/terminal';
	import MessageSquare from '@lucide/svelte/icons/message-square';

	const QUICK_PROMPTS = [
		{
			label: '📦 Agregar insumos',
			prompt: 'Quiero agregar nuevos insumos a mi inventario'
		},
		{
			label: '📝 Crear una receta',
			prompt: 'Quiero crear una nueva receta o elaboración'
		},
		{
			label: '🛍️ Nuevo producto',
			prompt: 'Quiero agregar un nuevo producto de venta al catálogo'
		},
		{
			label: '❓ ¿Qué falta completar?',
			prompt: '¿Qué datos faltan completar?'
		}
	] as const;

	let { data }: PageProps = $props();

	let localActiveDraftsOverride = $state<DraftSummaryStatus[] | null>(null);
	let selectedScope = $state<DraftScope | null>(null);
	let localMcpStatusOverride = $state<McpKeyStatus | null>(null);
	let newlyGeneratedRawKey = $state<string | null>(null);
	let selectedDurationDays = $state<number>(7);
	const activeDrafts = $derived<DraftSummaryStatus[]>(
		localActiveDraftsOverride ?? data.initialActiveDrafts ?? []
	);
	const draftSummary = $derived<DraftSummaryStatus>(
		(selectedScope ? activeDrafts.find((d) => d.draft.scope === selectedScope) : undefined) ??
			activeDrafts[0] ??
			createEmptyDraftSummary(data.activeBusiness.id, null, selectedScope ?? 'general')
	);
	const totalDraftEntries = $derived(activeDrafts.reduce((acc, d) => acc + d.totalEntries, 0));
	const mcpKeyStatus = $derived<McpKeyStatus>(localMcpStatusOverride ?? data.mcpKeyStatus);
	let messages = $state<AssistantChatMessage[]>([]);

	let inputText = $state('');
	let isThinking = $state(false);
	let isMutatingDraft = $state(false);
	let mobileTab = $state<'chat' | 'draft'>('chat');
	let showMcpInfo = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let sessionTokens = $state({
		inputTokens: 0,
		outputTokens: 0,
		cachedTokens: 0,
		totalTokens: 0
	});
	let localAiProviderOverride = $state<'ollama' | 'gemini' | null>(
		typeof window !== 'undefined'
			? (localStorage.getItem('giveos_local_ai_provider') as 'ollama' | 'gemini' | null)
			: null
	);
	const selectedAiProvider = $derived<'ollama' | 'gemini'>(
		localAiProviderOverride ?? data.defaultAiProvider
	);

	function applyActiveDrafts(nextDrafts: DraftSummaryStatus[], preferredScope?: DraftScope | null) {
		localActiveDraftsOverride = nextDrafts;
		if (preferredScope && nextDrafts.some((d) => d.draft.scope === preferredScope)) {
			selectedScope = preferredScope;
		} else if (selectedScope && nextDrafts.some((d) => d.draft.scope === selectedScope)) {
			// Mantener ámbito seleccionado si sigue activo
		} else {
			selectedScope = nextDrafts[0]?.draft.scope ?? null;
		}
	}

	function setLocalAiProvider(provider: 'ollama' | 'gemini') {
		localAiProviderOverride = provider;
		if (typeof window !== 'undefined') {
			localStorage.setItem('giveos_local_ai_provider', provider);
		}
	}

	$effect(() => {
		if (data.initialDraftSummary) {
			localActiveDraftsOverride = null;
			selectedScope = null;
			localMcpStatusOverride = null;
			newlyGeneratedRawKey = null;
		}
	});

	async function handleGenerateMcpKey() {
		isMutatingDraft = true;
		try {
			const json = await postAssistantDraftAction({
				businessId: data.activeBusiness.id,
				action: 'generate_mcp_key',
				durationDays: selectedDurationDays > 0 ? selectedDurationDays : null
			});
			if (json.mcpKeyStatus) localMcpStatusOverride = json.mcpKeyStatus;
			newlyGeneratedRawKey = json.rawApiKey ?? null;
			toast.success(
				'Llave MCP generada. Cópiala ahora: por seguridad solo se muestra una vez y en la base de datos solo se guarda su hash SHA-256.'
			);
		} catch (e: any) {
			toast.error(e.message || 'Error al generar la llave MCP');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleRevokeMcpKey() {
		isMutatingDraft = true;
		try {
			const json = await postAssistantDraftAction({
				businessId: data.activeBusiness.id,
				action: 'revoke_mcp_key'
			});
			if (json.mcpKeyStatus) localMcpStatusOverride = json.mcpKeyStatus;
			newlyGeneratedRawKey = null;
			toast.success('Llave MCP revocada y acceso externo desactivado.');
		} catch (e: any) {
			toast.error(e.message || 'Error al revocar la llave MCP');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function copyMcpConfig() {
		if (!newlyGeneratedRawKey) return;
		const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
		const serverKey = `giveos-${data.activeBusiness.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
		const snippet = JSON.stringify(
			{
				mcpServers: {
					[serverKey]: {
						url: `${origin}/api/mcp`,
						headers: {
							Authorization: `Bearer ${newlyGeneratedRawKey}`
						}
					}
				}
			},
			null,
			2
		);
		if (typeof navigator !== 'undefined' && navigator.clipboard) {
			await navigator.clipboard.writeText(snippet);
			toast.success('Configuración MCP copiada al portapapeles');
		}
	}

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

	async function refreshDraft() {
		isMutatingDraft = true;
		try {
			const res = await fetchAssistantDrafts(data.activeBusiness.id, null, selectedScope);
			if (res.activeDrafts.length > 0) {
				applyActiveDrafts(res.activeDrafts, selectedScope);
			} else if (res.summary && res.summary.totalEntries > 0) {
				applyActiveDrafts([res.summary], res.summary.draft.scope);
			} else {
				applyActiveDrafts([]);
			}
		} catch (e: any) {
			toast.error(e.message || 'Error al sincronizar el borrador');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleSendMessage(customText?: string) {
		const text = (customText || inputText).trim();
		if (!text || isThinking) return;

		inputText = '';

		const userMsg: AssistantChatMessage = {
			id: `user-${Date.now()}`,
			role: 'user',
			text,
			animateReveal: true
		};

		const historyForApi = messages
			.filter((m) => m.id !== 'welcome')
			.map((m) => ({
				role: m.role,
				text: m.text
			}));

		messages = [...messages, userMsg];
		isThinking = true;
		void scrollToBottom(true);

		let shouldAutoScroll = true;
		try {
			const result = await postAssistantChat({
				businessId: data.activeBusiness.id,
				messageText: text,
				chatHistory: historyForApi,
				activeDraftScope: selectedScope ?? (draftSummary.totalEntries > 0 ? draftSummary.draft.scope : null),
				...(data.isDev ? { aiProvider: selectedAiProvider } : {})
			});

			if (Array.isArray(result.output?.activeDrafts)) {
				applyActiveDrafts(result.output.activeDrafts, result.output.focusedScope ?? null);
			} else if (result.output?.draftSummary && result.output.draftSummary.totalEntries > 0) {
				applyActiveDrafts([result.output.draftSummary], result.output.draftSummary.draft.scope);
			}

			if (result.output?.tokenUsage) {
				sessionTokens = {
					inputTokens: sessionTokens.inputTokens + (result.output.tokenUsage.inputTokens || 0),
					outputTokens: sessionTokens.outputTokens + (result.output.tokenUsage.outputTokens || 0),
					cachedTokens: sessionTokens.cachedTokens + (result.output.tokenUsage.cachedTokens || 0),
					totalTokens: sessionTokens.totalTokens + (result.output.tokenUsage.totalTokens || 0)
				};
			}

			shouldAutoScroll = isNearBottom();
			const botMsg: AssistantChatMessage = {
				id: `bot-${Date.now()}`,
				role: 'assistant',
				text: result.output?.replyText || '',
				durationMs: result.durationMs,
				toolsExecuted: result.output?.toolsExecuted || [],
				showTools: false,
				animateReveal: true
			};

			messages = [...messages, botMsg];
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
		} catch (err: any) {
			shouldAutoScroll = isNearBottom();
			toast.error(err.message || 'No se pudo procesar tu mensaje');
			messages = [
				...messages,
				{
					id: `err-${Date.now()}`,
					role: 'assistant',
					text:
						'No pude procesar tu mensaje en este momento. Intenta de nuevo en unos segundos.',
					animateReveal: true
				}
			];
		} finally {
			isThinking = false;
			if (shouldAutoScroll) void scrollToBottom(true);
		}
	}

	async function handleRemoveEntry(entryId: string, targetDraftOverride?: DraftSummaryStatus) {
		isMutatingDraft = true;
		const targetDraft = targetDraftOverride ?? draftSummary;
		const targetScope = targetDraft.draft.scope;
		try {
			const json = await postAssistantDraftAction({
				businessId: data.activeBusiness.id,
				draftId: targetDraft.draft.id || undefined,
				scope: targetScope,
				action: 'remove_entry',
				entryId
			});
			if (Array.isArray(json.activeDrafts)) {
				applyActiveDrafts(json.activeDrafts, targetScope);
			} else if (json.summary && json.summary.totalEntries > 0) {
				applyActiveDrafts([json.summary], json.summary.draft.scope);
			} else {
				applyActiveDrafts([]);
			}
			toast.success(`Entrada eliminada del borrador`);
		} catch (e: any) {
			toast.error(e.message || 'Error al eliminar la entrada');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleClearDraft(targetDraftOverride?: DraftSummaryStatus) {
		isMutatingDraft = true;
		const targetDraft = targetDraftOverride ?? draftSummary;
		const targetScope = targetDraft.draft.scope;
		try {
			const json = await postAssistantDraftAction({
				businessId: data.activeBusiness.id,
				draftId: targetDraft.draft.id || undefined,
				scope: targetScope,
				action: 'clear'
			});
			if (Array.isArray(json.activeDrafts)) {
				applyActiveDrafts(json.activeDrafts, null);
			} else {
				applyActiveDrafts([]);
			}
			toast.success('Borrador vaciado');
		} catch (e: any) {
			toast.error(e.message || 'Error al vaciar el borrador');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleCommitDraft(targetDraftOverride?: DraftSummaryStatus) {
		isMutatingDraft = true;
		const targetDraft = targetDraftOverride ?? draftSummary;
		const targetScope = targetDraft.draft.scope;
		try {
			const json = await postAssistantDraftAction({
				businessId: data.activeBusiness.id,
				draftId: targetDraft.draft.id || undefined,
				scope: targetScope,
				action: 'commit'
			});
			if (Array.isArray(json.activeDrafts)) {
				applyActiveDrafts(json.activeDrafts, null);
			} else {
				applyActiveDrafts([]);
			}
			toast.success(formatDraftCommitSummaryToast(targetScope, json.commitResult));
		} catch (e: any) {
			toast.error(e.message || 'No se pudo confirmar el borrador');
		} finally {
			isMutatingDraft = false;
		}
	}
</script>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="assistant"
	title="Asistente"
	description="Carga insumos, recetas, productos y pedidos conversando."
	fullBleed={true}
>
	{#snippet headerActions()}
		<div class="flex items-center gap-1.5 sm:gap-2">
			{#if data.isDev}
				<div
					class="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
					title="Selector de proveedor IA (solo entorno local)"
				>
					<button
						type="button"
						onclick={() => setLocalAiProvider('ollama')}
						class="rounded-md px-2 py-1 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer {selectedAiProvider === 'ollama'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Ollama
					</button>
					<button
						type="button"
						onclick={() => setLocalAiProvider('gemini')}
						class="rounded-md px-2 py-1 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer {selectedAiProvider === 'gemini'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Gemini
					</button>
				</div>
			{/if}
			{#if data.canManageIntegrations}
				<Button
					variant={mcpKeyStatus.enabled ? 'secondary' : 'outline'}
					size="sm"
					onclick={() => (showMcpInfo = true)}
					class="h-8 gap-1.5 px-2.5 text-xs font-semibold cursor-pointer"
					title="Conexión MCP ({data.mcpTools.length} herramientas)"
				>
					<Terminal class="size-3.5 shrink-0" />
					<span class="sm:hidden">MCP</span>
					<span class="hidden sm:inline">Conexión MCP ({data.mcpTools.length})</span>
				</Button>
			{/if}
			<Button
				variant="outline"
				size="sm"
				onclick={refreshDraft}
				disabled={isMutatingDraft}
				class="h-8 w-8 sm:w-auto sm:px-2.5 gap-1.5 p-0 text-xs cursor-pointer"
				title="Sincronizar borrador"
				aria-label="Sincronizar borrador"
			>
				<RefreshCw class="size-3.5 shrink-0 {isMutatingDraft ? 'animate-spin' : ''}" />
				<span class="hidden sm:inline">Sincronizar</span>
			</Button>
		</div>
	{/snippet}

	<div class="flex flex-1 min-h-0 flex-col bg-background overflow-hidden">
		<!-- Barra de 2 Pestañas en Mobile (< lg): Chat | Borrador -->
		<div class="shrink-0 border-b border-border bg-muted/20 px-3 py-2 lg:hidden">
			<div class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1 shadow-2xs">
				<button
					type="button"
					onclick={() => (mobileTab = 'chat')}
					class="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'chat'
						? 'bg-primary text-primary-foreground shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<MessageSquare class="size-3.5 shrink-0" />
					<span>Chat</span>
				</button>
				<button
					type="button"
					onclick={() => (mobileTab = 'draft')}
					class="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'draft'
						? 'bg-primary text-primary-foreground shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<Layers class="size-3.5 shrink-0" />
					<span>Borrador</span>
					{#if totalDraftEntries > 0}
						<span
							class="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold tabular-nums {mobileTab === 'draft'
								? 'bg-primary-foreground/20 text-primary-foreground'
								: draftSummary.readyToCommit
									? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
									: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
						>
							{totalDraftEntries}
						</span>
					{/if}
				</button>
			</div>
		</div>

		<!-- Workspace Principal: Full-bleed en mobile, 2 columnas lado a lado en Desktop (lg+) -->
		<div class="flex flex-1 min-h-0 flex-col lg:grid lg:grid-cols-12 lg:gap-5 lg:p-5 overflow-hidden">
			<!-- Columna Izquierda: Chat con el Asistente -->
			<div
				class="{mobileTab === 'chat'
					? 'flex'
					: 'hidden lg:flex'} flex-1 min-h-0 flex-col lg:col-span-7 overflow-hidden bg-card lg:rounded-2xl lg:border lg:border-border lg:shadow-xs"
			>
				<!-- Header del Chat (Desktop lg+) -->
				<div class="hidden lg:flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
					<div class="flex items-center gap-2.5 min-w-0">
						<div class="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background text-foreground">
							<ScanFace class="size-4.5" />
						</div>
						<div class="min-w-0">
							<h2 class="text-sm font-semibold text-foreground">GiveOS</h2>
							<p class="text-xs text-muted-foreground truncate">
								Carga insumos, recetas, productos y pedidos conversando
							</p>
						</div>
					</div>

					<div class="flex items-center gap-2 shrink-0">
						{#if activeDrafts.length > 1}
							<AssistantDraftScopeTabs
								{activeDrafts}
								selectedScope={selectedScope ?? draftSummary.draft.scope}
								onSelectScope={(s) => (selectedScope = s)}
								compact={true}
							/>
						{/if}
						{#if data.isDev && sessionTokens.totalTokens > 0}
							<div
								class="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground"
								title="Tokens acumulados en esta sesión (solo entorno local)"
							>
								<span>In: <strong class="text-foreground">{sessionTokens.inputTokens.toLocaleString('es-AR')}</strong></span>
								<span>Out: <strong class="text-foreground">{sessionTokens.outputTokens.toLocaleString('es-AR')}</strong></span>
								{#if sessionTokens.cachedTokens > 0}
									<span>Cache: <strong class="text-emerald-600 dark:text-emerald-400">{sessionTokens.cachedTokens.toLocaleString('es-AR')}</strong></span>
								{/if}
								<span class="border-l border-border pl-2">
									Total: <strong class="text-foreground">{sessionTokens.totalTokens.toLocaleString('es-AR')}</strong>
								</span>
								<button
									type="button"
									onclick={() =>
										(sessionTokens = {
											inputTokens: 0,
											outputTokens: 0,
											cachedTokens: 0,
											totalTokens: 0
										})}
									class="ml-0.5 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground cursor-pointer"
									title="Reiniciar contador de tokens"
									aria-label="Reiniciar contador de tokens"
								>
									<RefreshCw class="size-3" />
								</button>
							</div>
						{/if}
					</div>
				</div>

				<AssistantChatMessages
					variant="page"
					{messages}
					{isThinking}
					thinkingLabel="Pensando y actualizando el borrador..."
					emptyTitle={`¿Qué cargamos hoy en ${data.activeBusiness.name}?`}
					emptySubtitle="Escribe o dicta con el micrófono para crear insumos, recetas, productos o pedidos en tu borrador."
					suggestions={QUICK_PROMPTS}
					showDevTools={data.isDev}
					{activeDrafts}
					currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
					committingDraft={isMutatingDraft}
					hideReviewOnDesktop={true}
					bind:scrollContainer={chatContainer}
					onSelectSuggestion={handleSendMessage}
					onSelectDraftScope={(s) => (selectedScope = s)}
					onRemoveDraftEntry={(d, entryId) => handleRemoveEntry(entryId, d)}
					onReviewDraft={(d) => {
						selectedScope = d.draft.scope;
						mobileTab = 'draft';
					}}
					onCommitDraft={(d) => handleCommitDraft(d)}
					onClearDraft={(d) => handleClearDraft(d)}
				/>

				<!-- Sugerencias rápidas (1 fila compacta en conversación activa) y barra de envío -->
				<div class="shrink-0 border-t border-border bg-background p-3 space-y-2">
					{#if messages.length > 0}
						<div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
							{#each QUICK_PROMPTS as item (item.label)}
								<button
									type="button"
									onclick={() => handleSendMessage(item.prompt)}
									class="shrink-0 whitespace-nowrap rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground cursor-pointer"
								>
									{item.label}
								</button>
							{/each}
						</div>
					{/if}

					<form
						onsubmit={(e) => {
							e.preventDefault();
							handleSendMessage();
						}}
						class="flex items-center gap-2"
					>
						<Input
							bind:value={inputText}
							enterkeyhint="send"
							placeholder="Escribe o mantén presionado el micrófono..."
							disabled={isThinking}
							class="h-11 sm:h-10 flex-1 text-base sm:text-sm"
						/>
						<VoiceHoldButton bind:value={inputText} disabled={isThinking} />
						<Button
							type="submit"
							disabled={isThinking || !inputText.trim()}
							class="size-11 sm:h-10 sm:w-auto sm:px-4 shrink-0 gap-1.5 cursor-pointer"
							aria-label="Enviar mensaje"
						>
							<Send class="size-4" />
							<span class="hidden sm:inline">Enviar</span>
						</Button>
					</form>
				</div>
			</div>

			<AssistantPageDraftColumn
				{draftSummary}
				{activeDrafts}
				mobileActive={mobileTab === 'draft'}
				isDev={data.isDev}
				{isMutatingDraft}
				currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
				onSelectScope={(s) => (selectedScope = s)}
				onClearDraft={handleClearDraft}
				onRemoveEntry={handleRemoveEntry}
				onCommitDraft={handleCommitDraft}
				onSwitchToChat={() => (mobileTab = 'chat')}
			/>
		</div>
	</div>

	<AssistantMcpModal
		bind:open={showMcpInfo}
		businessName={data.activeBusiness.name}
		{mcpKeyStatus}
		mcpTools={data.mcpTools}
		bind:selectedDurationDays
		{newlyGeneratedRawKey}
		{isMutatingDraft}
		onGenerateKey={handleGenerateMcpKey}
		onRevokeKey={handleRevokeMcpKey}
		onCopyConfig={copyMcpConfig}
	/>
</AppShell>
