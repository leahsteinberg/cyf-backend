/**
 * acceptOffer: the race-safe accept flow.
 *
 * These are unit tests with a mocked Prisma: they check that each step issues the right
 * *conditional* write and reacts correctly to "0 rows changed". They can't prove real
 * Postgres locking/rollback behavior; that needs a test database (see TESTING_STRATEGY).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { createMockMeeting, createMockOffer } from '../helpers/mock-factories.js';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockTx = {
  offer: {
    updateMany: jest.fn<(args: any) => Promise<{ count: number }>>(),
    findUniqueOrThrow: jest.fn<(args: any) => Promise<unknown>>(),
  },
  meeting: {
    update: jest.fn<(args: any) => Promise<unknown>>(),
  },
  $queryRaw: jest.fn<(...args: any[]) => Promise<unknown[]>>(),
};

const mockPrisma = {
  $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
};

const mockEmitEvent = jest.fn();
const mockGetUserContextInfo = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/auth.js', () => ({
  prisma: mockPrisma,
  auth: { api: {} },
}));

jest.unstable_mockModule('../../backend/events/index.js', () => ({
  eventBus: { emitEvent: mockEmitEvent },
  EVENT_TYPES: { OFFER_ACCEPTED: 'OFFER_ACCEPTED', OFFER_CREATED: 'OFFER_CREATED' },
}));

jest.unstable_mockModule('../../backend/query/user-lookup.js', () => ({
  getUserContextInfo: mockGetUserContextInfo,
}));

const { acceptOffer, AcceptOfferError } = await import('../../backend/offer.js');
const { ConflictError, AppError } = await import('../../backend/errors.js');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const USER = 'user-acceptor';
const OFFER_ID = 'offer-1';
const MEETING_ID = 'meeting-1';

/** Sets up a successful claim (step 1) and a join (step 2) returning `meeting`. */
function arrangeHappyPath(meetingOverrides: Parameters<typeof createMockMeeting>[0] = {}) {
  const offer = createMockOffer({ id: OFFER_ID, meetingId: MEETING_ID, userOfferedId: USER });
  const meeting = createMockMeeting({
    id: MEETING_ID,
    userFromId: 'user-creator',
    meetingState: 'SEARCHING',
    acceptedUserIds: [USER],
    minParticipants: 1,
    maxParticipants: 1,
    ...meetingOverrides,
  });
  mockTx.offer.updateMany.mockResolvedValueOnce({ count: 1 }); // claim
  mockTx.offer.findUniqueOrThrow.mockResolvedValue(offer);
  mockTx.$queryRaw.mockResolvedValue([meeting]);
  mockTx.offer.updateMany.mockResolvedValue({ count: 0 }); // any later expire call
  return { offer, meeting };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTx.offer.updateMany.mockReset();
  mockPrisma.$transaction.mockImplementation(async (cb) => cb(mockTx));
  mockGetUserContextInfo.mockResolvedValue({ displayUsername: '@acceptor', username: 'acceptor', name: 'Acceptor' });
});

// ---------------------------------------------------------------------------
// Step 1: claiming the offer
// ---------------------------------------------------------------------------

