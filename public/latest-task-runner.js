export function createLatestTaskRunner(run, delay = 0) {
  let pendingTask;
  let timer = null;
  let running = false;

  async function flush() {
    timer = null;
    if (running) return;
    running = true;
    try {
      while (pendingTask !== undefined) {
        const task = pendingTask;
        pendingTask = undefined;
        await run(task);
      }
    } finally {
      running = false;
    }
  }

  return {
    schedule(task) {
      pendingTask = task;
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush() {
      clearTimeout(timer);
      return flush();
    },
    cancel() {
      pendingTask = undefined;
      clearTimeout(timer);
      timer = null;
    }
  };
}
