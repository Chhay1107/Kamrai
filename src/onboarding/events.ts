// Activity events. Before the owner agrees there is no account to attach them to, so they wait in memory and are
// sent once consent is given. Failed sends are kept and retried. Only counts, step names and short codes go in props:
// never customer names, phone numbers or message text (the database also drops any other key).
export type EventName =
  | 'onboarding_started' | 'language_chosen' | 'consented' | 'shop_created' | 'items_added' | 'practice_sale_done'
  | 'report_hour_set' | 'onboarding_completed' | 'staff_invited' | 'staff_joined' | 'error_shown' | 'screen_shown';

export interface PendingEvent { name: EventName; props?: Record<string, string | number | boolean>; shopId?: string; at: number }
type Sender = (events: { name: string; props?: Record<string, unknown>; shopId?: string }[]) => Promise<void>;

export interface EventLog {
  log(name: EventName, props?: PendingEvent['props'], shopId?: string): void;
  /** Start sending (after consent). Flushes what was waiting. */
  attach(send: Sender): Promise<void>;
  detach(): void;
  flush(): Promise<void>;
  size(): number;
}

export function createEventLog(max = 200): EventLog {
  let queue: PendingEvent[] = [];
  let sender: Sender | null = null;
  let flushing: Promise<void> | null = null;

  async function flush(): Promise<void> {
    if (!sender || flushing || queue.length === 0) return flushing ?? undefined;
    const batch = queue.slice(0, 25);
    flushing = (async () => {
      try {
        await sender!(batch.map(({ name, props, shopId }) => ({ name, props, shopId })));
        queue = queue.slice(batch.length);
        if (queue.length) { flushing = null; await flush(); }
      } catch { /* keep the batch; the next log() or flush() retries */ }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  return {
    log(name, props, shopId) {
      queue.push({ name, props, shopId, at: Date.now() });
      if (queue.length > max) queue = queue.slice(queue.length - max);
      void flush();
    },
    async attach(send) { sender = send; await flush(); },
    detach() { sender = null; },
    flush,
    size: () => queue.length,
  };
}
