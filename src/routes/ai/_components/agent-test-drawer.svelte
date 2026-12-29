<script lang="ts">
	import { dev } from '$app/env';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import X from '@lucide/svelte/icons/x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Cpu from '@lucide/svelte/icons/cpu';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import type {
		AgentFlowState,
		ChatAgentFlowState
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		buildInitialSandboxState,
		computeTestTokenTotals,
		formatTestNumber,
		type TestChatMessageItem,
		type TestFlowTrace,
		type TestMediaOverride
	} from './agent-test-helpers';
	import AgentTestChatColumn from './agent-test-chat-column.svelte';
	import AgentTestStatePanel from './agent-test-state-panel.svelte';

	interface Props {
		open: boolean;
		businessId: string;
		defaultProvider: 'ollama' | 'gemini';
		flows?: Array<{ id: string; name: string; isDefault: boolean }>;
		initialFlowId?: string | null;
		initialStateId?: string | null;
		initialStateName?: string | null;
		draftFlowOverride?: {
			id: string;
			name: string;
			initialStateId: string;
			states: AgentFlowState[];
		} | null;
		hasUnsavedDraft?: boolean;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		businessId,
		defaultProvider,
		flows = [],
		initialFlowId = null,
		initialStateId = null,
		initialStateName = null,
		draftFlowOverride = null,
		hasUnsavedDraft = false,
		onClose
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let selectedProvider = $state<'ollama' | 'gemini'>(defaultProvider);
	let selectedTestFlowId = $state<string>('');
	let mobileTab = $state<'chat' | 'state'>('chat');
	let messages = $state<TestChatMessageItem[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let isResetting = $state(false);
	let lastFlowTrace = $state<TestFlowTrace | null>(null);
	let liveDraft = $state<ChatOrderDraftSummary | null>(null);
	let sandboxFlowState = $state<ChatAgentFlowState | null>(null);
	let activeStartStateId = $state<string | null>(null);

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			mobileTab = 'chat';
			const preferred =
				(initialFlowId && flows.some((f) => f.id === initialFlowId) ? initialFlowId : null) ??
				flows.find((f) => f.isDefault)?.id ??
				flows[0]?.id ??
				'';
			const flowChanged = Boolean(preferred && preferred !== selectedTestFlowId);
			const startStateChanged = (initialStateId ?? null) !== activeStartStateId;
			if (flowChanged) {
				selectedTestFlowId = preferred;
			}
			if (flowChanged || startStateChanged) {
				activeStartStateId = initialStateId ?? null;
				messages = [];
				lastFlowTrace = null;
				liveDraft = null;
				sandboxFlowState = buildInitialSandboxState(preferred, activeStartStateId);
			}
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	function handleChangeTestFlow(nextFlowId: string) {
		selectedTestFlowId = nextFlowId;
		activeStartStateId = null;
		messages = [];
		lastFlowTrace = null;
		liveDraft = null;
		sandboxFlowState = null;
	}

	function clearStartStateOverride() {
		activeStartStateId = null;
		messages = [];
		lastFlowTrace = null;
		liveDraft = null;
		sandboxFlowState = null;
	}

	const totals = $derived(computeTestTokenTotals(messages));

	async function sendMessage(overrideMedia?: TestMediaOverride) {
		const trimmed = inputText.trim();
		const media = {
			imageCount: overrideMedia?.imageCount ?? 0,
			audioCount: overrideMedia?.audioCount ?? 0,
			videoCount: overrideMedia?.videoCount ?? 0
		};
		const hasMedia = media.imageCount + media.audioCount + media.videoCount > 0;
		if ((!trimmed && !hasMedia) || isSending) return;

		const historyPayload = messages.map((m) => ({
			role: m.role,
			text: m.text
		}));

		const mediaBadge =
			media.imageCount > 0
				? '[Imagen adjunta]'
				: media.audioCount > 0
					? '[Audio adjunto]'
					: media.videoCount > 0
						? '[Video adjunto]'
						: '';
		const bubbleText = trimmed && mediaBadge ? `${trimmed}\n${mediaBadge}` : trimmed || mediaBadge;

		messages = [
			...messages,
			{
				id: `u_${Date.now()}`,
				role: 'user',
				text: bubbleText
			}
		];
		inputText = '';
		isSending = true;

		try {
			const res = await fetch('/api/agents/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					messageText: trimmed,
					incomingMedia: hasMedia ? media : undefined,
					chatHistory: historyPayload,
					aiProvider: selectedProvider,
					sandboxFlowState,
					sandboxDraft: liveDraft,
					initialFlowId: selectedTestFlowId || null,
					draftFlowOverride:
						draftFlowOverride && selectedTestFlowId === draftFlowOverride.id
							? draftFlowOverride
							: null,
					sessionContactId: 'agent-tester'
				})
			});
			const data = await res.json();
			if (!res.ok || !data.success) {
				toast.error('Error al probar agente', data.error || 'No se pudo obtener respuesta.');
				return;
			}

			const out = data.output;
			if (out.flowTrace) {
				lastFlowTrace = out.flowTrace;
			}
			liveDraft = data.draft ?? null;
			if (data.flowState !== undefined) {
				sandboxFlowState = data.flowState;
			}

			messages = [
				...messages,
				{
					id: `a_${Date.now()}`,
					role: 'assistant',
					text: out.replyText || '(sin respuesta)',
					toolExecuted: out.toolExecuted,
					usage: out.usage,
					flowTrace: out.flowTrace,
					durationMs: data.durationMs,
					provider: out.provider,
					model: out.model
				}
			];
		} catch (e: any) {
			toast.error('Error de red', e?.message || 'No se pudo conectar con el servidor.');
		} finally {
			isSending = false;
		}
	}

	function resetTestSession() {
		if (isResetting) return;
		isResetting = true;
		messages = [];
		lastFlowTrace = null;
		liveDraft = null;
		sandboxFlowState = buildInitialSandboxState(selectedTestFlowId, activeStartStateId);
		isResetting = false;
		toast.success('Simulación reiniciada', 'El estado del flujo, borrador y tokens volvieron a 0.');
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex justify-end bg-foreground/40 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-label="Probar Agente"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="flex h-full w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl pt-[env(safe-area-inset-top)] sm:pt-0">
			<!-- Header -->
			<div class="flex items-center justify-between gap-3 border-b border-border px-4 sm:px-5 py-3.5 sm:py-4">
				<div class="flex items-center gap-2.5 min-w-0">
					<div class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Bot class="size-5" />
					</div>
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-1.5">
							<h2 class="text-sm font-bold text-foreground truncate">Simulador del Agente</h2>
							<Badge variant="outline" class="hidden sm:inline-flex text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
								Simulación · sin afectar producción
							</Badge>
							{#if hasUnsavedDraft && draftFlowOverride && selectedTestFlowId === draftFlowOverride.id}
								<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
									Borrador
								</Badge>
							{/if}
						</div>
						<p class="hidden sm:block text-[11px] text-muted-foreground truncate">
							Prueba tus flujos, estados, tools y consumo real de tokens
						</p>
					</div>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-9 sm:h-8 gap-1 text-xs cursor-pointer"
						onclick={resetTestSession}
						disabled={isResetting || isSending}
					>
						<RotateCcw class="size-3.5" />
						<span class="hidden sm:inline">Reiniciar</span>
					</Button>
					<Button type="button" variant="ghost" size="icon" class="size-9 sm:size-8" onclick={onClose} aria-label="Cerrar">
						<X class="size-4" />
					</Button>
				</div>
			</div>

			<!-- Selector de Flujo / Proveedor (solo dev) + Tabs mobile -->
			<div class="border-b border-border bg-muted/25 px-4 sm:px-5 py-2.5 sm:py-3 space-y-2">
				<div class="flex flex-wrap items-center justify-between gap-2">
					{#if dev}
						<div class="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
							<button
								type="button"
								onclick={() => (selectedProvider = 'ollama')}
								class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {selectedProvider === 'ollama'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Cpu class="size-3" />
								<span>Ollama</span>
							</button>
							<button
								type="button"
								onclick={() => (selectedProvider = 'gemini')}
								class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {selectedProvider === 'gemini'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Sparkles class="size-3" />
								<span>Gemini</span>
							</button>
						</div>
					{/if}

					{#if flows.length > 0}
						<div class="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
							<span class="text-[11px] font-medium text-muted-foreground shrink-0">Flujo:</span>
							<select
								aria-label="Flujo a probar en simulación"
								value={selectedTestFlowId}
								onchange={(e) => handleChangeTestFlow(e.currentTarget.value)}
								class="h-9 sm:h-7 flex-1 sm:max-w-[220px] rounded-lg border border-input bg-background px-2 text-base sm:text-[11px] font-semibold text-foreground shadow-2xs"
							>
								{#each flows as fl (fl.id)}
									<option value={fl.id}>
										{fl.name}{fl.isDefault ? ' (Inicial)' : ''}
									</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if lastFlowTrace}
						{@const activeFlow = lastFlowTrace.transitionedTo?.flowName ?? lastFlowTrace.flowName}
						{@const activeState = lastFlowTrace.transitionedTo?.stateName ?? lastFlowTrace.stateName}
						<Badge variant="outline" class="text-[11px] border-secondary/40 bg-secondary/10 text-secondary font-medium truncate max-w-full">
							{activeFlow} · {activeState}
						</Badge>
					{:else}
						<span class="hidden sm:inline text-[11px] text-muted-foreground">Estado inicial al enviar</span>
					{/if}
				</div>

				{#if activeStartStateId}
					<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1.5 text-[11px]">
						<span class="font-medium text-foreground">
							Iniciando en: <strong class="font-bold text-primary">{initialStateName || activeStartStateId}</strong>
						</span>
						<button
							type="button"
							onclick={clearStartStateOverride}
							class="font-semibold text-primary hover:underline cursor-pointer"
						>
							Volver al inicio
						</button>
					</div>
				{/if}

				<!-- Tabs mobile (< lg): Chat vs Estado y Borrador -->
				<div class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background p-0.5 lg:hidden">
					<button
						type="button"
						onclick={() => (mobileTab = 'chat')}
						class="h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'chat'
							? 'bg-primary text-primary-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Chat ({messages.length})
					</button>
					<button
						type="button"
						onclick={() => (mobileTab = 'state')}
						class="h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'state'
							? 'bg-primary text-primary-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Estado{liveDraft ? ` · Borrador (${liveDraft.items.length})` : ''}
					</button>
				</div>

				<!-- Medidor Acumulado de Tokens (visible en desktop o en tab Estado en mobile) -->
				<div class="{mobileTab === 'state' ? 'grid' : 'hidden lg:grid'} grid-cols-5 gap-1.5 rounded-xl border border-border bg-card p-2 text-center">
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">In</span>
						<span class="font-mono text-xs font-bold text-foreground">{formatTestNumber(totals.uncachedIn)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Cache</span>
						<span class="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">{formatTestNumber(totals.cachedIn)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Out</span>
						<span class="font-mono text-xs font-bold text-foreground">{formatTestNumber(totals.out)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Total</span>
						<span class="font-mono text-xs font-bold text-primary">{formatTestNumber(totals.total)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Costo</span>
						<span class="font-mono text-xs font-bold text-foreground">
							${totals.costUsd.toFixed(4)}
						</span>
					</div>
				</div>
			</div>

			<!-- Cuerpo principal: Chat (izquierda) + Estado y Borrador en vivo (derecha) -->
			<div class="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12">
				<AgentTestChatColumn
					mobileActive={mobileTab === 'chat'}
					{messages}
					bind:inputText
					{isSending}
					onSendMessage={sendMessage}
				/>

				<AgentTestStatePanel
					mobileActive={mobileTab === 'state'}
					{lastFlowTrace}
					{liveDraft}
				/>
			</div>
		</div>
	</div>
{/if}
