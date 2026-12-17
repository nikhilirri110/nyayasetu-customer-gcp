// RFC 8414 Authorization Server Metadata (also served as a minimal OIDC discovery doc).
import { CORS, SCOPES, originOf } from './oauth';

export function authServerMetadata(req: Request) {
  const o = originOf(req);
  return Response.json({
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    revocation_endpoint: `${o}/api/oauth/revoke`,
    scopes_supported: SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${o}/settings`,
  }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}
