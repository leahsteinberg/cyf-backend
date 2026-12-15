/**
 * attachSession: phase 1 of server-verified identity. It must identify the user when a
 * valid session exists, never block a request, and log (without personal data) when the
 * client-supplied identity disagrees with the session.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';

const mockGetSession = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/auth.js', () => ({
  auth: { api: { getSession: mockGetSession } },
  prisma: {},
}));

jest.unstable_mockModule('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers: unknown) => headers),
}));

const { attachSession } = await import('../../middleware/attach-session.js');

const makeReq = (body: unknown = {}, headers: Record<string, string> = {}) =>
  ({ method: 'POST', path: '/api/get-offers', body, headers }) as unknown as Request;

const run = async (req: Request) => {
  const next = jest.fn();
  await attachSession(req, {} as Response, next as unknown as NextFunction);
  return next;
};

let log: ReturnType<typeof jest.spyOn>;
let warn: ReturnType<typeof jest.spyOn>;
let error: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  jest.clearAllMocks();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  error = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  log.mockRestore();
  warn.mockRestore();
  error.mockRestore();
});

describe('attachSession: with a valid session', () => {
  beforeEach(() => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' }, session: {} });
  });

  it('sets req.userId from the session', async () => {
    const req = makeReq({ userId: 'user-1' });
    await run(req);
    expect(req.userId).toBe('user-1');
  });

  it('passes the request headers to better-auth (where the Bearer token is)', async () => {
    const req = makeReq({}, { authorization: 'Bearer tok' });
    await run(req);
    expect(mockGetSession).toHaveBeenCalledWith({ headers: { authorization: 'Bearer tok' } });
  });

  it('always calls next() with no error', async () => {
    const next = await run(makeReq());
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it.each(['userId', 'userFromId', 'requesterId', 'id'])(
    'stays quiet when body.%s matches the session',
    async (field) => {
      await run(makeReq({ [field]: 'user-1' }));
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it.each(['userId', 'userFromId', 'requesterId', 'id'])(
    'warns about an identity mismatch in body.%s',
    async (field) => {
      await run(makeReq({ [field]: 'someone-else' }));
      expect(warn).toHaveBeenCalledWith(`[auth] identity-mismatch POST /api/get-offers field=${field}`);
    },
  );

  it('never logs the ids themselves', async () => {
    await run(makeReq({ userId: 'someone-else' }));
    const logged = [...warn.mock.calls, ...log.mock.calls].flat().join(' ');
    expect(logged).not.toContain('someone-else');
    expect(logged).not.toContain('user-1');
  });

  it('checks the first identity field present (userId before id)', async () => {
    await run(makeReq({ userId: 'user-1', id: 'meeting-xyz' }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores non-string identity fields', async () => {
    await run(makeReq({ userId: 12345 }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('copes with a missing or non-object body', async () => {
    for (const body of [undefined, null, 'text', 42]) {
      const next = await run(makeReq(body));
      expect(next).toHaveBeenCalledWith();
    }
  });
});

describe('attachSession: without a session', () => {
  beforeEach(() => {
    mockGetSession.mockResolvedValue(null);
  });

  it('leaves req.userId undefined', async () => {
    const req = makeReq({ userId: 'user-1' });
    await run(req);
    expect(req.userId).toBeUndefined();
  });

  it('does NOT block the request (non-enforcing phase)', async () => {
    const next = await run(makeReq({ userId: 'user-1' }));
    expect(next).toHaveBeenCalledWith();
  });

  it('logs a no-session line with the route', async () => {
    await run(makeReq());
    expect(log).toHaveBeenCalledWith('[auth] no-session POST /api/get-offers');
  });

  it('treats a session without a user id as no session', async () => {
    mockGetSession.mockResolvedValue({ user: null });
    const req = makeReq();
    await run(req);
    expect(req.userId).toBeUndefined();
  });
});

describe('attachSession: when session lookup fails', () => {
  beforeEach(() => {
    mockGetSession.mockRejectedValue(new Error('db down'));
  });

  it('still lets the request through', async () => {
    const next = await run(makeReq());
    expect(next).toHaveBeenCalledWith();
  });

  it('logs the failure', async () => {
    await run(makeReq());
    expect(error).toHaveBeenCalledWith('[auth] Failed to resolve session:', 'db down');
  });
});
