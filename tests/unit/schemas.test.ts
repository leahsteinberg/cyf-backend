/**
 * Table-driven tests for every request schema in validation/schemas.ts.
 *
 * For each schema we list the smallest valid body. From that, the tests check:
 * - the minimal body passes, and still passes with unknown extra fields
 * - an empty body fails
 * - removing ANY required field fails (generated per field)
 * - wrong types for required fields fail
 *
 * A guard test fails if a schema is added without an entry here, so new endpoints
 * can't silently skip validation tests.
 */
import { describe, it, expect } from '@jest/globals';
import type { z } from 'zod';
import * as schemas from '../../validation/schemas.js';

const IMG = { imageBase64: 'iVBORw0KGgo=', mimeType: 'image/png' };
const SIGN_UP = {
  email: 'a@b.com',
  phoneNumber: '+15551234567',
  name: 'A Person',
  password: 'pw',
  username: 'a_person',
};

/** schema export name -> minimal valid body (only required fields). */
const minimalBodies: Record<keyof typeof schemas, Record<string, unknown>> = {
  signInBody: { email: 'a@b.com', password: 'pw' },
  signUpPhoneBody: SIGN_UP,
  registerPushBody: { userId: 'u1', pushToken: 'ExponentPushToken[abc]' },
  userByPhoneBody: { userPhoneNumber: '+15551234567' },
  getProfileBody: { userId: 'u1' },
  createInviteBody: { userFromId: 'u1', userToPhoneNumber: '+15551234567' },
  signUpAcceptInviteBody: { ...SIGN_UP, token: 'invite-token' },
  acceptInviteBody: { userId: 'u1', token: 'invite-token' },
  getInvitesBody: { id: 'u1' },
  removeInviteBody: { inviteId: 'inv1' },
  getFriendsBody: { id: 'u1' },
  searchUsersBody: { requesterId: 'u1', query: 'al' },
  sendFriendRequestBody: { userFromId: 'u1', userToId: 'u2' },
  blockUserBody: { blockedUserId: 'u2' },
  reportUserBody: { reportedUserId: 'u2', reason: 'SPAM' },
  setAiConsentBody: { consent: true },
  createGroupBody: { userId: 'u1', name: 'Crew' },
  getGroupsBody: { userId: 'u1' },
  groupMemberBody: { requesterId: 'u1', groupId: 'g1', userId: 'u2' },
  deleteGroupBody: { requesterId: 'u1', groupId: 'g1' },
  createMeetingBody: { userFromId: 'u1' },
  createSmartMeetingBody: { userFromId: 'u1' },
  getMeetingsBody: { userFromId: 'u1' },
  cancelMeetingBody: { meetingId: 'm1', userId: 'u1' },
  getOffersBody: { userId: 'u1' },
  offerActionBody: { userId: 'u1', offerId: 'o1' },
  broadcastNowBody: { userId: 'u1' },
  broadcastUserBody: { userId: 'u1' },
  callStartBody: { userId: 'u1', meetingId: 'm1' },
  callEndBody: { userId: 'u1', meetingId: 'm1' },
  callErrorBody: { userId: 'u1', meetingId: 'm1', errorType: 'NETWORK' },
  getUserSignalsBody: { userId: 'u1' },
  addUserSignalBody: { userId: 'u1', type: 'WALK_PATTERN' },
  removeUserSignalBody: { userId: 'u1', signalId: 's1' },
  acceptSuggestionBody: { meetingId: 'm1', userId: 'u1' },
  dismissSuggestionBody: { meetingId: 'm1', userId: 'u1' },
  createSuggestionBody: { userFromId: 'u1' },
  suggestNewTimeBody: { meetingId: 'm1', userId: 'u1', modifier: 'later in the day' },
  uploadAvatarBody: { userId: 'u1', ...IMG },
  getAvatarBody: { userId: 'u1' },
  uploadMeetingPhotoBody: { meetingId: 'm1', ...IMG },
  deleteMeetingPhotoBody: { meetingId: 'm1' },
  updateMeetingMetaBody: { meetingId: 'm1' },
};

const entries = Object.entries(minimalBodies) as Array<[keyof typeof schemas, Record<string, unknown>]>;
const schemaFor = (name: keyof typeof schemas) => schemas[name] as z.ZodType;
const passes = (name: keyof typeof schemas, body: unknown) => schemaFor(name).safeParse(body).success;

describe('schema coverage', () => {
  it('every exported schema has a minimal body in this test', () => {
    const exported = Object.keys(schemas).sort();
    const covered = Object.keys(minimalBodies).sort();
    expect(covered).toEqual(exported);
  });
});

describe.each(entries)('%s', (name, minimal) => {
  it('accepts the minimal valid body', () => {
    const result = schemaFor(name).safeParse(minimal);
    if (!result.success) throw new Error(JSON.stringify(result.error.issues));
  });

  it('accepts unknown extra fields', () => {
    expect(passes(name, { ...minimal, someNewField: 'x', nested: { a: 1 } })).toBe(true);
  });

  it('rejects an empty body', () => {
    expect(passes(name, {})).toBe(false);
  });

  it.each(Object.keys(minimal))('rejects a body missing "%s"', (field) => {
    const body = { ...minimal };
    delete body[field];
    expect(passes(name, body)).toBe(false);
  });

  it.each(Object.keys(minimal))('rejects null for required "%s"', (field) => {
    expect(passes(name, { ...minimal, [field]: null })).toBe(false);
  });

  it.each(Object.keys(minimal))('rejects an object where "%s" should be a string', (field) => {
    expect(passes(name, { ...minimal, [field]: { not: 'a string' } })).toBe(false);
  });
});

