/**
 * The error middleware: the one place thrown errors become HTTP responses.
 * The key promise: expected errors keep their status/message; anything else becomes a
 * generic 500 that never leaks internals.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { APIError } from 'better-auth/api';
import { errorHandler } from '../../middleware/error-handler.js';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../backend/errors.js';

function makeRes(headersSent = false) {
  const res = {
    headersSent,
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

const req = { method: 'POST', path: '/api/thing' } as Request;
const next = (() => {}) as NextFunction;

const run = (err: unknown, headersSent = false) => {
  const res = makeRes(headersSent);
  errorHandler(err, req, res as unknown as Response, next);
  return res;
};

let consoleError: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
});

describe('error classes', () => {
  it.each<[new () => AppError, number, string]>([
    [BadRequestError, 400, 'Bad request'],
    [UnauthorizedError, 401, 'Unauthorized'],
    [ForbiddenError, 403, 'Forbidden'],
    [NotFoundError, 404, 'Not found'],
    [ConflictError, 409, 'Conflict'],
  ])('%p has status %i and a default message', (ErrorClass, status, defaultMessage) => {
    const error = new ErrorClass();
    expect(error.status).toBe(status);
    expect(error.message).toBe(defaultMessage);
    expect(error.code).toBeUndefined();
  });

  it('keeps a custom message and code', () => {
    const error = new NotFoundError('Group not found', 'GROUP_NOT_FOUND');
    expect(error.message).toBe('Group not found');
    expect(error.code).toBe('GROUP_NOT_FOUND');
  });

  it('are AppErrors and real Errors (with a stack)', () => {
    const error = new ForbiddenError('nope');
    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(Error);
    expect(error.stack).toBeDefined();
  });

  it('use the subclass name', () => {
    expect(new ConflictError().name).toBe('ConflictError');
    expect(new AppError(418, 'teapot').name).toBe('AppError');
  });
});

describe('errorHandler: expected errors (AppError)', () => {
  it.each([
    [new BadRequestError('Group name cannot be empty'), 400],
    [new UnauthorizedError(), 401],
    [new ForbiddenError('Only the group owner can add members'), 403],
    [new NotFoundError('Group not found'), 404],
    [new ConflictError('Already a member'), 409],
    [new AppError(418, "I'm a teapot"), 418],
  ])('responds with the error status and message (%s)', (error, status) => {
    const res = run(error);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ error: error.message, message: error.message, code: undefined });
  });

  it('includes the error code when there is one', () => {
    const res = run(new ConflictError('Taken', 'OFFER_NOT_AVAILABLE'));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'OFFER_NOT_AVAILABLE' }));
  });

  it('does not log expected errors as bugs', () => {
    run(new NotFoundError());
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe('errorHandler: better-auth errors', () => {
  it('passes through status, message and code (e.g. wrong password)', () => {
    const error = new APIError('UNAUTHORIZED', {
      message: 'Invalid email or password',
      code: 'INVALID_EMAIL_OR_PASSWORD',
    });

    const res = run(error);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Invalid email or password',
      message: 'Invalid email or password',
      code: 'INVALID_EMAIL_OR_PASSWORD',
    });
  });

  it('includes `message`, which the app\'s auth screens read', () => {
    const res = run(new APIError('UNPROCESSABLE_ENTITY', { message: 'User already exists' }));
    const body = res.json.mock.calls[0]![0] as Record<string, unknown>;
    expect(body.message).toBe('User already exists');
    expect(res.status).toHaveBeenCalledWith(422);
  });
});

describe('errorHandler: malformed JSON', () => {
  it('turns a body-parser SyntaxError into a 400', () => {
    const error = Object.assign(new SyntaxError('Unexpected token } in JSON'), { body: '{"a":}' });

    const res = run(error);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Malformed JSON body' }));
  });

  it('treats a SyntaxError without a body (a code bug) as a 500', () => {
    const res = run(new SyntaxError('bad regex somewhere'));
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe('errorHandler: unexpected errors (bugs)', () => {
  it('responds with a generic 500', () => {
    const res = run(new Error('relation "meeting" does not exist'));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error', message: 'Internal server error' });
  });

  it('never sends the internal message or stack to the client', () => {
    const res = run(new Error('password authentication failed for user "postgres"'));
    const body = JSON.stringify(res.json.mock.calls[0]![0]);
    expect(body).not.toContain('postgres');
    expect(body).not.toContain('stack');
  });

  it('logs the full error with the route for debugging', () => {
    const error = new Error('boom');
    run(error);
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('POST /api/thing'), error);
  });

  it.each([['a string'], [42], [null], [undefined], [{ weird: true }]])(
    'handles non-Error throwables (%p) as a 500',
    (thrown) => {
      const res = run(thrown);
      expect(res.status).toHaveBeenCalledWith(500);
    },
  );
});

describe('errorHandler: response already started', () => {
  it('does not try to send a second response', () => {
    const res = run(new NotFoundError(), true);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('still logs the error', () => {
    run(new Error('late failure'), true);
    expect(consoleError).toHaveBeenCalled();
  });
});
