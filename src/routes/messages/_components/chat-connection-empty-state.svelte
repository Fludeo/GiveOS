<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	let {
		mode,
		canManageIntegrations
	}: {
		mode: 'connecting' | 'disconnected';
		canManageIntegrations: boolean;
	} = $props();
</script>

{#if mode === 'connecting'}
	<!-- LOADER ELEGANTE MIENTRAS SE COMPRUEBA / CONECTA EL ESTADO -->
	<div class="flex flex-1 min-h-0 w-full items-center justify-center bg-card">
		<div class="text-center space-y-4 max-w-sm px-4">
			<div class="flex size-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-success dark:text-success/90 mx-auto shadow-xs">
				<Loader2 class="size-7 animate-spin" />
			</div>
			<div class="space-y-1.5">
				<h3 class="text-base font-semibold text-foreground">Conectando con WhatsApp...</h3>
				<p class="text-xs text-muted-foreground leading-relaxed">
					Comprobando sesión y sincronizando mensajes en tiempo real.
				</p>
			</div>
		</div>
	</div>
{:else}
	<!-- ESTADO VACÍO: WHATSAPP NO CONECTADO -->
	<div class="flex flex-1 min-h-0 items-center justify-center overflow-y-auto">
		<div class="mx-auto max-w-xl py-16 px-4 text-center space-y-6">
			<div class="flex size-20 items-center justify-center rounded-3xl bg-emerald-500/10 mx-auto shadow-xs">
				<svg class="size-10 fill-[#25D366] text-[#25D366]" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
					<path fill="#25D366" d="M12.004 2C6.48 2 2 6.48 2 12c0 1.83.498 3.55 1.364 5.035L2 22l5.12-1.33A9.957 9.957 0 0012.004 22c5.523 0 10.004-4.48 10.004-10S17.527 2 12.004 2zm5.827 14.185c-.244.686-1.42 1.309-1.96 1.353-.51.042-1.157.062-3.738-.974-3.13-1.258-5.114-4.444-5.27-4.65-.157-.207-1.264-1.684-1.264-3.212 0-1.528.8-2.28 1.083-2.589.284-.31.623-.387.83-.387.208 0 .416.002.599.012.193.01.45.074.704.64.265.592.906 2.215.986 2.378.08.163.133.354.026.568-.106.213-.16.347-.318.533-.16.186-.337.416-.48.558-.16.158-.328.33-.14.653.187.324.832 1.371 1.786 2.222 1.228 1.094 2.263 1.433 2.586 1.593.324.16.513.134.704-.085.191-.22.822-.958 1.042-1.286.22-.328.44-.274.743-.162.304.112 1.93.91 2.261 1.074.33.164.55.244.63.382.08.138.08.802-.164 1.488z"/>
				</svg>
			</div>

			<div class="space-y-2">
				<h2 class="text-xl sm:text-2xl font-bold text-foreground">WhatsApp no está conectado</h2>
				<p class="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
					Para recibir y responder los mensajes de tus clientes y permitir que el bot con IA tome pedidos automáticamente, primero debes vincular tu número de WhatsApp.
				</p>
			</div>

			{#if canManageIntegrations}
				<div class="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
					<Button
						href="/settings?tab=integrations"
						class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 h-10 px-5 shadow-xs cursor-pointer"
					>
						<Settings2 class="size-4" />
						<span>Ir a Configurar WhatsApp</span>
						<ArrowRight class="size-4" />
					</Button>
				</div>
			{/if}
		</div>
	</div>
{/if}