describe('specific rules', () => {
  it('ids must be non-empty', () => {
    expect(passes('offerActionBody', { userId: '', offerId: 'o1' })).toBe(false);
  });

  it('email must look like an email', () => {
    expect(passes('signInBody', { email: 'not-an-email', password: 'pw' })).toBe(false);
  });

  it('names must not be blank', () => {
    expect(passes('createGroupBody', { userId: 'u1', name: '   ' })).toBe(false);
  });

  it('image uploads must be image MIME types', () => {
    expect(passes('uploadAvatarBody', { userId: 'u1', imageBase64: 'x', mimeType: 'application/pdf' })).toBe(false);
    expect(passes('uploadAvatarBody', { userId: 'u1', imageBase64: 'x', mimeType: 'image/jpeg' })).toBe(true);
  });

  it('call duration cannot be negative', () => {
    expect(passes('callEndBody', { userId: 'u1', meetingId: 'm1', duration: -5 })).toBe(false);
    expect(passes('callEndBody', { userId: 'u1', meetingId: 'm1', duration: 0 })).toBe(true);
  });

  it.each(['completed', 'error', 'user_hangup', 'timeout'])('accepts endReason %s', (endReason) => {
    expect(passes('callEndBody', { userId: 'u1', meetingId: 'm1', endReason })).toBe(true);
  });

  it('rejects an unknown endReason', () => {
    expect(passes('callEndBody', { userId: 'u1', meetingId: 'm1', endReason: 'aliens' })).toBe(false);
  });

  it.each(['video', 'audio'])('accepts callType %s', (callType) => {
    expect(passes('callStartBody', { userId: 'u1', meetingId: 'm1', callType })).toBe(true);
  });

  it.each(['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'IMPERSONATION', 'OTHER'])('accepts report reason %s', (reason) => {
    expect(passes('reportUserBody', { reportedUserId: 'u2', reason })).toBe(true);
  });

  it('caps report details at 2000 characters', () => {
    expect(passes('reportUserBody', { reportedUserId: 'u2', reason: 'OTHER', details: 'x'.repeat(2000) })).toBe(true);
    expect(passes('reportUserBody', { reportedUserId: 'u2', reason: 'OTHER', details: 'x'.repeat(2001) })).toBe(false);
  });

  it.each(['WALK_PATTERN', 'CALL_INTENT', 'TIME_OF_DAY_PREFERENCE', 'WORK_HOURS'])('accepts signal type %s', (type) => {
    expect(passes('addUserSignalBody', { userId: 'u1', type })).toBe(true);
  });

  it('SOCIAL_BATTERY requires a payload level', () => {
    expect(passes('addUserSignalBody', { userId: 'u1', type: 'SOCIAL_BATTERY' })).toBe(false);
    expect(passes('addUserSignalBody', { userId: 'u1', type: 'SOCIAL_BATTERY', payload: { level: 5 } })).toBe(true);
  });

  it('signal payload must be an object', () => {
    expect(passes('addUserSignalBody', { userId: 'u1', type: 'CALL_INTENT', payload: ['u2'] })).toBe(false);
  });

  it.each([
    ['ISO string', '2026-12-20T15:00:00.000Z'],
    ['date-only string', '2026-12-20'],
    ['epoch millis', 1766242800000],
  ])('accepts a %s as a date', (_label, value) => {
    expect(passes('acceptSuggestionBody', { meetingId: 'm1', userId: 'u1', scheduledFor: value })).toBe(true);
  });

  it.each([['garbage', 'whenever'], ['boolean', true], ['empty string', '']])(
    'rejects a %s as a date',
    (_label, value) => {
      expect(passes('acceptSuggestionBody', { meetingId: 'm1', userId: 'u1', scheduledFor: value })).toBe(false);
    },
  );

  it('meeting creation accepts every optional field set to null (what the app often sends)', () => {
    expect(passes('createMeetingBody', {
      userFromId: 'u1',
      title: null, intentLabel: null, scheduledFor: null, scheduledEnd: null,
      timeType: null, targetType: null, sourceType: null, targetUserIds: null,
      targetUserId: null, groupId: null, meetingType: null,
    })).toBe(true);
  });

  it('meeting creation validates each enum', () => {
    const base = { userFromId: 'u1' };
    expect(passes('createMeetingBody', { ...base, timeType: 'FUTURE', targetType: 'GROUP', sourceType: 'USER_INTENT', meetingType: 'ADVANCE' })).toBe(true);
    expect(passes('createMeetingBody', { ...base, targetType: 'EVERYONE' })).toBe(false);
    expect(passes('createMeetingBody', { ...base, sourceType: 'AI' })).toBe(false);
    expect(passes('createMeetingBody', { ...base, meetingType: 'SOMETIME' })).toBe(false);
  });

  it('target ids must be a list of non-empty strings', () => {
    expect(passes('broadcastNowBody', { userId: 'u1', targetUserIds: ['u2', 'u3'] })).toBe(true);
    expect(passes('broadcastNowBody', { userId: 'u1', targetUserIds: 'u2' })).toBe(false);
    expect(passes('broadcastNowBody', { userId: 'u1', targetUserIds: ['u2', ''] })).toBe(false);
  });

  it('accept-invite sign-up needs the full sign-up fields plus a token', () => {
    expect(passes('signUpAcceptInviteBody', SIGN_UP)).toBe(false);
  });
});
