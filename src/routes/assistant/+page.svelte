<script lang="ts">
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardHeader, CardTitle, CardContent } from '#lib/components/ui/card';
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
						'No pude procesar tu mensaje en este momento. Intentá de nuevo en unos segundos.'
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
							data: { name: 'Harina 0000', type: 'raw_material', baseUnit: 'kg' }
						},
						{
							entryId: 'item:azucar',
							entityType: 'item',
							action: 'create',
							data: { name: 'Azúcar', type: 'raw_material', baseUnit: 'kg' }
						},
						{
							entryId: 'item:huevos',
							entityType: 'item',
							action: 'create',
							data: { name: 'Huevos', type: 'raw_material', baseUnit: 'unit' }
						},
						{
							entryId: 'item:esencia-de-vainilla',
							entityType: 'item',
							action: 'create',
							data: { name: 'Esencia de Vainilla', type: 'raw_material', baseUnit: 'ml' }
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
	description="Cargá insumos, recetas, productos y pedidos conversando."
>
	{#snippet headerActions()}
		<div class="flex items-center gap-2">
			{#if data.isDev}
				<div
					class="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
					title="Selector de proveedor IA (solo entorno local)"
				>
					<button
						type="button"
						onclick={() => setLocalAiProvider('ollama')}
						class="rounded-md px-2.5 py-1 font-medium transition-colors {selectedAiProvider === 'ollama'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Ollama
					</button>
					<button
						type="button"
						onclick={() => setLocalAiProvider('gemini')}
						class="rounded-md px-2.5 py-1 font-medium transition-colors {selectedAiProvider === 'gemini'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Gemini
					</button>
				</div>
			{/if}
			<Button
				variant="outline"
				size="sm"
				onclick={() => (showMcpInfo = !showMcpInfo)}
				class="gap-1.5"
			>
				<Terminal class="size-4" />
				<span>Conexión MCP ({data.mcpTools.length} tools)</span>
			</Button>
			<Button
				variant="outline"
				size="sm"
				onclick={refreshDraft}
				disabled={isMutatingDraft}
				class="gap-1.5"
			>
				<RefreshCw class="size-4 {isMutatingDraft ? 'animate-spin' : ''}" />
				<span>Sincronizar</span>
			</Button>
		</div>
	{/snippet}

	<div class="flex flex-col gap-4 p-4 lg:p-6">
		{#if showMcpInfo}
			<Card class="border-secondary/40 bg-secondary/5">
				<CardHeader class="pb-2">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<CardTitle class="flex items-center gap-2 text-sm font-semibold">
								<Terminal class="size-4 text-secondary" />
								Servidor MCP Multi-Tenant para "{data.activeBusiness.name}"
							</CardTitle>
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
									Desactivada / Sin llave
								</Badge>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<select
								bind:value={selectedDurationDays}
								class="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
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
								class="h-8 text-xs"
							>
								{mcpKeyStatus.hasKey ? 'Regenerar llave MCP' : 'Generar llave MCP'}
							</Button>

							{#if mcpKeyStatus.hasKey}
								<Button
									variant="outline"
									size="sm"
									onclick={handleRevokeMcpKey}
									disabled={isMutatingDraft}
									class="h-8 text-xs text-destructive hover:text-destructive"
								>
									Revocar acceso
								</Button>
							{/if}
						</div>
					</div>
				</CardHeader>
				<CardContent class="space-y-3 text-xs text-muted-foreground">
					<p>
						Por seguridad, GiveOS almacena únicamente el <strong>hash SHA-256</strong> de la llave. La
						llave completa se muestra <strong>una sola vez</strong> al momento de generarla.
						{#if mcpKeyStatus.expiresAt}
							<span>
								• Vence: <strong>{new Date(mcpKeyStatus.expiresAt).toLocaleString()}</strong>
							</span>
						{/if}
					</p>

					{#if newlyGeneratedRawKey}
						<div class="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
							<div class="flex items-center justify-between gap-2">
								<p class="font-semibold text-emerald-900 dark:text-emerald-200">
									🔑 Copia esta configuración ahora (no volverá a mostrarse al salir):
								</p>
								<Button variant="outline" size="sm" onclick={copyMcpConfig} class="h-7 text-xs">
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

					<div class="flex flex-wrap gap-1.5 pt-1">
						{#each data.mcpTools as tool (tool.name)}
							<Badge variant="outline" class="font-mono text-[11px]">{tool.name}</Badge>
						{/each}
					</div>
				</CardContent>
			</Card>
		{/if}

		<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
			<!-- Columna Izquierda: Chat con el Asistente -->
			<div class="flex flex-col lg:col-span-7">
				<Card class="flex h-[calc(100vh-13rem)] flex-col overflow-hidden">
					<CardHeader class="shrink-0 border-b border-border bg-muted/30 py-3">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-2.5">
								<div
									class="flex size-8 items-center justify-center rounded-xl bg-secondary text-secondary-foreground"
								>
									<Sparkles class="size-4" />
								</div>
								<div>
									<CardTitle class="text-sm font-semibold">Chat Copiloto GiveOS</CardTitle>
									<p class="text-xs text-muted-foreground">
										Cargá insumos, recetas, productos y pedidos conversando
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
										class="ml-0.5 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
										title="Reiniciar contador de tokens"
									>
										<RefreshCw class="size-3" />
									</button>
								</div>
							{/if}
						</div>
					</CardHeader>

					<!-- Mensajes -->
					<div
						bind:this={chatContainer}
						class="flex-1 space-y-4 overflow-y-auto p-4"
					>
						{#each messages as msg (msg.id)}
							<div
								class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start'}"
							>
								<div
									class="max-w-[88%] rounded-2xl px-4 py-3 text-sm shadow-2xs {msg.role === 'user'
										? 'bg-primary text-primary-foreground'
										: 'border border-border bg-card text-card-foreground'}"
								>
									{#if msg.role === 'assistant'}
										<div class="leading-relaxed">
											{@html renderSimpleMarkdown(msg.content)}
										</div>
									{:else}
										<div class="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
									{/if}

									{#if data.isDev && msg.toolsExecuted && msg.toolsExecuted.length > 0}
										<div class="mt-2.5 border-t border-border/60 pt-2">
											<button
												type="button"
												onclick={() => (msg.showTools = !msg.showTools)}
												class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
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

						{#if isThinking}
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<RefreshCw class="size-3.5 animate-spin" />
								<span>Pensando y actualizando el borrador...</span>
							</div>
						{/if}
					</div>

					<!-- Sugerencias rápidas y barra de envío -->
					<div class="shrink-0 border-t border-border bg-background p-3">
						<div class="mb-2 flex flex-wrap gap-1.5">
							<button
								type="button"
								onclick={() =>
									handleSendMessage('Quiero agregar nuevos insumos a mi inventario')}
								class="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
							>
								📦 Agregar insumos
							</button>
							<button
								type="button"
								onclick={() =>
									handleSendMessage('Quiero crear una nueva receta o elaboración')}
								class="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
							>
								📝 Crear una receta
							</button>
							<button
								type="button"
								onclick={() =>
									handleSendMessage('Quiero agregar un nuevo producto de venta al catálogo')}
								class="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
							>
								🛍️ Nuevo producto
							</button>
							<button
								type="button"
								onclick={() => handleSendMessage('¿Qué datos faltan completar?')}
								class="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
							>
								❓ ¿Qué falta completar?
							</button>
						</div>

						<form
							onsubmit={(e) => {
								e.preventDefault();
								handleSendMessage();
							}}
							class="flex items-center gap-2"
						>
							<Input
								bind:value={inputText}
								placeholder="Escribí o mantené apretado el micrófono para dictar..."
								disabled={isThinking}
								class="flex-1"
							/>
							<VoiceHoldButton bind:value={inputText} disabled={isThinking} />
							<Button type="submit" disabled={isThinking || !inputText.trim()} class="gap-1.5">
								<Send class="size-4" />
								<span>Enviar</span>
							</Button>
						</form>
					</div>
				</Card>
			</div>

			<!-- Columna Derecha: Vista en Vivo del Borrador (JSONB) -->
			<div class="flex flex-col lg:col-span-5">
				<Card class="flex h-[calc(100vh-13rem)] flex-col overflow-hidden">
					<CardHeader class="shrink-0 border-b border-border bg-muted/30 py-3">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<Layers class="size-4 text-primary" />
								<div>
									<CardTitle class="text-sm font-semibold">
										Borrador Activo ({draftSummary.totalEntries})
									</CardTitle>
									<p class="text-xs text-muted-foreground">
										{draftSummary.validEntriesCount} completas • {draftSummary.invalidEntriesCount} con
										campos pendientes
									</p>
								</div>
							</div>

							<div class="flex items-center gap-1.5">
								{#if data.isDev}
									<Button
										variant="ghost"
										size="sm"
										onclick={() => (showRawJson = !showRawJson)}
										class="h-8 gap-1 px-2 text-xs"
									>
										<FileJson class="size-3.5" />
										<span>{showRawJson ? 'Tarjetas' : 'Ver JSON'}</span>
									</Button>
								{/if}
								{#if draftSummary.totalEntries > 0}
									<Button
										variant="ghost"
										size="sm"
										onclick={handleClearDraft}
										disabled={isMutatingDraft}
										class="h-8 px-2 text-xs text-destructive hover:text-destructive"
									>
										<Trash2 class="size-3.5" />
									</Button>
								{/if}
							</div>
						</div>
					</CardHeader>

					<!-- Contenido del Borrador -->
					<div class="flex-1 space-y-3 overflow-y-auto p-4">
						{#if draftSummary.totalEntries === 0}
							<div
								class="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground"
							>
								<Bot class="mb-2 size-8 opacity-40" />
								<p class="text-sm font-medium text-foreground">El borrador está vacío</p>
								<p class="mt-1 text-xs">
									Pedile al asistente por chat que agregue insumos, recetas, productos o pedidos.
								</p>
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
										<div class="flex flex-wrap items-center gap-1.5">
											{#if entry.isValid}
												<CheckCircle2 class="size-4 text-emerald-600 dark:text-emerald-400" />
											{:else}
												<AlertCircle class="size-4 text-amber-600 dark:text-amber-400" />
											{/if}
											<span class="text-sm font-semibold text-foreground">
												{getDraftEntryTitle(entry)}
											</span>
											<Badge variant="outline" class="text-[10px]">
												{DRAFT_ENTITY_LABELS[entry.entityType]}
											</Badge>
										</div>

										<button
											type="button"
											onclick={() => handleRemoveEntry(entry.entryId)}
											class="rounded-lg p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
											title="Quitar del borrador"
										>
											<Trash2 class="size-3.5" />
										</button>
									</div>

									<!-- Datos cargados hasta el momento en formato legible -->
									{#if formattedFields.length > 0}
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
														<span
															class="rounded-md border border-border bg-background px-2 py-0.5 text-xs"
														>
															<span class="text-muted-foreground">{field.label}:</span>
															<span class="ml-1 font-medium text-foreground">{field.text}</span>
														</span>
													{/each}
												</div>
											{/if}

											{#each formattedFields.filter((f) => f.kind === 'text') as field (field.key)}
												<p
													class="rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs text-foreground"
												>
													<span class="font-medium text-muted-foreground">{field.label}:</span>
													{field.text}
												</p>
											{/each}
										</div>
									{/if}

									<!-- Campos faltantes en lenguaje claro -->
									{#if !entry.isValid && entry.missingOrInvalidFields.length > 0}
										<div
											class="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs"
										>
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
							class="w-full gap-2"
						>
							<CheckCircle2 class="size-4" />
							<span>
								{draftSummary.readyToCommit
									? `Confirmar y Guardar (${draftSummary.totalEntries})`
									: draftSummary.totalEntries === 0
										? 'Agregá datos al borrador para confirmar'
										: `Completá los ${draftSummary.invalidEntriesCount} pendiente(s) para confirmar`}
							</span>
						</Button>
					</div>
				</Card>
			</div>
		</div>
	</div>
</AppShell>
