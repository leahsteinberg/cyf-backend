/**
 * Errors that are an expected part of the API, not bugs. Throw one of these from a
 * handler or from domain logic and the error-handling middleware turns it into a
 * response with the right status code and a client-safe message.
 *
 * Anything else that is thrown is treated as a bug: logged in full on the server,
 * and the client only gets a generic 500.
 */
export class AppError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly code?: string,
    ) {
        super(message);
        this.name = new.target.name;
    }
}

export class BadRequestError extends AppError {
    constructor(message = 'Bad request', code?: string) { super(400, message, code); }
}

export class UnauthorizedError extends AppError {
    constructor(message = 'Unauthorized', code?: string) { super(401, message, code); }
}

export class ForbiddenError extends AppError {
    constructor(message = 'Forbidden', code?: string) { super(403, message, code); }
}

export class NotFoundError extends AppError {
    constructor(message = 'Not found', code?: string) { super(404, message, code); }
}

export class ConflictError extends AppError {
    constructor(message = 'Conflict', code?: string) { super(409, message, code); }
}
