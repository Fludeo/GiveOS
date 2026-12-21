import type {
	AuthSession,
	AuthUser,
	SignInEmailInput,
	SignInStaffInput,
	SignUpEmailInput
} from '../domain/auth.entity';
import type { IAuthRepository } from '../domain/auth.repository';

export interface StaffLoginTarget {
	userId: string;
	email: string;
	isActive: boolean;
}

export type StaffLoginLookupFn = (
	businessSlug: string,
	username: string
) => Promise<StaffLoginTarget | null>;

export interface AuthServiceOptions {
	findStaffLoginTarget?: StaffLoginLookupFn;
	isReservedEmail?: (email: string) => boolean;
}

export class AuthService {
	constructor(
		private readonly authRepo: IAuthRepository,
		private readonly options: AuthServiceOptions = {}
	) {}

	async getSession(headers: Headers): Promise<{ user: AuthUser; session: AuthSession } | null> {
		return this.authRepo.getSession(headers);
	}

	async signIn(input: SignInEmailInput, headers: Headers): Promise<{ user: AuthUser }> {
		const email = input.email.trim().toLowerCase();
		if (!email || !input.password) {
			throw new Error('Debes ingresar correo electrónico y contraseña.');
		}
		return this.authRepo.signInWithEmail(
			{
				email,
				password: input.password
			},
			headers
		);
	}

	async signInStaff(input: SignInStaffInput, headers: Headers): Promise<{ user: AuthUser }> {
		const businessSlug = input.businessSlug.trim().toLowerCase();
		const username = input.username.trim().toLowerCase();
		if (!businessSlug || !username || !input.password) {
			throw new Error('Completa el código de tienda, usuario y contraseña.');
		}
		if (!this.options.findStaffLoginTarget) {
			throw new Error('El acceso de empleados no está habilitado.');
		}

		const target = await this.options.findStaffLoginTarget(businessSlug, username);
		if (!target) {
			throw new Error('Credenciales inválidas. Verifica tienda, usuario y contraseña.');
		}
		if (!target.isActive) {
			throw new Error('Esta cuenta fue desactivada. Consulta con el encargado del negocio.');
		}

		return this.authRepo.signInWithEmail(
			{
				email: target.email,
				password: input.password
			},
			headers
		);
	}

	async signUp(input: SignUpEmailInput, headers: Headers): Promise<{ user: AuthUser }> {
		const name = input.name.trim();
		const email = input.email.trim().toLowerCase();

		if (!name) {
			throw new Error('El nombre es obligatorio.');
		}
		if (!email) {
			throw new Error('El correo electrónico es obligatorio.');
		}
		if (this.options.isReservedEmail?.(email)) {
			throw new Error('Este correo está reservado.');
		}
		if (!input.password || input.password.length < 8) {
			throw new Error('La contraseña debe tener al menos 8 caracteres.');
		}

		return this.authRepo.signUpWithEmail(
			{
				name,
				email,
				password: input.password
			},
			headers
		);
	}

	async signOut(headers: Headers): Promise<void> {
		await this.authRepo.signOut(headers);
	}
}
