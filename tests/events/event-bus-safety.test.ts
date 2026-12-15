/**
 * EventBus crash safety: a failing side-effect handler (push, analytics) must never take
 * the server down. Node turns an unhandled promise rejection into a process crash, and
 * EventEmitter doesn't await async listeners, so onEvent must contain failures itself.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { eventBus } from '../../backend/events/event-bus.js';
import { EVENT_TYPES } from '../../backend/events/event-types.js';
import { createMockOfferCreatedEvent } from '../helpers/mock-factories.js';

const TYPE = EVENT_TYPES.OFFER_CREATED;

/** Let pending promise callbacks (the async handlers) run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

let consoleError: ReturnType<typeof jest.spyOn>;
let consoleLog: ReturnType<typeof jest.spyOn>;
let unhandled: jest.Mock;

beforeEach(() => {
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  consoleLog = jest.spyOn(console, 'log').mockImplementation(() => {});
  unhandled = jest.fn();
  process.on('unhandledRejection', unhandled);
});

afterEach(() => {
  eventBus.removeAllListeners(TYPE);
  process.off('unhandledRejection', unhandled);
  consoleError.mockRestore();
  consoleLog.mockRestore();
});

describe('EventBus crash safety', () => {
  it('contains a rejected async handler (no unhandled rejection)', async () => {
    eventBus.onEvent(TYPE, async () => {
      throw new Error('push service down');
    });

    eventBus.emitEvent(createMockOfferCreatedEvent());
    await flush();

    expect(unhandled).not.toHaveBeenCalled();
  });

  it('contains a synchronous throw inside a handler', async () => {
    eventBus.onEvent(TYPE, () => {
      throw new Error('sync bug');
    });

    expect(() => eventBus.emitEvent(createMockOfferCreatedEvent())).not.toThrow();
    await flush();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('logs the failure with the event type', async () => {
    const failure = new Error('analytics write failed');
    eventBus.onEvent(TYPE, async () => { throw failure; });

    eventBus.emitEvent(createMockOfferCreatedEvent());
    await flush();

    expect(consoleError).toHaveBeenCalledWith(`[EventBus] Handler for ${TYPE} failed:`, failure);
  });

  it('still runs the other handlers when one fails', async () => {
    const healthy = jest.fn<() => void>();
    eventBus.onEvent(TYPE, async () => { throw new Error('first fails'); });
    eventBus.onEvent(TYPE, healthy);

    eventBus.emitEvent(createMockOfferCreatedEvent());
    await flush();

    expect(healthy).toHaveBeenCalledTimes(1);
  });

  it('still delivers the event to a working handler', async () => {
    const handler = jest.fn<() => void>();
    eventBus.onEvent(TYPE, handler);
    const event = createMockOfferCreatedEvent({ offerId: 'offer-42' });

    eventBus.emitEvent(event);
    await flush();

    expect(handler).toHaveBeenCalledWith(event);
  });

  it('keeps working for later events after a failure', async () => {
    let calls = 0;
    eventBus.onEvent(TYPE, async () => {
      calls++;
      if (calls === 1) throw new Error('only the first time');
    });

    eventBus.emitEvent(createMockOfferCreatedEvent());
    eventBus.emitEvent(createMockOfferCreatedEvent());
    await flush();

    expect(calls).toBe(2);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
