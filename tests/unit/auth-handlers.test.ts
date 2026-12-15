/**
 * Sign-in / sign-up / invite sign-up handlers. Guards the fixes from the backend review:
 * - passwords are never logged
 * - better-auth errors propagate (so the error middleware returns e.g. 401 with a message)
 * - invite sign-up always responds (it used to hang on some paths)
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { Request, Response } from 'express';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockSignInEmail = jest.fn<(args: any) => Promise<any>>();
const mockSignOut = jest.fn<(args: any) => Promise<any>>();
const mockGetSession = jest.fn<(args: any) => Promise<any>>();
const mockCreateUser = jest.fn<(args: any) => Promise<any>>();
const mockFindUserByPhone = jest.fn<(phone: string) => Promise<any>>();
const mockFindInvite = jest.fn<(token: string, phone: string) => Promise<any>>();
const mockCreateFriendship = jest.fn<(args: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/auth.js', () => ({
  auth: { api: { signInEmail: mockSignInEmail, signOut: mockSignOut, getSession: mockGetSession } },
  prisma: {},
}));
jest.unstable_mockModule('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers: unknown) => headers),
}));
jest.unstable_mockModule('../../backend/user.js', () => ({ createUser: mockCreateUser }));
jest.unstable_mockModule('../../backend/query/user-lookup.js', () => ({
  findUserByPhone: mockFindUserByPhone,
  getUserPhoneNumber: jest.fn(),
}));
jest.unstable_mockModule('../../backend/query/invite-lookup.js', () => ({
  findInvite: mockFindInvite,
  getSentInvites: jest.fn(),
  getFriendInvites: jest.fn(),
}));
jest.unstable_mockModule('../../backend/update/friendship-update.js', () => ({
  createFriendship: mockCreateFriendship,
}));
jest.unstable_mockModule('../../backend/update/invite-update.js', () => ({
  createInvite: jest.fn(),
  deleteInvite: jest.fn(),
}));
jest.unstable_mockModule('../../backend/query/block-lookup.js', () => ({
  getBlockedIdsEitherWay: jest.fn(async () => new Set()),
}));

const { handleSignIn, handleSignOut, handleMe, handleSignUpPhone } = await import('../../endpoint-handlers/auth-handler.js');
const { handleInviteSignUp } = await import('../../endpoint-handlers/invite-handler.js');
const { BadRequestError, ConflictError, NotFoundError } = await import('../../backend/errors.js');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PASSWORD = 'hunter2-super-secret';

const signUpBody = (overrides: Record<string, unknown> = {}) => ({
  email: 'new@example.com',
  phoneNumber: '+15551234567',
  name: 'New Person',
  password: PASSWORD,
  username: 'new_person',
  ...overrides,
});

function makeRes() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const makeReq = (body: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  ({ body, headers }) as unknown as Request;

let logSpies: Array<ReturnType<typeof jest.spyOn>>;
const everythingLogged = () => logSpies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args)).join('\n');

beforeEach(() => {
  jest.clearAllMocks();
  logSpies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  mockCreateUser.mockResolvedValue({ token: 'session-token', user: { id: 'new-user-id' } });
});
afterEach(() => logSpies.forEach((spy) => spy.mockRestore()));

// ---------------------------------------------------------------------------
// Sign in / out / me
// ---------------------------------------------------------------------------

describe('handleSignIn', () => {
  it('signs in with email, password and rememberMe, forwarding headers', async () => {
    mockSignInEmail.mockResolvedValue({ token: 't', user: { id: 'u1' } });
    const req = makeReq({ email: 'a@b.com', password: PASSWORD }, { 'user-agent': 'app' });

    await handleSignIn(req, makeRes() as unknown as Response);

    expect(mockSignInEmail).toHaveBeenCalledWith({
      body: { email: 'a@b.com', password: PASSWORD, rememberMe: true },
      headers: { 'user-agent': 'app' },
    });
  });

  it('returns the session (token + user) as JSON', async () => {
    const session = { token: 't', user: { id: 'u1' } };
    mockSignInEmail.mockResolvedValue(session);
    const res = makeRes();

    await handleSignIn(makeReq({ email: 'a@b.com', password: 'x' }), res as unknown as Response);

    expect(res.json).toHaveBeenCalledWith(session);
  });

  it('lets better-auth errors (e.g. wrong password) reach the error middleware', async () => {
    const authError = Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
    mockSignInEmail.mockRejectedValue(authError);

    await expect(handleSignIn(makeReq({ email: 'a@b.com', password: 'wrong' }), makeRes() as unknown as Response))
      .rejects.toBe(authError);
  });

  it('never logs the password', async () => {
    mockSignInEmail.mockResolvedValue({ token: 't', user: { id: 'u1' } });
    await handleSignIn(makeReq({ email: 'a@b.com', password: PASSWORD }), makeRes() as unknown as Response);
    expect(everythingLogged()).not.toContain(PASSWORD);
  });
});

describe('handleSignOut', () => {
  it('signs out the current session and confirms', async () => {
    mockSignOut.mockResolvedValue({ success: true });
    const res = makeRes();

    await handleSignOut(makeReq({}, { authorization: 'Bearer t' }), res as unknown as Response);

    expect(mockSignOut).toHaveBeenCalledWith({ headers: { authorization: 'Bearer t' } });
    expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Signed out successfully' });
  });

  it('propagates failures', async () => {
    mockSignOut.mockRejectedValue(new Error('nope'));
    await expect(handleSignOut(makeReq(), makeRes() as unknown as Response)).rejects.toThrow('nope');
  });
});

describe('handleMe', () => {
  it('returns the current session', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'u1' } });
    const res = makeRes();
    await handleMe(makeReq(), res as unknown as Response);
    expect(res.json).toHaveBeenCalledWith({ user: { id: 'u1' } });
  });

  it('returns null when not signed in', async () => {
    mockGetSession.mockResolvedValue(null);
    const res = makeRes();
    await handleMe(makeReq(), res as unknown as Response);
    expect(res.json).toHaveBeenCalledWith(null);
  });
});

// ---------------------------------------------------------------------------
// Sign up
// ---------------------------------------------------------------------------

describe('handleSignUpPhone', () => {
  it('creates the user and returns the result (with session token)', async () => {
    const res = makeRes();

    await handleSignUpPhone(makeReq(signUpBody()), res as unknown as Response);

    expect(mockCreateUser).toHaveBeenCalledWith({
      email: 'new@example.com',
      phoneNumber: '+15551234567',
      name: 'New Person',
      password: PASSWORD,
      username: 'new_person',
    });
    expect(res.json).toHaveBeenCalledWith({ token: 'session-token', user: { id: 'new-user-id' } });
  });

  it.each([
    ['missing', undefined],
    ['with spaces', 'new person'],
    ['too short', 'a'],
    ['with symbols', 'new-person!'],
  ])('rejects a username that is %s with a 400, creating nothing', async (_label, username) => {
    await expect(handleSignUpPhone(makeReq(signUpBody({ username })), makeRes() as unknown as Response))
      .rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it('never logs the password or the new session token', async () => {
    await handleSignUpPhone(makeReq(signUpBody()), makeRes() as unknown as Response);
    const logged = everythingLogged();
    expect(logged).not.toContain(PASSWORD);
    expect(logged).not.toContain('session-token');
  });

  it('logs only the new user id', async () => {
    await handleSignUpPhone(makeReq(signUpBody()), makeRes() as unknown as Response);
    expect(everythingLogged()).toContain('new-user-id');
  });

  it('lets better-auth errors (e.g. email taken) reach the error middleware', async () => {
    mockCreateUser.mockRejectedValue(new Error('User already exists'));
    await expect(handleSignUpPhone(makeReq(signUpBody()), makeRes() as unknown as Response))
      .rejects.toThrow('User already exists');
  });
});

// ---------------------------------------------------------------------------
// Invite sign up
// ---------------------------------------------------------------------------

describe('handleInviteSignUp', () => {
  const invite = { id: 'inv-1', token: 'invite-token', userFromId: 'inviter-id', userToPhoneNumber: '+15551234567' };
  const inviteBody = (overrides: Record<string, unknown> = {}) => signUpBody({ token: 'invite-token', ...overrides });

  beforeEach(() => {
    mockFindUserByPhone.mockResolvedValue(null);
    mockFindInvite.mockResolvedValue(invite);
    mockCreateFriendship.mockResolvedValue({ id: 'f1' });
  });

  it('creates the user, befriends the inviter, and responds with the new user', async () => {
    const res = makeRes();

    await handleInviteSignUp(makeReq(inviteBody()), res as unknown as Response);

    expect(mockCreateUser).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: '+15551234567', password: PASSWORD }));
    expect(mockCreateFriendship).toHaveBeenCalledWith({ userId1: 'inviter-id', userId2: 'new-user-id' });
    expect(res.json).toHaveBeenCalledWith({ token: 'session-token', user: { id: 'new-user-id' } });
  });

  it('looks up the invite by token and phone number', async () => {
    await handleInviteSignUp(makeReq(inviteBody()), makeRes() as unknown as Response);
    expect(mockFindInvite).toHaveBeenCalledWith('invite-token', '+15551234567');
  });

  it('rejects an invalid username with 400 before touching the database', async () => {
    await expect(handleInviteSignUp(makeReq(inviteBody({ username: 'bad name' })), makeRes() as unknown as Response))
      .rejects.toBeInstanceOf(BadRequestError);
    expect(mockFindUserByPhone).not.toHaveBeenCalled();
  });

  it('responds 409 PHONE_IN_USE when the phone already has an account (used to hang)', async () => {
    mockFindUserByPhone.mockResolvedValue({ id: 'existing' });

    const promise = handleInviteSignUp(makeReq(inviteBody()), makeRes() as unknown as Response);

    await expect(promise).rejects.toBeInstanceOf(ConflictError);
    await expect(promise).rejects.toMatchObject({ code: 'PHONE_IN_USE' });
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it('responds 404 INVITE_NOT_FOUND when there is no invite (used to hang)', async () => {
    mockFindInvite.mockResolvedValue(null);

    const promise = handleInviteSignUp(makeReq(inviteBody()), makeRes() as unknown as Response);

    await expect(promise).rejects.toBeInstanceOf(NotFoundError);
    await expect(promise).rejects.toMatchObject({ code: 'INVITE_NOT_FOUND' });
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it('responds 404 when the invite was for a different phone number', async () => {
    mockFindInvite.mockResolvedValue({ ...invite, userToPhoneNumber: '+15550000000' });

    await expect(handleInviteSignUp(makeReq(inviteBody()), makeRes() as unknown as Response))
      .rejects.toBeInstanceOf(NotFoundError);
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it('never logs the password', async () => {
    await handleInviteSignUp(makeReq(inviteBody()), makeRes() as unknown as Response);
    expect(everythingLogged()).not.toContain(PASSWORD);
  });

  it('every path either responds or throws (no hanging requests)', async () => {
    const scenarios: Array<() => void> = [
      () => {},
      () => mockFindUserByPhone.mockResolvedValue({ id: 'existing' }),
      () => mockFindInvite.mockResolvedValue(null),
      () => mockFindInvite.mockResolvedValue({ ...invite, userToPhoneNumber: 'other' }),
    ];
    for (const arrange of scenarios) {
      mockFindUserByPhone.mockResolvedValue(null);
      mockFindInvite.mockResolvedValue(invite);
      arrange();
      const res = makeRes();
      const outcome = await handleInviteSignUp(makeReq(inviteBody()), res as unknown as Response)
        .then(() => 'responded', () => 'threw');
      if (outcome === 'responded') expect(res.json).toHaveBeenCalled();
    }
  });
});
