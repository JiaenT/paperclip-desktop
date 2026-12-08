import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { ControlPlaneConfig } from './config.js';

export const LOCAL_DEV_USER_ID = '00000000-0000-4000-8000-000000000001';
export const LOCAL_DEV_USER_EMAIL = 'operator@opc.local';
export const LOCAL_DEV_BEARER_TOKEN = 'opc-local-dev-token';

export interface AuthenticatedActor {
  userId: string;
  email: string | null;
  mode: 'supabase' | 'local-dev';
}

export type VerifyTokenFn = (token: string | null | undefined) => Promise<AuthenticatedActor | null>;

export function extractBearerToken(headerOrQuery: string | undefined | null): string | null {
  if (!headerOrQuery) return null;
  const trimmed = headerOrQuery.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith('bearer ')) {
    return trimmed.slice(7).trim() || null;
  }
  return trimmed;
}

export function createAuthVerifier(config: ControlPlaneConfig): VerifyTokenFn {
  const jwks = config.supabaseJwksUrl
    ? createRemoteJWKSet(new URL(config.supabaseJwksUrl))
    : null;

  return async (token) => {
    const raw = extractBearerToken(token);

    if (config.localDev && !jwks) {
      if (!raw || raw === LOCAL_DEV_BEARER_TOKEN) {
        return {
          userId: LOCAL_DEV_USER_ID,
          email: LOCAL_DEV_USER_EMAIL,
          mode: 'local-dev',
        };
      }
      return null;
    }

    if (!raw || !jwks) return null;
    try {
      const { payload } = await jwtVerify(raw, jwks, {
        ...(config.supabaseUrl
          ? { issuer: `${config.supabaseUrl.replace(/\/+$/, '')}/auth/v1` }
          : {}),
      });
      if (typeof payload.sub !== 'string' || !payload.sub) return null;
      return {
        userId: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : null,
        mode: 'supabase',
      };
    } catch {
      return null;
    }
  };
}
