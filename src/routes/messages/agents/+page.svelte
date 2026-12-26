<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll, replaceState } from '$app/navigation';
	import type { PageProps } from './$types';
	import {
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		hasUnpublishedFlowChanges,
		resolveDefaultFlow,
		type AgentFlow,
		type AgentFlowState,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { validateFlowGraph } from '#lib/features/ai/domain/agent-flow-validation';
	import {
		BOT_RESPONSE_DELAY_MIN_SECONDS,
		normalizeBotResponseDelaySeconds,
		normalizeManualReplyPauseMinutes,
		normalizeMaxAudioDurationSeconds,
		type BotToneLevel
	} from '#lib/features/ai/domain/bot-config.entity';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import AgentTestDrawer from './_components/agent-test-drawer.svelte';
	import AgentFlowCanvas from './_components/agent-flow-canvas.svelte';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import Star from '@lucide/svelte/icons/star';
	import Play from '@lucide/svelte/icons/play';
	import Copy from '@lucide/svelte/icons/copy';
	import Workflow from '@lucide/svelte/icons/workflow';
	import List from '@lucide/svelte/icons/list';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import X from '@lucide/svelte/icons/x';
	import Rocket from '@lucide/svelte/icons/rocket';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import { page } from '$app/state';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	let { data, form }: PageProps = $props();

	let activeTab = $state<'flows' | 'personality'>(
		page.url.searchParams.get('tab') === 'personality' ? 'personality' : 'flows'
	);
	$effect(() => {
		const tabParam = page.url.searchParams.get('tab');
		activeTab = tabParam === 'personality' ? 'personality' : 'flows';
	});

	function switchAgentTab(next: 'flows' | 'personality') {
		activeTab = next;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (next === 'personality') {
				url.searchParams.set('tab', 'personality');
			} else {
				url.searchParams.delete('tab');
			}
			replaceState(url, {});
		}
	}

	let flowViewMode = $state<'graph' | 'list'>('graph');
	let showFlowSettings = $state(false);
	let showTestDrawer = $state(false);
	let showNewFlowModal = $state(false);
	let newFlowMode = $state<'blank' | 'duplicate'>('blank');
	let newFlowName = $state('');
	let newFlowDescription = $state('');
	let newFlowSourceId = $state('');
	let isCreatingFlow = $state(false);

	function openNewFlowModal() {
		newFlowMode = 'blank';
		newFlowName = '';
		newFlowDescription = '';
		newFlowSourceId = selectedFlow?.id ?? data.flows[0]?.id ?? '';
		showNewFlowModal = true;
	}
	let isDeletingFlow = $state(false);

	$effect(() => {
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem('giveos-agent-flow-view-mode');
				if (saved === 'graph' || saved === 'list') {
					flowViewMode = saved;
					return;
				}
			} catch {}
			if (window.innerWidth < 768) {
				flowViewMode = 'list';
			}
		}
	});

	function setFlowViewMode(mode: 'graph' | 'list') {
		flowViewMode = mode;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem('giveos-agent-flow-view-mode', mode);
			} catch {}
		}
	}

	// Estado de Personalidad del Agente
	// svelte-ignore state_referenced_locally
	let botEnabled = $state(Boolean(data.botSettings?.enabled));
	// svelte-ignore state_referenced_locally
	let toneLevel = $state<BotToneLevel>(
		data.botSettings?.toneLevel === 1 ||
			data.botSettings?.toneLevel === 2 ||
			data.botSettings?.toneLevel === 3 ||
			data.botSettings?.toneLevel === 4
			? data.botSettings.toneLevel
			: 2
	);
	// svelte-ignore state_referenced_locally
	let useEmojis = $state(data.botSettings?.useEmojis === true);
	// svelte-ignore state_referenced_locally
	let paymentInstructions = $state(data.botSettings?.paymentInstructions || '');
	// svelte-ignore state_referenced_locally
	let responseDelaySeconds = $state(
		normalizeBotResponseDelaySeconds(data.botSettings?.responseDelaySeconds)
	);
	// svelte-ignore state_referenced_locally
	let customRules = $state(data.botSettings?.customRules || '');
	// svelte-ignore state_referenced_locally
	let allowAudio = $state(
		data.botSettings?.allowAudio !== false && data.botSettings?.transcribeAudio !== false
	);
	// svelte-ignore state_referenced_locally
	let allowImages = $state(data.botSettings?.allowImages !== false);
	// svelte-ignore state_referenced_locally
	let allowVideos = $state(data.botSettings?.allowVideos === true);
	// svelte-ignore state_referenced_locally
	let maxAudioDurationSeconds = $state(
		normalizeMaxAudioDurationSeconds(data.botSettings?.maxAudioDurationSeconds)
	);
	// svelte-ignore state_referenced_locally
	let manualReplyPauseMinutes = $state(
		normalizeManualReplyPauseMinutes(data.botSettings?.manualReplyPauseMinutes)
	);
	// svelte-ignore state_referenced_locally
	let pauseOnHumanAttention = $state(data.botSettings?.pauseOnHumanAttention === true);
	let isSavingPersonality = $state(false);
	// svelte-ignore state_referenced_locally
	let notificationTopics = $state<NotificationTopic[]>(data.notificationTopics ?? []);

	const TONE_LABELS: Record<BotToneLevel, string> = {
		1: 'Muy amigable y cercano',
		2: 'Amable y natural (recomendado)',
		3: 'Neutral y directo',
		4: 'Formal y profesional'
	};

	async function savePersonality() {
		if (isSavingPersonality) return;
		isSavingPersonality = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/bot/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					enabled: botEnabled,
					toneLevel,
					useEmojis,
					paymentInstructions,
					responseDelaySeconds,
					customRules,
					allowAudio,
					allowImages,
					allowVideos,
					maxAudioDurationSeconds,
					manualReplyPauseMinutes,
					pauseOnHumanAttention
				})
			});
			const result = await res.json();
			if (!res.ok) {
				toast.error('Error', result.error || 'No se pudo guardar la personalidad del agente.');
				return;
			}
			toast.success('Personalidad guardada', 'Los ajustes del agente se actualizaron correctamente.');
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			isSavingPersonality = false;
		}
	}

	const FLOW_STORAGE_KEY = 'giveos-agent-selected-flow-id';

	function getInitialSelectedFlowId(): string | null {
		const urlFlow = page.url.searchParams.get('flow');
		if (urlFlow && data.flows.some((f) => f.id === urlFlow)) {
			return urlFlow;
		}
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem(FLOW_STORAGE_KEY);
				if (saved && data.flows.some((f) => f.id === saved)) {
					return saved;
				}
			} catch {}
		}
		return null;
	}

	// svelte-ignore state_referenced_locally
	let selectedFlowId = $state<string | null>(getInitialSelectedFlowId());

	function selectFlow(flowId: string) {
		selectedFlowId = flowId;
		showFlowSettings = false;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem(FLOW_STORAGE_KEY, flowId);
			} catch {}
			const url = new URL(window.location.href);
			if (url.searchParams.get('flow') !== flowId) {
				url.searchParams.set('flow', flowId);
				replaceState(url, {});
			}
		}
	}
	let draftName = $state('');
	let draftDescription = $state('');
	let draftIsDefault = $state(false);
	let draftIsActive = $state(true);
	let draftInitialStateId = $state('');
	let draftStates = $state<AgentFlowState[]>([]);
	let isSaving = $state(false);
	let autoSaveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let lastSavedSnapshot = $state('');
	let lastLoadedFlowId = $state<string | null>(null);
	let lastLoadedUpdatedAt = $state<string | null>(null);
	let showRevertModal = $state(false);
	let isReverting = $state(false);
	let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

	function buildDraftSnapshot(
		name: string,
		description: string,
		isDefault: boolean,
		isActive: boolean,
		initialStateId: string,
		states: AgentFlowState[]
	): string {
		return JSON.stringify({ name, description, isDefault, isActive, initialStateId, states });
	}

	let lastFormRef: unknown = null;
	$effect(() => {
		if (form && form !== lastFormRef) {
			lastFormRef = form;
			const f = form as Record<string, any>;
			if (f.createdId) {
				selectFlow(f.createdId);
			}
			if (typeof f.error === 'string' && f.error) {
				toast.error('No se pudo completar', f.error);
			} else if (typeof f.message === 'string' && f.message) {
				toast.success('Listo', f.message);
			}
		}
	});

	const selectedFlow = $derived<AgentFlow | null>(
		(selectedFlowId ? data.flows.find((f) => f.id === selectedFlowId) : null) ??
			data.flows[0] ??
			null
	);

	const currentDraftSnapshot = $derived(
		selectedFlow
			? buildDraftSnapshot(
					draftName,
					draftDescription,
					draftIsDefault,
					draftIsActive,
					draftInitialStateId,
					draftStates
				)
			: ''
	);

	const hasUnsavedFlowChanges = $derived(
		Boolean(selectedFlow && lastSavedSnapshot && currentDraftSnapshot !== lastSavedSnapshot)
	);

	const resolvedMainFlowId = $derived(resolveDefaultFlow(data.flows)?.id ?? null);

	const hasPublishedVersion = $derived(
		Boolean(selectedFlow?.publishedStates && selectedFlow.publishedStates.length > 0)
	);

	const hasDraftDiffFromPublished = $derived.by(() => {
		if (!selectedFlow || !selectedFlow.publishedStates || selectedFlow.publishedStates.length === 0) {
			return false;
		}
		if ((selectedFlow.publishedInitialStateId || selectedFlow.initialStateId) !== draftInitialStateId) {
			return true;
		}
		return JSON.stringify(draftStates) !== JSON.stringify(selectedFlow.publishedStates);
	});

	const hasSavedDraftPendingPublish = $derived(
		selectedFlow ? hasUnpublishedFlowChanges(selectedFlow) : false
	);
	const hasAnyUnpublishedChanges = $derived(
		hasUnsavedFlowChanges || hasDraftDiffFromPublished || hasSavedDraftPendingPublish
	);

	const draftGraphValidation = $derived.by(() => {
		if (!selectedFlow) return null;
		return validateFlowGraph(draftStates, draftInitialStateId, {
			activeProductIds: new Set(
				data.salesProducts.filter((p: any) => p.isActive !== false).map((p: any) => p.id)
			),
			otherFlowIds: new Set(data.flows.filter((f) => f.id !== selectedFlow.id).map((f) => f.id))
		});
	});

	let submitMode = $state<'save' | 'publish'>('save');
	function submitFlowForm(mode: 'save' | 'publish') {
		if (mode === 'publish' && draftGraphValidation && draftGraphValidation.errors.length > 0) {
			toast.error(
				'El grafo tiene errores de coherencia',
				draftGraphValidation.errors[0]
			);
			return;
		}
		submitMode = mode;
		const formEl = document.getElementById('save-flow-form') as HTMLFormElement | null;
		if (!formEl) return;
		formEl.action = mode === 'publish' ? '?/publishFlow' : '?/saveFlow';
		formEl.requestSubmit();
	}

	$effect.pre(() => {
		if (selectedFlow) {
			const updatedKey = String(selectedFlow.updatedAt ?? '');
			if (selectedFlow.id !== lastLoadedFlowId || updatedKey !== lastLoadedUpdatedAt) {
				if (autoSaveTimer) {
					clearTimeout(autoSaveTimer);
					autoSaveTimer = null;
				}
				lastLoadedFlowId = selectedFlow.id;
				lastLoadedUpdatedAt = updatedKey;
				selectedFlowId = selectedFlow.id;
				draftName = selectedFlow.name;
				draftDescription = selectedFlow.description ?? '';
				draftIsDefault = selectedFlow.isDefault;
				draftIsActive = selectedFlow.isActive;
				draftInitialStateId = selectedFlow.initialStateId;
				draftStates = structuredClone($state.snapshot(selectedFlow.states));
				lastSavedSnapshot = buildDraftSnapshot(
					selectedFlow.name,
					selectedFlow.description ?? '',
					selectedFlow.isDefault,
					selectedFlow.isActive,
					selectedFlow.initialStateId,
					$state.snapshot(selectedFlow.states)
				);
				autoSaveStatus = 'idle';
			}
		}
	});

	async function performAutoSave(snapshotToSave: string) {
		if (!selectedFlow) return;
		const flowIdToSave = selectedFlow.id;
		const trimmedName = draftName.trim();
		if (!trimmedName || draftStates.length === 0) return;

		autoSaveStatus = 'saving';
		try {
			const formData = new FormData();
			formData.set('businessId', data.activeBusiness.id);
			formData.set('flowId', flowIdToSave);
			formData.set('name', trimmedName);
			formData.set('description', draftDescription);
			formData.set('isDefault', draftIsDefault ? 'true' : 'false');
			formData.set('isActive', draftIsActive ? 'true' : 'false');
			formData.set('initialStateId', draftInitialStateId);
			formData.set('statesJson', JSON.stringify($state.snapshot(draftStates)));

			const res = await fetch('?/saveFlow', {
				method: 'POST',
				headers: { accept: 'application/json' },
				body: formData
			});
			if (!res.ok) {
				autoSaveStatus = 'error';
				return;
			}
			const payload = await res.json().catch(() => null);
			if (payload?.type === 'failure' || payload?.type === 'error') {
				autoSaveStatus = 'error';
				return;
			}
			if (selectedFlow?.id === flowIdToSave) {
				const defaultChanged = draftIsDefault !== selectedFlow.isDefault;
				lastSavedSnapshot = snapshotToSave;
				autoSaveStatus = 'saved';
				if (defaultChanged) {
					void invalidateAll();
				}
			}
		} catch {
			if (selectedFlow?.id === flowIdToSave) {
				autoSaveStatus = 'error';
			}
		}
	}

	$effect(() => {
		const snap = currentDraftSnapshot;
		const saved = lastSavedSnapshot;
		if (!selectedFlow || !saved || snap === saved || isSaving || isReverting) return;

		if (autoSaveTimer) clearTimeout(autoSaveTimer);
		autoSaveTimer = setTimeout(() => {
			autoSaveTimer = null;
			void performAutoSave(snap);
		}, 800);

		return () => {
			if (autoSaveTimer) {
				clearTimeout(autoSaveTimer);
				autoSaveTimer = null;
			}
		};
	});

	function addState() {
		const idx = draftStates.length + 1;
		const id = `state_${Date.now().toString(36)}`;
		const lastState = draftStates[draftStates.length - 1];
		const nextPos = lastState?.position
			? { x: lastState.position.x, y: lastState.position.y + 360 }
			: { x: 80, y: (idx - 1) * 360 + 40 };
		draftStates = [
			...draftStates,
			{
				id,
				name: `${idx}. Nuevo Paso`,
				objective: 'Define el objetivo que debe cumplir el agente en este estado.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: ['get_catalog', 'get_business_info'],
				transitions: [],
				position: nextPos
			}
		];
		if (!draftInitialStateId) {
			draftInitialStateId = id;
		}
		return id;
	}

	function removeState(stateId: string) {
		if (draftStates.length <= 1) return;
		draftStates = draftStates
			.filter((s) => s.id !== stateId)
			.map((s) => ({
				...s,
				transitions: s.transitions.filter(
					(t) => !(t.targetType === 'state' && t.targetId === stateId)
				)
			}));
		if (draftInitialStateId === stateId && draftStates[0]) {
			draftInitialStateId = draftStates[0].id;
		}
	}

	function toggleStateTool(stateIdx: number, toolId: AgentFlowToolId) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const exists = target.allowedTools.includes(toolId);
		target.allowedTools = exists
			? target.allowedTools.filter((t) => t !== toolId)
			: [...target.allowedTools, toolId];
	}

	function toggleStateProduct(stateIdx: number, productId: string) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const exists = target.allowedProductIds.includes(productId);
		target.allowedProductIds = exists
			? target.allowedProductIds.filter((p) => p !== productId)
			: [...target.allowedProductIds, productId];
	}

	function addTransition(stateIdx: number) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const otherState = draftStates.find((s) => s.id !== target.id) ?? draftStates[0];
		target.transitions = [
			...target.transitions,
			{
				id: `tr_${Date.now().toString(36)}_${target.transitions.length}`,
				when: 'Cuando se complete el objetivo de este paso.',
				targetType: 'state',
				targetId: otherState?.id ?? target.id
			}
		];
	}

	function removeTransition(stateIdx: number, trIdx: number) {
		const target = draftStates[stateIdx];
		if (!target) return;
		target.transitions = target.transitions.filter((_, i) => i !== trIdx);
	}

	function encodeTransitionTarget(targetType: 'state' | 'flow', targetId: string): string {
		return `${targetType}:${targetId}`;
	}

	function updateTransitionTarget(stateIdx: number, trIdx: number, encoded: string) {
		const target = draftStates[stateIdx]?.transitions[trIdx];
		if (!target) return;
		const sep = encoded.indexOf(':');
		if (sep <= 0) return;
		const tType = encoded.slice(0, sep) === 'flow' ? 'flow' : 'state';
		const tId = encoded.slice(sep + 1);
		target.targetType = tType;
		target.targetId = tId;
	}
