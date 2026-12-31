<script lang="ts">
	import BellRing from '@lucide/svelte/icons/bell-ring';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Save from '@lucide/svelte/icons/save';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
	import Lock from '@lucide/svelte/icons/lock';
	import { Button } from '#lib/components/ui/button';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Input } from '#lib/components/ui/input';
	import { toast } from '#lib/components/ui/toast';
	import {
		DEFAULT_NOTIFICATION_TOPICS,
		NOTIFICATION_TOPIC_COLORS,
		NOTIFICATION_TOPIC_COLOR_STYLES,
		slugifyTopicName,
		type NotificationTopic,
		type NotificationTopicColor,
		type NotificationTopicPriority
	} from '../domain/notification-topic.entity';

	let {
		businessId,
		topics = $bindable([]),
		usedTopicFlows = {}
	}: {
		businessId: string;
		topics: NotificationTopic[];
		usedTopicFlows?: Record<string, string[]>;
	} = $props();

	let isSaving = $state(false);
	let newName = $state('');
	let newColor = $state<NotificationTopicColor>('indigo');
	let newPriority = $state<NotificationTopicPriority>('normal');
	let newAllowAiTrigger = $state(false);
	let newDescription = $state('');

	async function persistTopics(nextTopics: NotificationTopic[], successMessage: string) {
		isSaving = true;
		try {
			const res = await fetch('/api/notifications/topics', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, topics: nextTopics })
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudieron guardar las notificaciones.');
			}
			topics = result.topics;
			toast.success('Notificaciones actualizadas', successMessage);
		} catch (err: any) {
			toast.error('Error', err?.message || 'No se pudieron guardar las notificaciones.');
		} finally {
			isSaving = false;
		}
	}

	function handleAddTopic() {
		const name = newName.trim();
		if (!name) return;
		const baseSlug = slugifyTopicName(name) || `topic-${Date.now()}`;
		let id = baseSlug;
		let suffix = 2;
		while (topics.some((t) => t.id === id)) {
			id = `${baseSlug}-${suffix++}`;
		}
		const created: NotificationTopic = {
			id,
			slug: baseSlug,
			name: name.slice(0, 60),
			color: newColor,
			priority: newPriority,
			...(newDescription.trim() ? { description: newDescription.trim().slice(0, 200) } : {}),
			allowAiTrigger: newAllowAiTrigger,
			enabled: true
		};
		const next = [...topics, created];
		newName = '';
		newDescription = '';
		newAllowAiTrigger = false;
		newPriority = 'normal';
		void persistTopics(next, `Se agregó la notificación "${created.name}".`);
	}

	function handleRemoveTopic(topicId: string) {
		const next = topics.filter((t) => t.id !== topicId);
		void persistTopics(next, 'Notificación eliminada.');
	}

	function updateTopicField(topicId: string, patch: Partial<NotificationTopic>) {
		topics = topics.map((t) => (t.id === topicId ? { ...t, ...patch } : t));
	}

	const missingDefaults = $derived(
		DEFAULT_NOTIFICATION_TOPICS.filter(
			(preset) => !topics.some((t) => t.id === preset.id || t.slug === preset.slug)
		)
	);

	function handleLoadDefaultExamples() {
		if (missingDefaults.length === 0) return;
		const next = [...topics, ...missingDefaults.map((t) => ({ ...t }))];
		void persistTopics(next, 'Se agregaron las notificaciones de ejemplo por defecto.');
	}
</script>

