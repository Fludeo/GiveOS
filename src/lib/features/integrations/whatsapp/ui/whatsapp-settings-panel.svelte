<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '#lib/components/ui/card';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import { toast } from '#lib/components/ui/toast';
	import type { WhatsAppSessionStatus } from '../domain/whatsapp.entity';
	import WhatsAppSandboxCard from './whatsapp-sandbox-card.svelte';

	interface Props {
		businessId: string;
		zernioConfigured?: boolean;
		allowSandbox?: boolean;
		initialStatus?: WhatsAppSessionStatus;
		initialPhone?: string | null;
		initialPushName?: string | null;
	}

	let {
		businessId,
		zernioConfigured = false,
		allowSandbox = false,
		initialStatus = 'disconnected',
		initialPhone = null,
		initialPushName = null
	}: Props = $props();

	let isStartingHostedConnect = $state(false);
	let status = $state<WhatsAppSessionStatus>('disconnected');
	let phone = $state<string | null>(null);
	let pushName = $state<string | null>(null);

	let showDisconnectModal = $state(false);
	let isDisconnecting = $state(false);

	// Sincronizar props iniciales
	$effect(() => {
		if (initialStatus) status = initialStatus;
		if (initialPhone) phone = initialPhone;
		if (initialPushName) pushName = initialPushName;
	});

	// Sincronización en tiempo real vía SSE
	$effect(() => {
		if (typeof window === 'undefined') return;

		const es = new EventSource(`/api/realtime?business=${businessId}`);

		es.addEventListener('whatsapp:status', (e) => {
			try {
				const payload = JSON.parse(e.data);
				const wasConnected = status === 'connected';
				status = payload.status;
				phone = payload.phone ?? null;
				pushName = payload.pushName ?? null;
				if (payload.status === 'connected') {
					if (!wasConnected) {
						toast.success('WhatsApp Conectado', `Sesión iniciada con éxito (+${phone || ''}).`);
					}
				}
			} catch (_) {}
		});

		return () => {
			es.close();
		};
	});

	async function handleDisconnect(isLogout = false) {
		isDisconnecting = true;
		try {
			await fetch('/api/integrations/whatsapp/disconnect', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, isLogout })
			});
			status = 'disconnected';
			phone = null;
			pushName = null;
			showDisconnectModal = false;
			toast.info('Sesión cerrada', 'WhatsApp Business fue desvinculado.');
		} catch (e) {
			console.error(e);
			toast.error('Error al desconectar', 'Hubo un problema al cerrar la sesión.');
		} finally {
			isDisconnecting = false;
		}
	}

	// Mostrar toast al volver del callback OAuth de Zernio
	$effect(() => {
		if (typeof window === 'undefined') return;
		const params = new URLSearchParams(window.location.search);
		const zConnected = params.get('zernio_connected');
		const zError = params.get('zernio_error');
		if (zConnected === '1') {
			toast.success(
				'WhatsApp Business Conectado',
				'Tu número fue vinculado correctamente a través de Zernio.'
			);
			params.delete('zernio_connected');
			const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
			window.history.replaceState({}, '', nextUrl);
		} else if (zError) {
			toast.error('No se pudo conectar WhatsApp', zError);
			params.delete('zernio_error');
			const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
			window.history.replaceState({}, '', nextUrl);
		}
	});

	async function handleStartZernioHostedConnect(onboarding: 'business_app' | 'api' = 'business_app') {
		isStartingHostedConnect = true;
		try {
			const res = await fetch('/api/integrations/zernio/connect', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, onboarding })
			});
			const result = await res.json();
			if (res.ok && result.success && result.authUrl) {
				window.location.href = result.authUrl;
			} else {
				toast.error('Error al iniciar conexión', result.error || 'No se pudo generar el enlace de Zernio.');
				isStartingHostedConnect = false;
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo conectar con el servidor.');
			isStartingHostedConnect = false;
		}
	}
</script>

