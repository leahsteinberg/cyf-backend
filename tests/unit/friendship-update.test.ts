import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockUpsert = jest.fn<(args: any) => Promise<any>>();
const mockIsBlockedEitherWay = jest.fn<(args: any) => Promise<boolean>>();

jest.unstable_mockModule('../../backend/auth.js', () => ({
  prisma: { friendship: { upsert: mockUpsert } },
}));
jest.unstable_mockModule('../../backend/query/block-lookup.js', () => ({
  isBlockedEitherWay: mockIsBlockedEitherWay,
}));

const { createFriendship } = await import('../../backend/update/friendship-update.js');
const { BadRequestError, ForbiddenError } = await import('../../backend/errors.js');

beforeEach(() => {
  jest.clearAllMocks();
  mockIsBlockedEitherWay.mockResolvedValue(false);
  mockUpsert.mockImplementation(async ({ create }) => ({ id: 'f1', ...create }));
});

describe('createFriendship: canonical order', () => {
  it('stores the smaller id first when given in order', async () => {
    await createFriendship({ userId1: 'aaa', userId2: 'bbb' });
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { userId1: 'aaa', userId2: 'bbb' },
    }));
  });

  it('swaps the ids when given in reverse order', async () => {
    await createFriendship({ userId1: 'bbb', userId2: 'aaa' });
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { userId1: 'aaa', userId2: 'bbb' },
    }));
  });

  it('produces the same row key for (A, B) and (B, A)', async () => {
    await createFriendship({ userId1: 'x9', userId2: 'a1' });
    await createFriendship({ userId1: 'a1', userId2: 'x9' });
    const [first, second] = mockUpsert.mock.calls.map(([args]) => args.where);
    expect(first).toEqual(second);
  });

  it('orders mixed-case ids by byte value, matching the database\'s COLLATE "C"', async () => {
    // In byte order uppercase sorts before lowercase: 'B' (0x42) < 'a' (0x61).
    // A locale-aware sort would put 'a' first; the cleanup script uses COLLATE "C" to agree with this.
    await createFriendship({ userId1: 'aXYZ', userId2: 'Bxyz' });
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId1_userId2: { userId1: 'Bxyz', userId2: 'aXYZ' } },
    }));
  });
});

describe('createFriendship: idempotency', () => {
  it('upserts on the unique (userId1, userId2) key', async () => {
    await createFriendship({ userId1: 'aaa', userId2: 'bbb' });
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { userId1_userId2: { userId1: 'aaa', userId2: 'bbb' } },
      create: { userId1: 'aaa', userId2: 'bbb' },
      update: {},
    });
  });

  it('changes nothing when the friendship already exists (empty update)', async () => {
    await createFriendship({ userId1: 'aaa', userId2: 'bbb' });
    expect(mockUpsert.mock.calls[0]![0].update).toEqual({});
  });

  it('returns the friendship row', async () => {
    const result = await createFriendship({ userId1: 'aaa', userId2: 'bbb' });
    expect(result).toEqual({ id: 'f1', userId1: 'aaa', userId2: 'bbb' });
  });
});

describe('createFriendship: rules', () => {
  it('refuses to make a user friends with themselves', async () => {
    await expect(createFriendship({ userId1: 'same', userId2: 'same' })).rejects.toBeInstanceOf(BadRequestError);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('refuses when either user has blocked the other', async () => {
    mockIsBlockedEitherWay.mockResolvedValue(true);

    const promise = createFriendship({ userId1: 'aaa', userId2: 'bbb' });

    await expect(promise).rejects.toBeInstanceOf(ForbiddenError);
    await expect(promise).rejects.toMatchObject({ code: 'BLOCKED', status: 403 });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('checks blocks for exactly this pair', async () => {
    await createFriendship({ userId1: 'aaa', userId2: 'bbb' });
    expect(mockIsBlockedEitherWay).toHaveBeenCalledWith({ userIdA: 'aaa', userIdB: 'bbb' });
  });

  it('checks the self-friendship rule before hitting the database', async () => {
    await createFriendship({ userId1: 'same', userId2: 'same' }).catch(() => {});
    expect(mockIsBlockedEitherWay).not.toHaveBeenCalled();
  });
});