<div class="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
				<BellRing class="size-5" />
			</div>
			<div class="space-y-0.5">
				<h4 class="text-sm font-bold text-foreground">Notificaciones</h4>
				<p class="text-xs text-muted-foreground">
					Define notificaciones personalizadas para usar en los estados del flujo o desde el bot con IA.
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if missingDefaults.length > 0}
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={isSaving}
					onclick={handleLoadDefaultExamples}
					class="h-8 gap-1.5 text-xs cursor-pointer"
				>
					<WandSparkles class="size-3.5 text-indigo-500" />
					<span>Cargar ejemplos</span>
				</Button>
			{/if}
			<Button
				type="button"
				size="sm"
				variant="outline"
				disabled={isSaving}
				onclick={() => persistTopics(topics, 'Cambios guardados correctamente.')}
				class="h-8 gap-1.5 text-xs cursor-pointer"
			>
				{#if isSaving}
					<LoaderCircle class="size-3.5 animate-spin" />
				{:else}
					<Save class="size-3.5" />
				{/if}
				<span>Guardar cambios</span>
			</Button>
		</div>
	</div>

	<div class="space-y-2.5">
		{#if topics.length === 0}
			<div class="rounded-xl border border-dashed border-border bg-muted/20 p-5 text-center space-y-2">
				<p class="text-xs text-muted-foreground">
					No tienes alertas personalizadas configuradas. Crea una abajo o carga los ejemplos iniciales.
				</p>
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={isSaving}
					onclick={handleLoadDefaultExamples}
					class="h-8 gap-1.5 text-xs cursor-pointer"
				>
					<WandSparkles class="size-3.5 text-indigo-500" />
					<span>Cargar ejemplos por defecto</span>
				</Button>
			</div>
		{/if}
		{#each topics as topic (topic.id)}
			{@const colorStyle = NOTIFICATION_TOPIC_COLOR_STYLES[topic.color]}
			{@const usedInFlows = usedTopicFlows[topic.id] ?? []}
			{@const isLocked = usedInFlows.length > 0}
			<div class="rounded-xl border border-border bg-background/70 p-3 space-y-2.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2 min-w-0 flex-1">
						<span class="size-2.5 rounded-full shrink-0 {colorStyle.dot}"></span>
						<Input
							value={topic.name}
							oninput={(e) => updateTopicField(topic.id, { name: e.currentTarget.value })}
							class="h-8 text-xs font-semibold max-w-[220px]"
							placeholder="Nombre de la notificación"
						/>
						<select
							value={topic.priority}
							onchange={(e) =>
								updateTopicField(topic.id, {
									priority: e.currentTarget.value === 'high' ? 'high' : 'normal'
								})}
							class="h-8 rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground"
						>
							<option value="normal">Prioridad normal</option>
							<option value="high">Alta prioridad (sonido)</option>
						</select>
					</div>

					<div class="flex items-center gap-2">
						<label class="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground cursor-pointer">
							<input
								type="checkbox"
								checked={topic.allowAiTrigger === true}
								onchange={(e) =>
									updateTopicField(topic.id, { allowAiTrigger: e.currentTarget.checked })}
								class="size-3.5 accent-primary"
							/>
							<Sparkles class="size-3 text-amber-500" />
							<span>IA</span>
						</label>

						<label class="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground cursor-pointer">
							<input
								type="checkbox"
								checked={topic.enabled !== false}
								onchange={(e) => updateTopicField(topic.id, { enabled: e.currentTarget.checked })}
								class="size-3.5 accent-primary"
							/>
							<span>Activa</span>
						</label>

						{#if isLocked}
							<span
								class="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-muted/40 px-2 text-[10px] font-medium text-muted-foreground"
								title={`En uso en: ${usedInFlows.join(', ')}. Quitala del flujo antes de eliminarla.`}
							>
								<Lock class="size-3 shrink-0" />
								<span>En uso</span>
							</span>
						{:else}
							<HoldConfirmButton
								size="icon"
								variant="subtle"
								durationMs={1000}
								class="size-7"
								title="Mantené presionado para eliminar notificación"
								aria-label="Eliminar notificación"
								onConfirm={() => handleRemoveTopic(topic.id)}
							>
								<Trash2 class="size-3.5" />
							</HoldConfirmButton>
						{/if}
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-1.5">
						{#each NOTIFICATION_TOPIC_COLORS as c (c)}
							<button
								type="button"
								onclick={() => updateTopicField(topic.id, { color: c })}
								class="size-4 rounded-full transition-transform cursor-pointer {NOTIFICATION_TOPIC_COLOR_STYLES[c].dot} {topic.color === c
									? 'ring-2 ring-offset-2 ring-foreground scale-110'
									: 'opacity-60 hover:opacity-100'}"
								title={NOTIFICATION_TOPIC_COLOR_STYLES[c].label}
							></button>
						{/each}
					</div>

					{#if topic.allowAiTrigger}
						<Input
							value={topic.description ?? ''}
							oninput={(e) =>
								updateTopicField(topic.id, { description: e.currentTarget.value || undefined })}
							placeholder="Cuándo debe usarla la IA (ej. cliente pide descuento mayorista)"
							class="h-7 text-[11px] flex-1 min-w-[200px]"
						/>
					{/if}
				</div>
			</div>
		{/each}
	</div>

	<div class="rounded-xl border border-dashed border-border bg-muted/20 p-3 space-y-2.5">
		<div class="text-xs font-semibold text-foreground">Nueva notificación</div>
		<div class="flex flex-wrap items-center gap-2">
			<Input
				bind:value={newName}
				placeholder="Ej. Presupuesto personalizado"
				class="h-8 text-xs flex-1 min-w-[180px]"
			/>
			<select
				bind:value={newPriority}
				class="h-8 rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground"
			>
				<option value="normal">Normal</option>
				<option value="high">Alta prioridad</option>
			</select>
			<div class="flex items-center gap-1.5 px-1">
				{#each NOTIFICATION_TOPIC_COLORS as c (c)}
					<button
						type="button"
						onclick={() => (newColor = c)}
						class="size-4 rounded-full cursor-pointer {NOTIFICATION_TOPIC_COLOR_STYLES[c].dot} {newColor === c
							? 'ring-2 ring-offset-2 ring-foreground scale-110'
							: 'opacity-60 hover:opacity-100'}"
						title={NOTIFICATION_TOPIC_COLOR_STYLES[c].label}
					></button>
				{/each}
			</div>
			<label class="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
				<input type="checkbox" bind:checked={newAllowAiTrigger} class="size-3.5 accent-primary" />
				<span>Permitir IA</span>
			</label>
			<Button
				type="button"
				size="sm"
				disabled={isSaving || !newName.trim()}
				onclick={handleAddTopic}
				class="h-8 gap-1 text-xs cursor-pointer"
			>
				<Plus class="size-3.5" />
				<span>Agregar</span>
			</Button>
		</div>
		{#if newAllowAiTrigger}
			<Input
				bind:value={newDescription}
				placeholder="Descripción corta para que la IA sepa cuándo disparar esta alerta"
				class="h-7 text-[11px]"
			/>
		{/if}
	</div>
</div>