describe('acceptOffer: claiming the offer', () => {
  it('runs everything inside a single transaction', async () => {
    arrangeHappyPath();
    await acceptOffer({ userId: USER, offerId: OFFER_ID });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('only claims an offer that is OPEN, unexpired, and addressed to this user', async () => {
    arrangeHappyPath();
    const before = Date.now();

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    const claim = mockTx.offer.updateMany.mock.calls[0]![0];
    expect(claim.where).toMatchObject({ id: OFFER_ID, userOfferedId: USER, offerState: 'OPEN' });
    expect(claim.where.expiresAt.gt).toBeInstanceOf(Date);
    expect(claim.where.expiresAt.gt.getTime()).toBeGreaterThanOrEqual(before);
    expect(claim.data).toEqual({ offerState: 'ACCEPTED' });
  });

  it('throws OFFER_NOT_AVAILABLE when no row matches (taken, expired, or not yours)', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(acceptOffer({ userId: USER, offerId: OFFER_ID })).rejects.toMatchObject({
      code: 'OFFER_NOT_AVAILABLE',
      status: 409,
    });
  });

  it('does not touch the meeting when the claim fails', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 0 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID }).catch(() => {});

    expect(mockTx.$queryRaw).not.toHaveBeenCalled();
    expect(mockTx.meeting.update).not.toHaveBeenCalled();
  });

  it('sends no notification when the claim fails', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 0 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID }).catch(() => {});

    expect(mockEmitEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Step 2: joining the meeting
// ---------------------------------------------------------------------------

describe('acceptOffer: joining the meeting', () => {
  it('joins the meeting the offer belongs to, as this user', async () => {
    arrangeHappyPath();
    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    // Tagged template: args are [strings, ...values]
    const [strings, ...values] = mockTx.$queryRaw.mock.calls[0]!;
    const sql = (strings as string[]).join('?');
    expect(sql).toContain('UPDATE "meeting"');
    expect(values).toContain(MEETING_ID);
    expect(values).toContain(USER);
  });

  it('re-checks joinability inside the UPDATE (state, capacity, not already joined)', async () => {
    arrangeHappyPath();
    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    const sql = (mockTx.$queryRaw.mock.calls[0]![0] as string[]).join('?');
    expect(sql).toMatch(/"meetingState" IN \('SEARCHING', 'ACCEPTED'\)/);
    expect(sql).toMatch(/cardinality\("acceptedUserIds"\) < "maxParticipants"/);
    expect(sql).toMatch(/NOT \(\? = ANY\("acceptedUserIds"\)\)/);
    expect(sql).toContain('RETURNING *');
  });

  it('throws MEETING_NOT_AVAILABLE when the meeting is full, closed, or already joined', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 1 });
    mockTx.offer.findUniqueOrThrow.mockResolvedValue(createMockOffer({ id: OFFER_ID, meetingId: MEETING_ID }));
    mockTx.$queryRaw.mockResolvedValue([]); // UPDATE matched no rows

    await expect(acceptOffer({ userId: USER, offerId: OFFER_ID })).rejects.toMatchObject({
      code: 'MEETING_NOT_AVAILABLE',
      status: 409,
    });
  });

  it('throws from inside the transaction so the offer claim is rolled back', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 1 });
    mockTx.offer.findUniqueOrThrow.mockResolvedValue(createMockOffer({ id: OFFER_ID, meetingId: MEETING_ID }));
    mockTx.$queryRaw.mockResolvedValue([]);

    // The transaction callback itself must reject; that's what makes Prisma roll back.
    let callbackResult: Promise<unknown> | undefined;
    mockPrisma.$transaction.mockImplementationOnce(async (cb) => {
      callbackResult = cb(mockTx);
      return callbackResult;
    });

    await acceptOffer({ userId: USER, offerId: OFFER_ID }).catch(() => {});
    await expect(callbackResult).rejects.toBeInstanceOf(AcceptOfferError);
  });

  it('sends no notification when joining fails', async () => {
    mockTx.offer.updateMany.mockResolvedValueOnce({ count: 1 });
    mockTx.offer.findUniqueOrThrow.mockResolvedValue(createMockOffer());
    mockTx.$queryRaw.mockResolvedValue([]);

    await acceptOffer({ userId: USER, offerId: OFFER_ID }).catch(() => {});

    expect(mockEmitEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Step 3: SEARCHING -> ACCEPTED
// ---------------------------------------------------------------------------

describe('acceptOffer: meeting state transition', () => {
  it('moves a SEARCHING meeting to ACCEPTED once minParticipants is reached', async () => {
    arrangeHappyPath({ meetingState: 'SEARCHING', acceptedUserIds: [USER], minParticipants: 1 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockTx.meeting.update).toHaveBeenCalledWith({
      where: { id: MEETING_ID },
      data: { meetingState: 'ACCEPTED' },
    });
  });

  it('stays SEARCHING while below minParticipants', async () => {
    arrangeHappyPath({ acceptedUserIds: [USER], minParticipants: 2, maxParticipants: 3 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockTx.meeting.update).not.toHaveBeenCalled();
  });

  it('does not re-transition a meeting that is already ACCEPTED (extra participants joining)', async () => {
    arrangeHappyPath({ meetingState: 'ACCEPTED', acceptedUserIds: ['someone', USER], minParticipants: 1, maxParticipants: 3 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockTx.meeting.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Step 4: expiring the remaining offers
// ---------------------------------------------------------------------------

describe('acceptOffer: expiring remaining offers', () => {
  it('expires every other OPEN offer when the meeting becomes full', async () => {
    arrangeHappyPath({ acceptedUserIds: [USER], maxParticipants: 1 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockTx.offer.updateMany).toHaveBeenLastCalledWith({
      where: { meetingId: MEETING_ID, offerState: 'OPEN' },
      data: { offerState: 'EXPIRED' },
    });
  });

  it('leaves other offers OPEN while there is still room', async () => {
    arrangeHappyPath({ acceptedUserIds: [USER], minParticipants: 1, maxParticipants: 3 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    // Only the claim call; no expire call.
    expect(mockTx.offer.updateMany).toHaveBeenCalledTimes(1);
  });

  it('expires remaining offers when the last of several slots is taken', async () => {
    arrangeHappyPath({ meetingState: 'ACCEPTED', acceptedUserIds: ['a', 'b', USER], maxParticipants: 3 });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockTx.offer.updateMany).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// After commit: result and notification
// ---------------------------------------------------------------------------

describe('acceptOffer: result and notification', () => {
  it('returns the accepted offer', async () => {
    const { offer } = arrangeHappyPath();

    const result = await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(result).toBe(offer);
  });

  it('notifies the meeting creator once, after the transaction', async () => {
    const { meeting } = arrangeHappyPath({ title: 'Catch up', intentLabel: 'catch_up' });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockEmitEvent).toHaveBeenCalledTimes(1);
    expect(mockEmitEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'OFFER_ACCEPTED',
      offerId: OFFER_ID,
      meetingId: MEETING_ID,
      acceptedByUserId: USER,
      meetingCreatorId: 'user-creator',
      meetingTitle: 'Catch up',
      scheduledFor: meeting.scheduledFor,
      intentLabel: 'catch_up',
    }));
  });

  it.each([
    [{ displayUsername: '@disp', username: 'user', name: 'Name' }, '@disp'],
    [{ displayUsername: null, username: 'user', name: 'Name' }, 'user'],
    [{ displayUsername: null, username: null, name: 'Name' }, 'Name'],
    [{ displayUsername: null, username: null, name: null }, 'A friend'],
    [null, 'A friend'],
  ])('uses the best available display name (%j -> %s)', async (user, expected) => {
    arrangeHappyPath();
    mockGetUserContextInfo.mockResolvedValue(user);

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockEmitEvent).toHaveBeenCalledWith(expect.objectContaining({ acceptedByDisplayName: expected }));
  });

  it('sends intentLabel as null when the meeting has none', async () => {
    arrangeHappyPath({ intentLabel: null });

    await acceptOffer({ userId: USER, offerId: OFFER_ID });

    expect(mockEmitEvent).toHaveBeenCalledWith(expect.objectContaining({ intentLabel: null }));
  });
});

// ---------------------------------------------------------------------------
// The error type
// ---------------------------------------------------------------------------

describe('AcceptOfferError', () => {
  it('is a 409 ConflictError so the error middleware returns Conflict', () => {
    const error = new AcceptOfferError('OFFER_NOT_AVAILABLE', 'gone');
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(409);
    expect(error.code).toBe('OFFER_NOT_AVAILABLE');
    expect(error.message).toBe('gone');
  });
});
