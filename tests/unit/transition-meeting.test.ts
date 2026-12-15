/**
 * transitionMeeting: the meeting state machine. Checks (1) which state changes are
 * allowed at all, and (2) who may make them, based on the actor's role in the meeting.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { createMockMeeting } from '../helpers/mock-factories.js';
import type { Meeting, MeetingState } from '../../types.js';

const mockGetMeetingById = jest.fn<(args: any) => Promise<Meeting | null>>();
const mockUpdateMeetingState = jest.fn<(...args: any[]) => Promise<void>>();

jest.unstable_mockModule('../../backend/query/meeting-lookup.js', () => ({
  getMeetingById: mockGetMeetingById,
}));
jest.unstable_mockModule('../../backend/update/meeting-update.js', () => ({
  updateMeetingState: mockUpdateMeetingState,
}));

const { transitionMeeting } = await import('../../backend/transition-meeting.js');

const CREATOR = 'creator';
const TARGET = 'target';
const ACCEPTOR = 'acceptor';
const STRANGER = 'stranger';

/** Stores `meeting` so both the initial read and the post-update re-read return it. */
function given(overrides: Partial<Meeting>) {
  const meeting = createMockMeeting({ id: 'm1', userFromId: CREATOR, ...overrides });
  mockGetMeetingById.mockResolvedValue(meeting);
  return meeting;
}

const transition = (toState: MeetingState, actorId: string, extra: Record<string, unknown> = {}) =>
  transitionMeeting({ meetingId: 'm1', toState, actorId, ...extra });

let log: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  jest.clearAllMocks();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  mockUpdateMeetingState.mockResolvedValue(undefined);
});
afterEach(() => log.mockRestore());

describe('transitionMeeting: lookup', () => {
  it('throws when the meeting does not exist', async () => {
    mockGetMeetingById.mockResolvedValue(null);
    await expect(transition('CANCELED', CREATOR)).rejects.toThrow('Cannot find meeting: m1');
  });

  it('throws if the meeting disappears between update and re-read', async () => {
    const meeting = createMockMeeting({ id: 'm1', userFromId: CREATOR, meetingState: 'SEARCHING' });
    mockGetMeetingById.mockResolvedValueOnce(meeting).mockResolvedValueOnce(null);
    await expect(transition('CANCELED', CREATOR)).rejects.toThrow('Cannot fetch meeting after transition');
  });

  it('returns the re-read meeting and (for now) no domain events', async () => {
    given({ meetingState: 'SEARCHING' });
    const result = await transition('CANCELED', CREATOR);
    expect(result.meeting.id).toBe('m1');
    expect(result.events).toEqual([]);
  });
});

describe('transitionMeeting: allowed state changes', () => {
  // [from, to, actor, meeting overrides]
  const allowed: Array<[MeetingState, MeetingState, string, Partial<Meeting>]> = [
    ['DRAFT', 'SEARCHING', CREATOR, {}],
    ['DRAFT', 'DISMISSED_DRAFT', CREATOR, {}],
    ['SEARCHING', 'ACCEPTED', TARGET, { targetUserIds: [TARGET], targetType: 'FRIEND_SPECIFIC' }],
    ['SEARCHING', 'ACCEPTED', STRANGER, { targetType: 'OPEN' }],
    ['SEARCHING', 'REJECTED', TARGET, { targetUserIds: [TARGET], targetType: 'FRIEND_SPECIFIC' }],
    ['SEARCHING', 'CANCELED', CREATOR, {}],
    ['ACCEPTED', 'CANCELED', CREATOR, { acceptedUserIds: [ACCEPTOR] }],
    ['ACCEPTED', 'CANCELED', ACCEPTOR, { acceptedUserIds: [ACCEPTOR] }],
  ];

  it.each(allowed)('%s -> %s by %s', async (from, to, actor, overrides) => {
    given({ meetingState: from, ...overrides });
    await expect(transition(to, actor)).resolves.toBeDefined();
    expect(mockUpdateMeetingState).toHaveBeenCalledTimes(1);
  });
});

describe('transitionMeeting: forbidden state changes', () => {
  const forbidden: Array<[MeetingState, MeetingState]> = [
    ['DISMISSED_DRAFT', 'SEARCHING'],
    ['DRAFT', 'ACCEPTED'],
    ['DRAFT', 'CANCELED'],
    ['SEARCHING', 'DRAFT'],
    ['SEARCHING', 'PAST'],
    ['ACCEPTED', 'SEARCHING'],
    ['ACCEPTED', 'REJECTED'],
    ['CANCELED', 'ACCEPTED'],
    ['CANCELED', 'SEARCHING'],
    ['PAST', 'ACCEPTED'],
    ['PAST', 'CANCELED'],
    ['REJECTED', 'ACCEPTED'],
  ];

  it.each(forbidden)('%s -> %s is rejected', async (from, to) => {
    given({ meetingState: from, targetType: 'OPEN' });
    await expect(transition(to, CREATOR)).rejects.toThrow(`Incorrect state transition from ${from} to ${to}`);
    expect(mockUpdateMeetingState).not.toHaveBeenCalled();
  });

  it('terminal states have no way out except to PAST', async () => {
    for (const from of ['CANCELED', 'REJECTED', 'EXPIRED'] as MeetingState[]) {
      given({ meetingState: from });
      await expect(transition('SEARCHING', CREATOR)).rejects.toThrow();
    }
    expect(mockUpdateMeetingState).not.toHaveBeenCalled();
  });
});

