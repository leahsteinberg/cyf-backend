import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { BadRequestError } from '../backend/errors.js';

/**
 * VALIDATION_MODE=report (default): invalid bodies are logged but still handled, so a
 *   schema that is stricter than what the live app sends can't break production.
 * VALIDATION_MODE=enforce: invalid bodies are rejected with a 400 listing the bad fields.
 *
 * Roll out in report mode, watch the logs for `[validation]`, fix any schema that's too
 * strict, then switch to enforce.
 */
const isEnforcing = () => process.env.VALIDATION_MODE === 'enforce';

/** Field paths and messages only, never the submitted values (they may hold passwords). */
const describeIssues = (error: z.ZodError) =>
    error.issues.map((issue) => ({ field: issue.path.join('.') || '(body)', problem: issue.message }));

export const validateBody = (schema: z.ZodType) =>
    (req: Request, _res: Response, next: NextFunction) => {
        const result = schema.safeParse(req.body ?? {});
        if (result.success) {
            return next();
        }

        const issues = describeIssues(result.error);
        if (isEnforcing()) {
            const fields = issues.map((i) => i.field).join(', ');
            return next(new BadRequestError(`Invalid request: ${fields}`, 'VALIDATION_FAILED'));
        }

        console.warn(`[validation] would reject ${req.method} ${req.path}`, JSON.stringify(issues));
        next();
    };
