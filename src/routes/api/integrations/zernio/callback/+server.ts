import { redirect, type RequestHandler } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

const ERROR_MESSAGES: Record<string, string> = {
	connection_cancelled: 'La conexión fue cancelada antes de finalizar.',
	session_expired: 'La sesión de conexión expiró (60 min). Intenta nuevamente.',
	one_whatsapp_per_profile: 'Este perfil ya tiene un número de WhatsApp conectado.',
	whatsapp_number_already_connected: 'Este número ya está conectado a otro perfil o equipo.',
	whatsapp_number_pinned_to_profile: 'Este número está asignado a otro perfil de Zernio.',
	payment_required: 'Se requiere habilitar facturación en tu cuenta de Zernio para agregar otra cuenta.',
	whatsapp_error: 'Meta devolvió un error al conectar el número de WhatsApp.'
};

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || '';
	const settingsBase = businessId
		? `/settings?business=${encodeURIComponent(businessId)}&tab=integrations`
		: '/settings?tab=integrations';

	if (!locals.user) {
		throw redirect(302, '/login');
	}

	if (!businessId) {
		throw redirect(302, `${settingsBase}&zernio_error=${encodeURIComponent('Falta businessId en el callback.')}`);
	}

	await resolveBusinessOrRedirect(locals.user.id, businessId);

	const errorCode = url.searchParams.get('error');
	const errorMessage = url.searchParams.get('error_message');
	if (errorCode) {
		const friendly = errorMessage || ERROR_MESSAGES[errorCode] || `Error de conexión: ${errorCode}`;
		throw redirect(302, `${settingsBase}&zernio_error=${encodeURIComponent(friendly)}`);
	}

	const connected = url.searchParams.get('connected');
	const accountId = url.searchParams.get('accountId');
	const profileId = url.searchParams.get('profileId');
	const username = url.searchParams.get('username');

	if (connected === 'whatsapp' && accountId) {
		const { zernioWhatsAppAdapter } = getServices();
		await zernioWhatsAppAdapter.completeHostedConnect({
			businessId,
			profileId,
			accountId,
			username
		});
		throw redirect(302, `${settingsBase}&zernio_connected=1`);
	}

	throw redirect(
		302,
		`${settingsBase}&zernio_error=${encodeURIComponent('No se recibió una cuenta de WhatsApp válida desde Zernio.')}`
	);
};
