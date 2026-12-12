import type { NextFunction, Request, Response } from 'express';
import { APIError } from 'better-auth/api';
import { AppError } from '../backend/errors.js';

/**
 * The single place errors become HTTP responses. Must be registered after all routes.
 * Express 5 forwards errors thrown (or promises rejected) in async handlers here.
 *
 * Response body: { error, message, code? }. `message` duplicates `error` because the
 * frontend's auth screens read `message` (the shape better-auth uses).
 */
export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
        // A response is already streaming; nothing sensible left to send.
        console.error(`[error] after headers sent ${req.method} ${req.path}:`, err);
        return;
    }

    if (err instanceof AppError) {
        return res.status(err.status).json({ error: err.message, message: err.message, code: err.code });
    }

    // better-auth errors (wrong password, email already in use, ...) carry a status
    // and a message written for end users, so pass them through.
    if (err instanceof APIError) {
        const body = (err.body ?? {}) as { message?: string; code?: string };
        const message = body.message ?? err.message;
        return res.status(err.statusCode).json({ error: message, message, code: body.code });
    }

    // Malformed JSON body (from express.json()).
    if (err instanceof SyntaxError && 'body' in err) {
        return res.status(400).json({ error: 'Malformed JSON body', message: 'Malformed JSON body' });
    }

    // Anything else is a bug: full detail in the logs, nothing internal to the client.
    console.error(`[error] unhandled ${req.method} ${req.path}:`, err);
    return res.status(500).json({ error: 'Internal server error', message: 'Internal server error' });
};
