/** Stands in for the browser's Cache storage, which jsdom does not have. */
export function fakeCaches() {
  const kept = new Map<string, Map<string, Response>>();
  return {
    open: (name: string) => {
      const cache = kept.get(name) ?? new Map<string, Response>();
      kept.set(name, cache);
      return Promise.resolve({
        put: (path: string, response: Response) => Promise.resolve(void cache.set(path, response)),
        delete: (path: string) => Promise.resolve(cache.delete(path)),
        match: (path: string) => Promise.resolve(cache.get(path)?.clone()),
        matchAll: () => Promise.resolve([...cache.values()].map((response) => response.clone())),
      });
    },
  };
}