</script>

<svelte:head>
	<title>Agentes y Flujos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="messages"
	title="Agentes y Flujos"
	description="Configura máquinas de estados para controlar objetivos, catálogo, tools y saltos condicionales de tu bot"
	fullBleed={activeTab === 'flows' && flowViewMode === 'graph' && data.flows.length > 0}
>
	{#snippet headerActions()}
		<div class="flex items-center gap-1.5 sm:gap-2">
			<Button
				type="button"
				size="sm"
				variant="secondary"
				class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
				onclick={() => (showTestDrawer = true)}
			>
				<Play class="size-3.5" />
				<span class="hidden sm:inline">Probar Agente</span>
				<span class="sm:hidden">Probar</span>
			</Button>
			{#if activeTab === 'flows'}
				<Button
					type="button"
					size="sm"
					variant="outline"
					class="h-9 sm:h-8 gap-1.5 text-xs cursor-pointer"
					onclick={openNewFlowModal}
				>
					<Plus class="size-3.5" />
					<span class="hidden sm:inline">Nuevo flujo</span>
					<span class="sm:hidden">Nuevo</span>
				</Button>
			{/if}
		</div>
	{/snippet}

	<div class={activeTab === 'flows' && flowViewMode === 'graph' && data.flows.length > 0 ? 'flex flex-1 min-h-0 flex-col gap-2 p-2 sm:p-3 overflow-hidden' : 'space-y-4'}>
	<!-- Tabs internos accesibles en Mobile y Desktop: Flujos | Config del Bot -->
	<div class="shrink-0 flex flex-wrap items-center justify-between gap-2">
		<div class="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5 w-full sm:w-auto">
			<button
				type="button"
				onclick={() => switchAgentTab('flows')}
				class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'flows'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Workflow class="size-3.5" />
				<span>Flujos ({data.flows.length})</span>
			</button>
			<button
				type="button"
				onclick={() => switchAgentTab('personality')}
				class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeTab === 'personality'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Bot class="size-3.5" />
				<span>Config del Bot</span>
			</button>
		</div>

		{#if activeTab === 'flows' && selectedFlow}
			<div class="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5">
				<button
					type="button"
					onclick={() => setFlowViewMode('list')}
					class="inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'list'
						? 'bg-background text-foreground shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<List class="size-3.5" />
					<span>Lista</span>
				</button>
				<button
					type="button"
					onclick={() => setFlowViewMode('graph')}
					class="inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'graph'
						? 'bg-background text-foreground shadow-2xs'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<Workflow class="size-3.5" />
					<span>Mapa</span>
				</button>
			</div>
		{/if}
	</div>

	{#if activeTab === 'flows' && selectedFlow}
	<!-- Barra superior compacta de flujo -->
	<div class="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-2.5 py-2 sm:py-1.5 shadow-2xs">
		<div class="flex flex-wrap items-center gap-1.5 min-w-0">
				<div
					role="tablist"
					aria-label="Flujos del agente"
					class="flex items-center gap-1 overflow-x-auto max-w-full rounded-lg border border-border bg-muted/30 p-0.5"
				>
					{#each data.flows as flow (flow.id)}
						{@const isSelected = flow.id === selectedFlow.id}
						{@const hasDraft = isSelected
							? hasAnyUnpublishedChanges
							: hasUnpublishedFlowChanges(flow)}
						<button
							type="button"
							role="tab"
							aria-selected={isSelected}
							onclick={() => selectFlow(flow.id)}
							class="inline-flex h-8 sm:h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors cursor-pointer {isSelected
								? 'bg-background font-bold text-foreground shadow-2xs'
								: 'font-medium text-muted-foreground hover:text-foreground hover:bg-background/50'}"
						>
							{#if flow.id === resolvedMainFlowId}
								<Star class="size-3 shrink-0 fill-amber-500 text-amber-500" />
							{/if}
							<span class="max-w-[160px] truncate">{flow.name}</span>
							{#if hasDraft}
								<span
									class="size-1.5 shrink-0 rounded-full bg-amber-500"
									title="Cambios sin publicar"
								></span>
							{/if}
						</button>
					{/each}
				</div>

				<Button
					type="button"
					size="sm"
					variant="outline"
					onclick={() => {
						if (!draftIsDefault) draftIsDefault = true;
					}}
					title={draftIsDefault
						? 'Este es el flujo principal (punto de entrada y reinicio). Para cambiarlo, marcá otro flujo como Inicial.'
						: 'Marcar este flujo como principal (inicio de conversaciones y reinicios)'}
					class="h-8 gap-1 px-2 text-xs cursor-pointer {draftIsDefault
						? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
						: 'text-muted-foreground'}"
				>
					<Star class="size-3.5 {draftIsDefault ? 'fill-current' : ''}" />
					<span class="hidden md:inline">Inicial</span>
				</Button>

				<Button
					type="button"
					size="sm"
					variant={showFlowSettings ? 'secondary' : 'ghost'}
					class="h-8 gap-1 px-2 text-xs cursor-pointer"
					onclick={() => (showFlowSettings = !showFlowSettings)}
					title="Configurar nombre, descripción o eliminar"
				>
					<SlidersHorizontal class="size-3.5" />
					<span class="hidden lg:inline">Config</span>
				</Button>
		</div>

			<div class="flex flex-wrap items-center gap-1.5">
				{#if autoSaveStatus === 'saving'}
					<span class="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-muted-foreground">
						<Loader2 class="size-3 animate-spin" />
						<span>Guardando...</span>
					</span>
				{:else if autoSaveStatus === 'saved'}
					<span class="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
						<Check class="size-3" />
						<span>Guardado</span>
					</span>
				{:else if autoSaveStatus === 'error'}
					<button
						type="button"
						onclick={() => void performAutoSave(currentDraftSnapshot)}
						class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10 cursor-pointer"
						title="Error al guardar borrador. Clic para reintentar."
					>
						<AlertTriangle class="size-3" />
						<span>Error al guardar</span>
					</button>
				{/if}

				{#if hasAnyUnpublishedChanges}
					<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
						Sin publicar
					</Badge>
				{:else}
					<Badge variant="outline" class="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
						Publicado
					</Badge>
				{/if}

				{#if hasPublishedVersion && hasAnyUnpublishedChanges}
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={isSaving || isReverting}
						class="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
						onclick={() => (showRevertModal = true)}
						title="Descartar cambios del borrador y volver a la versión publicada"
					>
						<RotateCcw class="size-3.5" />
						<span class="hidden sm:inline">Volver al publicado</span>
					</Button>
				{/if}

				<Button
					type="button"
					size="sm"
					disabled={isSaving || isReverting}
					class="h-8 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
					onclick={() => submitFlowForm('publish')}
				>
					<Rocket class="size-3.5" />
					<span>{isSaving && submitMode === 'publish' ? 'Publicando...' : 'Publicar'}</span>
				</Button>
			</div>
	</div>
	{/if}

	{#if activeTab === 'personality'}
		<Card class="border-border shadow-xs max-w-3xl">
			<CardHeader class="p-4 sm:p-5 pb-4 border-b border-border/60">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="space-y-0.5">
						<CardTitle class="text-base font-bold">Personalidad y Reglas del Agente</CardTitle>
						<CardDescription class="text-xs">
							Configura cómo habla el bot, si usa emojis, datos de seña/pago y tiempo de respuesta.
						</CardDescription>
					</div>
					<label class="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2 sm:py-1.5 text-xs font-semibold cursor-pointer">
						<input type="checkbox" bind:checked={botEnabled} class="size-4 accent-primary" />
						<span>{botEnabled ? 'Bot Encendido' : 'Bot Pausado'}</span>
					</label>
				</div>
			</CardHeader>
			<CardContent class="p-4 sm:p-5 space-y-5 text-xs">
				<div class="space-y-2">
					<div class="flex items-center justify-between">
						<Label class="text-xs font-semibold">Tono de conversación</Label>
						<Badge variant="outline" class="text-[11px]">{TONE_LABELS[toneLevel]}</Badge>
					</div>
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
						{#each ([1, 2, 3, 4] as BotToneLevel[]) as lvl (lvl)}
							<button
								type="button"
								onclick={() => (toneLevel = lvl)}
								class="rounded-xl border px-3 py-2.5 sm:py-2 text-left text-xs sm:text-[11px] font-semibold transition-all cursor-pointer {toneLevel === lvl
									? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/30'
									: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
							>
								{lvl}. {lvl === 1 ? 'Amigable' : lvl === 2 ? 'Natural' : lvl === 3 ? 'Neutral' : 'Formal'}
							</button>
						{/each}
					</div>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<label class="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5 cursor-pointer">
						<input type="checkbox" bind:checked={useEmojis} class="mt-0.5 size-4 accent-primary" />
						<div class="space-y-0.5">
							<span class="block font-semibold text-foreground">Usar emojis e íconos</span>
							<span class="block text-[11px] text-muted-foreground">
								Permite emojis sutiles en las respuestas del bot.
							</span>
						</div>
					</label>

					<div class="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3.5">
						<div class="flex items-center justify-between">
							<Label for="agent-delay" class="text-xs font-semibold">Tiempo de respuesta (seg)</Label>
							<span class="font-mono font-bold text-foreground">{responseDelaySeconds}s</span>
						</div>
						<input
							id="agent-delay"
							type="range"
							min={BOT_RESPONSE_DELAY_MIN_SECONDS}
							max="15"
							step="1"
							bind:value={responseDelaySeconds}
							class="w-full accent-primary cursor-pointer"
						/>
					</div>
				</div>

				<!-- Pausa automática y derivación a atención humana -->
				<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
					<div class="space-y-1.5">
						<div class="flex items-center justify-between gap-2">
							<Label class="text-xs font-semibold">Pausa automática al responder a mano</Label>
							<span class="font-mono text-xs font-bold text-foreground">
								{manualReplyPauseMinutes === 0 ? 'Desactivada' : `${manualReplyPauseMinutes} min`}
							</span>
						</div>
						<div class="flex flex-wrap gap-1.5">
							{#each [0, 15, 30, 60, 120] as mins}
								<button
									type="button"
									onclick={() => (manualReplyPauseMinutes = mins)}
									class="h-8 sm:h-7 rounded-lg border px-2.5 text-xs sm:text-[11px] font-medium transition-colors cursor-pointer {manualReplyPauseMinutes === mins
										? 'border-primary bg-primary/15 text-primary font-semibold'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
								>
									{mins === 0 ? 'Desactivada' : `${mins} min`}
								</button>
							{/each}
						</div>
						<p class="text-[11px] text-muted-foreground">
							Cuando envías un mensaje manual en un chat, el bot se pausa temporalmente para no interrumpir y se reanuda solo.
						</p>
					</div>

					<label class="flex items-start gap-2.5 border-t border-border/60 pt-2.5 text-xs cursor-pointer">
						<input type="checkbox" bind:checked={pauseOnHumanAttention} class="mt-0.5 size-4 accent-primary" />
						<div class="space-y-0.5">
							<span class="block font-semibold text-foreground">Pausar bot automáticamente al derivar a atención humana</span>
							<span class="block text-[11px] text-muted-foreground">
								Si está desactivado, el bot solo te notifica y sigue contestando hasta que vos intervengas o pauses el chat.
							</span>
						</div>
					</label>
				</div>

				<!-- Adjuntos permitidos y duración máxima de audio -->
				<div class="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
					<span class="block text-xs font-semibold text-foreground">Adjuntos permitidos</span>
					<div class="grid grid-cols-3 gap-2">
						<label class="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-2.5 sm:py-2 cursor-pointer">
							<span class="text-xs font-medium text-foreground">Audios</span>
							<input type="checkbox" bind:checked={allowAudio} class="size-4 sm:size-3.5 rounded accent-primary" />
						</label>
						<label class="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-2.5 sm:py-2 cursor-pointer">
							<span class="text-xs font-medium text-foreground">Imágenes</span>
							<input type="checkbox" bind:checked={allowImages} class="size-4 sm:size-3.5 rounded accent-primary" />
						</label>
						<label class="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-2.5 sm:py-2 cursor-pointer">
							<span class="text-xs font-medium text-foreground">Videos</span>
							<input type="checkbox" bind:checked={allowVideos} class="size-4 sm:size-3.5 rounded accent-primary" />
						</label>
					</div>

					{#if allowAudio}
						<div class="space-y-1.5 pt-1 border-t border-border/60">
							<div class="flex items-center justify-between">
								<Label for="agent-max-audio" class="text-[11px] font-semibold text-muted-foreground">
									Duración máxima de audio
								</Label>
								<span class="font-mono text-xs font-bold text-foreground">
									{maxAudioDurationSeconds >= 60 && maxAudioDurationSeconds % 60 === 0
										? `${maxAudioDurationSeconds / 60} min`
										: `${maxAudioDurationSeconds} seg`}
								</span>
							</div>
							<div class="flex flex-wrap items-center gap-2">
								<Input
									id="agent-max-audio"
									type="number"
									min="5"
									max="300"
									step="5"
									value={String(maxAudioDurationSeconds)}
									oninput={(e) => {
										const v = Number(e.currentTarget.value);
										if (Number.isFinite(v) && v >= 5) {
											maxAudioDurationSeconds = normalizeMaxAudioDurationSeconds(v);
										}
									}}
									class="h-10 sm:h-8 w-22 text-base sm:text-xs font-mono"
								/>
								<div class="flex flex-wrap gap-1.5">
									{#each [
										{ label: '15s', sec: 15 },
										{ label: '30s', sec: 30 },
										{ label: '1m', sec: 60 },
										{ label: '2m', sec: 120 },
										{ label: '5m', sec: 300 }
									] as preset (preset.sec)}
										<button
											type="button"
											onclick={() => (maxAudioDurationSeconds = preset.sec)}
											class="h-8 sm:h-6 rounded border px-2.5 sm:px-2 text-xs sm:text-[10px] font-medium transition-colors cursor-pointer {maxAudioDurationSeconds === preset.sec
												? 'border-primary bg-primary/15 text-primary font-semibold'
												: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
										>
											{preset.label}
										</button>
									{/each}
								</div>
							</div>
						</div>
					{/if}
				</div>

				<div class="space-y-1.5">
					<Label for="agent-payment" class="text-xs font-semibold">Datos de pago o seña (opcional)</Label>
					<Input
						id="agent-payment"
						bind:value={paymentInstructions}
						placeholder="Ej. Alias: mipasteleria.mp · Seña del 50%"
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="agent-rules" class="text-xs font-semibold">Reglas globales adicionales (opcional)</Label>
					<textarea
						id="agent-rules"
						bind:value={customRules}
						rows="3"
						class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
						placeholder="Ej. Pedidos personalizados requieren 48 hs de anticipación."
					></textarea>
				</div>

				<div class="flex justify-end pt-2">
					<Button type="button" onclick={savePersonality} disabled={isSavingPersonality} class="h-10 sm:h-9 w-full sm:w-auto gap-1.5 cursor-pointer">
						<Check class="size-4" />
						<span>{isSavingPersonality ? 'Guardando...' : 'Guardar Personalidad'}</span>
					</Button>
				</div>
			</CardContent>
		</Card>
	{:else if data.flows.length === 0}
		<Card class="border-border shadow-xs">
			<CardContent class="flex flex-col items-center justify-center py-14 text-center space-y-4">
				<div class="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
					<Bot class="size-7" />
				</div>
				<div class="max-w-md space-y-1.5">
					<h2 class="text-lg font-bold text-foreground">Crea tu primer flujo de agente</h2>
					<p class="text-xs text-muted-foreground leading-relaxed">
						Define paso a paso qué objetivo tiene el bot en cada etapa, qué productos puede ofrecer,
						qué herramientas usar y cuándo saltar a otro estado o flujo. Mientras no haya flujos activos,
						el bot sigue funcionando con su comportamiento estándar.
					</p>
				</div>
				<div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
					<form method="POST" action="?/createFlow" use:enhance>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="mode" value="blank" />
						<Button type="submit" class="gap-1.5 cursor-pointer">
							<Sparkles class="size-4" />
							<span>Crear Nuevo Flujo</span>
						</Button>
					</form>
				</div>
			</CardContent>
		</Card>
	{:else}
		<div class="flex flex-1 min-h-0 flex-col gap-2">
			{#if selectedFlow}
				<div class="flex flex-1 min-h-0 flex-col gap-2">
					<!-- Panel colapsable de Configuración y Acciones del Flujo (siempre visible sin recortes) -->
					{#if showFlowSettings}
						<Card class="border-border shadow-xs shrink-0 max-h-[50dvh] overflow-y-auto">
							<CardHeader class="p-4 pb-3 border-b border-border/60">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										<Bot class="size-4.5 text-primary" />
										<CardTitle class="text-sm sm:text-base font-bold">Configuración del Flujo</CardTitle>
									</div>
									<div class="flex flex-wrap items-center gap-2">
										<label class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs font-medium cursor-pointer">
											<input
												type="checkbox"
												bind:checked={draftIsDefault}
												class="size-4 accent-amber-500"
											/>
											<span>Flujo inicial</span>
										</label>
										<Button
											type="button"
											variant="ghost"
											size="icon"
											class="size-8"
											onclick={() => (showFlowSettings = false)}
											aria-label="Cerrar configuración"
										>
											<X class="size-4" />
										</Button>
									</div>
								</div>
							</CardHeader>
							<CardContent class="p-4 space-y-4">
								<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
									<div class="space-y-1.5">
										<Label for="flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
										<Input
											id="flow-name"
											bind:value={draftName}
											class="h-10 sm:h-9 text-base sm:text-sm font-medium"
											required
										/>
									</div>
									<div class="space-y-1.5">
										<Label for="flow-initial-state" class="text-xs font-semibold">Estado inicial</Label>
										<select
											id="flow-initial-state"
											bind:value={draftInitialStateId}
											class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs shadow-2xs"
										>
											{#each draftStates as st (st.id)}
												<option value={st.id}>{st.name}</option>
											{/each}
										</select>
									</div>
									<div class="sm:col-span-2 space-y-1.5">
										<Label for="flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
										<Input
											id="flow-desc"
											bind:value={draftDescription}
											placeholder="Ej. Flujo principal para pedidos estándar y consultas"
											class="h-10 sm:h-9 text-base sm:text-xs"
										/>
									</div>
								</div>

								<!-- Acciones del flujo integradas en la tarjeta para evitar recortes por overflow-hidden -->
								<div class="flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-3">
									{#if hasSavedDraftPendingPublish}
										<form method="POST" action="?/discardDraft" use:enhance>
											<input type="hidden" name="businessId" value={data.activeBusiness.id} />
											<input type="hidden" name="flowId" value={selectedFlow.id} />
											<HoldConfirmButton
												submit
												variant="ghost"
												size="sm"
												durationMs={1000}
												hintLabel="Mantené..."
												class="h-9 sm:h-8 text-xs text-muted-foreground hover:text-destructive gap-1.5"
												title="Mantené presionado para descartar el borrador"
											>
												<RotateCcw class="size-3.5" />
												<span>Descartar borrador</span>
											</HoldConfirmButton>
										</form>
									{/if}
									<form method="POST" action="?/duplicateFlow" use:enhance>
										<input type="hidden" name="businessId" value={data.activeBusiness.id} />
										<input type="hidden" name="flowId" value={selectedFlow.id} />
										<Button
											type="submit"
											variant="outline"
											size="sm"
											class="h-9 sm:h-8 text-xs gap-1.5 cursor-pointer"
										>
											<Copy class="size-3.5" />
											<span>Duplicar flujo</span>
										</Button>
									</form>

									<form
										method="POST"
										action="?/deleteFlow"
										use:enhance={() => {
											isDeletingFlow = true;
											return async ({ result, update }) => {
												await update();
												isDeletingFlow = false;
												if (result.type === 'success') {
													showFlowSettings = false;
												}
											};
										}}
									>
										<input type="hidden" name="businessId" value={data.activeBusiness.id} />
										<input type="hidden" name="flowId" value={selectedFlow.id} />
										<HoldConfirmButton
											submit
											variant="ghost"
											size="sm"
											disabled={isDeletingFlow}
											loading={isDeletingFlow}
											class="h-9 sm:h-8 text-xs gap-1.5"
											title="Mantené presionado para eliminar este flujo y sus estados"
										>
											<Trash2 class="size-3.5" />
											<span>{isDeletingFlow ? 'Eliminando...' : 'Eliminar flujo'}</span>
										</HoldConfirmButton>
									</form>
								</div>
							</CardContent>
						</Card>
					{/if}

					<form
						id="save-flow-form"
						method="POST"
						action="?/saveFlow"
						use:enhance={() => {
							isSaving = true;
							return async ({ update }) => {
								await update({ reset: false });
								isSaving = false;
							};
						}}
						class="flex flex-1 min-h-0 flex-col gap-2"
					>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="flowId" value={selectedFlow.id} />
						<input type="hidden" name="name" value={draftName} />
						<input type="hidden" name="description" value={draftDescription} />
						<input type="hidden" name="isDefault" value={draftIsDefault ? 'true' : 'false'} />
						<input type="hidden" name="isActive" value="true" />
						<input type="hidden" name="initialStateId" value={draftInitialStateId} />
						<input type="hidden" name="statesJson" value={JSON.stringify(draftStates)} />

						{#if flowViewMode === 'graph'}
							<AgentFlowCanvas
								flowId={selectedFlow.id}
								businessId={data.activeBusiness.id}
								bind:states={draftStates}
								bind:initialStateId={draftInitialStateId}
								otherFlows={data.flows.filter((f) => f.id !== selectedFlow.id)}
								salesProducts={data.salesProducts}
								{notificationTopics}
								onTopicCreated={(created) => {
									notificationTopics = [...notificationTopics, created];
								}}
								onAddState={addState}
								onRemoveState={removeState}
							/>
						{:else}
							<!-- Vista de Lista optimizada para mobile y edición rápida -->
							<div class="space-y-3 pb-6">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<p class="text-xs text-muted-foreground">
										Edita cada estado y sus saltos en orden. Los cambios se guardan automáticamente en borrador.
									</p>
									<Button
										type="button"
										size="sm"
										variant="outline"
										class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
										onclick={() => addState()}
									>
										<Plus class="size-3.5" />
										<span>Agregar estado</span>
									</Button>
								</div>

								{#each draftStates as st, sIdx (st.id)}
									{@const isStart = st.id === draftInitialStateId}
									<Card class="border-border shadow-2xs {st.enabled === false ? 'opacity-65' : ''}">
										<CardHeader class="p-4 pb-3 border-b border-border/60">
											<div class="flex flex-wrap items-center justify-between gap-2">
												<div class="flex items-center gap-2 min-w-0 flex-1">
													{#if isStart}
														<Badge variant="default" class="text-[10px] shrink-0">Inicio</Badge>
													{:else}
														<button
															type="button"
															onclick={() => (draftInitialStateId = st.id)}
															class="rounded-md border border-border px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary cursor-pointer shrink-0"
														>
															Marcar inicio
														</button>
													{/if}
													<Input
														bind:value={st.name}
														aria-label="Nombre del estado"
														class="h-9 sm:h-8 text-sm font-bold flex-1 min-w-[140px]"
													/>
												</div>

												{#if draftStates.length > 1}
													<HoldConfirmButton
														size="icon"
														variant="subtle"
														durationMs={900}
														class="size-9 sm:size-8 shrink-0"
														title="Mantené presionado para eliminar estado"
														aria-label="Eliminar estado"
														onConfirm={() => removeState(st.id)}
													>
														<Trash2 class="size-4 sm:size-3.5" />
													</HoldConfirmButton>
												{/if}
											</div>
										</CardHeader>
										<CardContent class="p-4 space-y-4 text-xs">
											<div class="space-y-1.5">
												<Label class="text-xs font-semibold">Objetivo e instrucciones</Label>
												<textarea
													bind:value={st.objective}
													rows="3"
													class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
													placeholder="Describe qué debe lograr el bot en este paso..."
												></textarea>
											</div>

											<div class="space-y-1.5">
												<Label class="text-xs font-semibold">Herramientas habilitadas ({st.allowedTools.length})</Label>
												<div class="flex flex-wrap gap-1.5">
													{#each AGENT_FLOW_TOOLS as toolId (toolId)}
														{@const enabled = st.allowedTools.includes(toolId)}
														<button
															type="button"
															onclick={() => toggleStateTool(sIdx, toolId)}
															class="h-8 sm:h-7 rounded-lg border px-2.5 text-xs sm:text-[11px] font-medium transition-colors cursor-pointer {enabled
																? 'border-primary bg-primary/15 text-primary font-semibold'
																: 'border-border bg-muted/20 text-muted-foreground hover:text-foreground'}"
														>
															{AGENT_FLOW_TOOL_LABELS[toolId] ?? toolId}
														</button>
													{/each}
												</div>
											</div>

											<div class="space-y-2 border-t border-border/60 pt-3">
												<div class="flex items-center justify-between gap-2">
													<Label class="text-xs font-semibold">Saltos / Transiciones ({st.transitions.length})</Label>
													<Button
														type="button"
														variant="outline"
														size="sm"
														class="h-8 sm:h-7 px-2.5 text-xs gap-1 cursor-pointer"
														onclick={() => addTransition(sIdx)}
													>
														<Plus class="size-3.5" />
														<span>Agregar salto</span>
													</Button>
												</div>

												{#if st.transitions.length === 0}
													<p class="text-[11px] text-muted-foreground italic">
														Sin transiciones de salida. El bot permanecerá en este estado.
													</p>
												{:else}
													<div class="space-y-2">
														{#each st.transitions as tr, tIdx (tr.id)}
															<div class="rounded-xl border border-border bg-muted/20 p-2.5 space-y-2">
																<div class="flex items-center gap-2">
																	<ArrowRight class="size-3.5 text-primary shrink-0" />
																	<select
																		aria-label="Destino de transición"
																		value={encodeTransitionTarget(tr.targetType, tr.targetId)}
																		onchange={(e) => updateTransitionTarget(sIdx, tIdx, e.currentTarget.value)}
																		class="h-9 sm:h-8 flex-1 rounded-md border border-input bg-background px-2 text-base sm:text-xs"
																	>
																		<optgroup label="Estados de este flujo">
																			{#each draftStates as targetSt (targetSt.id)}
																				<option value="state:{targetSt.id}">{targetSt.name}</option>
																			{/each}
																		</optgroup>
																		{#if data.flows.length > 1}
																			<optgroup label="Saltar a otro flujo">
																				{#each data.flows.filter((f) => f.id !== selectedFlow.id) as otherFlow (otherFlow.id)}
																					<option value="flow:{otherFlow.id}">Flujo: {otherFlow.name}</option>
																				{/each}
																			</optgroup>
																		{/if}
																	</select>
																	<Button
																		type="button"
																		size="icon"
																		variant="ghost"
																		class="size-9 sm:size-8 shrink-0 text-destructive hover:bg-destructive/10"
																		onclick={() => removeTransition(sIdx, tIdx)}
																		aria-label="Quitar transición"
																	>
																		<Trash2 class="size-4 sm:size-3.5" />
																	</Button>
																</div>
																<Input
																	bind:value={tr.when}
																	placeholder="Condición para saltar a este destino..."
																	class="h-9 sm:h-8 text-base sm:text-xs"
																/>
															</div>
														{/each}
													</div>
												{/if}
											</div>
										</CardContent>
									</Card>
								{/each}
							</div>
						{/if}
					</form>
				</div>
			{/if}
		</div>
	{/if}
	</div>

	<AgentTestDrawer
		bind:open={showTestDrawer}
		businessId={data.activeBusiness.id}
		defaultProvider={data.defaultAiProvider}
		flows={data.flows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault }))}
		initialFlowId={selectedFlow?.id ?? null}
		draftFlowOverride={selectedFlow
			? {
					id: selectedFlow.id,
					name: draftName,
					initialStateId: draftInitialStateId,
					states: draftStates
				}
			: null}
		hasUnsavedDraft={hasAnyUnpublishedChanges}
		onClose={() => (showTestDrawer = false)}
	/>

	{#if showNewFlowModal}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-label="Nuevo flujo"
			onclick={(e) => {
				if (e.target === e.currentTarget && !isCreatingFlow) showNewFlowModal = false;
			}}
		>
			<div class="w-full max-w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-4">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-base font-bold text-foreground">Nuevo flujo</h2>
					<button
						type="button"
						onclick={() => (showNewFlowModal = false)}
						class="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</button>
				</div>

				<form
					method="POST"
					action="?/createFlow"
					use:enhance={() => {
						isCreatingFlow = true;
						return async ({ update }) => {
							await update();
							isCreatingFlow = false;
							showNewFlowModal = false;
						};
					}}
					class="space-y-3.5 text-xs"
				>
					<input type="hidden" name="businessId" value={data.activeBusiness.id} />
					<input type="hidden" name="mode" value={newFlowMode} />

					{#if data.flows.length > 0}
						<div class="inline-flex w-full rounded-xl border border-border bg-background p-1 gap-1">
							<button
								type="button"
								onclick={() => (newFlowMode = 'blank')}
								class="flex-1 rounded-lg py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {newFlowMode === 'blank'
									? 'bg-primary text-primary-foreground font-semibold'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Desde cero
							</button>
							<button
								type="button"
								onclick={() => (newFlowMode = 'duplicate')}
								class="flex-1 rounded-lg py-2 sm:py-1.5 text-xs font-medium transition-colors cursor-pointer {newFlowMode === 'duplicate'
									? 'bg-primary text-primary-foreground font-semibold'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Duplicar existente
							</button>
						</div>
					{/if}

					{#if newFlowMode === 'duplicate' && data.flows.length > 0}
						<div class="space-y-1">
							<Label for="new-flow-source" class="text-xs font-semibold">Flujo a duplicar</Label>
							<select
								id="new-flow-source"
								name="sourceFlowId"
								bind:value={newFlowSourceId}
								class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs shadow-2xs"
								required
							>
								{#each data.flows as flow (flow.id)}
									<option value={flow.id}>{flow.name}</option>
								{/each}
							</select>
						</div>
					{/if}

					<div class="space-y-1">
						<Label for="new-flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
						<Input
							id="new-flow-name"
							name="name"
							bind:value={newFlowName}
							placeholder={newFlowMode === 'duplicate' ? 'Opcional (ej. Ventas Navidad)' : 'Ej. Flujo de Ventas'}
							required={newFlowMode !== 'duplicate'}
							class="h-10 sm:h-9 text-base sm:text-xs"
						/>
					</div>

					<div class="space-y-1">
						<Label for="new-flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
						<Input
							id="new-flow-desc"
							name="description"
							bind:value={newFlowDescription}
							placeholder="Ej. Atención para pedidos por encargo y consultas"
							class="h-10 sm:h-9 text-base sm:text-xs"
						/>
					</div>

					<div class="flex items-center justify-end gap-2 pt-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-8 text-xs cursor-pointer"
							onclick={() => (showNewFlowModal = false)}
						>
							Cancelar
						</Button>
						<Button
							type="submit"
							size="sm"
							disabled={isCreatingFlow}
							class="h-10 sm:h-8 text-xs font-semibold cursor-pointer"
						>
							{isCreatingFlow
								? 'Creando...'
								: newFlowMode === 'duplicate'
									? 'Duplicar flujo'
									: 'Crear flujo'}
						</Button>
					</div>
				</form>
			</div>
		</div>
	{/if}

	{#if showRevertModal && selectedFlow}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-label="Confirmar volver a la versión publicada"
			onclick={(e) => {
				if (e.target === e.currentTarget && !isReverting) showRevertModal = false;
			}}
		>
			<div class="w-full max-w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-xl space-y-4">
				<div class="flex items-start justify-between gap-2">
					<div class="flex items-center gap-2">
						<div class="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
							<RotateCcw class="size-4" />
						</div>
						<div>
							<h3 class="text-sm font-bold text-foreground">¿Volver a la versión publicada?</h3>
							<p class="text-[11px] text-muted-foreground">
								Flujo "{selectedFlow.name}"
							</p>
						</div>
					</div>
					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
						onclick={() => (showRevertModal = false)}
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</Button>
				</div>

				<p class="text-xs text-muted-foreground leading-relaxed">
					Se descartarán todos los cambios del borrador actual y el editor volverá exactamente a la última versión publicada en producción. Esta acción no se puede deshacer.
				</p>

				<form
					method="POST"
					action="?/discardDraft"
					use:enhance={() => {
						if (autoSaveTimer) {
							clearTimeout(autoSaveTimer);
							autoSaveTimer = null;
						}
						isReverting = true;
						return async ({ update }) => {
							await update();
							isReverting = false;
							showRevertModal = false;
						};
					}}
					class="flex items-center justify-end gap-2 pt-1"
				>
					<input type="hidden" name="businessId" value={data.activeBusiness.id} />
					<input type="hidden" name="flowId" value={selectedFlow.id} />
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-10 sm:h-8 text-xs cursor-pointer"
						disabled={isReverting}
						onclick={() => (showRevertModal = false)}
					>
						Cancelar
					</Button>
					<Button
						type="submit"
						size="sm"
						variant="destructive"
						disabled={isReverting}
						class="h-10 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
					>
						<RotateCcw class="size-3.5" />
						<span>{isReverting ? 'Restaurando...' : 'Sí, volver al publicado'}</span>
					</Button>
				</form>
			</div>
		</div>
	{/if}
</AppShell>