describe('transitionMeeting: who may make a change', () => {
  it('only the creator can cancel a SEARCHING meeting, not a target', async () => {
    given({ meetingState: 'SEARCHING', targetUserIds: [TARGET], targetType: 'FRIEND_SPECIFIC' });
    await expect(transition('CANCELED', TARGET)).rejects.toThrow('for this user: target');
  });

  it('the creator cannot accept their own meeting', async () => {
    given({ meetingState: 'SEARCHING', targetType: 'FRIEND_SPECIFIC', targetUserIds: [TARGET] });
    await expect(transition('ACCEPTED', CREATOR)).rejects.toThrow('for this user: creator');
  });

  it('only the creator can dismiss a draft', async () => {
    given({ meetingState: 'DRAFT', targetUserIds: [TARGET] });
    await expect(transition('DISMISSED_DRAFT', TARGET)).rejects.toThrow();
  });

  it('a stranger cannot act on a FRIEND_SPECIFIC meeting at all', async () => {
    given({ meetingState: 'SEARCHING', targetType: 'FRIEND_SPECIFIC', targetUserIds: [TARGET] });
    await expect(transition('ACCEPTED', STRANGER))
      .rejects.toThrow('This is user does not have a valid role for this meeting.');
  });

  it('a stranger cannot cancel someone else\'s accepted meeting', async () => {
    given({ meetingState: 'ACCEPTED', acceptedUserIds: [ACCEPTOR], targetType: 'FRIEND_SPECIFIC' });
    await expect(transition('CANCELED', STRANGER)).rejects.toThrow();
  });

  it('a creator who is also a target is treated as a target, not the initiator', async () => {
    given({ meetingState: 'SEARCHING', targetUserIds: [CREATOR], targetType: 'FRIEND_SPECIFIC' });
    await expect(transition('CANCELED', CREATOR)).rejects.toThrow('for this user');
  });
});

describe('transitionMeeting: repeating the current state', () => {
  it.each(['SEARCHING', 'CANCELED', 'EXPIRED', 'PAST'] as MeetingState[])(
    '%s -> %s is a harmless no-op',
    async (state) => {
      const meeting = given({ meetingState: state });
      const result = await transition(state, CREATOR);
      expect(result).toEqual({ meeting, events: [] });
      expect(mockUpdateMeetingState).not.toHaveBeenCalled();
    },
  );

  it.each(['DRAFT', 'ACCEPTED', 'REJECTED', 'DISMISSED_DRAFT'] as MeetingState[])(
    '%s -> %s is an error (likely a double-submit bug)',
    async (state) => {
      given({ meetingState: state });
      await expect(transition(state, CREATOR)).rejects.toThrow(`Incorrect redundant state transition: ${state}`);
    },
  );
});

describe('transitionMeeting: what gets written', () => {
  it('records the target as acceptor when they accept', async () => {
    const meeting = given({ meetingState: 'SEARCHING', targetType: 'FRIEND_SPECIFIC', targetUserIds: [TARGET] });
    await transition('ACCEPTED', TARGET);
    expect(mockUpdateMeetingState).toHaveBeenCalledWith(meeting, 'ACCEPTED', TARGET, undefined, undefined);
  });

  it('records an open-invite acceptor', async () => {
    const meeting = given({ meetingState: 'SEARCHING', targetType: 'OPEN' });
    await transition('ACCEPTED', STRANGER);
    expect(mockUpdateMeetingState).toHaveBeenCalledWith(meeting, 'ACCEPTED', STRANGER, undefined, undefined);
  });

  it('records no acceptor for non-accept transitions', async () => {
    const meeting = given({ meetingState: 'SEARCHING' });
    await transition('CANCELED', CREATOR);
    expect(mockUpdateMeetingState).toHaveBeenCalledWith(meeting, 'CANCELED', null, undefined, undefined);
  });

  it('passes a new schedule through (accepting a suggestion at a new time)', async () => {
    const meeting = given({ meetingState: 'DRAFT' });
    const scheduledFor = new Date('2026-12-20T15:00:00Z');
    const scheduledEnd = new Date('2026-12-20T16:00:00Z');

    await transition('SEARCHING', CREATOR, { scheduledFor, scheduledEnd });

    expect(mockUpdateMeetingState).toHaveBeenCalledWith(meeting, 'SEARCHING', null, scheduledFor, scheduledEnd);
  });

  it('propagates a concurrent-change failure from the conditional update', async () => {
    given({ meetingState: 'SEARCHING' });
    mockUpdateMeetingState.mockRejectedValue(new Error('Meeting state has changed since it was read. Please retry.'));
    await expect(transition('CANCELED', CREATOR)).rejects.toThrow('Meeting state has changed');
  });
});
