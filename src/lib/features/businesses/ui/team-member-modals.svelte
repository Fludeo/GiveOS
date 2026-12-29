<script lang="ts">
	import type { BusinessRole, BusinessTeamMember } from '#lib/features/businesses/domain/business.entity';
	import {
		MEMBER_PERMISSION_PRESETS,
		type MemberSection
	} from '#lib/features/businesses/domain/permissions';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';
	import TeamRolePermissionsFields from './team-role-permissions-fields.svelte';

	let {
		businessId,
		actorRole,
		showCreateModal = $bindable(false),
		editingMember = $bindable<BusinessTeamMember | null>(null),
		resettingMember = $bindable<BusinessTeamMember | null>(null),
		onMembersChanged
	}: {
		businessId: string;
		actorRole: BusinessRole;
		showCreateModal?: boolean;
		editingMember?: BusinessTeamMember | null;
		resettingMember?: BusinessTeamMember | null;
		onMembersChanged: () => Promise<void>;
	} = $props();

	// Modal crear
	let createName = $state('');
	let createUsername = $state('');
	let createPassword = $state('');
	let createShowPassword = $state(false);
	let createRole = $state<'admin' | 'member'>('member');
	let createPermissions = $state<MemberSection[]>(['orders', 'customers', 'messages']);
	let creating = $state(false);

	// Modal editar
	let editName = $state('');
	let editRole = $state<'admin' | 'member'>('member');
	let editPermissions = $state<MemberSection[]>([]);
	let savingEdit = $state(false);

	// Modal resetear contraseña
	let resetPasswordValue = $state('');
	let resetShowPassword = $state(false);
	let savingReset = $state(false);

	$effect(() => {
		if (showCreateModal) {
			createName = '';
			createUsername = '';
			createPassword = '';
			createShowPassword = false;
			createRole = 'member';
			createPermissions = [...MEMBER_PERMISSION_PRESETS.sales.permissions];
		}
	});

	$effect(() => {
		const member = editingMember;
		if (member) {
			editName = member.name;
			editRole = member.role === 'admin' ? 'admin' : 'member';
			editPermissions = [...member.permissions];
		}
	});

	$effect(() => {
		if (resettingMember) {
			resetPasswordValue = '';
			resetShowPassword = false;
		}
	});

	async function handleCreateMember(e: SubmitEvent) {
		e.preventDefault();
		if (creating) return;
		creating = true;
		try {
			const res = await fetch('/api/team', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					name: createName.trim(),
					username: createUsername.trim().toLowerCase(),
					password: createPassword,
					role: createRole,
					permissions: createRole === 'member' ? createPermissions : []
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo crear', data?.error || 'Revisa los datos ingresados.');
				return;
			}
			toast.success('Miembro creado', `La cuenta @${data.member.staffUsername} ya está activa.`);
			showCreateModal = false;
			await onMembersChanged();
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			creating = false;
		}
	}

	async function handleSaveEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!editingMember || savingEdit) return;
		savingEdit = true;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(editingMember.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'update',
					name: editName.trim(),
					role: editRole,
					permissions: editRole === 'member' ? editPermissions : []
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo guardar', data?.error || 'Error actualizando miembro.');
				return;
			}
			toast.success('Permisos actualizados', `Se actualizó el acceso de ${editName.trim()}.`);
			editingMember = null;
			await onMembersChanged();
		} catch {
			toast.error('Error de red', 'No se pudo actualizar el miembro.');
		} finally {
			savingEdit = false;
		}
	}

	async function handleResetPassword(e: SubmitEvent) {
		e.preventDefault();
		if (!resettingMember || savingReset) return;
		savingReset = true;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(resettingMember.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'reset_password',
					newPassword: resetPasswordValue
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo cambiar', data?.error || 'Error cambiando contraseña.');
				return;
			}
			toast.success('Contraseña actualizada', 'Se cerraron las sesiones activas de esta cuenta.');
			resettingMember = null;
		} catch {
			toast.error('Error de red', 'No se pudo cambiar la contraseña.');
		} finally {
			savingReset = false;
		}
	}
</script>

