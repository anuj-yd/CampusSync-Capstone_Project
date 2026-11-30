import { EventEmitter } from 'node:events';

export const admissionsEvents = new EventEmitter();

export function createAdmissionsEventPublisher({ emitter = admissionsEvents } = {}) {
  return function publishEvent(name, payload) {
    emitter.emit(name, payload);
  };
}
