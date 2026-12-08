import { forbidden, serviceUnavailable, unauthorized } from '../errors/AppError.js';
import { ROLES } from '../constants/roles.js';

const knownRoles = new Set(Object.values(ROLES));

/**
 * Clerk token verification middleware.
 * Fails closed if Clerk is not configured or token cannot be verified.
 */
export function verifyClerkSession(verifyFn) {
  return async (req, _res, next) => {
    try {
      const token = /^Bearer ([A-Za-z0-9._~-]+)$/i.exec(req.headers.authorization ?? '')?.[1];
      if (!token) {
        return next(unauthorized('Missing or malformed Authorization header'));
      }

      if (typeof verifyFn !== 'function') {
        return next(serviceUnavailable('Authentication provider is unavailable'));
      }

      const sessionClaims = await verifyFn(token);
      if (typeof sessionClaims?.sub !== 'string' || !sessionClaims.sub.trim()) {
        return next(unauthorized('Invalid Clerk session'));
      }

      req.auth = {
        clerkUserId: sessionClaims.sub,
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

/**
 * Local user & active status resolution middleware.
 * Role is always resolved from local DB, never from client headers or request body.
 */
export function requireAuth(loadLocalUser) {
  return async (req, _res, next) => {
    try {
      if (!req.auth?.clerkUserId) {
        return next(unauthorized('Authentication required'));
      }
      if (typeof loadLocalUser !== 'function') {
        return next(serviceUnavailable('Identity resolver is unavailable'));
      }

      const localUser = await loadLocalUser(req.auth.clerkUserId);
      if (!localUser?.active || !knownRoles.has(localUser.role)) {
        return next(forbidden('Account is inactive or not provisioned'));
      }

      req.user = localUser;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Role-based access control middleware.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required'));
    }
    if (!knownRoles.has(req.user.role) || !allowedRoles.includes(req.user.role)) {
      return next(forbidden('Insufficient role permissions'));
    }
    return next();
  };
}

/**
 * Resource ownership authorization via a route-specific resolver.
 */
export function requireOwnership(isOwnerFn) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(unauthorized('Authentication required'));
      }
      if (typeof isOwnerFn !== 'function') {
        return next(forbidden('Ownership check is not configured'));
      }
      const allowed = await isOwnerFn(req);
      if (allowed !== true) {
        return next(forbidden('You do not have access to this resource'));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireEnrolledStudent(req, res, next) {
  return requireRole(ROLES.STUDENT)(req, res, (error) => {
    if (error) return next(error);
    if (!Number.isInteger(req.user.student?.id) || req.user.student.id <= 0) {
      return next(forbidden('An enrolled student account is required'));
    }
    return next();
  });
}
