// RFC 9728 Protected Resource Metadata for the Nyaya Setu MCP server.
// Served at /.well-known/oauth-protected-resource and the path-suffixed
// form /.well-known/oauth-protected-resource/api/mcp.
import { CORS, SCOPES, mcpResource, originOf, preflight } from '@/app/api/oauth/_lib/oauth';

export function GET(req: Request) {
  return Response.json({
    resource: mcpResource(req),
    authorization_servers: [originOf(req)],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Nyaya Setu',
    resource_documentation: `${originOf(req)}/settings`,
  }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

export const OPTIONS = preflight;
