<script lang="ts">
	import {
		createDefaultWeeklySchedule,
		type DaySchedule
	} from '#lib/features/businesses/domain/business.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Switch } from '#lib/components/ui/switch';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Copy from '@lucide/svelte/icons/copy';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	let {
		hidden,
		weeklySchedule = $bindable(),
		schedulePreview,
		businessName,
		slug,
		whatsapp,
		onClearError
	}: {
		hidden: boolean;
		weeklySchedule: DaySchedule[];
		schedulePreview: string;
		businessName: string;
		slug: string;
		whatsapp: string;
		onClearError?: () => void;
	} = $props();

	let activeSchedulePreset = $state<'weekdays' | 'mon-sat' | 'everyday' | 'custom'>('mon-sat');
	let showCustomSchedule = $state(false);

	function applySchedulePreset(preset: 'weekdays' | 'mon-sat' | 'everyday') {
		activeSchedulePreset = preset;
		const base = createDefaultWeeklySchedule();
		if (preset === 'weekdays') {
			weeklySchedule = base.map((d, idx) => ({
				...d,
				enabled: idx < 5,
				blocks: [{ open: '09:00', close: '18:00' }]
			}));
		} else if (preset === 'mon-sat') {
			weeklySchedule = base.map((d, idx) => ({
				...d,
				enabled: idx < 6,
				blocks: [{ open: '09:00', close: idx === 5 ? '13:00' : '18:00' }]
			}));
		} else {
			weeklySchedule = base.map((d) => ({
				...d,
				enabled: true,
				blocks: [{ open: '09:00', close: '20:00' }]
			}));
		}
		onClearError?.();
	}

	function setDayEnabled(dayIndex: number, enabled: boolean) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		target.enabled = enabled;
		if (target.enabled && target.blocks.length === 0) {
			target.blocks = [{ open: '09:00', close: '18:00' }];
		}
	}

	function addBlock(dayIndex: number) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		const lastBlock = target.blocks[target.blocks.length - 1];
		const defaultOpen = lastBlock ? '16:00' : '09:00';
		const defaultClose = lastBlock ? '20:00' : '13:00';
		target.blocks.push({ open: defaultOpen, close: defaultClose });
	}

	function removeBlock(dayIndex: number, blockIndex: number) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		if (target.blocks.length <= 1) {
			target.enabled = false;
			return;
		}
		target.blocks.splice(blockIndex, 1);
	}

	function copyMondayToWeekdays() {
		activeSchedulePreset = 'custom';
		const monday = weeklySchedule[0];
		for (let i = 1; i <= 4; i++) {
			weeklySchedule[i].enabled = monday.enabled;
			weeklySchedule[i].blocks = monday.blocks.map((b) => ({
				open: b.open,
				close: b.close
			}));
		}
		toast.info('Horarios copiados', 'Se aplicaron los turnos del Lunes de Martes a Viernes.');
	}
</script>

