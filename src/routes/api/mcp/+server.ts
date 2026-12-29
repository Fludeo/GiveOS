import { json, type RequestHandler } from '@sveltejs/kit';
import { getMcpRegistry } from '#lib/features/mcp/application/mcp-registry.service';
import { GIVEOS_MCP_CORE_INSTRUCTIONS } from '#lib/features/mcp/domain/mcp-instructions';
import { resolveTenantFromMcpRequest } from '#lib/features/mcp/application/mcp-tenant-auth';
import { getServices } from '#lib/server/container';
import { FeatureLockedError } from '#lib/features/subscriptions/application/entitlement.service';

/**
 * GET /api/mcp
 * Healthcheck mínimo del servidor MCP (sin exponer tools ni instrucciones sin autenticación).
 */
export const GET: RequestHandler = async () => {
	return json({
		name: 'giveos-mcp-server',
		version: '1.0.0',
		status: 'ok'
	});
};

/**
 * POST /api/mcp
 * Endpoint estándar JSON-RPC 2.0 Multi-Tenant para clientes MCP (Streamable HTTP)
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
	const registry = getMcpRegistry();
	const body = await request.json().catch(() => null);

	if (!body || typeof body !== 'object') {
		return json(
			{
				jsonrpc: '2.0',
				id: null,
				error: { code: -32700, message: 'Parse error: JSON inválido' }
			},
			{ status: 400 }
		);
	}

	const { id = null, method, params = {} } = body;

	try {
		const tenantBusiness = await resolveTenantFromMcpRequest(request, url, locals);
		await getServices().entitlementService.assertFeature(tenantBusiness.id, 'mcpEnabled');

		if (method === 'initialize') {
			return json({
				jsonrpc: '2.0',
				id,
				result: {
					protocolVersion: '2024-11-05',
					capabilities: {
						tools: {
							listChanged: false
						}
					},
					serverInfo: {
						name: 'giveos-mcp-server',
						version: '1.0.0'
					},
					instructions: GIVEOS_MCP_CORE_INSTRUCTIONS
				}
			});
		}

		if (method === 'notifications/initialized') {
			return new Response(null, { status: 202 });
		}

		if (method === 'ping') {
			return json({
				jsonrpc: '2.0',
				id,
				result: {}
			});
		}

		if (method === 'tools/list') {
			return json({
				jsonrpc: '2.0',
				id,
				result: {
					tools: registry.getMcpProtocolToolsList()
				}
			});
		}

		if (method === 'tools/call') {
			const toolName = params?.name;
			const toolArgs = params?.arguments ?? {};
			const sessionId =
				request.headers.get('x-session-id') || url.searchParams.get('sessionId') || null;

			const output = await registry.executeTool(
				toolName,
				{
					businessId: tenantBusiness.id,
					sessionId,
					userId: locals.user?.id ?? null
				},
				toolArgs
			);

			return json({
				jsonrpc: '2.0',
				id,
				result: {
					content: [
						{
							type: 'text',
							text: JSON.stringify(output, null, 2)
						}
					],
					isError: false
				}
			});
		}

		return json(
			{
				jsonrpc: '2.0',
				id,
				error: {
					code: -32601,
					message: `Method not found: ${method}`
				}
			},
			{ status: 404 }
		);
	} catch (err: any) {
		if (err instanceof FeatureLockedError) {
			return json(
				{
					jsonrpc: '2.0',
					id,
					error: {
						code: -32003,
						message: err.message
					}
				},
				{ status: 403 }
			);
		}
		return json({
			jsonrpc: '2.0',
			id,
			result: {
				content: [
					{
						type: 'text',
						text: JSON.stringify(
							{
								error: true,
								message: err?.message || 'Error ejecutando operación MCP'
							},
							null,
							2
						)
					}
				],
				isError: true
			}
		});
	}
};
