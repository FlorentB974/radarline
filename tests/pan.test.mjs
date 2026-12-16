import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { attachPan } from '../src/pan.js';

function setup() {
  const view = new EventTarget();
  const map = new EventTarget();
  map.ownerDocument = { defaultView: view };
  map.isConnected = true;
  map.closest = () => null;
  const state = { x: 5, y: -10 };
  const frames = [];
  const paints = [];
  view.requestAnimationFrame = (fn) => frames.push(fn);
  attachPan(map, state, () => paints.push({ ...state }));
  function send(type, clientX, clientY, extra) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX,
      clientY,
      pointerId: 1,
      button: 0,
      buttons: 1,
      pointerType: 'mouse',
      ...extra,
    });
    (type === 'pointerdown' ? map : view).dispatchEvent(event);
    return event;
  }
  return { view, map, state, send, paints, frame: () => frames.splice(0).forEach((fn) => fn()) };
}

test('drag without pointer capture coalesces moves and includes the release outside the map', () => {
  const { send, paints, frame, view } = setup();
  assert.ok(send('pointerdown', 10, 100).defaultPrevented);
  send('pointermove', 17, 99);
  send('pointermove', 20, 92);
  assert.deepEqual(paints, []);
  frame();
  assert.deepEqual(paints, [{ x: 15, y: -18 }]);
  send('pointerup', -10, 115, { buttons: 0 });
  send('pointermove', 50, 50);
  frame();
  assert.deepEqual(paints.at(-1), { x: -15, y: 5 });
  assert.equal(getEventListeners(view, 'pointermove').length, 0);
});

test('a rejected capture still pans and other pointers cannot take over or end the drag', () => {
  const { map, send, paints, frame } = setup();
  map.setPointerCapture = () => {
    throw new Error('Unavailable');
  };
  send('pointerdown', 0, 0, { pointerType: 'touch' });
  for (const type of ['pointerdown', 'pointermove', 'pointercancel', 'pointerup']) {
    send(type, 30, 40, { pointerId: 2, pointerType: 'touch' });
  }
  frame();
  assert.deepEqual(paints, []);
  send('pointerup', 12, 3, { pointerType: 'touch' });
  frame();
  assert.deepEqual(paints, [{ x: 17, y: -7 }]);
});

test('map controls, attribution links and secondary buttons keep their usual behaviour', () => {
  const { map, send, frame, paints } = setup();
  for (const tag of ['button', 'a']) {
    map.closest = (selector) => selector.split(/,\s*/).includes(tag) && map;
    assert.equal(send('pointerdown', 0, 0).defaultPrevented, false);
  }
  map.closest = () => null;
  assert.equal(send('pointerdown', 0, 0, { button: 2 }).defaultPrevented, false);
  send('pointermove', 10, 20);
  frame();
  assert.deepEqual(paints, []);
});

test('cancellation, blur and returning with the mouse released end a drag at the last move', () => {
  for (const type of ['pointercancel', 'blur', 'pointermove']) {
    const { send, frame, paints, view } = setup();
    send('pointerdown', 3, 6);
    send('pointermove', 6, 2);
    send(type, 0, 0, { buttons: 0 });
    send('pointermove', 20, 50);
    frame();
    assert.deepEqual(paints, [{ x: 8, y: -14 }]);
    assert.equal(getEventListeners(view, 'pointermove').length, 0);
  }
});

test('a replaced map releases capture and cannot move or redraw the next view', () => {
  const { map, send, state, paints, frame } = setup();
  let captured;
  map.setPointerCapture = (id) => (captured = id);
  map.hasPointerCapture = (id) => id === captured;
  map.releasePointerCapture = () => (captured = null);
  send('pointerdown', 0, 0);
  assert.equal(captured, 1);
  send('pointermove', 3, 4);
  map.isConnected = false;
  state.x = state.y = 0;
  send('pointerup', 40, 20);
  frame();
  assert.equal(captured, null);
  assert.deepEqual(state, { x: 0, y: 0 });
  assert.deepEqual(paints, []);
});
