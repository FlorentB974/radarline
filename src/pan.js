export function attachPan(map, state, redraw) {
  const view = map.ownerDocument.defaultView;
  let dragging = false;
  let scheduled = false;

  map.addEventListener('pointerdown', (start) => {
    if (dragging || start.button !== 0 || start.target.closest('button, a')) return;
    start.preventDefault();
    dragging = true;
    const { pointerId } = start;
    const left = start.clientX - state.x;
    const top = start.clientY - state.y;
    const drag = new AbortController();

    function stop() {
      drag.abort();
      dragging = false;
      if (map.hasPointerCapture?.(pointerId)) map.releasePointerCapture(pointerId);
    }
    function update(event) {
      if (event.pointerId !== pointerId) return;
      if (!map.isConnected || event.type === 'pointercancel') return stop();
      if (event.type === 'pointerup') stop();
      else if (event.pointerType === 'mouse' && !(event.buttons & 1)) return stop();

      const x = event.clientX - left;
      const y = event.clientY - top;
      if (x === state.x && y === state.y) return;
      state.x = x;
      state.y = y;
      if (scheduled) return;
      scheduled = true;
      view.requestAnimationFrame(() => {
        scheduled = false;
        if (map.isConnected) redraw();
      });
    }

    for (const type of ['pointermove', 'pointerup', 'pointercancel']) {
      view.addEventListener(type, update, { signal: drag.signal });
    }
    view.addEventListener('blur', stop, { signal: drag.signal });
    try {
      map.setPointerCapture?.(pointerId);
    } catch {
      // Window listeners continue tracking the pointer if capture is unavailable.
    }
  });
}
