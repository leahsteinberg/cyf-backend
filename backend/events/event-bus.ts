import { EventEmitter } from 'events';
import type { AppEvent } from './event-types.js';

class EventBus extends EventEmitter {
    private static instance: EventBus;

    private constructor() {
        super();
        this.setMaxListeners(20);
    }

    static getInstance(): EventBus {
        if (!EventBus.instance) {
            EventBus.instance = new EventBus();
        }
        return EventBus.instance;
    }

    emitEvent<T extends AppEvent>(event: T): boolean {
        console.log(`[EventBus] Emitting: ${event.type}`, {
            timestamp: new Date().toISOString(),
            ...event
        });
        return super.emit(event.type, event);
    }

    onEvent<T extends AppEvent['type']>(
        eventType: T,
        handler: (event: Extract<AppEvent, { type: T }>) => void | Promise<void>
    ): this {
        // EventEmitter doesn't await listeners, so a rejected promise from an async
        // handler would become an unhandled rejection, which crashes Node. Side effects
        // (push, analytics) must never take the server down, so contain failures here.
        const safeHandler = async (event: Extract<AppEvent, { type: T }>) => {
            try {
                await handler(event);
            } catch (error) {
                console.error(`[EventBus] Handler for ${eventType} failed:`, error);
            }
        };
        return super.on(eventType, safeHandler);
    }
}

export const eventBus = EventBus.getInstance();
