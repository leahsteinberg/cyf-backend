import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import type { Request, Response } from 'express';
import { createMockMeeting } from '../helpers/mock-factories.js';

const mockGetAllSearchingMeetings = jest.fn<() => Promise<any[]>>();
const mockProcessOffersForMeeting = jest.fn<(meeting: any) => Promise<any>>();

jest.unstable_mockModule('../../backend/query/meeting-lookup.js', () => ({
  getAllSearchingMeetings: mockGetAllSearchingMeetings,
}));
jest.unstable_mockModule('../../backend/process-meeting.js', () => ({
  processOffersForMeeting: mockProcessOffersForMeeting,
}));

const { handleCronRound } = await import('../../endpoint-handlers/cron-handler.js');

const run = async () => {
  const res = { json: jest.fn() };
  await handleCronRound({} as Request, res as unknown as Response);
  return res.json.mock.calls[0]![0] as { processed: number; failed: number; ms: number };
};

let log: ReturnType<typeof jest.spyOn>;
let error: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  jest.clearAllMocks();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  error = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockProcessOffersForMeeting.mockResolvedValue(undefined);
});
afterEach(() => {
  log.mockRestore();
  error.mockRestore();
});

describe('handleCronRound', () => {
  it('processes every SEARCHING meeting', async () => {
    const meetings = [createMockMeeting({ id: 'm1' }), createMockMeeting({ id: 'm2' }), createMockMeeting({ id: 'm3' })];
    mockGetAllSearchingMeetings.mockResolvedValue(meetings);

    const summary = await run();

    expect(mockProcessOffersForMeeting).toHaveBeenCalledTimes(3);
    expect(mockProcessOffersForMeeting.mock.calls.map(([m]) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(summary).toMatchObject({ processed: 3, failed: 0 });
  });

  it('keeps going when one meeting fails, and counts the failure', async () => {
    mockGetAllSearchingMeetings.mockResolvedValue([
      createMockMeeting({ id: 'm1' }),
      createMockMeeting({ id: 'bad' }),
      createMockMeeting({ id: 'm3' }),
    ]);
    mockProcessOffersForMeeting.mockImplementation(async (m) => {
      if (m.id === 'bad') throw new Error('corrupt meeting');
    });

    const summary = await run();

    expect(mockProcessOffersForMeeting).toHaveBeenCalledTimes(3);
    expect(summary).toMatchObject({ processed: 2, failed: 1 });
  });

  it('logs which meeting failed', async () => {
    mockGetAllSearchingMeetings.mockResolvedValue([createMockMeeting({ id: 'bad' })]);
    mockProcessOffersForMeeting.mockRejectedValue(new Error('boom'));

    await run();

    expect(error).toHaveBeenCalledWith('[cron] failed to process meeting bad:', expect.any(Error));
  });

  it('handles an empty round', async () => {
    mockGetAllSearchingMeetings.mockResolvedValue([]);
    const summary = await run();
    expect(summary).toMatchObject({ processed: 0, failed: 0 });
  });

  it('reports how long the round took', async () => {
    mockGetAllSearchingMeetings.mockResolvedValue([]);
    const summary = await run();
    expect(typeof summary.ms).toBe('number');
    expect(summary.ms).toBeGreaterThanOrEqual(0);
  });

  it('logs a summary line for monitoring', async () => {
    mockGetAllSearchingMeetings.mockResolvedValue([createMockMeeting()]);
    await run();
    expect(log).toHaveBeenCalledWith('[cron] process-meetings round', expect.objectContaining({ processed: 1 }));
  });

  it('lets a failure to load meetings reach the error middleware', async () => {
    mockGetAllSearchingMeetings.mockRejectedValue(new Error('db down'));
    await expect(run()).rejects.toThrow('db down');
  });
});
