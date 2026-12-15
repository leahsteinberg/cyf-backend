/**
 * Offer endpoints: get, accept, reject.
 *
 * `it.failing` marks a KNOWN BUG: the test describes the correct behavior and is expected
 * to fail today. When the bug is fixed it will start "failing to fail"; then change it
 * to a normal `it`.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { Request, Response } from 'express';
import { createMockBroadcast, createMockMeeting, createMockOffer } from '../helpers/mock-factories.js';

const mockAcceptOffer = jest.fn<(args: any) => Promise<any>>();
const mockGetMeetingOffers = jest.fn<(args: any) => Promise<any[]>>();
const mockGetOfferById = jest.fn<(args: any) => Promise<any>>();
const mockGetOffersForUser = jest.fn<(args: any) => Promise<any[]>>();
const mockGetMeetingById = jest.fn<(args: any) => Promise<any>>();
const mockSetOfferRejected = jest.fn<(args: any) => Promise<any>>();
const mockTransitionMeeting = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/offer.js', () => ({
  acceptOffer: mockAcceptOffer,
  getMeetingOffers: mockGetMeetingOffers,
  getOfferById: mockGetOfferById,
  getOffersForUser: mockGetOffersForUser,
}));
jest.unstable_mockModule('../../backend/query/meeting-lookup.js', () => ({ getMeetingById: mockGetMeetingById }));
jest.unstable_mockModule('../../backend/update/offer-update.js', () => ({ setOfferRejected: mockSetOfferRejected }));
jest.unstable_mockModule('../../backend/update/meeting-update.js', () => ({ setMeetingState: jest.fn() }));
jest.unstable_mockModule('../../backend/transition-meeting.js', () => ({ transitionMeeting: mockTransitionMeeting }));

const { handleGetOffers, handleAcceptOffer, handleRejectOffer } = await import('../../endpoint-handlers/offer-handler.js');
const { ConflictError, ForbiddenError, NotFoundError } = await import('../../backend/errors.js');

function makeRes() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}
const req = (body: Record<string, unknown>) => ({ body }) as Request;
const call = async (handler: (req: Request, res: Response) => Promise<unknown>, body: Record<string, unknown>) => {
  const res = makeRes();
  await handler(req(body), res as unknown as Response);
  return res;
};

let spies: Array<ReturnType<typeof jest.spyOn>>;
beforeEach(() => {
  jest.clearAllMocks();
  spies = [jest.spyOn(console, 'log').mockImplementation(() => {}), jest.spyOn(console, 'error').mockImplementation(() => {})];
});
afterEach(() => spies.forEach((s) => s.mockRestore()));

// ---------------------------------------------------------------------------
// GET OFFERS
// ---------------------------------------------------------------------------

describe('handleGetOffers', () => {
  it('400s without a userId', async () => {
    const res = await call(handleGetOffers, {});
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockGetOffersForUser).not.toHaveBeenCalled();
  });

  it('returns the user\'s offers', async () => {
    const offers = [createMockOffer({ id: 'o1' })];
    mockGetOffersForUser.mockResolvedValue(offers);

    const res = await call(handleGetOffers, { userId: 'u1' });

    expect(mockGetOffersForUser).toHaveBeenCalledWith({ userId: 'u1' });
    expect(res.json).toHaveBeenCalledWith(offers);
  });

  it('500s (without details) when the lookup fails', async () => {
    mockGetOffersForUser.mockRejectedValue(new Error('db down'));
    const res = await call(handleGetOffers, { userId: 'u1' });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error' });
  });

  describe('broadcast de-duplication (fixed 2026-12-15: filtered list was computed but not returned)', () => {
    // getOffersForUser returns newest first, so the first broadcast seen per friend is the newest.
    const broadcastOffer = (id: string, friend: string) =>
      ({ ...createMockOffer({ id }), meeting: createMockBroadcast({ userFromId: friend }) });
    const scheduledOffer = (id: string, friend: string) =>
      ({ ...createMockOffer({ id }), meeting: createMockMeeting({ userFromId: friend, timeType: 'FUTURE' }) });

    it('shows only the newest broadcast per friend', async () => {
      const newer = broadcastOffer('newer', 'friend');
      const older = broadcastOffer('older', 'friend');
      mockGetOffersForUser.mockResolvedValue([newer, older]);

      const res = await call(handleGetOffers, { userId: 'u1' });

      expect(res.json).toHaveBeenCalledWith([newer]);
    });

    it('keeps one broadcast from each different friend', async () => {
      const fromA = broadcastOffer('a', 'friend-a');
      const fromB = broadcastOffer('b', 'friend-b');
      mockGetOffersForUser.mockResolvedValue([fromA, fromB]);

      const res = await call(handleGetOffers, { userId: 'u1' });

      expect(res.json).toHaveBeenCalledWith([fromA, fromB]);
    });

    it('keeps scheduled offers alongside a friend\'s broadcast', async () => {
      const live = broadcastOffer('live', 'friend');
      const olderLive = broadcastOffer('older-live', 'friend');
      const scheduled = scheduledOffer('scheduled', 'friend');
      mockGetOffersForUser.mockResolvedValue([live, scheduled, olderLive]);

      const res = await call(handleGetOffers, { userId: 'u1' });

      expect(res.json).toHaveBeenCalledWith([live, scheduled]);
    });

    it('preserves the newest-first order', async () => {
      const offers = [broadcastOffer('1', 'a'), scheduledOffer('2', 'b'), broadcastOffer('3', 'c'), broadcastOffer('4', 'a')];
      mockGetOffersForUser.mockResolvedValue(offers);

      const res = await call(handleGetOffers, { userId: 'u1' });

      const ids = (res.json.mock.calls[0]![0] as Array<{ id: string }>).map((o) => o.id);
      expect(ids).toEqual(['1', '2', '3']);
    });

    it('keeps offers that have no meeting attached', async () => {
      const orphan = createMockOffer({ id: 'orphan' });
      mockGetOffersForUser.mockResolvedValue([orphan]);

      const res = await call(handleGetOffers, { userId: 'u1' });

      expect(res.json).toHaveBeenCalledWith([orphan]);
    });

    it('returns an empty list when there are no offers', async () => {
      mockGetOffersForUser.mockResolvedValue([]);
      const res = await call(handleGetOffers, { userId: 'u1' });
      expect(res.json).toHaveBeenCalledWith([]);
    });
  });

  it('keeps non-broadcast offers from the same friend', async () => {
    const a = { ...createMockOffer({ id: 'a' }), meeting: createMockMeeting({ userFromId: 'friend', timeType: 'FUTURE' }) };
    const b = { ...createMockOffer({ id: 'b' }), meeting: createMockMeeting({ userFromId: 'friend', timeType: 'FUTURE' }) };
    mockGetOffersForUser.mockResolvedValue([a, b]);

    const res = await call(handleGetOffers, { userId: 'u1' });

    expect(res.json).toHaveBeenCalledWith([a, b]);
  });
});

// ---------------------------------------------------------------------------
// ACCEPT
// ---------------------------------------------------------------------------

describe('handleAcceptOffer', () => {
  it.each([[{}], [{ userId: 'u1' }], [{ offerId: 'o1' }]])('400s with incomplete body %j', async (body) => {
    const res = await call(handleAcceptOffer, body);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockAcceptOffer).not.toHaveBeenCalled();
  });

  it('accepts and returns the offer', async () => {
    const offer = createMockOffer({ id: 'o1', offerState: 'ACCEPTED' });
    mockAcceptOffer.mockResolvedValue(offer);

    const res = await call(handleAcceptOffer, { userId: 'u1', offerId: 'o1' });

    expect(mockAcceptOffer).toHaveBeenCalledWith({ userId: 'u1', offerId: 'o1' });
    expect(res.json).toHaveBeenCalledWith(offer);
  });

  it('lets a lost race (409) reach the error middleware', async () => {
    mockAcceptOffer.mockRejectedValue(new ConflictError('This offer is no longer available.', 'OFFER_NOT_AVAILABLE'));
    await expect(call(handleAcceptOffer, { userId: 'u1', offerId: 'o1' })).rejects.toBeInstanceOf(ConflictError);
  });
});

// ---------------------------------------------------------------------------
// REJECT
// ---------------------------------------------------------------------------

describe('handleRejectOffer', () => {
  const offer = createMockOffer({ id: 'o1', meetingId: 'm1', userOfferedId: 'u1', offerState: 'OPEN' });
  const meeting = createMockMeeting({ id: 'm1', meetingState: 'SEARCHING', acceptedUserIds: [], minParticipants: 1 });

  beforeEach(() => {
    mockGetOfferById.mockResolvedValue(offer);
    mockGetMeetingById.mockResolvedValue(meeting);
    mockSetOfferRejected.mockResolvedValue({ ...offer, offerState: 'REJECTED' });
    mockGetMeetingOffers.mockResolvedValue([]);
  });

  it.each([[{}], [{ userId: 'u1' }], [{ offerId: 'o1' }]])('400s with incomplete body %j', async (body) => {
    const res = await call(handleRejectOffer, body);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('rejects the offer and returns it', async () => {
    const res = await call(handleRejectOffer, { userId: 'u1', offerId: 'o1' });
    expect(mockSetOfferRejected).toHaveBeenCalledWith({ offerId: 'o1' });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ offerState: 'REJECTED' }));
  });

  it('marks the meeting REJECTED when this was the last open offer', async () => {
    mockGetMeetingOffers.mockResolvedValue([{ ...offer, offerState: 'REJECTED' }]);
    await call(handleRejectOffer, { userId: 'u1', offerId: 'o1' });
    expect(mockTransitionMeeting).toHaveBeenCalledWith({ meetingId: 'm1', toState: 'REJECTED', actorId: 'u1' });
  });

  it('leaves the meeting alone while other offers are still open', async () => {
    mockGetMeetingOffers.mockResolvedValue([{ ...offer, offerState: 'REJECTED' }, createMockOffer({ id: 'o2', offerState: 'OPEN' })]);
    await call(handleRejectOffer, { userId: 'u1', offerId: 'o1' });
    expect(mockTransitionMeeting).not.toHaveBeenCalled();
  });

  it('leaves the meeting alone if enough people already accepted', async () => {
    mockGetMeetingById.mockResolvedValue({ ...meeting, acceptedUserIds: ['u9'], minParticipants: 1 });
    await call(handleRejectOffer, { userId: 'u1', offerId: 'o1' });
    expect(mockTransitionMeeting).not.toHaveBeenCalled();
  });

  // Fixed 2026-12-15: these expected outcomes used to come back as a generic 500.
  // They're now typed errors that the error middleware turns into 404 / 409.
  const closedCases: Array<[string, () => unknown, typeof NotFoundError | typeof ConflictError, number, string]> = [
    ['the offer does not exist', () => mockGetOfferById.mockResolvedValue(null), NotFoundError, 404, 'OFFER_NOT_FOUND'],
    ['the offer is not open', () => mockGetOfferById.mockResolvedValue({ ...offer, offerState: 'ACCEPTED' }), ConflictError, 409, 'OFFER_NOT_OPEN'],
    ['the meeting is no longer searching', () => mockGetMeetingById.mockResolvedValue({ ...meeting, meetingState: 'ACCEPTED' }), ConflictError, 409, 'MEETING_NOT_OPEN'],
    ['the meeting is missing', () => mockGetMeetingById.mockResolvedValue(null), ConflictError, 409, 'MEETING_NOT_OPEN'],
  ];
  it.each(closedCases)('changes nothing and returns a typed 4xx when %s', async (_label, arrange, ErrorType, status, code) => {
    arrange();
    const res = makeRes();
    const promise = handleRejectOffer(req({ userId: 'u1', offerId: 'o1' }), res as unknown as Response);
    await expect(promise).rejects.toBeInstanceOf(ErrorType);
    await expect(promise).rejects.toMatchObject({ status, code });
    expect(mockSetOfferRejected).not.toHaveBeenCalled();
    expect(mockTransitionMeeting).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('lets unexpected errors reach the error middleware (which hides the details)', async () => {
    mockSetOfferRejected.mockRejectedValue(new Error('deadlock detected'));
    const res = makeRes();
    await expect(handleRejectOffer(req({ userId: 'u1', offerId: 'o1' }), res as unknown as Response))
      .rejects.toThrow('deadlock detected');
    expect(res.json).not.toHaveBeenCalled();
  });

  describe('ownership (fixed 2026-12-15: anyone could reject anyone\'s offer)', () => {
    const rejectAsIntruder = () => handleRejectOffer(req({ userId: 'intruder', offerId: 'o1' }), makeRes() as unknown as Response);

    it('refuses to reject an offer addressed to someone else with 403', async () => {
      const promise = rejectAsIntruder();
      await expect(promise).rejects.toBeInstanceOf(ForbiddenError);
      await expect(promise).rejects.toMatchObject({ status: 403, message: 'You can only reject offers sent to you.' });
    });

    it('changes nothing for a non-owner', async () => {
      await expect(rejectAsIntruder()).rejects.toThrow();
      expect(mockSetOfferRejected).not.toHaveBeenCalled();
      expect(mockTransitionMeeting).not.toHaveBeenCalled();
    });

    it('checks ownership before looking at the meeting', async () => {
      await expect(rejectAsIntruder()).rejects.toThrow();
      expect(mockGetMeetingById).not.toHaveBeenCalled();
    });

    it.each(['OPEN', 'ACCEPTED', 'REJECTED', 'EXPIRED'])(
      'gives a non-owner the same 403 whether the offer is %s (reveals nothing)',
      async (offerState) => {
        mockGetOfferById.mockResolvedValue({ ...offer, offerState });
        await expect(rejectAsIntruder()).rejects.toMatchObject({ status: 403 });
      },
    );

    it('still lets the recipient reject it', async () => {
      const res = await call(handleRejectOffer, { userId: 'u1', offerId: 'o1' });
      expect(mockSetOfferRejected).toHaveBeenCalledWith({ offerId: 'o1' });
      expect(res.status).not.toHaveBeenCalled();
    });
  });
});
