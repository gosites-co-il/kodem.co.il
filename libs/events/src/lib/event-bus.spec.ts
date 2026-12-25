import { createEvent, type EventStore, type KodemEvent, type WorkspaceId } from '@kodem/contracts';
import { EVENT_TYPES } from './constants';
import { KodemEventBus } from './event-bus';

const input = {
  type: EVENT_TYPES.SITE_CRAWL_STARTED,
  workspaceId: 'ws_1' as WorkspaceId,
  payload: { crawlId: 'crawl_1' },
};
const shape = {
  id: expect.stringMatching(/^evt/),
  type: 'setup.site_crawl.started',
  workspaceId: 'ws_1',
  payload: { crawlId: 'crawl_1' },
  occurredAt: expect.any(Date),
  immutable: true,
  status: 'pending',
};

describe('createEvent', () => {
  it('builds a pending, immutable event', () => {
    expect(createEvent(input)).toEqual(shape);
  });
});

describe('KodemEventBus', () => {
  it('saves the event before its subscribers see it', async () => {
    const order: string[] = [];
    const save = async (event: KodemEvent) => {
      order.push('saved');
      return event;
    };
    const bus = new KodemEventBus({ save } as unknown as EventStore);
    bus.subscribe(input.type, async (event) => {
      order.push(event.type);
    });
    expect(await bus.emit(input)).toEqual(shape);
    expect(order).toEqual(['saved', 'setup.site_crawl.started']);
  });
});
