<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import PushSettingsCard from '#lib/features/notifications/ui/push-settings-card.svelte';
	import NotificationTopicsCard from '#lib/features/notifications/ui/notification-topics-card.svelte';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { buildStorefrontUrl, PUBLIC_ROOT_DOMAIN } from '#lib/utils/tenant-host';
	import { pwaStore } from '#lib/pwa.svelte';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Globe from '@lucide/svelte/icons/globe';
	import Copy from '@lucide/svelte/icons/copy';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Palette from '@lucide/svelte/icons/palette';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Download from '@lucide/svelte/icons/download';

	let {
		businessId,
		businessSlug,
		notificationTopics = $bindable<NotificationTopic[]>([])
	}: {
		businessId: string;
		businessSlug: string | null;
		notificationTopics?: NotificationTopic[];
	} = $props();
</script>

<!-- Página Pública, Instalación PWA y Sistema de Diseño UI -->
{#if businessSlug}
	{@const publicHref = buildStorefrontUrl(businessSlug, page.url.origin)}
	{@const canonicalDisplay = `https://${businessSlug}.${PUBLIC_ROOT_DOMAIN}`}
	<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
				<Globe class="size-5" />
			</div>
			<div class="space-y-0.5">
				<h4 class="text-sm font-bold text-foreground">Página Pública de tu Tienda</h4>
				<p class="font-mono text-xs text-muted-foreground break-all">
					{canonicalDisplay}
				</p>
			</div>
		</div>
		<div class="flex w-full sm:w-auto flex-wrap items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={async () => {
					try {
						await navigator.clipboard.writeText(canonicalDisplay);
						toast.success('Enlace copiado', canonicalDisplay);
					} catch {
						toast.info('Tu enlace público', canonicalDisplay);
					}
				}}
				class="flex-1 sm:flex-initial gap-1.5 shadow-2xs"
			>
				<Copy class="size-3.5" />
				<span>Copiar enlace</span>
			</Button>
			<Button
				href={publicHref}
				target="_blank"
				rel="noopener noreferrer"
				variant="default"
				size="sm"
				class="flex-1 sm:flex-initial gap-1.5 shadow-2xs"
			>
				<span>Ver página</span>
				<ExternalLink class="size-3.5" />
			</Button>
		</div>
	</div>
{/if}

<NotificationTopicsCard {businessId} bind:topics={notificationTopics} />

<PushSettingsCard {businessId} topics={notificationTopics} />

<!-- Apariencia / Tema Claro y Oscuro -->
<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
	<div class="flex items-start gap-3">
		<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
			<Palette class="size-5" />
		</div>
		<div class="space-y-0.5">
			<h4 class="text-sm font-bold text-foreground">Apariencia</h4>
			<p class="text-xs text-muted-foreground">
				Alterna entre modo claro y modo oscuro para toda la aplicación y la barra de la PWA.
			</p>
		</div>
	</div>
	<div class="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-2.5 py-1">
		<span class="text-xs font-medium text-muted-foreground">Tema</span>
		<ThemeToggle />
	</div>
</div>

<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
	<div class="flex items-start gap-3">
		<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
			<Smartphone class="size-5" />
		</div>
		<div class="space-y-0.5">
			<div class="flex items-center gap-2">
				<h4 class="text-sm font-bold text-foreground">Aplicación Móvil y Escritorio (PWA)</h4>
				{#if pwaStore.isStandalone}
					<span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-success/90">
						Instalada
					</span>
				{/if}
			</div>
			<p class="text-xs text-muted-foreground">
				{#if pwaStore.isStandalone}
					Estás ejecutando GiveOS como aplicación nativa a pantalla completa.
				{:else}
					Instala GiveOS en tu celular, tablet o PC para abrirla desde tu inicio a pantalla completa.
				{/if}
			</p>
		</div>
	</div>
	{#if !pwaStore.isStandalone}
		<Button
			type="button"
			variant="default"
			size="sm"
			onclick={() => pwaStore.triggerInstall()}
			class="gap-1.5 shadow-2xs w-full sm:w-auto"
		>
			<Download class="size-3.5" />
			<span>Instalar GiveOS</span>
		</Button>
	{/if}
</div>

{#if dev}
	<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-5">
		<div class="space-y-0.5">
			<h4 class="text-sm font-bold text-foreground">Catálogo del Sistema de Diseño UI</h4>
			<p class="text-xs text-muted-foreground">
				Vista centralizada con todos los componentes disponibles, tokens de color, tablas y estados interactivos.
			</p>
		</div>
		<Button variant="outline" size="sm" href="/ui-design" class="gap-1.5 shadow-2xs">
			<span>Explorar /ui-design</span>
			<ExternalLink class="size-3.5" />
		</Button>
	</div>
{/if}
