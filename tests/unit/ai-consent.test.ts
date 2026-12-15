import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockPrisma = {
  user: {
    findUnique: jest.fn<(args: any) => Promise<{ aiConsent: boolean | null } | null>>(),
    update: jest.fn<(args: any) => Promise<unknown>>(),
  },
};

jest.unstable_mockModule('../../backend/auth.js', () => ({ prisma: mockPrisma }));

const { getAiConsent, setAiConsent, requireAiConsent, AI_CONSENT_REQUIRED } = await import('../../backend/ai/ai-consent.js');
const { handleSetAiConsent, handleGetAiConsent } = await import('../../endpoint-handlers/ai-consent-handler.js');

describe('AI consent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getAiConsent', () => {
    it('returns null when never asked', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ aiConsent: null });
      expect(await getAiConsent('u1')).toBeNull();
    });

    it('returns null for an unknown user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      expect(await getAiConsent('nope')).toBeNull();
    });

    it('returns the stored answer', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ aiConsent: false });
      expect(await getAiConsent('u1')).toBe(false);
    });
  });

  describe('setAiConsent', () => {
    it('stores the answer with a timestamp', async () => {
      await setAiConsent('u1', true);
      const args = mockPrisma.user.update.mock.calls[0]![0];
      expect(args.where).toEqual({ id: 'u1' });
      expect(args.data.aiConsent).toBe(true);
      expect(args.data.aiConsentAt).toBeInstanceOf(Date);
    });
  });

  describe('requireAiConsent', () => {
    it('passes when the user said yes', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ aiConsent: true });
      await expect(requireAiConsent('u1')).resolves.toBeUndefined();
    });

    it.each([[false], [null]])('throws a 403 AI_CONSENT_REQUIRED when consent is %p', async (value) => {
      mockPrisma.user.findUnique.mockResolvedValue({ aiConsent: value });
      await expect(requireAiConsent('u1')).rejects.toMatchObject({ status: 403, code: AI_CONSENT_REQUIRED });
    });
  });

  describe('handlers', () => {
    const makeRes = () => {
      const res: any = {};
      res.json = jest.fn(() => res);
      res.status = jest.fn(() => res);
      return res;
    };

    it('set-ai-consent uses the session user, not the body', async () => {
      const res = makeRes();
      await handleSetAiConsent({ userId: 'session-user', body: { consent: true, userId: 'someone-else' } } as any, res);
      expect(mockPrisma.user.update.mock.calls[0]![0].where).toEqual({ id: 'session-user' });
      expect(res.json).toHaveBeenCalledWith({ aiConsent: true });
    });

    it('set-ai-consent rejects a missing or non-boolean value instead of saving "no"', async () => {
      await expect(handleSetAiConsent({ userId: 'u1', body: {} } as any, makeRes())).rejects.toMatchObject({ status: 400 });
      await expect(handleSetAiConsent({ userId: 'u1', body: { consent: 'yes' } } as any, makeRes())).rejects.toMatchObject({ status: 400 });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('requires a session', async () => {
      await expect(handleGetAiConsent({ body: {} } as any, makeRes())).rejects.toMatchObject({ status: 401 });
    });
  });
});
