import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { validateBody } from '../../middleware/validate.js';
import { BadRequestError } from '../../backend/errors.js';
import {
  addUserSignalBody,
  createMeetingBody,
  offerActionBody,
  searchUsersBody,
  signInBody,
} from '../../validation/schemas.js';

const run = (schema: Parameters<typeof validateBody>[0], body: unknown) => {
  const next = jest.fn<NextFunction>();
  validateBody(schema)({ body, method: 'POST', path: '/test' } as Request, {} as Response, next as unknown as NextFunction);
  return next;
};

describe('validateBody middleware', () => {
  const originalMode = process.env.VALIDATION_MODE;
  let warn: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env.VALIDATION_MODE = originalMode;
    warn.mockRestore();
  });

  it('calls next() with no error for a valid body', () => {
    const next = run(offerActionBody, { userId: 'u1', offerId: 'o1' });
    expect(next).toHaveBeenCalledWith();
  });

  describe('report mode (default)', () => {
    beforeEach(() => { delete process.env.VALIDATION_MODE; });

    it('lets an invalid body through but logs it', () => {
      const next = run(offerActionBody, { userId: 'u1' });
      expect(next).toHaveBeenCalledWith();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('[validation]'), expect.stringContaining('offerId'));
    });

    it('never logs submitted values', () => {
      run(signInBody, { email: 'not-an-email', password: '' });
      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).not.toContain('not-an-email');
    });
  });

  describe('enforce mode', () => {
    beforeEach(() => { process.env.VALIDATION_MODE = 'enforce'; });

    it('passes a 400 BadRequestError naming the bad fields', () => {
      const next = run(offerActionBody, { userId: 'u1' });
      const error = next.mock.calls[0]?.[0];
      expect(error).toBeInstanceOf(BadRequestError);
      expect((error as unknown as BadRequestError).status).toBe(400);
      expect((error as unknown as BadRequestError).message).toContain('offerId');
    });

    it('treats a missing body as empty', () => {
      const next = run(offerActionBody, undefined);
      expect(next.mock.calls[0]?.[0]).toBeInstanceOf(BadRequestError);
    });
  });
});

describe('schemas', () => {
  it('allows extra fields the handler ignores', () => {
    expect(offerActionBody.safeParse({ userId: 'u1', offerId: 'o1', extra: true }).success).toBe(true);
  });

  it('accepts null for optional fields', () => {
    const result = createMeetingBody.safeParse({ userFromId: 'u1', intentLabel: null, groupId: null });
    expect(result.success).toBe(true);
  });

  it('accepts ISO strings and epoch millis as dates, rejects garbage', () => {
    expect(createMeetingBody.safeParse({ userFromId: 'u1', scheduledFor: '2026-12-12T10:00:00.000Z' }).success).toBe(true);
    expect(createMeetingBody.safeParse({ userFromId: 'u1', scheduledFor: 1765533600000 }).success).toBe(true);
    expect(createMeetingBody.safeParse({ userFromId: 'u1', scheduledFor: 'next tuesday-ish' }).success).toBe(false);
  });

  it('rejects unknown enum values', () => {
    expect(createMeetingBody.safeParse({ userFromId: 'u1', timeType: 'SOMETIME' }).success).toBe(false);
  });

  it('requires search queries of at least 2 characters', () => {
    expect(searchUsersBody.safeParse({ requesterId: 'u1', query: ' a ' }).success).toBe(false);
    expect(searchUsersBody.safeParse({ requesterId: 'u1', query: 'al' }).success).toBe(true);
  });

  describe('add-user-signal', () => {
    it('requires SOCIAL_BATTERY level to be an integer from 1 to 5', () => {
      const parse = (level: unknown) =>
        addUserSignalBody.safeParse({ userId: 'u1', type: 'SOCIAL_BATTERY', payload: { level } }).success;
      expect(parse(3)).toBe(true);
      expect(parse(0)).toBe(false);
      expect(parse(6)).toBe(false);
      expect(parse(2.5)).toBe(false);
      expect(parse('3')).toBe(false);
    });

    it('does not apply the level rule to other signal types', () => {
      const result = addUserSignalBody.safeParse({ userId: 'u1', type: 'CALL_INTENT', payload: { targetUserIds: ['u2'] } });
      expect(result.success).toBe(true);
    });
  });
});
