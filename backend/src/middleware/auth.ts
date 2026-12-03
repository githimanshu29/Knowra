// Express request response and next function types
import { NextFunction, Request, Response } from 'express';
// Drizzle equality operators
import { and, eq } from 'drizzle-orm';
// Database instance and auth tables for live tokenVersion / active status / role verification
import { db } from '../db/index.js';
import { tenants, users } from '../db/schema/index.js';
// Token verification helper and payload interface
import { AuthTokenPayload, verifyAccessToken } from '../utils/security.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Declaration merging concept in TypeScript
declare global {
  namespace Express {
    interface Request {
      user?: AuthTokenPayload;
    }
  }
}

// Express middleware validating JWT signature + live database user active status, tokenVersion, tenant status, and roles
// Eliminates stale authorization from deactivated users, disabled tenants, or logged-out tokens
// returns: Promise<void>
export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or malformed Authorization header with Bearer token',
    });
    return;
  }

  const token = authHeader.split(' ')[1];
  const decoded = verifyAccessToken(token);

  if (!decoded || !UUID_REGEX.test(decoded.userId) || !UUID_REGEX.test(decoded.tenantId)) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid, forged, or expired access token',
    });
    return;
  }

  try {
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, decoded.tenantId),
      columns: { id: true, isActive: true },
    });

    if (!tenant || !tenant.isActive) {
      res.status(401).json({
        error: 'Unauthorized',
        message: 'Tenant workspace is inactive or no longer exists',
      });
      return;
    }

    const userRecord = await db.query.users.findFirst({
      where: and(eq(users.id, decoded.userId), eq(users.tenantId, decoded.tenantId)),
      columns: {
        id: true,
        tenantId: true,
        email: true,
        isActive: true,
        isSuperuser: true,
        tokenVersion: true,
      },
      with: {
        userRoles: {
          with: {
            role: {
              columns: { id: true, name: true },
            },
          },
        },
      },
    });

    if (!userRecord || !userRecord.isActive) {
      res.status(401).json({
        error: 'Unauthorized',
        message: 'User account is deactivated or no longer exists',
      });
      return;
    }

    // Immediate revocation check: if tokenVersion changed (logout/offboarding), reject old JWTs
    if (
      typeof decoded.tokenVersion === 'number' &&
      decoded.tokenVersion !== userRecord.tokenVersion
    ) {
      res.status(401).json({
        error: 'Unauthorized',
        message: 'Session has been revoked. Please sign in again.',
      });
      return;
    }

    // Refresh authoritative roles from DB rather than trusting potentially stale JWT claims
    const liveRoles = userRecord.userRoles.map((ur) => ur.role.name);
    const liveRoleIds = userRecord.userRoles.map((ur) => ur.role.id);
    const isSuperAdmin =
      userRecord.isSuperuser ||
      liveRoles.some((r) => r.toUpperCase() === 'ADMIN' || r.toUpperCase() === 'SUPER_ADMIN');

    req.user = {
      userId: userRecord.id,
      tenantId: userRecord.tenantId,
      email: userRecord.email,
      roles: liveRoles,
      roleIds: liveRoleIds,
      isSuperAdmin,
      tokenVersion: userRecord.tokenVersion,
    };

    next();
  } catch (err) {
    next(err);
  }
}

// Middleware factory that requires user to have at least one of the specified roles
// returns: express middleware function
export function requireRoles(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized', message: 'User context not found' });
      return;
    }

    const hasRole = req.user.roles.some((role) => allowedRoles.includes(role));

    if (!hasRole) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Insufficient permissions for this operation',
      });
      return;
    }

    next();
  };
}