<!-- PASO 2: HORARIOS CON PRESETS + PERSONALIZACIÓN PROGRESIVA -->
<div class="space-y-5" class:hidden={hidden}>
	<!-- Presets rápidos de 1 toque -->
	<div class="space-y-2">
		<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
			<Sparkles class="size-3.5 text-primary" />
			<span>Plantillas rápidas</span>
		</span>

		<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
			<button
				type="button"
				onclick={() => applySchedulePreset('weekdays')}
				class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
				'weekdays'
					? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
					: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
			>
				<span class="text-xs font-bold text-foreground">Lun a Vie</span>
				<span class="font-mono text-[11px] text-muted-foreground">09:00 – 18:00</span>
			</button>

			<button
				type="button"
				onclick={() => applySchedulePreset('mon-sat')}
				class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
				'mon-sat'
					? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
					: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
			>
				<span class="text-xs font-bold text-foreground">Lun a Sáb</span>
				<span class="font-mono text-[11px] text-muted-foreground">9–18 · Sáb 9–13</span>
			</button>

			<button
				type="button"
				onclick={() => applySchedulePreset('everyday')}
				class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
				'everyday'
					? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
					: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
			>
				<span class="text-xs font-bold text-foreground">Todos los días</span>
				<span class="font-mono text-[11px] text-muted-foreground">09:00 – 20:00</span>
			</button>
		</div>
	</div>

	<!-- Disclosure para personalización fina por día -->
	<div class="rounded-xl border border-border bg-card overflow-hidden">
		<button
			type="button"
			onclick={() => (showCustomSchedule = !showCustomSchedule)}
			aria-expanded={showCustomSchedule}
			class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30 cursor-pointer"
		>
			<div class="min-w-0">
				<p class="text-xs font-semibold text-foreground">
					Personalizar horarios día por día
				</p>
				<p class="truncate text-[11px] text-muted-foreground">
					{schedulePreview}
				</p>
			</div>
			<ChevronDown
				class="size-4 shrink-0 text-muted-foreground transition-transform {showCustomSchedule
					? 'rotate-180'
					: ''}"
			/>
		</button>

		{#if showCustomSchedule}
			<div class="border-t border-border">
				<div class="flex items-center justify-end border-b border-border bg-muted/20 px-3 py-1.5">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onclick={copyMondayToWeekdays}
						class="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
					>
						<Copy class="size-3.5" />
						<span>Copiar Lunes a Lun–Vie</span>
					</Button>
				</div>

				<div class="divide-y divide-border">
					{#each weeklySchedule as dayItem, dayIdx (dayItem.day)}
						<div
							class="space-y-3 p-3.5 sm:p-4 transition-colors {dayItem.enabled
								? 'bg-background'
								: 'bg-muted/20'}"
						>
							<div class="flex items-center justify-between gap-3">
								<div class="flex items-center gap-3">
									<Switch
										id="sw-day-{dayItem.day}"
										checked={dayItem.enabled}
										onCheckedChange={(next) => setDayEnabled(dayIdx, next)}
										aria-label="Habilitar {dayItem.label}"
									/>
									<Label
										for="sw-day-{dayItem.day}"
										class="text-sm font-semibold cursor-pointer {dayItem.enabled
											? 'text-foreground'
											: 'text-muted-foreground'}"
									>
										{dayItem.label}
									</Label>
								</div>

								{#if dayItem.enabled}
									<button
										type="button"
										onclick={() => addBlock(dayIdx)}
										class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
									>
										<Plus class="size-3.5" />
										<span>Turno</span>
									</button>
								{:else}
									<span class="text-xs italic text-muted-foreground">Cerrado</span>
								{/if}
							</div>

							{#if dayItem.enabled}
								<div class="space-y-2 pl-0 sm:pl-14">
									{#each dayItem.blocks as block, blockIdx (blockIdx)}
										<div
											class="grid items-center gap-2 {dayItem.blocks.length > 1
												? 'grid-cols-[1fr_auto_1fr_auto]'
												: 'grid-cols-[1fr_auto_1fr]'}"
										>
											<Input
												type="time"
												aria-label="{dayItem.label} turno {blockIdx + 1} apertura"
												bind:value={block.open}
												oninput={() => (activeSchedulePreset = 'custom')}
												class="h-10 sm:h-9 font-mono text-base sm:text-xs"
											/>
											<span class="text-xs text-muted-foreground text-center">a</span>
											<Input
												type="time"
												aria-label="{dayItem.label} turno {blockIdx + 1} cierre"
												bind:value={block.close}
												oninput={() => (activeSchedulePreset = 'custom')}
												class="h-10 sm:h-9 font-mono text-base sm:text-xs"
											/>
											{#if dayItem.blocks.length > 1}
												<Button
													type="button"
													variant="ghost"
													size="icon"
													class="size-9 text-muted-foreground hover:text-destructive cursor-pointer"
													onclick={() => removeBlock(dayIdx, blockIdx)}
													aria-label="Eliminar turno"
												>
													<Trash2 class="size-4" />
												</Button>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<!-- Resumen compacto visible solo en mobile/tablet (< lg) -->
	<div class="space-y-1.5 rounded-xl border border-border bg-muted/25 p-4 text-xs lg:hidden">
		<p class="font-semibold text-foreground">Resumen de tu tienda:</p>
		<p class="text-muted-foreground">
			<strong class="text-foreground">Nombre:</strong> {businessName}
		</p>
		<p class="text-muted-foreground break-all">
			<strong class="text-foreground">Página:</strong>
			<span class="font-mono text-foreground">https://{slug}.giveo.net</span>
		</p>
		<p class="text-muted-foreground">
			<strong class="text-foreground">WhatsApp:</strong> {whatsapp}
		</p>
		<p class="text-muted-foreground">
			<strong class="text-foreground">Horarios:</strong> {schedulePreview}
		</p>
	</div>
</div>