<div class="space-y-6">
	<!-- 1. TARJETA DE CONEXIÓN CON WHATSAPP -->
	<Card class="border border-border shadow-xs">
		<CardHeader class="p-4 sm:p-6 pb-4 border-b border-border">
			<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
				<div class="flex items-center gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-[#25D366]">
						<Smartphone class="size-5 text-[#25D366]" />
					</div>
					<div class="min-w-0">
						<CardTitle class="text-base sm:text-lg flex flex-wrap items-center gap-2">
							<span>WhatsApp Business</span>
							{#if status === 'connected'}
								<Badge variant="outline" class="border-emerald-500/30 bg-emerald-500/10 text-[#25D366] text-xs gap-1 py-0.5">
									<span class="size-1.5 rounded-full bg-[#25D366] animate-pulse"></span>
									Conectado
								</Badge>
							{:else if status === 'scanning_qr'}
								<Badge variant="outline" class="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs gap-1 py-0.5">
									<RefreshCw class="size-3 animate-spin" />
									Escaneando QR
								</Badge>
							{:else}
								<Badge variant="outline" class="border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 text-xs py-0.5">
									Desconectado
								</Badge>
							{/if}
						</CardTitle>
						<CardDescription class="text-xs mt-0.5">
							Vincula el número de WhatsApp Business de tu negocio para chatear con clientes y automatizar pedidos.
						</CardDescription>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
					<Button
						type="button"
						variant="outline"
						size="sm"
						href="/messages"
						class="text-xs h-9 sm:h-8 flex-1 sm:flex-initial gap-1.5 cursor-pointer"
					>
						<MessageSquare class="size-3.5" />
						<span>Ir al Chat</span>
						<ExternalLink class="size-3 opacity-60" />
					</Button>

					{#if status === 'connected'}
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="text-xs h-9 sm:h-8 flex-1 sm:flex-initial text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30 gap-1.5 cursor-pointer"
							onclick={() => (showDisconnectModal = true)}
						>
							<LogOut class="size-3.5" />
							<span>Desvincular</span>
						</Button>
					{/if}
				</div>
			</div>
		</CardHeader>

		<CardContent class="p-5 sm:p-6 space-y-4">
			{#if status === 'connected'}
				<div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5">
					<div class="flex items-center gap-3">
						<div class="flex size-10 items-center justify-center rounded-full bg-emerald-500/20 text-[#25D366]">
							<ShieldCheck class="size-5" />
						</div>
						<div>
							<p class="text-xs font-semibold text-foreground">
								Número Vinculado: <span class="font-mono text-emerald-700 dark:text-success/90 font-bold">+{phone || ''}</span>
							</p>
							<p class="text-xs text-muted-foreground">
								Cuenta: <span class="text-foreground">{pushName || 'WhatsApp conectado'}</span>
							</p>
						</div>
					</div>
				</div>
			{:else}
				<div class="space-y-4">
					{#if !zernioConfigured}
						<div class="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
							La integración de WhatsApp no está disponible en este momento. Por favor intenta más tarde o contacta a soporte.
						</div>
					{/if}

					<!-- Opción principal: Conectar WhatsApp Business con QR -->
					<div class="p-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 space-y-3">
						<div class="space-y-1">
							<p class="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<QrCode class="size-3.5 text-emerald-600" />
								<span>Conectar tu WhatsApp Business</span>
							</p>
							<p class="text-xs text-muted-foreground leading-relaxed">
								Sigue usando tu número normalmente en la app <strong>WhatsApp Business</strong> de tu celular mientras el asistente responde automáticamente. Al continuar, escanea el <strong>código QR</strong> desde <em>WhatsApp Business → Dispositivos vinculados</em>.
							</p>
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<Button
								type="button"
								size="sm"
								class="h-9 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 shadow-xs"
								disabled={isStartingHostedConnect || !zernioConfigured}
								onclick={() => handleStartZernioHostedConnect('business_app')}
							>
								{#if isStartingHostedConnect}
									<RefreshCw class="size-3.5 animate-spin" />
									<span>Abriendo conexión...</span>
								{:else}
									<QrCode class="size-3.5" />
									<span>Conectar con QR</span>
								{/if}
							</Button>
						</div>

						<p class="text-[11px] text-muted-foreground">
							Requiere tener la app <strong>WhatsApp Business</strong> instalada en tu celular.
						</p>
					</div>

					{#if allowSandbox}
						<WhatsAppSandboxCard
							{businessId}
							{zernioConfigured}
							onConnected={(nextPhone, nextPushName) => {
								status = 'connected';
								phone = nextPhone;
								if (nextPushName !== undefined) pushName = nextPushName;
							}}
						/>
					{/if}
				</div>
			{/if}
		</CardContent>
	</Card>
</div>

<!-- MODAL CONFIRMAR DESCONEXIÓN -->
<ModalShell
	open={showDisconnectModal}
	onClose={() => (showDisconnectModal = false)}
	closeDisabled={isDisconnecting}
	size="sm"
	labelledBy="wa-disconnect-title"
	panelClass="p-5 space-y-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5"
>
	<div class="flex items-center gap-3 text-destructive">
		<LogOut class="size-5" />
		<h3 id="wa-disconnect-title" class="font-bold text-sm text-foreground">¿Desvincular WhatsApp?</h3>
	</div>

	<p class="text-xs text-muted-foreground leading-relaxed">
		Esta acción desconectará tu número de WhatsApp Business de este negocio y detendrá la recepción automática de mensajes hasta que vuelvas a vincularlo.
	</p>

	<div class="flex items-center justify-end gap-2 pt-2">
		<Button
			type="button"
			variant="outline"
			size="sm"
			class="text-xs h-8"
			disabled={isDisconnecting}
			onclick={() => (showDisconnectModal = false)}
		>
			Cancelar
		</Button>
		<Button
			type="button"
			variant="destructive"
			size="sm"
			class="text-xs h-8 font-semibold"
			disabled={isDisconnecting}
			onclick={() => handleDisconnect(true)}
		>
			{#if isDisconnecting}
				<RefreshCw class="size-3.5 animate-spin" />
				<span>Borrando sesión...</span>
			{:else}
				<span>Sí, borrar todo y desvincular</span>
			{/if}
		</Button>
	</div>
</ModalShell>
