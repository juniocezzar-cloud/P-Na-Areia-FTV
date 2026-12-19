/** Emissor de eventos tipado e minimalista. */
export class Emitter<T extends Record<string, unknown>> {
  private handlers: { [K in keyof T]?: Array<(payload: T[K]) => void> } = {};

  on<K extends keyof T>(event: K, fn: (payload: T[K]) => void): () => void {
    (this.handlers[event] ??= []).push(fn);
    return () => {
      this.handlers[event] = this.handlers[event]?.filter((h) => h !== fn);
    };
  }

  emit<K extends keyof T>(event: K, payload: T[K]): void {
    this.handlers[event]?.forEach((h) => h(payload));
  }
}
