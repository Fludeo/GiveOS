<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import { toast } from '#lib/components/ui/toast';

	let {
		businessId,
		zernioConfigured,
		onConnected
	}: {
		businessId: string;
		zernioConfigured: boolean;
		onConnected: (phoneDigits: string, pushName?: string) => void;
	} = $props();

	let sandboxPhoneInput = $state('');
	let sandboxNumber = $state<string | null>(null);
	let sandboxPending = $state(false);
	let isStartingSandbox = $state(false);
	let isCheckingSandbox = $state(false);
	let showSandboxSection = $state(false);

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
					onConnected(cleaned.replace(/\D/g, ''));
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
					onConnected(
						(result.phoneE164 || sandboxPhoneInput).replace(/\D/g, ''),
						'Zernio WhatsApp Sandbox'
					);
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

<!-- Opción de pruebas (solo visible en staging / desarrollo) -->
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
