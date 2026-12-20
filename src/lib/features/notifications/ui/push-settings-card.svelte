<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import Send from '@lucide/svelte/icons/send';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import { Button } from '#lib/components/ui/button';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic
	} from '../domain/notification-topic.entity';
	import { pushStore } from './push-notifications.svelte';

	let {
		businessId,
		topics = undefined
	}: {
		businessId?: string | null;
		topics?: NotificationTopic[];
	} = $props();

	let fetchedTopics = $state<NotificationTopic[]>([]);

	$effect(() => {
		void pushStore.init();
	});

	$effect(() => {
		if (topics !== undefined || !businessId) return;
		let cancelled = false;
		fetch(`/api/notifications/topics?businessId=${encodeURIComponent(businessId)}`)
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (!cancelled && data?.success && Array.isArray(data.topics)) {
					fetchedTopics = data.topics;
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	const effectiveTopics = $derived((topics ?? fetchedTopics).filter((t) => t.enabled));
</script>

<div class="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
				{#if pushStore.subscribed}
					<Bell class="size-5" />
				{:else}
					<BellOff class="size-5" />
				{/if}
			</div>

			<div class="space-y-0.5">
				<div class="flex flex-wrap items-center gap-2">
					<h4 class="text-sm font-bold text-foreground">Notificaciones Push</h4>
					{#if pushStore.loading}
						<span class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
							Verificando...
						</span>
					{:else if !pushStore.configured}
						<span class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
							Sin claves VAPID
						</span>
					{:else if pushStore.subscribed}
						<span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
							Activas
						</span>
					{:else if pushStore.permission === 'denied'}
						<span class="rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-bold text-destructive">
							Bloqueadas en el navegador
						</span>
					{/if}
				</div>

				<p class="text-xs text-muted-foreground">
					{#if pushStore.subscribed}
						Recibes alertas en este dispositivo aunque GiveOS esté cerrada ({pushStore.deviceCount}
						{pushStore.deviceCount === 1 ? 'dispositivo activo' : 'dispositivos activos'}).
					{:else}
						Activa alertas instantáneas en tu celular o PC cuando entren órdenes por confirmar o mensajes de clientes.
					{/if}
				</p>
			</div>
		</div>

		{#if !pushStore.loading && pushStore.configured && pushStore.supported && !pushStore.needsIosInstall}
			{#if pushStore.subscribed}
				<div class="flex w-full sm:w-auto flex-wrap items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={pushStore.testing || pushStore.busy}
						onclick={() => pushStore.sendTest(businessId)}
						class="h-9 sm:h-8 flex-1 sm:flex-initial gap-1.5 shadow-2xs cursor-pointer"
					>
						{#if pushStore.testing}
							<LoaderCircle class="size-3.5 animate-spin" />
						{:else}
							<Send class="size-3.5" />
						{/if}
						<span>Probar</span>
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={pushStore.busy}
						onclick={() => pushStore.disable()}
						class="h-9 sm:h-8 flex-1 sm:flex-initial gap-1.5 text-muted-foreground hover:text-destructive cursor-pointer"
					>
						<BellOff class="size-3.5" />
						<span>Desactivar</span>
					</Button>
				</div>
			{:else}
				<Button
					type="button"
					variant="default"
					size="sm"
					disabled={pushStore.busy || pushStore.permission === 'denied'}
					onclick={() => pushStore.enable()}
					class="h-10 sm:h-9 gap-1.5 shadow-2xs w-full sm:w-auto cursor-pointer"
				>
					{#if pushStore.busy}
						<LoaderCircle class="size-3.5 animate-spin" />
					{:else}
						<Bell class="size-3.5" />
					{/if}
					<span>Activar notificaciones</span>
				</Button>
			{/if}
		{/if}
	</div>

	{#if !pushStore.loading && pushStore.needsIosInstall}
		<div class="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
			<Smartphone class="mt-0.5 size-4 shrink-0 text-primary" />
			<p>
				En <strong class="text-foreground">iPhone / iPad</strong>, Apple requiere instalar GiveOS primero: toca
				<strong class="text-foreground">Compartir → Agregar a Inicio</strong> y abre la app desde tu pantalla de inicio para activar notificaciones.
			</p>
		</div>
	{:else if !pushStore.loading && !pushStore.configured}
		<div class="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
			Falta configurar las variables <code class="font-mono text-foreground">VAPID_PUBLIC_KEY</code> y
			<code class="font-mono text-foreground">VAPID_PRIVATE_KEY</code> en el entorno del servidor para activar Web Push.
		</div>
	{:else if pushStore.subscribed}
		<div class="grid grid-cols-1 gap-2.5 border-t border-border pt-4 sm:grid-cols-2">
			<button
				type="button"
				role="switch"
				aria-checked={pushStore.notifyOrders}
				onclick={() => pushStore.togglePreference('notifyOrders')}
				class="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-left transition-colors hover:bg-muted/30 cursor-pointer"
			>
				<div class="space-y-0.5">
					<p class="text-xs font-semibold text-foreground">Órdenes por confirmar</p>
					<p class="text-[11px] text-muted-foreground">Nuevos pedidos listos para aprobar</p>
				</div>
				<span
					class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors {pushStore.notifyOrders
						? 'bg-primary'
						: 'bg-muted-foreground/30'}"
				>
					<span
						class="inline-block size-3.5 transform rounded-full bg-background transition-transform {pushStore.notifyOrders
							? 'translate-x-4'
							: 'translate-x-1'}"
					></span>
				</span>
			</button>

			<button
				type="button"
				role="switch"
				aria-checked={pushStore.notifyMessages}
				onclick={() => pushStore.togglePreference('notifyMessages')}
				class="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-left transition-colors hover:bg-muted/30 cursor-pointer"
			>
				<div class="space-y-0.5">
					<p class="text-xs font-semibold text-foreground">Mensajes de clientes</p>
					<p class="text-[11px] text-muted-foreground">Alertas de WhatsApp entrantes</p>
				</div>
				<span
					class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors {pushStore.notifyMessages
						? 'bg-primary'
						: 'bg-muted-foreground/30'}"
				>
					<span
						class="inline-block size-3.5 transform rounded-full bg-background transition-transform {pushStore.notifyMessages
							? 'translate-x-4'
							: 'translate-x-1'}"
					></span>
				</span>
			</button>

			{#if pushStore.notifyMessages}
				<button
					type="button"
					role="switch"
					aria-checked={pushStore.notifyOnlyPausedMessages}
					onclick={() => pushStore.togglePreference('notifyOnlyPausedMessages')}
					class="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-left transition-colors hover:bg-muted/30 cursor-pointer sm:col-span-2"
				>
					<div class="space-y-0.5">
						<p class="text-xs font-semibold text-foreground">Solo chats pausados o atención humana</p>
						<p class="text-[11px] text-muted-foreground">
							Evita alertas mientras el bot responde solo; te notifica cuando un chat está pausado o pide ayuda humana
						</p>
					</div>
					<span
						class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors {pushStore.notifyOnlyPausedMessages
							? 'bg-primary'
							: 'bg-muted-foreground/30'}"
					>
						<span
							class="inline-block size-3.5 transform rounded-full bg-background transition-transform {pushStore.notifyOnlyPausedMessages
								? 'translate-x-4'
								: 'translate-x-1'}"
						></span>
					</span>
				</button>
			{/if}

			{#if effectiveTopics.length > 0}
				<div class="sm:col-span-2 space-y-2 border-t border-border/60 pt-3">
					<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						Alertas personalizadas en este dispositivo
					</p>
					<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
						{#each effectiveTopics as topic (topic.id)}
							{@const topicActive = pushStore.topicPreferences[topic.id] !== false}
							{@const colorStyle = NOTIFICATION_TOPIC_COLOR_STYLES[topic.color]}
							<button
								type="button"
								role="switch"
								aria-checked={topicActive}
								onclick={() => pushStore.toggleTopicPreference(topic.id)}
								class="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-background px-3 py-2 text-left transition-colors hover:bg-muted/30 cursor-pointer"
							>
								<div class="flex items-center gap-2 min-w-0">
									<span class="size-2.5 rounded-full shrink-0 {colorStyle.dot}"></span>
									<span class="text-xs font-medium text-foreground truncate">{topic.name}</span>
								</div>
								<span
									class="relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition-colors {topicActive
										? 'bg-primary'
										: 'bg-muted-foreground/30'}"
								>
									<span
										class="inline-block size-3 transform rounded-full bg-background transition-transform {topicActive
											? 'translate-x-4'
											: 'translate-x-0.5'}"
									></span>
								</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
