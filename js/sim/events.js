// The simulation's only way of talking to the outside world.
//
// Code under js/sim/ never touches the renderer, the DOM or audio. Instead it emits events such as
// "this unit was hit", "play this sound here", "show this chat line", and whoever hosts the
// simulation decides what to do with them: the browser client (js/view.js) turns them into
// models, effects, sounds and UI; a future game server would forward them to players.
const handlers = new Map();
const anyHandlers = [];

/** Listen for one event type. Returns a function that removes the listener. */
export function on(type, fn) {
  if (!handlers.has(type)) handlers.set(type, []);
  handlers.get(type).push(fn);
  return () => { const l = handlers.get(type); l.splice(l.indexOf(fn), 1); };
}

/** Listen for every event (tests, logging, network forwarding): fn(type, ...args). */
export function onAny(fn) { anyHandlers.push(fn); }

let muted = 0;
/** Run fn without anything it emits going anywhere (a networked client predicting its own player). */
export function silently(fn) { muted++; try { return fn(); } finally { muted--; } }

/** Emit even while silenced (a client's instant feedback on its own predicted hit). */
export function emitLoud(type, ...args) { const m = muted; muted = 0; try { emit(type, ...args); } finally { muted = m; } }

export function emit(type, ...args) {
  if (muted) return;
  const l = handlers.get(type);
  if (l) for (const fn of l) fn(...args);
  for (const fn of anyHandlers) fn(type, ...args);
}
