import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../backend/auth.js';

declare global {
    namespace Express {
        interface Request {
            /** The authenticated user's id, from a verified session. Undefined if no valid session. */
            userId?: string;
        }
    }
}

// Body fields that handlers currently use to identify the acting user.
const CLIENT_IDENTITY_FIELDS = ['userId', 'userFromId', 'requesterId', 'id'] as const;

/**
 * Phase 1 of moving to server-verified identity (non-enforcing).
 *
 * Resolves the session from the Authorization: Bearer header (or cookie) and sets
 * req.userId. It never rejects a request: clients that don't send a token yet keep
 * working. It logs when the identity in the body disagrees with the session, so we
 * can see whether anything would break before enforcing.
 */
export const attachSession = async (req: Request, _res: Response, next: NextFunction) => {
    try {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
        if (session?.user?.id) {
            req.userId = session.user.id;
        }
    } catch (error) {
        console.error('[auth] Failed to resolve session:', error instanceof Error ? error.message : error);
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const claimedField = CLIENT_IDENTITY_FIELDS.find((field) => typeof body[field] === 'string');

    if (!req.userId) {
        console.log(`[auth] no-session ${req.method} ${req.path}`);
    } else if (claimedField && body[claimedField] !== req.userId) {
        console.warn(`[auth] identity-mismatch ${req.method} ${req.path} field=${claimedField}`);
    }

    next();
};