{#snippet passwordField(
	id: string,
	label: string,
	placeholder: string,
	value: string,
	onInput: (next: string) => void,
	visible: boolean,
	onToggleVisible: () => void
)}
	<div class="space-y-1.5">
		<Label for={id}>{label}</Label>
		<div class="relative">
			<Input
				{id}
				type={visible ? 'text' : 'password'}
				{value}
				oninput={(e) => onInput(e.currentTarget.value)}
				{placeholder}
				class="pr-10"
				required
			/>
			<button
				type="button"
				onclick={onToggleVisible}
				class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
				tabindex={-1}
			>
				{#if visible}
					<EyeOff class="size-4" />
				{:else}
					<Eye class="size-4" />
				{/if}
			</button>
		</div>
	</div>
{/snippet}

<!-- Modal Crear Miembro -->
<ModalShell
	open={showCreateModal}
	onClose={() => (showCreateModal = false)}
	closeDisabled={creating}
	size="lg"
	closeLabel="Cerrar creación de miembro"
	panelClass="shadow-xl"
>
	<div class="flex items-center justify-between border-b border-border px-5 py-4">
		<h3 class="text-base font-bold text-foreground">Crear cuenta de equipo</h3>
		<Button
			type="button"
			variant="ghost"
			size="icon"
			class="size-8"
			onclick={() => (showCreateModal = false)}
		>
			<X class="size-4" />
		</Button>
	</div>

	<form onsubmit={handleCreateMember} class="flex-1 overflow-y-auto p-5 space-y-4">
		<div class="grid gap-3 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="staff-create-name">Nombre</Label>
				<Input
					id="staff-create-name"
					bind:value={createName}
					placeholder="ej: Caja Tarde"
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="staff-create-username">Usuario</Label>
				<Input
					id="staff-create-username"
					bind:value={createUsername}
					placeholder="ej: caja"
					autocapitalize="none"
					spellcheck="false"
					required
				/>
			</div>
		</div>

		{@render passwordField(
			'staff-create-password',
			'Contraseña (mín. 6 caracteres)',
			'Contraseña inicial',
			createPassword,
			(v) => (createPassword = v),
			createShowPassword,
			() => (createShowPassword = !createShowPassword)
		)}

		<TeamRolePermissionsFields
			{actorRole}
			bind:role={createRole}
			bind:permissions={createPermissions}
			showPresets={true}
			operatorSubtitle="Eliges qué secciones ve"
		/>

		<div class="flex justify-end gap-2 border-t border-border pt-4">
			<Button
				type="button"
				variant="outline"
				onclick={() => (showCreateModal = false)}
				disabled={creating}
			>
				Cancelar
			</Button>
			<Button type="submit" disabled={creating} class="gap-1.5 cursor-pointer">
				{#if creating}
					<LoaderCircle class="size-4 animate-spin" />
					<span>Creando...</span>
				{:else}
					<span>Crear miembro</span>
				{/if}
			</Button>
		</div>
	</form>
</ModalShell>

<!-- Modal Editar Permisos -->
<ModalShell
	open={Boolean(editingMember)}
	onClose={() => (editingMember = null)}
	closeDisabled={savingEdit}
	size="lg"
	closeLabel="Cerrar edición de permisos"
	panelClass="shadow-xl"
>
	{#if editingMember}
		<div class="flex items-center justify-between border-b border-border px-5 py-4">
			<h3 class="text-base font-bold text-foreground">Editar permisos · {editingMember.name}</h3>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8"
				onclick={() => (editingMember = null)}
			>
				<X class="size-4" />
			</Button>
		</div>

		<form onsubmit={handleSaveEdit} class="flex-1 overflow-y-auto p-5 space-y-4">
			<div class="space-y-1.5">
				<Label for="staff-edit-name">Nombre</Label>
				<Input id="staff-edit-name" bind:value={editName} required />
			</div>

			<TeamRolePermissionsFields
				{actorRole}
				bind:role={editRole}
				bind:permissions={editPermissions}
				showPresets={false}
				operatorSubtitle="Secciones personalizadas"
			/>

			<div class="flex justify-end gap-2 border-t border-border pt-4">
				<Button
					type="button"
					variant="outline"
					onclick={() => (editingMember = null)}
					disabled={savingEdit}
				>
					Cancelar
				</Button>
				<Button type="submit" disabled={savingEdit} class="gap-1.5 cursor-pointer">
					{#if savingEdit}
						<LoaderCircle class="size-4 animate-spin" />
						<span>Guardando...</span>
					{:else}
						<span>Guardar cambios</span>
					{/if}
				</Button>
			</div>
		</form>
	{/if}
</ModalShell>

<!-- Modal Resetear Contraseña -->
<ModalShell
	open={Boolean(resettingMember)}
	onClose={() => (resettingMember = null)}
	closeDisabled={savingReset}
	size="sm"
	closeLabel="Cerrar cambio de clave"
	panelClass="shadow-xl"
>
	{#if resettingMember}
		<div class="flex items-center justify-between border-b border-border px-5 py-4">
			<h3 class="text-base font-bold text-foreground">
				Cambiar clave · @{resettingMember.staffUsername}
			</h3>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8"
				onclick={() => (resettingMember = null)}
			>
				<X class="size-4" />
			</Button>
		</div>

		<form onsubmit={handleResetPassword} class="p-5 space-y-4">
			{@render passwordField(
				'staff-reset-password',
				'Nueva contraseña (mín. 6 caracteres)',
				'Nueva contraseña',
				resetPasswordValue,
				(v) => (resetPasswordValue = v),
				resetShowPassword,
				() => (resetShowPassword = !resetShowPassword)
			)}

			<div class="flex justify-end gap-2">
				<Button
					type="button"
					variant="outline"
					onclick={() => (resettingMember = null)}
					disabled={savingReset}
				>
					Cancelar
				</Button>
				<Button type="submit" disabled={savingReset} class="gap-1.5 cursor-pointer">
					{#if savingReset}
						<LoaderCircle class="size-4 animate-spin" />
						<span>Actualizando...</span>
					{:else}
						<span>Actualizar clave</span>
					{/if}
				</Button>
			</div>
		</form>
	{/if}
</ModalShell>
