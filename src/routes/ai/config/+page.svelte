<script lang="ts">
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { buildTopicUsageMap, resolveDefaultFlow } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		BOT_RESPONSE_DELAY_MIN_SECONDS,
		normalizeBotResponseDelaySeconds,
		normalizeManualReplyPauseMinutes,
		normalizeMaxAudioDurationSeconds,
		type BotToneLevel
	} from '#lib/features/ai/domain/bot-config.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import AgentTestDrawer from '../_components/agent-test-drawer.svelte';
	import NotificationTopicsCard from '#lib/features/notifications/ui/notification-topics-card.svelte';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import DiagramFlowHorizontal from '#lib/components/icons/diagram-flow-horizontal.svelte';
	import Play from '@lucide/svelte/icons/play';
	import Check from '@lucide/svelte/icons/check';

	let { data }: PageProps = $props();

	let showTestDrawer = $state(false);
	let notificationTopics = $state<NotificationTopic[]>([]);
	$effect(() => {
		notificationTopics = data.notificationTopics ?? [];
	});

	const businessSuffix = $derived.by(() => {
		const b = page.url.searchParams.get('business');
		return b ? `?business=${encodeURIComponent(b)}` : '';
	});

	const resolvedMainFlowId = $derived(resolveDefaultFlow(data.flows)?.id ?? null);
	const usedTopicFlows = $derived(buildTopicUsageMap(data.flows));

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
</script>

<svelte:head>
	<title>Configuración del Bot — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="ai"
	title="Configuración del Bot"
	description="Configura cómo habla el bot, si usa emojis, datos de seña/pago y tiempo de respuesta"
	fullBleed={false}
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
		</div>
	{/snippet}

	<div class="space-y-4">
		<!-- Tabs internos: Flujos | Config del Bot -->
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5 w-full sm:w-auto">
				<a
					href={`/ai/flows${businessSuffix}`}
					class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors text-muted-foreground hover:text-foreground"
				>
					<DiagramFlowHorizontal class="size-3.5" />
					<span>Flujos ({data.flows.length})</span>
				</a>
				<a
					href={`/ai/config${businessSuffix}`}
					class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors bg-background text-foreground shadow-2xs"
				>
					<Bot class="size-3.5" />
					<span>Config del Bot</span>
				</a>
			</div>
		</div>

		<div class="grid gap-4 xl:grid-cols-2 items-start">
			<Card class="border-border shadow-xs">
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

			<NotificationTopicsCard
				businessId={data.activeBusiness.id}
				bind:topics={notificationTopics}
				{usedTopicFlows}
			/>
		</div>
	</div>

	<AgentTestDrawer
		bind:open={showTestDrawer}
		businessId={data.activeBusiness.id}
		defaultProvider={data.defaultAiProvider}
		flows={data.flows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault }))}
		initialFlowId={resolvedMainFlowId}
		onClose={() => (showTestDrawer = false)}
	/>
</AppShell>
