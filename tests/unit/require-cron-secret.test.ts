import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { requireCronSecret } from '../../middleware/require-cron-secret.js';

const SECRET = 'a3f1c9e2b7d4a8f6c1e9b2d7a4f8c6e1';

function makeRes() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const run = (authorization?: string) => {
  const req = { headers: authorization === undefined ? {} : { authorization } } as Request;
  const res = makeRes();
  const next = jest.fn();
  requireCronSecret(req, res as unknown as Response, next as unknown as NextFunction);
  return { res, next };
};

describe('requireCronSecret', () => {
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  describe('when CRON_SECRET is not configured', () => {
    beforeEach(() => { delete process.env.CRON_SECRET; });

    it('turns the endpoint off with a 503', () => {
      const { res, next } = run(`Bearer ${SECRET}`);
      expect(res.status).toHaveBeenCalledWith(503);
      expect(next).not.toHaveBeenCalled();
    });

    it('cannot be bypassed with an empty bearer token', () => {
      const { next } = run('Bearer ');
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('when CRON_SECRET is configured', () => {
    beforeEach(() => { process.env.CRON_SECRET = SECRET; });

    it('lets the request through with the correct secret', () => {
      const { res, next } = run(`Bearer ${SECRET}`);
      expect(next).toHaveBeenCalledWith();
      expect(res.status).not.toHaveBeenCalled();
    });

    it.each([
      ['no Authorization header', undefined],
      ['an empty header', ''],
      ['a wrong secret of the same length', `Bearer ${'x'.repeat(SECRET.length)}`],
      ['a shorter prefix of the secret', `Bearer ${SECRET.slice(0, 10)}`],
      ['the secret plus extra characters', `Bearer ${SECRET}extra`],
      ['a different scheme', `Basic ${SECRET}`],
      ['the wrong case', `Bearer ${SECRET.toUpperCase()}`],
    ])('rejects %s with 401', (_label, header) => {
      const { res, next } = run(header);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Unauthorized' });
      expect(next).not.toHaveBeenCalled();
    });
  });
});
