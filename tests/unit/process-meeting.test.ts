/**
 * process-meeting.ts: creating offers for a new meeting, and the cleanup round that
 * settles SEARCHING meetings (PAST / ACCEPTED / REJECTED).
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { createMockMeeting, createMockBroadcast, createMockOffer } from '../helpers/mock-factories.js';

const mockGetMeetingOffers = jest.fn<(args: any) => Promise<any[]>>();
const mockCreateOffer = jest.fn<(args: any) => Promise<any>>();
const mockSetOffersExpired = jest.fn<(offers: any[]) => Promise<any>>();
const mockSetMeetingState = jest.fn<(args: any) => Promise<any>>();
const mockGetFriendIds = jest.fn<(id: string) => Promise<string[]>>();
const mockEmitEvent = jest.fn();
const mockGetUserContextInfo = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/offer.js', () => ({
  getMeetingOffers: mockGetMeetingOffers,
  createOffer: mockCreateOffer,
  setOffersExpired: mockSetOffersExpired,
}));
jest.unstable_mockModule('../../backend/update/meeting-update.js', () => ({
  setMeetingState: mockSetMeetingState,
}));
jest.unstable_mockModule('../../backend/friendship.js', () => ({
  getFriendIds: mockGetFriendIds,
}));
jest.unstable_mockModule('../../backend/events/index.js', () => ({
  eventBus: { emitEvent: mockEmitEvent },
  EVENT_TYPES: { OFFER_CREATED: 'OFFER_CREATED' },
}));
jest.unstable_mockModule('../../backend/query/user-lookup.js', () => ({
  getUserContextInfo: mockGetUserContextInfo,
}));

const { processOffersForNewMeeting, processOffersForMeeting, makeOffer } = await import('../../backend/process-meeting.js');

const HOUR = 60 * 60 * 1000;
const inHours = (n: number) => new Date(Date.now() + n * HOUR);

let log: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  jest.clearAllMocks();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  mockGetFriendIds.mockResolvedValue(['f1', 'f2', 'f3']);
  mockCreateOffer.mockImplementation(async ({ meetingId, userOfferedId, expiresAt }) =>
    createMockOffer({ id: `offer-${userOfferedId}`, meetingId, userOfferedId, expiresAt }));
  mockGetUserContextInfo.mockResolvedValue({ displayUsername: '@creator' });
  mockGetMeetingOffers.mockResolvedValue([]);
});
afterEach(() => log.mockRestore());

// ---------------------------------------------------------------------------
// Creating offers
// ---------------------------------------------------------------------------

describe('processOffersForNewMeeting: who gets an offer', () => {
  it('OPEN meeting: offers every friend', async () => {
    await processOffersForNewMeeting(createMockMeeting({ userFromId: 'me', targetUserIds: [] }));
    expect(mockCreateOffer.mock.calls.map(([a]) => a.userOfferedId).sort()).toEqual(['f1', 'f2', 'f3']);
  });

  it('targeted meeting: offers only the targets', async () => {
    await processOffersForNewMeeting(createMockMeeting({ targetUserIds: ['f2'], targetType: 'FRIEND_SPECIFIC' }));
    expect(mockCreateOffer).toHaveBeenCalledTimes(1);
    expect(mockCreateOffer).toHaveBeenCalledWith(expect.objectContaining({ userOfferedId: 'f2' }));
  });

  it('refuses to offer to someone who is not a friend', async () => {
    await expect(processOffersForNewMeeting(createMockMeeting({ targetUserIds: ['f1', 'stranger'] })))
      .rejects.toThrow('stranger');
    expect(mockCreateOffer).not.toHaveBeenCalled();
  });

  it('creates no offers when the user has no friends', async () => {
    mockGetFriendIds.mockResolvedValue([]);
    await processOffersForNewMeeting(createMockMeeting());
    expect(mockCreateOffer).not.toHaveBeenCalled();
  });

  it('creates no offers for UNKNOWN-time meetings (drafts)', async () => {
    await processOffersForNewMeeting(createMockMeeting({ timeType: 'UNKNOWN' }));
    expect(mockCreateOffer).not.toHaveBeenCalled();
  });

  it.each([
    ['no id', { id: '' }],
    ['no creator', { userFromId: '' }],
  ])('rejects an invalid meeting (%s)', async (_label, overrides) => {
    await expect(processOffersForNewMeeting(createMockMeeting(overrides as any))).rejects.toThrow('Invalid meeting');
  });
});

describe('processOffersForNewMeeting: when offers expire', () => {
  it('broadcast (IMMEDIATE): offers expire at the end of the window', async () => {
    const meeting = createMockBroadcast({ scheduledFor: inHours(0), scheduledEnd: inHours(1) });
    await processOffersForNewMeeting(meeting);
    expect(mockCreateOffer).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: meeting.scheduledEnd }));
  });

  it('future meeting: offers expire when the meeting starts', async () => {
    const meeting = createMockMeeting({ timeType: 'FUTURE', scheduledFor: inHours(24), scheduledEnd: inHours(25) });
    await processOffersForNewMeeting(meeting);
    expect(mockCreateOffer).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: meeting.scheduledFor }));
  });

  it('falls back to the old meetingType when timeType is missing', async () => {
    const meeting = createMockMeeting({ timeType: null as any, meetingType: 'BROADCAST', scheduledEnd: inHours(1) });
    await processOffersForNewMeeting(meeting);
    expect(mockCreateOffer).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: meeting.scheduledEnd }));
  });
});

describe('processOffersForNewMeeting: notifications', () => {
  it('emits one OFFER_CREATED event per offer', async () => {
    await processOffersForNewMeeting(createMockMeeting());
    expect(mockEmitEvent).toHaveBeenCalledTimes(3);
  });

  it('suppresses the notification for the listed users only', async () => {
    await processOffersForNewMeeting(createMockMeeting(), ['f2']);
    const suppressed = Object.fromEntries(mockEmitEvent.mock.calls.map(([e]: any) => [e.userOfferedId, e.suppressNotification]));
    expect(suppressed).toEqual({ f1: false, f2: true, f3: false });
  });
});

describe('makeOffer', () => {
  const meeting = createMockMeeting({ id: 'm1', userFromId: 'creator', title: 'Walk', intentLabel: 'walk' });

  it('creates the offer and returns it', async () => {
    const offer = await makeOffer({ meeting, userOfferedId: 'f1', expiresAt: inHours(1) });
    expect(offer?.userOfferedId).toBe('f1');
  });

  it('includes the meeting details in the event', async () => {
    await makeOffer({ meeting, userOfferedId: 'f1', expiresAt: inHours(1) });
    expect(mockEmitEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'OFFER_CREATED',
      meetingId: 'm1',
      userOfferedId: 'f1',
      broadcasterDisplayName: '@creator',
      meetingTitle: 'Walk',
      intentLabel: 'walk',
      suppressNotification: false,
    }));
  });

  it.each([
    [{ displayUsername: null, username: 'creator', name: 'C' }, 'creator'],
    [{ displayUsername: null, username: null, name: 'C' }, 'C'],
    [null, 'A friend'],
  ])('falls back through display names (%j -> %s)', async (user, expected) => {
    mockGetUserContextInfo.mockResolvedValue(user);
    await makeOffer({ meeting, userOfferedId: 'f1', expiresAt: inHours(1) });
    expect(mockEmitEvent).toHaveBeenCalledWith(expect.objectContaining({ broadcasterDisplayName: expected }));
  });

  it('emits nothing if the offer was not created', async () => {
    mockCreateOffer.mockResolvedValue(undefined);
    await makeOffer({ meeting, userOfferedId: 'f1', expiresAt: inHours(1) });
    expect(mockEmitEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The cleanup round
// ---------------------------------------------------------------------------

describe('processOffersForMeeting: cleanup round', () => {
  it('skips dismissed drafts entirely', async () => {
    await processOffersForMeeting(createMockMeeting({ meetingState: 'DISMISSED_DRAFT' }));
    expect(mockGetMeetingOffers).not.toHaveBeenCalled();
    expect(mockSetMeetingState).not.toHaveBeenCalled();
  });

  it('moves an expired broadcast to PAST and expires its offers', async () => {
    const meeting = createMockBroadcast({ id: 'b1', scheduledFor: inHours(-2), scheduledEnd: inHours(-1) });
    const offers = [createMockOffer({ id: 'o1' }), createMockOffer({ id: 'o2' })];
    mockGetMeetingOffers.mockResolvedValue(offers);

    await processOffersForMeeting(meeting);

    expect(mockSetOffersExpired).toHaveBeenCalledWith(offers);
    expect(mockSetMeetingState).toHaveBeenCalledWith({ meetingId: 'b1', meetingState: 'PAST' });
  });

  it('moves a future meeting to PAST once its start time has passed', async () => {
    const meeting = createMockMeeting({ id: 'm1', timeType: 'FUTURE', scheduledFor: inHours(-1), scheduledEnd: inHours(1) });
    await processOffersForMeeting(meeting);
    expect(mockSetMeetingState).toHaveBeenCalledWith({ meetingId: 'm1', meetingState: 'PAST' });
  });

  it('leaves a live broadcast with open offers alone', async () => {
    const meeting = createMockBroadcast({ scheduledFor: inHours(0), scheduledEnd: inHours(1) });
    mockGetMeetingOffers.mockResolvedValue([createMockOffer({ offerState: 'OPEN' })]);

    await processOffersForMeeting(meeting);

    expect(mockSetMeetingState).not.toHaveBeenCalled();
    expect(mockSetOffersExpired).not.toHaveBeenCalled();
  });

  it('settles a meeting with an accepted offer: ACCEPTED, other offers expired', async () => {
    const meeting = createMockMeeting({ id: 'm1', timeType: 'FUTURE', scheduledFor: inHours(5), scheduledEnd: inHours(6) });
    const accepted = createMockOffer({ id: 'win', offerState: 'ACCEPTED' });
    const other = createMockOffer({ id: 'other', offerState: 'OPEN' });
    mockGetMeetingOffers.mockResolvedValue([accepted, other]);

    await processOffersForMeeting(meeting);

    expect(mockSetOffersExpired).toHaveBeenCalledWith([other]);
    expect(mockSetMeetingState).toHaveBeenCalledWith({ meetingId: 'm1', meetingState: 'ACCEPTED' });
  });

  it('marks a meeting REJECTED when every offer was rejected or expired', async () => {
    const meeting = createMockMeeting({ id: 'm1', timeType: 'FUTURE', scheduledFor: inHours(5), scheduledEnd: inHours(6) });
    mockGetMeetingOffers.mockResolvedValue([
      createMockOffer({ offerState: 'REJECTED' }),
      createMockOffer({ offerState: 'EXPIRED' }),
    ]);

    await processOffersForMeeting(meeting);

    expect(mockSetMeetingState).toHaveBeenCalledWith({ meetingId: 'm1', meetingState: 'REJECTED' });
  });

  it('does not reject a meeting that never had offers', async () => {
    const meeting = createMockMeeting({ timeType: 'FUTURE', scheduledFor: inHours(5), scheduledEnd: inHours(6) });
    mockGetMeetingOffers.mockResolvedValue([]);

    await processOffersForMeeting(meeting);

    expect(mockSetMeetingState).not.toHaveBeenCalled();
  });

  it('PAST wins over ACCEPTED when the meeting time has gone by', async () => {
    const meeting = createMockBroadcast({ id: 'b1', scheduledFor: inHours(-2), scheduledEnd: inHours(-1) });
    mockGetMeetingOffers.mockResolvedValue([createMockOffer({ offerState: 'ACCEPTED' })]);

    await processOffersForMeeting(meeting);

    expect(mockSetMeetingState).toHaveBeenCalledTimes(1);
    expect(mockSetMeetingState).toHaveBeenCalledWith({ meetingId: 'b1', meetingState: 'PAST' });
  });

  it('is safe to run twice (idempotent)', async () => {
    const meeting = createMockBroadcast({ id: 'b1', scheduledFor: inHours(-2), scheduledEnd: inHours(-1) });
    await processOffersForMeeting(meeting);
    await processOffersForMeeting(meeting);
    expect(mockSetMeetingState.mock.calls).toEqual([
      [{ meetingId: 'b1', meetingState: 'PAST' }],
      [{ meetingId: 'b1', meetingState: 'PAST' }],
    ]);
  });
});
