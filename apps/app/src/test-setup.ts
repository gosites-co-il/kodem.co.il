/** Parts of the browser that Radix uses and jsdom lacks. */
class ResizeObserverStub {
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
}
globalThis.ResizeObserver ??= ResizeObserverStub;
if (typeof Element !== 'undefined') Element.prototype.scrollIntoView ??= () => undefined;
if (!globalThis.crypto?.randomUUID) {
  let count = 0;
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => `uuid-${(count += 1)}` } });
}
