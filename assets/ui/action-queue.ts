type Action = () => Promise<void> | void;

export interface SingleFlightQueue {
  enqueue(action: Action): boolean;
  isBusy(): boolean;
  clear(): void;
}

export function createSingleFlightQueue(): SingleFlightQueue {
  const pending: Action[] = [];
  let busy = false;

  function clear() {
    pending.length = 0;
  }

  async function run(action: Action) {
    try {
      const result = action();
      if (result) await result;
    } catch (error) {
      console.error('UI transition action failed', error);
    } finally {
      busy = false;
    }
  }

  return {
    enqueue(action) {
      pending.push(action);
      const first = pending[0];
      clear();
      if (busy) return false;
      busy = true;
      void run(first);
      return true;
    },
    isBusy: () => busy,
    clear,
  };
}
