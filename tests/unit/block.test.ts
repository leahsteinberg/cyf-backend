import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockTx = {
  block: { upsert: jest.fn<(args: any) => Promise<unknown>>() },
  friendship: { deleteMany: jest.fn<(args: any) => Promise<unknown>>() },
  offer: { updateMany: jest.fn<(args: any) => Promise<unknown>>() },
  meeting: { updateMany: jest.fn<(args: any) => Promise<unknown>>() },
  groupMember: { deleteMany: jest.fn<(args: any) => Promise<unknown>>() },
  user: { findMany: jest.fn<(args: any) => Promise<{ id: string; phoneNumber: string | null }[]>>() },
  invitation: { deleteMany: jest.fn<(args: any) => Promise<unknown>>() },
};

const mockPrisma = {
  $transaction: jest.fn((cb: (tx: typeof mockTx) => Promise<void>) => cb(mockTx)),
  block: { deleteMany: jest.fn<(args: any) => Promise<unknown>>() },
};

jest.unstable_mockModule('../../backend/auth.js', () => ({ prisma: mockPrisma }));

const { blockUser, unblockUser } = await import('../../backend/update/block-update.js');

describe('blockUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTx.user.findMany.mockResolvedValue([
      { id: 'b-user', phoneNumber: '+15550000002' },
      { id: 'a-user', phoneNumber: '+15550000001' },
    ]);
  });

  it('records the block in the blocker → blocked direction', async () => {
    await blockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    expect(mockTx.block.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { blockerId: 'b-user', blockedId: 'a-user' },
    }));
  });

  it('deletes the friendship using canonical (sorted) id order', async () => {
    await blockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    expect(mockTx.friendship.deleteMany).toHaveBeenCalledWith({
      where: { userId1: 'a-user', userId2: 'b-user' },
    });
  });

  it('expires open offers in both directions', async () => {
    await blockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    const args = mockTx.offer.updateMany.mock.calls[0]![0];
    expect(args.data).toEqual({ offerState: 'EXPIRED' });
    expect(args.where.offerState).toBe('OPEN');
    expect(args.where.OR).toHaveLength(2);
  });

  it('deletes pending friend requests in both directions by phone number', async () => {
    await blockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    expect(mockTx.invitation.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { userFromId: 'b-user', userToPhoneNumber: '+15550000001' },
          { userFromId: 'a-user', userToPhoneNumber: '+15550000002' },
        ],
      },
    });
  });

  it('skips invite cleanup when neither user has a phone number', async () => {
    mockTx.user.findMany.mockResolvedValue([
      { id: 'b-user', phoneNumber: null },
      { id: 'a-user', phoneNumber: null },
    ]);
    await blockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    expect(mockTx.invitation.deleteMany).not.toHaveBeenCalled();
  });
});

describe('unblockUser', () => {
  it('removes only the blocker → blocked row', async () => {
    await unblockUser({ blockerId: 'b-user', blockedId: 'a-user' });
    expect(mockPrisma.block.deleteMany).toHaveBeenCalledWith({
      where: { blockerId: 'b-user', blockedId: 'a-user' },
    });
  });
});
