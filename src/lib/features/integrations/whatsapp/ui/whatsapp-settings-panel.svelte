<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '#lib/components/ui/card';
	import { Switch } from '#lib/components/ui/switch';
	import { Input } from '#lib/components/ui/input';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import X from '@lucide/svelte/icons/x';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Bot from '@lucide/svelte/icons/bot';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Check from '@lucide/svelte/icons/check';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import { toast } from '#lib/components/ui/toast';
	import type { WhatsAppSessionStatus } from '../domain/whatsapp.entity';
	import {
		BOT_TONE_PRESETS,
		BOT_RESPONSE_DELAY_DEFAULT_SECONDS,
		BOT_RESPONSE_DELAY_MAX_SECONDS,
		BOT_RESPONSE_DELAY_MIN_SECONDS,
		normalizeBotResponseDelaySeconds,
		type BotSettingsConfig,
		type BotToneLevel,
		buildBotSystemPrompt
	} from '#lib/features/ai/domain/bot-config.entity';

	interface Props {
		businessId: string;
		business?: {
			name?: string | null;
			description?: string | null;
			openingHours?: string | null;
			currencySymbol?: string | null;
		};
		provider?: 'zernio' | 'baileys';
		zernioConfigured?: boolean;
		allowSandbox?: boolean;
		isLocalDev?: boolean;
		defaultAiProvider?: 'ollama' | 'gemini';
		catalogProducts?: Array<{ id: string; code: string; name: string; salePrice: number }>;
		initialStatus?: WhatsAppSessionStatus;
		initialPhone?: string | null;
		initialPushName?: string | null;
		initialQr?: string | null;
		initialBotSettings?: Partial<BotSettingsConfig>;
	}

	let {
		businessId,
		business,
		provider = 'zernio',
		zernioConfigured = false,
		allowSandbox = false,
		isLocalDev = false,
		defaultAiProvider = 'ollama',
		catalogProducts = [],
		initialStatus = 'disconnected',
		initialPhone = null,
		initialPushName = null,
		initialQr = null,
		initialBotSettings
	}: Props = $props();

	let sandboxPhoneInput = $state('');
	let sandboxNumber = $state<string | null>(null);
	let sandboxPending = $state(false);
	let isStartingSandbox = $state(false);
	let isCheckingSandbox = $state(false);
	let isStartingHostedConnect = $state(false);
	let showSandboxSection = $state(false);

	let status = $state<WhatsAppSessionStatus>('disconnected');
	let phone = $state<string | null>(null);
	let pushName = $state<string | null>(null);
	let qrCodeData = $state<string | null>(null);

	let showQrModal = $state(false);
	let showDisconnectModal = $state(false);
	let isConnecting = $state(false);
	let isDisconnecting = $state(false);

	// Configuración simplificada del bot: únicamente enabled + systemPrompt
	const defaultSystemPrompt = $derived(
		buildBotSystemPrompt({
			name: business?.name || 'mi negocio',
			description: business?.description,
			openingHours: business?.openingHours,
			currencySymbol: business?.currencySymbol || '$'
		})
	);

	let botEnabled = $state(false);
	let systemPrompt = $state('');
	let catalogMode = $state<'all' | 'selected'>('all');
	let allowedProductIds = $state<string[]>([]);
	let productSearch = $state('');
	let paymentInstructions = $state('');
	let toneLevel = $state<BotToneLevel>(2);
	let useEmojis = $state(false);
	let responseDelaySeconds = $state<number>(BOT_RESPONSE_DELAY_DEFAULT_SECONDS);
	let customRules = $state('');
	let aiProvider = $state<'ollama' | 'gemini'>('ollama');
	let isSavingBotSettings = $state(false);

	const activeTonePreset = $derived(BOT_TONE_PRESETS[toneLevel] ?? BOT_TONE_PRESETS[2]);
	const tonePreviewText = $derived(
		useEmojis ? activeTonePreset.previewWithEmojis : activeTonePreset.previewWithoutEmojis
	);

	const filteredCatalogProducts = $derived.by(() => {
		const q = productSearch.trim().toLowerCase();
		if (!q) return catalogProducts;
		return catalogProducts.filter(
			(p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
		);
	});

	function toggleAllowedProduct(productId: string) {
		if (allowedProductIds.includes(productId)) {
			allowedProductIds = allowedProductIds.filter((id) => id !== productId);
		} else {
			allowedProductIds = [...allowedProductIds, productId];
		}
	}

	// Sincronizar props iniciales
	$effect(() => {
		if (initialStatus) status = initialStatus;
		if (initialPhone) phone = initialPhone;
		if (initialPushName) pushName = initialPushName;
		if (initialQr) qrCodeData = initialQr;
		if (initialBotSettings) {
			if (typeof initialBotSettings.enabled === 'boolean') botEnabled = initialBotSettings.enabled;
			systemPrompt = initialBotSettings.systemPrompt?.trim() || defaultSystemPrompt;
			catalogMode = initialBotSettings.catalogMode === 'selected' ? 'selected' : 'all';
			allowedProductIds = Array.isArray(initialBotSettings.allowedProductIds)
				? [...initialBotSettings.allowedProductIds]
				: [];
			paymentInstructions = initialBotSettings.paymentInstructions || '';
			toneLevel =
				initialBotSettings.toneLevel === 1 ||
				initialBotSettings.toneLevel === 2 ||
				initialBotSettings.toneLevel === 3 ||
				initialBotSettings.toneLevel === 4
					? initialBotSettings.toneLevel
					: 2;
			useEmojis = initialBotSettings.useEmojis === true;
			responseDelaySeconds = normalizeBotResponseDelaySeconds(
				initialBotSettings.responseDelaySeconds
			);
			customRules = initialBotSettings.customRules || '';
			aiProvider = initialBotSettings.aiProvider || defaultAiProvider;
		} else {
			if (!systemPrompt) systemPrompt = defaultSystemPrompt;
			aiProvider = defaultAiProvider;
		}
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
					qrCodeData = null;
					showQrModal = false;
					isConnecting = false;
					if (!wasConnected) {
						toast.success('WhatsApp Conectado', `Sesión iniciada con éxito (+${phone || ''}).`);
					}
				}
			} catch (_) {}
		});

		es.addEventListener('whatsapp:qr', (e) => {
			try {
				const payload = JSON.parse(e.data);
				qrCodeData = payload.qr;
				status = 'scanning_qr';
				isConnecting = false;
			} catch (_) {}
		});

		return () => {
			es.close();
		};
	});

	async function handleStartConnect(forceNew = false) {
		isConnecting = true;
		qrCodeData = null;
		showQrModal = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/connect', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, forceNew })
			});
			const result = await res.json();
			if (result.qr) {
				qrCodeData = result.qr;
				status = 'scanning_qr';
			}
		} catch (e) {
			console.error(e);
			toast.error('Error al conectar', 'No se pudo generar la sesión de WhatsApp.');
		} finally {
			isConnecting = false;
		}
	}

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
			qrCodeData = null;
			showQrModal = false;
			showDisconnectModal = false;
			toast.info('Sesión cerrada', isLogout ? 'Se eliminaron las credenciales.' : 'Socket desconectado.');
		} catch (e) {
			console.error(e);
			toast.error('Error al desconectar', 'Hubo un problema al cerrar la sesión.');
		} finally {
			isDisconnecting = false;
		}
	}

	async function handleToggleBot(newVal: boolean) {
		botEnabled = newVal;
		isSavingBotSettings = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/bot/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					enabled: newVal,
					systemPrompt
				})
			});
			const result = await res.json();
			if (result.success) {
				toast.success(
					newVal ? 'Bot activado' : 'Bot pausado',
					newVal
						? 'El bot responderá automáticamente los mensajes de los clientes.'
						: 'El bot ha sido pausado. Podrás responder manualmente desde Mensajes.'
				);
			} else {
				botEnabled = !newVal;
				toast.error('Error al actualizar bot', result.error || 'No se pudo guardar la configuración.');
			}
		} catch (e: any) {
			botEnabled = !newVal;
			toast.error('Error de red', e.message || 'No se pudo conectar con el servidor.');
		} finally {
			isSavingBotSettings = false;
		}
	}

	async function handleSaveBotSettings() {
		isSavingBotSettings = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/bot/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					enabled: botEnabled,
					catalogMode,
					allowedProductIds,
					paymentInstructions,
					toneLevel,
					useEmojis,
					responseDelaySeconds: normalizeBotResponseDelaySeconds(responseDelaySeconds),
					customRules,
					...(isLocalDev ? { aiProvider } : {})
				})
			});
			const result = await res.json();
			if (result.success) {
				toast.success('Configuración guardada', 'Las opciones del bot fueron actualizadas con éxito.');
			} else {
				toast.error('Error al guardar', result.error || 'No se pudo guardar.');
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'Error al conectar.');
		} finally {
			isSavingBotSettings = false;
		}
	}

	function resetToDefaults() {
		toneLevel = 2;
		useEmojis = false;
		responseDelaySeconds = BOT_RESPONSE_DELAY_DEFAULT_SECONDS;
		customRules = '';
		toast.info('Valores restablecidos', 'Se cargaron los valores recomendados de tono y formato.');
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

	async function handleStartZernioSandbox() {
		const cleaned = sandboxPhoneInput.trim();
		if (!cleaned) {
			toast.error('Teléfono requerido', 'Ingresa tu número en formato E.164 (ej. +5491123456789).');
			return;
		}

		isStartingSandbox = true;
		try {
			const res = await fetch('/api/integrations/zernio/sandbox/start', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, phone: cleaned })
			});
			const result = await res.json();
			if (res.ok && result.success) {
				sandboxNumber = result.sandboxNumber || null;
				sandboxPending = result.status !== 'active';
				if (result.status === 'active') {
					status = 'connected';
					phone = cleaned.replace(/\D/g, '');
					toast.success('Sandbox activo', 'Tu número ya está conectado al Sandbox de Zernio.');
				} else {
					toast.info(
						'Responde el mensaje de WhatsApp',
						`Zernio envió un mensaje a ${cleaned}. Respóndelo y luego pulsa "Verificar activación".`
					);
				}
			} else {
				toast.error('Error al iniciar Sandbox', result.error || 'No se pudo iniciar el sandbox.');
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo conectar con el servidor.');
		} finally {
			isStartingSandbox = false;
		}
	}

	async function handleCheckZernioSandbox() {
		isCheckingSandbox = true;
		try {
			const res = await fetch(`/api/integrations/zernio/sandbox/status?businessId=${businessId}`);
			const result = await res.json();
			if (res.ok && result.success) {
				if (result.active) {
					status = 'connected';
					phone = (result.phoneE164 || sandboxPhoneInput).replace(/\D/g, '');
					pushName = 'Zernio WhatsApp Sandbox';
					sandboxPending = false;
					toast.success('WhatsApp Sandbox Conectado', 'La sesión quedó activa por 7 días.');
				} else {
					toast.info(
						'Aún pendiente',
						'Todavía no recibimos tu respuesta en WhatsApp. Responde el mensaje del sandbox y vuelve a verificar.'
					);
				}
			} else {
				toast.error('Error al verificar', result.error || 'No se pudo consultar el estado.');
			}
		} catch (e: any) {
			toast.error('Error de red', e.message || 'No se pudo conectar con el servidor.');
		} finally {
			isCheckingSandbox = false;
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
							class="text-xs h-9 sm:h-8 flex-1 sm:flex-initial text-destructive hover:bg-destructive/10 border-destructive/30 gap-1.5 cursor-pointer"
							onclick={() => (showDisconnectModal = true)}
						>
							<LogOut class="size-3.5" />
							<span>Desvincular</span>
						</Button>
					{:else if provider === 'baileys'}
						<Button
							type="button"
							size="sm"
							class="text-xs h-9 sm:h-8 flex-1 sm:flex-initial bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 shadow-xs cursor-pointer"
							disabled={isConnecting}
							onclick={() => handleStartConnect(false)}
						>
							{#if isConnecting}
								<RefreshCw class="size-3.5 animate-spin" />
								<span>Generando QR...</span>
							{:else}
								<QrCode class="size-3.5" />
								<span>{status === 'scanning_qr' ? 'Ver Código QR' : 'Conectar WhatsApp'}</span>
							{/if}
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

					{#if provider === 'baileys'}
						<div class="flex items-center gap-2">
							<Button
								type="button"
								size="sm"
								variant="outline"
								class="text-xs h-8 gap-1.5"
								onclick={() => handleDisconnect(false)}
								disabled={isDisconnecting}
							>
								<RefreshCw class="size-3.5 {isDisconnecting ? 'animate-spin' : ''}" />
								<span>Reiniciar Socket</span>
							</Button>
						</div>
					{/if}
				</div>
			{:else if provider === 'zernio'}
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

					<!-- Opción de pruebas (solo visible en staging / desarrollo) -->
					{#if allowSandbox}
						<div class="p-4 rounded-xl border border-border bg-muted/30 space-y-3">
							<div class="flex items-center justify-between gap-2">
								<div class="space-y-0.5">
									<p class="text-xs font-semibold text-foreground">
										Modo de pruebas (Sandbox)
									</p>
									<p class="text-[11px] text-muted-foreground">
										Prueba el bot desde tu celular sin vincular un número comercial.
									</p>
								</div>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									class="h-7 text-xs"
									onclick={() => (showSandboxSection = !showSandboxSection)}
								>
									{showSandboxSection ? 'Ocultar' : 'Abrir pruebas'}
								</Button>
							</div>

							{#if showSandboxSection}
								<div class="pt-2 border-t border-border space-y-3">
									<div class="flex flex-col sm:flex-row gap-2">
										<Input
											type="tel"
											inputmode="tel"
											placeholder="+5491123456789"
											bind:value={sandboxPhoneInput}
											class="sm:max-w-xs h-10 sm:h-9 text-base sm:text-xs font-mono"
											disabled={isStartingSandbox}
										/>
										<Button
											type="button"
											size="sm"
											class="h-10 sm:h-9 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 cursor-pointer"
											disabled={isStartingSandbox || !zernioConfigured}
											onclick={handleStartZernioSandbox}
										>
											{#if isStartingSandbox}
												<RefreshCw class="size-3.5 animate-spin" />
												<span>Enviando...</span>
											{:else}
												<Smartphone class="size-3.5" />
												<span>Activar prueba</span>
											{/if}
										</Button>

										<Button
											type="button"
											size="sm"
											variant="outline"
											class="h-10 sm:h-9 text-xs gap-1.5 cursor-pointer"
											disabled={isCheckingSandbox || !zernioConfigured}
											onclick={handleCheckZernioSandbox}
										>
											<RefreshCw class="size-3.5 {isCheckingSandbox ? 'animate-spin' : ''}" />
											<span>Verificar</span>
										</Button>
									</div>

									{#if sandboxPending}
										<p class="text-xs text-emerald-700 dark:text-emerald-400">
											Mensaje enviado{sandboxNumber ? ` desde ${sandboxNumber}` : ''}. Respóndelo en tu celular y luego pulsa <strong>"Verificar"</strong>.
										</p>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{:else}
				<div class="p-4 rounded-xl border border-border bg-muted/30">
					<div class="space-y-1">
						<p class="text-xs font-semibold text-foreground">¿Cómo funciona la conexión?</p>
						<p class="text-xs text-muted-foreground leading-relaxed">
							GiveOS utiliza Baileys para crear una sesión idéntica a WhatsApp Web. Solo debes pulsar en el botón superior
							<strong>"Conectar WhatsApp"</strong>, abrir WhatsApp en tu celular, ir a <em>Dispositivos vinculados</em> y escanear el código QR.
						</p>
					</div>
				</div>
			{/if}
		</CardContent>
	</Card>

	<!-- 2. TARJETA DE SYSTEM PROMPT DEL BOT CON IA -->
	<Card class="border border-border shadow-xs">
		<CardHeader class="p-4 sm:p-6 pb-4 border-b border-border">
			<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
				<div class="flex items-center gap-3 min-w-0">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Bot class="size-5" />
					</div>
					<div class="min-w-0">
						<CardTitle class="text-base sm:text-lg flex flex-wrap items-center gap-2">
							<span>Bot de Ventas con IA</span>
							{#if botEnabled}
								<Badge variant="outline" class="border-primary/30 bg-primary/10 text-primary text-xs gap-1 py-0.5">
									<span class="size-1.5 rounded-full bg-primary animate-pulse"></span>
									Bot Activo
								</Badge>
							{:else}
								<Badge variant="outline" class="border-zinc-500/30 bg-zinc-500/10 text-zinc-500 text-xs py-0.5">
									Pausado
								</Badge>
							{/if}
						</CardTitle>
						<CardDescription class="text-xs mt-0.5">
							Configura qué productos ofrece el asistente, su tono, uso de emojis y datos de pago.
						</CardDescription>
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto">
					<Button
						type="button"
						variant="outline"
						size="sm"
						href="/chat-test"
						class="text-xs h-9 sm:h-8 gap-1.5 border-primary/30 text-primary hover:bg-primary/10 cursor-pointer"
					>
						<Sparkles class="size-3.5" />
						<span>Simulador de Chat</span>
						<ExternalLink class="size-3 opacity-60" />
					</Button>

					<div class="flex items-center gap-2 bg-muted/40 px-3 py-1.5 sm:py-1 rounded-full border border-border">
						<span class="text-xs font-semibold {botEnabled ? 'text-primary' : 'text-muted-foreground'}">
							{botEnabled ? 'Encendido' : 'Apagado'}
						</span>
						<Switch
							checked={botEnabled}
							disabled={isSavingBotSettings}
							onCheckedChange={handleToggleBot}
							aria-label="Activar o pausar bot de IA"
						/>
					</div>
				</div>
			</div>
		</CardHeader>

		<CardContent class="p-4 sm:p-6 space-y-5">
			<!-- 1. Catálogo que ofrece el bot -->
			<div class="space-y-3 p-3.5 sm:p-4 rounded-xl border border-border bg-muted/20">
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
					<div>
						<p class="text-xs font-bold text-foreground">Productos que puede ofrecer el bot</p>
						<p class="text-[11px] text-muted-foreground">
							Limita el catálogo de WhatsApp si solo tomas pedidos de ciertos productos por encargo.
						</p>
					</div>
					<div class="grid grid-cols-2 w-full sm:inline-flex sm:w-auto rounded-lg border border-border bg-background p-0.5 text-xs shrink-0">
						<button
							type="button"
							class="px-2.5 py-1.5 sm:py-1 rounded-md font-medium transition-colors cursor-pointer {catalogMode === 'all'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (catalogMode = 'all')}
						>
							Todo el catálogo
						</button>
						<button
							type="button"
							class="px-2.5 py-1.5 sm:py-1 rounded-md font-medium transition-colors cursor-pointer {catalogMode === 'selected'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (catalogMode = 'selected')}
						>
							Seleccionados ({allowedProductIds.length})
						</button>
					</div>
				</div>

				{#if catalogMode === 'selected'}
					<div class="space-y-2 pt-2 border-t border-border">
						<Input
							type="search"
							placeholder="Buscar producto por nombre o código..."
							bind:value={productSearch}
							class="h-10 sm:h-8 text-base sm:text-xs"
						/>
						{#if catalogProducts.length === 0}
							<p class="text-xs text-muted-foreground py-2">
								No tienes productos activos en tu catálogo de ventas todavía.
							</p>
						{:else}
							<div class="max-h-52 overflow-y-auto divide-y divide-border rounded-lg border border-border bg-background">
								{#each filteredCatalogProducts as prod (prod.id)}
									<label class="flex items-center justify-between gap-3 px-3 py-2.5 text-xs hover:bg-muted/40 cursor-pointer">
										<span class="flex items-center gap-2.5 min-w-0">
											<input
												type="checkbox"
												checked={allowedProductIds.includes(prod.id)}
												onchange={() => toggleAllowedProduct(prod.id)}
												class="size-4 rounded border-input accent-primary shrink-0"
											/>
											<span class="truncate font-medium text-foreground">{prod.name}</span>
											<span class="text-[10px] font-mono text-muted-foreground shrink-0">{prod.code}</span>
										</span>
										<span class="font-mono text-muted-foreground shrink-0">
											{business?.currencySymbol || '$'}{prod.salePrice.toLocaleString('es-AR')}
										</span>
									</label>
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			</div>

			<!-- 2. Personalidad: Slider de Tono + Emojis -->
			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div class="space-y-3 p-3.5 sm:p-4 rounded-xl border border-border bg-muted/20">
					<div class="flex items-center justify-between gap-2">
						<div>
							<p class="text-xs font-bold text-foreground">Tono de conversación</p>
							<p class="text-[11px] text-muted-foreground">{activeTonePreset.description}</p>
						</div>
						<Badge variant="outline" class="text-[10px] font-semibold shrink-0 border-primary/30 bg-primary/10 text-primary">
							{activeTonePreset.label}
						</Badge>
					</div>

					<div class="space-y-1.5">
						<input
							id="bot-tone-slider"
							type="range"
							min="1"
							max="4"
							step="1"
							value={toneLevel}
							oninput={(e) => {
								const v = Number((e.currentTarget as HTMLInputElement).value);
								if (v === 1 || v === 2 || v === 3 || v === 4) toneLevel = v;
							}}
							class="w-full accent-primary cursor-pointer"
							aria-label="Nivel de tono del bot"
						/>
						<div class="flex justify-between text-[10px] text-muted-foreground font-medium px-0.5">
							<span>Amigable</span>
							<span>Natural</span>
							<span>Neutral</span>
							<span>Formal</span>
						</div>
					</div>

					<div class="rounded-lg border border-border bg-background px-3 py-2 text-[11px] text-foreground/90 italic">
						"{tonePreviewText}"
					</div>
				</div>

				<div class="flex flex-col justify-between gap-3 p-3.5 sm:p-4 rounded-xl border border-border bg-muted/20">
					<div class="flex items-start justify-between gap-3">
						<div class="space-y-1">
							<p class="text-xs font-bold text-foreground">Usar emojis e íconos</p>
							<p class="text-[11px] text-muted-foreground leading-relaxed">
								{useEmojis
									? 'El bot podrá incluir como máximo 1 emoji sutil por mensaje.'
									: 'El bot responderá únicamente con texto limpio y negritas, sin ningún emoji.'}
							</p>
						</div>
						<Switch
							checked={useEmojis}
							onCheckedChange={(checked) => (useEmojis = checked)}
							aria-label="Activar o desactivar emojis en el bot"
						/>
					</div>

					<div class="space-y-1.5 pt-2 border-t border-border">
						<label for="bot-payment-instructions" class="text-xs font-bold text-foreground">
							Datos de pago o seña (opcional)
						</label>
						<Input
							id="bot-payment-instructions"
							type="text"
							bind:value={paymentInstructions}
							placeholder="Ej: Alias: mi.pasteleria.mp · Seña del 50%"
							class="h-10 sm:h-9 text-base sm:text-xs bg-background"
						/>
					</div>

					<div class="space-y-2 pt-2 border-t border-border">
						<div class="flex items-center justify-between gap-2">
							<label for="bot-response-delay" class="text-xs font-bold text-foreground">
								Tiempo de respuesta
							</label>
							<span class="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
								{responseDelaySeconds === 0 ? 'Inmediato (0 s)' : `${responseDelaySeconds} s`}
							</span>
						</div>
						<input
							id="bot-response-delay"
							type="range"
							min={BOT_RESPONSE_DELAY_MIN_SECONDS}
							max={BOT_RESPONSE_DELAY_MAX_SECONDS}
							step="1"
							value={responseDelaySeconds}
							oninput={(e) => {
								responseDelaySeconds = normalizeBotResponseDelaySeconds(
									Number((e.currentTarget as HTMLInputElement).value)
								);
							}}
							class="w-full accent-primary cursor-pointer"
							aria-label="Segundos de espera antes de responder"
						/>
						<p class="text-[11px] text-muted-foreground leading-relaxed">
							Espera {responseDelaySeconds}s tras el último mensaje del cliente para agrupar mensajes seguidos y responder más natural (0 a 60 s).
						</p>
					</div>
				</div>
			</div>

			<!-- 3. Switch de proveedor IA (solo en entorno local) -->
			{#if isLocalDev}
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl border border-border bg-muted/20">
					<div>
						<p class="text-xs font-bold text-foreground">Motor de IA (solo local)</p>
						<p class="text-[11px] text-muted-foreground">
							Alterna entre Ollama local y Gemini para probar el comportamiento del bot.
						</p>
					</div>
					<div class="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
						<button
							type="button"
							class="px-3 py-1 rounded-md font-medium transition-colors cursor-pointer {aiProvider === 'ollama'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (aiProvider = 'ollama')}
						>
							Ollama (Local)
						</button>
						<button
							type="button"
							class="px-3 py-1 rounded-md font-medium transition-colors cursor-pointer {aiProvider === 'gemini'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (aiProvider = 'gemini')}
						>
							Gemini
						</button>
					</div>
				</div>
			{/if}

			<!-- 4. Reglas o aclaraciones adicionales cortas (sin romper el cache global del prompt) -->
			<div class="space-y-1.5">
				<label for="bot-custom-rules-input" class="text-xs font-bold text-foreground flex items-center gap-1.5">
					<Sparkles class="size-3.5 text-primary" />
					<span>Reglas o aclaraciones adicionales (opcional)</span>
				</label>
				<textarea
					id="bot-custom-rules-input"
					bind:value={customRules}
					rows="3"
					class="w-full rounded-xl border border-input bg-background p-3 text-base sm:text-xs leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
					placeholder="Ej: Pedidos con al menos 24 hs de anticipación. No hacemos envíos los domingos. Venta mayorista mínimo 10 unidades."
				></textarea>
				<p class="text-[11px] text-muted-foreground">
					Agrega condiciones específicas de tu comercio en frases cortas. El flujo de toma de pedidos y el formato de mensajes se mantienen estandarizados automáticamente.
				</p>
			</div>

			<!-- BOTONES DE ACCIÓN -->
			<div class="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-border">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-9 sm:h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5 order-2 sm:order-1 cursor-pointer"
					onclick={resetToDefaults}
				>
					<RotateCcw class="size-3.5" />
					<span>Restablecer valores</span>
				</Button>

				<div class="flex items-center gap-2 w-full sm:w-auto order-1 sm:order-2">
					<Button
						type="button"
						size="sm"
						class="w-full sm:w-auto text-sm sm:text-xs h-11 sm:h-9 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold gap-1.5 shadow-xs cursor-pointer"
						disabled={isSavingBotSettings}
						onclick={handleSaveBotSettings}
					>
						{#if isSavingBotSettings}
							<RefreshCw class="size-3.5 animate-spin" />
							<span>Guardando...</span>
						{:else}
							<Check class="size-3.5" />
							<span>Guardar configuración</span>
						{/if}
					</Button>
				</div>
			</div>
		</CardContent>
	</Card>
</div>

<!-- MODAL CÓDIGO QR -->
{#if showQrModal && status !== 'connected'}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 animate-in fade-in duration-200">
		<div class="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between border-b border-border pb-3">
				<div class="flex items-center gap-2">
					<Smartphone class="size-5 text-emerald-600" />
					<h3 class="font-bold text-sm">Vincular WhatsApp</h3>
				</div>
				<button
					type="button"
					class="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					onclick={() => (showQrModal = false)}
				>
					<X class="size-4" />
				</button>
			</div>

			<div class="flex flex-col items-center justify-center p-4 bg-white rounded-xl border border-border min-h-[220px]">
				{#if qrCodeData}
					<img src={qrCodeData} alt="Código QR de WhatsApp" class="size-52 rounded-lg" />
				{:else}
					<div class="flex flex-col items-center justify-center gap-3 text-muted-foreground py-8">
						<RefreshCw class="size-8 animate-spin text-emerald-600" />
						<p class="text-xs font-medium text-foreground">Generando código QR seguro...</p>
					</div>
				{/if}
			</div>

			<div class="space-y-1.5 text-xs text-muted-foreground">
				<p class="font-semibold text-foreground">Pasos para vincular:</p>
				<ol class="list-decimal pl-4 space-y-1 text-[11px]">
					<li>Abre WhatsApp en tu teléfono.</li>
					<li>Toca <strong>Ajustes</strong> o <strong>Menú (⋮)</strong> &gt; <strong>Dispositivos vinculados</strong>.</li>
					<li>Toca en <strong>Vincular un dispositivo</strong> y apunta tu cámara al código QR.</li>
				</ol>
			</div>

			<div class="pt-2 border-t border-border flex flex-col items-center gap-1.5">
				<button
					type="button"
					class="text-[11px] text-destructive hover:underline text-center cursor-pointer flex items-center justify-center gap-1 w-full py-1"
					onclick={() => {
						showQrModal = false;
						showDisconnectModal = true;
					}}
				>
					<LogOut class="size-3" />
					<span>¿No carga el QR? Desvincular sesión anterior y empezar de cero</span>
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- MODAL CONFIRMAR DESCONEXIÓN -->
{#if showDisconnectModal}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4 animate-in fade-in duration-200">
		<div class="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-3">
			<div class="flex items-center gap-3 text-destructive">
				<LogOut class="size-5" />
				<h3 class="font-bold text-sm text-foreground">¿Desvincular WhatsApp?</h3>
			</div>

			<p class="text-xs text-muted-foreground leading-relaxed">
				{#if provider === 'baileys'}
					Esta acción cerrará la sesión y <strong>eliminará por completo las credenciales guardadas</strong> de la base de datos, permitiéndote vincular un dispositivo nuevo desde cero.
				{:else}
					Esta acción desconectará tu número de WhatsApp Business de este negocio y detendrá la recepción automática de mensajes hasta que vuelvas a vincularlo.
				{/if}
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
		</div>
	</div>
{/if}
