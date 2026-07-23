export function createRequestCache(limit) {
  const entries = new Map();

  return {
    get(key, load) {
      if (entries.has(key)) {
        const request = entries.get(key);
        entries.delete(key);
        entries.set(key, request);
        return request;
      }

      const request = Promise.resolve().then(load);
      entries.set(key, request);
      request.catch(() => {
        if (entries.get(key) === request) entries.delete(key);
      });
      while (entries.size > limit) entries.delete(entries.keys().next().value);
      return request;
    },
    clear() {
      entries.clear();
    },
    delete(key) {
      entries.delete(key);
    },
    get size() {
      return entries.size;
    }
  };
}
