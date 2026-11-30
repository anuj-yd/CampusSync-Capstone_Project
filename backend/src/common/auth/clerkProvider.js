import { createClerkClient, verifyToken } from '@clerk/express';
import { env } from '../../config/env.js';
import { serviceUnavailable } from '../errors/AppError.js';

const invalidTokenReasons = new Set([
  'token-expired', 'token-invalid', 'token-invalid-algorithm', 'token-invalid-authorized-parties',
  'token-invalid-issuer',
  'token-invalid-signature', 'token-not-active-yet', 'token-iat-in-the-future',
  'token-verification-failed', 'jwk-kid-mismatch',
]);
const unavailableReasons = new Set([
  'secret-key-invalid', 'jwk-local-missing', 'jwk-remote-failed-to-load',
  'jwk-remote-invalid', 'jwk-remote-missing', 'jwk-failed-to-resolve',
]);
const unavailable = () => serviceUnavailable('Authentication provider is unavailable');

function issuerFromKey(key) {
  const encoded = /^pk_(?:test|live)_([A-Za-z0-9+/_=-]+)$/.exec(key)?.[1];
  const host = encoded && /^([a-z0-9.-]+)\$$/i.exec(Buffer.from(encoded, 'base64').toString())?.[1];
  return host ? `https://${host}` : null;
}

export function createClerkProvider({
  config = env, verify = verifyToken, createClient = createClerkClient, audience,
} = {}) {
  const { clerkSecretKey: secretKey, clerkPublishableKey: publishableKey, frontendUrl } = config;
  const issuer = issuerFromKey(publishableKey ?? '');
  let client;

  return {
    async verifySession(token) {
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
      if (!issuer || !secretKey || !frontendUrl) throw unavailable();

      let claims;
      try {
        claims = await verify(token, { secretKey, issuer, authorizedParties: [frontendUrl], audience });
      } catch (error) {
        if (error instanceof SyntaxError || invalidTokenReasons.has(error?.reason)) return null;
        if (unavailableReasons.has(error?.reason) || (error instanceof TypeError && error.cause)) {
          throw unavailable();
        }
        throw error;
      }

      if (claims?.iss !== issuer || claims.azp !== frontendUrl ||
          typeof claims.sid !== 'string' || !claims.sid ||
          typeof claims.sub !== 'string' || !claims.sub.startsWith('user_') ||
          (!audience && claims.aud !== undefined) ||
          (claims.sts !== undefined && claims.sts !== 'active')) return null;
      return { sub: claims.sub };
    },

    async loadProfile(clerkUserId) {
      if (!issuer || !secretKey) throw unavailable();
      client ??= createClient({ secretKey, publishableKey });
      try {
        return await client.users.getUser(clerkUserId);
      } catch (error) {
        if (error?.status === 404) return null;
        if ([401, 403, 429].includes(error?.status) || error?.status >= 500 ||
            (error instanceof TypeError && error.cause)) throw unavailable();
        throw error;
      }
    },
  };
}
