<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import {
		DRAFT_ACTION_LABELS,
		DRAFT_ENTITY_LABELS,
		type DraftSummaryStatus
	} from '#lib/features/drafts/domain/draft.entity';
	import {
		formatDraftEntryFields,
		getDraftEntryTitle,
		getDraftFieldLabel,
		getOptionalDraftHints
	} from '#lib/features/drafts/domain/draft-display';
	import OrderDraftCard from '#lib/features/drafts/ui/order-draft-card.svelte';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import type { McpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
	import Bot from '@lucide/svelte/icons/bot';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Send from '@lucide/svelte/icons/send';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Wrench from '@lucide/svelte/icons/wrench';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import FileJson from '@lucide/svelte/icons/file-json';
	import Layers from '@lucide/svelte/icons/layers';
	import Terminal from '@lucide/svelte/icons/terminal';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import X from '@lucide/svelte/icons/x';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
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

	interface ChatMessage {
		id: string;
		role: 'user' | 'assistant';
		content: string;
		durationMs?: number;
		toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
		showTools?: boolean;
	}

	let localDraftOverride = $state<DraftSummaryStatus | null>(null);
	let localMcpStatusOverride = $state<McpKeyStatus | null>(null);
	let newlyGeneratedRawKey = $state<string | null>(null);
	let selectedDurationDays = $state<number>(7);
	const draftSummary = $derived<DraftSummaryStatus>(localDraftOverride ?? data.initialDraftSummary);
	const mcpKeyStatus = $derived<McpKeyStatus>(localMcpStatusOverride ?? data.mcpKeyStatus);
	let messages = $state<ChatMessage[]>([]);

	let inputText = $state('');
	let isThinking = $state(false);
	let isMutatingDraft = $state(false);
	let mobileTab = $state<'chat' | 'draft'>('chat');
	let showMcpInfo = $state(false);
	let showRawJson = $state(false);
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

	function setLocalAiProvider(provider: 'ollama' | 'gemini') {
		localAiProviderOverride = provider;
		if (typeof window !== 'undefined') {
			localStorage.setItem('giveos_local_ai_provider', provider);
		}
	}

	$effect(() => {
		if (data.initialDraftSummary) {
			localDraftOverride = null;
			localMcpStatusOverride = null;
			newlyGeneratedRawKey = null;
		}
	});

	async function handleGenerateMcpKey() {
		isMutatingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'generate_mcp_key',
					durationDays: selectedDurationDays > 0 ? selectedDurationDays : null
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localMcpStatusOverride = json.mcpKeyStatus;
			newlyGeneratedRawKey = json.rawApiKey;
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
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'revoke_mcp_key'
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localMcpStatusOverride = json.mcpKeyStatus;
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

	function scrollToBottom() {
		setTimeout(() => {
			if (chatContainer) {
				chatContainer.scrollTop = chatContainer.scrollHeight;
			}
		}, 30);
	}

	async function refreshDraft() {
		isMutatingDraft = true;
		try {
			const res = await fetch(`/api/assistant/draft?businessId=${data.activeBusiness.id}`);
			const json = await res.json();
			if (res.ok && json.summary) {
				localDraftOverride = json.summary;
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

		const userMsg: ChatMessage = {
			id: `user-${Date.now()}`,
			role: 'user',
			content: text
		};

		const historyForApi = messages
			.filter((m) => m.id !== 'welcome')
			.map((m) => ({
				role: m.role,
				text: m.content
			}));

		messages = [...messages, userMsg];
		isThinking = true;
		scrollToBottom();

		try {
			const res = await fetch('/api/assistant/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					messageText: text,
					chatHistory: historyForApi,
					...(data.isDev ? { aiProvider: selectedAiProvider } : {})
				})
			});

			const result = await res.json();
			if (!res.ok) {
				throw new Error(result.error || 'Error al consultar al asistente');
			}

			if (result.output?.draftSummary) {
				localDraftOverride = result.output.draftSummary;
			}

			if (result.output?.tokenUsage) {
				sessionTokens = {
					inputTokens: sessionTokens.inputTokens + (result.output.tokenUsage.inputTokens || 0),
					outputTokens: sessionTokens.outputTokens + (result.output.tokenUsage.outputTokens || 0),
					cachedTokens: sessionTokens.cachedTokens + (result.output.tokenUsage.cachedTokens || 0),
					totalTokens: sessionTokens.totalTokens + (result.output.tokenUsage.totalTokens || 0)
				};
			}

			const botMsg: ChatMessage = {
				id: `bot-${Date.now()}`,
				role: 'assistant',
				content: result.output.replyText,
				durationMs: result.durationMs,
				toolsExecuted: result.output.toolsExecuted || [],
				showTools: false
			};

			messages = [...messages, botMsg];
		} catch (err: any) {
			toast.error(err.message || 'No se pudo procesar tu mensaje');
			messages = [
				...messages,
				{
					id: `err-${Date.now()}`,
					role: 'assistant',
					content:
						'No pude procesar tu mensaje en este momento. Intenta de nuevo en unos segundos.'
				}
			];
		} finally {
			isThinking = false;
			scrollToBottom();
		}
	}

	async function handleSeedInitialPastryDraft() {
		isMutatingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'upsert_batch',
					entries: [
						{
							entryId: 'item:harina',
							entityType: 'item',
							action: 'create',
							data: { name: 'Harina 0000', replenishmentMode: 'buy', baseUnit: 'kg' }
						},
						{
							entryId: 'item:azucar',
							entityType: 'item',
							action: 'create',
							data: { name: 'Azúcar', replenishmentMode: 'buy', baseUnit: 'kg' }
						},
						{
							entryId: 'item:huevos',
							entityType: 'item',
							action: 'create',
							data: { name: 'Huevos', replenishmentMode: 'buy', baseUnit: 'unit' }
						},
						{
							entryId: 'item:esencia-de-vainilla',
							entityType: 'item',
							action: 'create',
							data: { name: 'Esencia de Vainilla', replenishmentMode: 'buy', baseUnit: 'ml' }
						}
					]
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localDraftOverride = json.summary;
			toast.success('4 insumos de pastelería pre-cargados en el borrador. Revisa los campos pendientes.');
		} catch (e: any) {
			toast.error(e.message || 'Error al cargar en el borrador');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleRemoveEntry(entryId: string) {
		isMutatingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'remove_entry',
					entryId
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localDraftOverride = json.summary;
			toast.success(`Entrada "${entryId}" eliminada del borrador`);
		} catch (e: any) {
			toast.error(e.message || 'Error al eliminar la entrada');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleClearDraft() {
		isMutatingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'clear'
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localDraftOverride = json.summary;
			toast.success('Borrador vaciado');
		} catch (e: any) {
			toast.error(e.message || 'Error al vaciar el borrador');
		} finally {
			isMutatingDraft = false;
		}
	}

	async function handleCommitDraft() {
		isMutatingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					action: 'commit'
				})
			});
			const json = await res.json();
			if (!res.ok) throw new Error(json.error);
			localDraftOverride = json.summary;
			const c = json.commitResult;
			toast.success(
				`¡Borrador confirmado! Creados: ${c.createdItems.length} ítems, ${c.createdRecipeLinesCount} líneas de receta, ${c.createdSalesProducts.length} productos, ${c.createdOrders.length} pedidos.`
			);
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
					{#if draftSummary.totalEntries > 0}
						<span
							class="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold {mobileTab === 'draft'
								? 'bg-primary-foreground/20 text-primary-foreground'
								: draftSummary.readyToCommit
									? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
									: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}"
						>
							{draftSummary.totalEntries}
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
					<div class="flex items-center gap-2.5">
						<div class="flex size-8 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
							<Sparkles class="size-4" />
						</div>
						<div>
							<h2 class="text-sm font-semibold text-foreground">Chat Copiloto GiveOS</h2>
							<p class="text-xs text-muted-foreground">
								Carga insumos, recetas, productos y pedidos conversando
							</p>
						</div>
					</div>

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
							>
								<RefreshCw class="size-3" />
							</button>
						</div>
					{/if}
				</div>

				<!-- Franja rápida en mobile cuando hay entradas en el borrador -->
				{#if draftSummary.totalEntries > 0}
					<button
						type="button"
						onclick={() => (mobileTab = 'draft')}
						class="lg:hidden shrink-0 flex items-center justify-between gap-2 border-b px-3.5 py-2 text-left text-xs transition-colors cursor-pointer {draftSummary.readyToCommit
							? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
							: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'}"
					>
						<div class="flex items-center gap-2 min-w-0">
							{#if draftSummary.readyToCommit}
								<CheckCircle2 class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
								<span class="truncate font-semibold">
									Borrador listo ({draftSummary.totalEntries}) · Toca para confirmar
								</span>
							{:else}
								<AlertCircle class="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
								<span class="truncate font-semibold">
									Borrador ({draftSummary.totalEntries}) · {draftSummary.invalidEntriesCount} pendiente{draftSummary.invalidEntriesCount === 1 ? '' : 's'}
								</span>
							{/if}
						</div>
						<span class="inline-flex items-center gap-1 font-bold shrink-0">
							<span>Ver</span>
							<ArrowRight class="size-3.5" />
						</span>
					</button>
				{/if}

				<!-- Mensajes o Estado Vacío con Sugerencias -->
				<div
					bind:this={chatContainer}
					class="flex-1 min-h-0 space-y-3.5 overflow-y-auto p-3.5 sm:p-4"
				>
					{#if messages.length === 0 && !isThinking}
						<div class="flex h-full flex-col items-center justify-center py-6 text-center space-y-5">
							<div class="space-y-2 max-w-sm">
								<div class="mx-auto flex size-12 items-center justify-center rounded-2xl bg-secondary/15 text-secondary">
									<Sparkles class="size-6" />
								</div>
								<h3 class="text-base font-bold text-foreground">
									¿Qué cargamos hoy en {data.activeBusiness.name}?
								</h3>
								<p class="text-xs text-muted-foreground leading-relaxed">
									Escribe o dicta con el micrófono para crear insumos, recetas, productos o pedidos en tu borrador.
								</p>
							</div>

							<div class="grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
								{#each QUICK_PROMPTS as item (item.label)}
									<button
										type="button"
										onclick={() => handleSendMessage(item.prompt)}
										class="rounded-xl border border-border bg-muted/30 px-3.5 py-3 text-left text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5 active:scale-[0.99] cursor-pointer"
									>
										{item.label}
									</button>
								{/each}
							</div>
						</div>
					{:else}
						{#each messages as msg (msg.id)}
							<div class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start'}">
								<div
									class="max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-sm shadow-2xs {msg.role === 'user'
										? 'bg-primary text-primary-foreground'
										: 'border border-border bg-card text-card-foreground'}"
								>
									{#if msg.role === 'assistant'}
										<div class="leading-relaxed break-words">
											{@html renderSimpleMarkdown(msg.content)}
										</div>
									{:else}
										<div class="whitespace-pre-wrap leading-relaxed break-words">{msg.content}</div>
									{/if}

									{#if data.isDev && msg.toolsExecuted && msg.toolsExecuted.length > 0}
										<div class="mt-2.5 border-t border-border/60 pt-2">
											<button
												type="button"
												onclick={() => (msg.showTools = !msg.showTools)}
												class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
											>
												<Wrench class="size-3.5" />
												<span>
													{msg.toolsExecuted.length} acción(es) internas ({msg.toolsExecuted
														.map((t) => t.name)
														.join(', ')})
												</span>
												{#if msg.showTools}
													<ChevronUp class="size-3.5" />
												{:else}
													<ChevronDown class="size-3.5" />
												{/if}
											</button>

											{#if msg.showTools}
												<div class="mt-2 space-y-2">
													{#each msg.toolsExecuted as t, idx (idx)}
														<pre
															class="max-h-40 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] text-foreground">{JSON.stringify(
																{ tool: t.name, args: t.args },
																null,
																2
															)}</pre>
													{/each}
												</div>
											{/if}
										</div>
									{/if}
								</div>
							</div>
						{/each}
					{/if}

					{#if isThinking}
						<div class="flex items-center gap-2 text-xs text-muted-foreground">
							<RefreshCw class="size-3.5 animate-spin" />
							<span>Pensando y actualizando el borrador...</span>
						</div>
					{/if}
				</div>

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

			<!-- Columna Derecha: Vista en Vivo del Borrador (JSONB) -->
			<div
				class="{mobileTab === 'draft'
					? 'flex'
					: 'hidden lg:flex'} flex-1 min-h-0 flex-col lg:col-span-5 overflow-hidden bg-card lg:rounded-2xl lg:border lg:border-border lg:shadow-xs"
			>
				<div class="shrink-0 flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
					<div class="flex items-center gap-2 min-w-0">
						<Layers class="size-4 text-primary shrink-0" />
						<div class="min-w-0">
							<h2 class="text-sm font-semibold text-foreground truncate">
								Borrador Activo ({draftSummary.totalEntries})
							</h2>
							<p class="text-xs text-muted-foreground truncate">
								{draftSummary.validEntriesCount} completas · {draftSummary.invalidEntriesCount} con pendientes
							</p>
						</div>
					</div>

					<div class="flex items-center gap-1 shrink-0">
						{#if data.isDev}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => (showRawJson = !showRawJson)}
								class="h-8 gap-1 px-2 text-xs cursor-pointer"
							>
								<FileJson class="size-3.5" />
								<span>{showRawJson ? 'Tarjetas' : 'JSON'}</span>
							</Button>
						{/if}
						{#if draftSummary.totalEntries > 0}
							<HoldConfirmButton
								variant="ghost"
								size="icon"
								durationMs={1000}
								onConfirm={handleClearDraft}
								disabled={isMutatingDraft}
								class="size-8"
								title="Mantené presionado para vaciar borrador"
								aria-label="Vaciar borrador"
								hintToastMessage="Mantené presionado el ícono hasta llenar la barra para vaciar el borrador."
							>
								<Trash2 class="size-4" />
							</HoldConfirmButton>
						{/if}
					</div>
				</div>

				<!-- Contenido del Borrador -->
				<div class="flex-1 min-h-0 space-y-3 overflow-y-auto p-3.5 sm:p-4">
					{#if draftSummary.totalEntries === 0}
						<div
							class="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground"
						>
							<Bot class="mb-2 size-8 opacity-40" />
							<p class="text-sm font-medium text-foreground">El borrador está vacío</p>
							<p class="mt-1 text-xs max-w-xs">
								Pídele al asistente por chat que agregue insumos, recetas, productos o pedidos.
							</p>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="mt-4 lg:hidden gap-1.5 cursor-pointer"
								onclick={() => (mobileTab = 'chat')}
							>
								<MessageSquare class="size-3.5" />
								<span>Ir al Chat</span>
							</Button>
						</div>
					{:else if showRawJson && data.isDev}
						<pre
							class="overflow-auto rounded-xl border border-border bg-muted/50 p-3 font-mono text-xs text-foreground">{JSON.stringify(
								draftSummary.draft.payload,
								null,
								2
							)}</pre>
					{:else}
						{#each draftSummary.draft.payload.entries as entry (entry.entryId)}
							{@const formattedFields = formatDraftEntryFields(
								entry,
								data.activeBusiness.settings?.currencySymbol || '$'
							)}
							{@const optionalHints = getOptionalDraftHints(entry)}
							<div
								class="rounded-xl border p-3.5 transition {entry.isValid
									? 'border-emerald-500/40 bg-emerald-500/5'
									: 'border-amber-500/50 bg-amber-500/5'}"
							>
								<div class="flex items-start justify-between gap-2">
									<div class="flex flex-wrap items-center gap-1.5 min-w-0">
										{#if entry.isValid}
											<CheckCircle2 class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
										{:else}
											<AlertCircle class="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
										{/if}
										<span class="text-sm font-semibold text-foreground break-words">
											{getDraftEntryTitle(entry)}
										</span>
										<Badge variant="outline" class="text-[10px] shrink-0">
											{DRAFT_ENTITY_LABELS[entry.entityType]}
										</Badge>
									</div>

									<button
										type="button"
										onclick={() => handleRemoveEntry(entry.entryId)}
										class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
										title="Quitar del borrador"
										aria-label="Quitar del borrador"
									>
										<Trash2 class="size-4" />
									</button>
								</div>

								<!-- Datos cargados hasta el momento en formato legible -->
								{#if entry.entityType === 'order' && entry.data}
									{@const orderData = entry.data}
									<div class="mt-2.5 border-t border-border/60 pt-2.5">
										<OrderDraftCard
											customerName={orderData.customerName ?? null}
											customerPhone={orderData.customerPhone ?? null}
											deliveryDate={orderData.deliveryDate ?? null}
											fulfillmentType={orderData.fulfillmentType ?? null}
											paymentStatus={orderData.paymentStatus ?? null}
											notes={orderData.notes ?? null}
											items={Array.isArray(orderData.lines) ? orderData.lines : []}
											estimatedTotal={typeof orderData.totalAmount === 'number'
												? orderData.totalAmount
												: null}
											currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
										/>
									</div>
								{:else if formattedFields.length > 0}
									<div class="mt-2.5 space-y-2">
										{#each formattedFields.filter((f) => f.kind === 'list') as field (field.key)}
											<div class="rounded-lg border border-border/70 bg-background/80 p-2 text-xs">
												<p class="mb-1 text-[11px] font-medium text-muted-foreground">
													{field.label}
												</p>
												<ul class="space-y-1">
													{#each field.items ?? [] as item, idx (idx)}
														<li>
															<span class="font-medium text-foreground">{item.primary}</span>
															{#if item.secondary}
																<p class="text-[11px] text-muted-foreground">{item.secondary}</p>
															{/if}
														</li>
													{/each}
												</ul>
											</div>
										{/each}

										{#if formattedFields.some((f) => f.kind === 'badge')}
											<div class="flex flex-wrap gap-1.5">
												{#each formattedFields.filter((f) => f.kind === 'badge') as field (field.key)}
													<span class="rounded-md border border-border bg-background px-2 py-0.5 text-xs">
														<span class="text-muted-foreground">{field.label}:</span>
														<span class="ml-1 font-medium text-foreground">{field.text}</span>
													</span>
												{/each}
											</div>
										{/if}

										{#each formattedFields.filter((f) => f.kind === 'text') as field (field.key)}
											<p class="rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs text-foreground">
												<span class="font-medium text-muted-foreground">{field.label}:</span>
												{field.text}
											</p>
										{/each}
									</div>
								{/if}

								<!-- Campos faltantes en lenguaje claro -->
								{#if !entry.isValid && entry.missingOrInvalidFields.length > 0}
									<div class="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs">
										<p class="font-semibold text-amber-800 dark:text-amber-300">
											Falta completar:
										</p>
										<ul class="mt-1 list-inside list-disc space-y-0.5 text-xs">
											{#each entry.missingOrInvalidFields as issue (issue.field)}
												<li>
													<strong class="font-medium">{getDraftFieldLabel(issue.field)}:</strong>
													{issue.message}
												</li>
											{/each}
										</ul>
									</div>
								{/if}

								{#if optionalHints.length > 0}
									<p class="mt-2 text-[11px] text-muted-foreground">
										<span class="font-medium">Opcionales:</span>
										{optionalHints.join(' · ')}
									</p>
								{/if}
							</div>
						{/each}
					{/if}
				</div>

				<!-- Pie del Borrador: Botón de Confirmación -->
				<div class="shrink-0 border-t border-border bg-background p-3">
					<Button
						onclick={handleCommitDraft}
						disabled={!draftSummary.readyToCommit || isMutatingDraft}
						class="h-11 sm:h-10 w-full gap-2 font-semibold cursor-pointer"
					>
						<CheckCircle2 class="size-4" />
						<span>
							{draftSummary.readyToCommit
								? `Confirmar y Guardar (${draftSummary.totalEntries})`
								: draftSummary.totalEntries === 0
									? 'Agrega datos al borrador para confirmar'
									: `Completa los ${draftSummary.invalidEntriesCount} pendiente(s) para confirmar`}
						</span>
					</Button>
				</div>
			</div>
		</div>
	</div>

	<!-- Modal / Bottom-Sheet de Conexión MCP -->
	{#if showMcpInfo}
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="mcp-modal-title"
		>
			<button
				type="button"
				class="fixed inset-0 cursor-default"
				aria-label="Cerrar panel MCP"
				onclick={() => (showMcpInfo = false)}
			></button>

			<div
				class="relative z-10 flex max-h-[88dvh] w-full max-w-full sm:max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
			>
				<div class="flex items-start justify-between gap-3 border-b border-border bg-muted/20 px-5 py-4">
					<div class="space-y-1 min-w-0">
						<div class="flex flex-wrap items-center gap-2">
							<Terminal class="size-4 text-secondary shrink-0" />
							<h2 id="mcp-modal-title" class="text-sm sm:text-base font-bold text-foreground">
								Servidor MCP · {data.activeBusiness.name}
							</h2>
							{#if mcpKeyStatus.enabled}
								<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px]">
									Activa ({mcpKeyStatus.keyHint})
								</Badge>
							{:else if mcpKeyStatus.isExpired}
								<Badge variant="outline" class="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px]">
									Expirada
								</Badge>
							{:else}
								<Badge variant="outline" class="text-[11px]">
									Sin llave
								</Badge>
							{/if}
						</div>
						<p class="text-xs text-muted-foreground">
							Conecta clientes MCP externos con acceso seguro a este negocio.
						</p>
					</div>

					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-8 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
						onclick={() => (showMcpInfo = false)}
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</Button>
				</div>

				<div class="flex-1 min-h-0 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 text-xs text-muted-foreground">
					<div class="flex flex-wrap items-center gap-2">
						<select
							bind:value={selectedDurationDays}
							class="h-10 sm:h-9 rounded-lg border border-border bg-background px-2.5 text-base sm:text-xs text-foreground flex-1 sm:flex-none"
						>
							<option value={1}>Duración: 24 horas</option>
							<option value={7}>Duración: 7 días</option>
							<option value={30}>Duración: 30 días</option>
							<option value={90}>Duración: 90 días</option>
							<option value={0}>Sin vencimiento</option>
						</select>

						<Button
							variant="default"
							size="sm"
							onclick={handleGenerateMcpKey}
							disabled={isMutatingDraft}
							class="h-10 sm:h-9 text-xs font-semibold cursor-pointer"
						>
							{mcpKeyStatus.hasKey ? 'Regenerar llave' : 'Generar llave MCP'}
						</Button>

						{#if mcpKeyStatus.hasKey}
							<Button
								variant="outline"
								size="sm"
								onclick={handleRevokeMcpKey}
								disabled={isMutatingDraft}
								class="h-10 sm:h-9 text-xs text-destructive hover:text-destructive cursor-pointer"
							>
								Revocar
							</Button>
						{/if}
					</div>

					<p class="leading-relaxed">
						Por seguridad, GiveOS almacena únicamente el <strong>hash SHA-256</strong> de la llave. La
						llave completa se muestra <strong>una sola vez</strong> al momento de generarla.
						{#if mcpKeyStatus.expiresAt}
							<span>
								· Vence: <strong>{new Date(mcpKeyStatus.expiresAt).toLocaleString()}</strong>
							</span>
						{/if}
					</p>

					{#if newlyGeneratedRawKey}
						<div class="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<p class="font-semibold text-emerald-900 dark:text-emerald-200">
									🔑 Copia esta configuración ahora (no volverá a mostrarse al salir):
								</p>
								<Button variant="outline" size="sm" onclick={copyMcpConfig} class="h-8 text-xs cursor-pointer">
									Copiar JSON
								</Button>
							</div>
							<pre
								class="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground">{JSON.stringify(
									{
										mcpServers: {
											[`giveos-${data.activeBusiness.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`]:
												{
													url: `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'}/api/mcp`,
													headers: {
														Authorization: `Bearer ${newlyGeneratedRawKey}`
													}
												}
										}
									},
									null,
									2
								)}</pre>
						</div>
					{/if}

					<div class="space-y-1.5">
						<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Herramientas disponibles ({data.mcpTools.length})
						</p>
						<div class="flex flex-wrap gap-1.5">
							{#each data.mcpTools as tool (tool.name)}
								<Badge variant="outline" class="font-mono text-[11px]">{tool.name}</Badge>
							{/each}
						</div>
					</div>
				</div>
			</div>
		</div>
	{/if}
</AppShell>
