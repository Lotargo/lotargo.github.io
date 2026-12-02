const edges = ['top', 'right', 'bottom', 'left'];
const storageKey = 'lotargo-header-edge';

function savedEdge() {
  try {
    const edge = localStorage.getItem(storageKey);
    if (edges.includes(edge)) return edge;
  } catch {
    // The header can still be moved when storage is disabled.
  }
  return 'top';
}

function verticalEdge(edge) {
  return edge === 'left' || edge === 'right';
}

function nearbyEdge({ x, y }, { width, height }, previousEdge) {
  const distances = [y, width - x, height - y, x].map(distance => Math.max(0, distance));
  const closest = Math.min(...distances);
  const shortSide = Math.min(width, height);
  const edgeZone = Math.min(220, Math.max(108, shortSide * 0.23), shortSide * 0.39);
  const previousDistance = previousEdge ? distances[edges.indexOf(previousEdge)] : Infinity;
  if (previousDistance <= edgeZone + 12 && previousDistance <= closest + 12) return previousEdge;
  return closest <= edgeZone ? edges[distances.indexOf(closest)] : null;
}

function touchSwipeEdge({ x, y }, drag) {
  const dx = x - drag.x;
  const dy = y - drag.y;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  const along = horizontal ? dx : dy;
  const across = horizontal ? dy : dx;
  if (Math.abs(along) < 28) return null;

  const towardStart = along < 0;
  const next = horizontal ? (towardStart ? 'left' : 'right') : (towardStart ? 'top' : 'bottom');
  const alreadySelected = drag.candidate === next;
  if (Math.abs(across) > Math.abs(along) * (alreadySelected ? 1 : 0.8)) return null;

  // Let a deliberate swipe reach the destination from inside the screen, even near a corner.
  const axisSize = horizontal ? drag.viewport.width : drag.viewport.height;
  const position = horizontal ? x : y;
  const distance = towardStart ? position : axisSize - position;
  const zone = Math.min(144, axisSize * 0.36);
  return distance <= zone + (alreadySelected ? 12 : 0) ? next : null;
}

function grabPoint(rect, { x, y }, edge) {
  const horizontal = (x - rect.left) / rect.width;
  const vertical = (y - rect.top) / rect.height;
  return verticalEdge(edge) ? { along: vertical, across: horizontal } : { along: horizontal, across: vertical };
}

function distanceToDock({ x, y }, rect) {
  return Math.hypot(
    Math.max(rect.left - x, x - rect.right, 0),
    Math.max(rect.top - y, y - rect.bottom, 0)
  );
}

function withinViewport(position, size, available) {
  return Math.min(Math.max(0, position), Math.max(0, available - size));
}

export function mountHeaderDock(header, { menuLabel, closeNotifications }) {
  const nav = header.querySelector('.nav');
  const controls = header.querySelector('.header-controls');
  if (!nav || !controls) return;

  const root = document.documentElement;
  const updates = header.querySelector('[data-js="notification-panel"]');
  const updatesButton = header.querySelector('[data-js="notification-toggle"]');
  const compactHorizontal = matchMedia('(max-width: 1080px)');
  const compactVertical = matchMedia('(max-width: 760px), (max-height: 740px)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const panel = document.createElement('div');
  panel.className = 'header-panel';
  panel.id = 'site-header-menu';
  const menu = document.createElement('button');
  menu.type = 'button';
  menu.className = 'header-menu-toggle';
  menu.dataset.i18n = 'nav-menu';
  menu.textContent = menuLabel;
  menu.setAttribute('aria-controls', panel.id);
  menu.setAttribute('aria-expanded', 'false');
  controls.before(menu, panel);
  panel.append(nav, controls);
  const dropTarget = document.createElement('div');
  dropTarget.className = 'header-dock-target';
  dropTarget.setAttribute('aria-hidden', 'true');
  header.after(dropTarget);

  let edge = savedEdge();
  let gesture;
  let settleFrame = 0;
  let suppressClickUntil = 0;
  let recoverTouchTapUntil = 0;
  let syncAfterPointer = false;

  function setMenu(open) {
    header.toggleAttribute('data-menu-open', open);
    menu.setAttribute('aria-expanded', String(open));
    if (!open && updates && !updates.hidden) closeNotifications();
  }

  function showEdge(value) {
    header.dataset.dockEdge = value;
    const compact = (verticalEdge(value) ? compactVertical : compactHorizontal).matches;
    if (compact === header.hasAttribute('data-compact')) return;
    const focusWasInPanel = !gesture?.dragging && panel.contains(document.activeElement);
    header.toggleAttribute('data-compact', compact);
    setMenu(false);
    if (compact && focusWasInPanel) menu.focus({ preventScroll: true });
  }

  function applyEdge(value) {
    edge = value;
    root.dataset.headerEdge = value;
    showEdge(value);
  }

  function syncScroll() {
    const scrolled = window.scrollY > 26;
    if (header.hasAttribute('data-scrolled') === scrolled) return;
    header.toggleAttribute('data-scrolled', scrolled);
    if (gesture?.dragging) refreshDock();
  }

  function moveHeader(x, y) {
    header.style.transform = x || y ? `translate3d(${x}px, ${y}px, 0)` : '';
  }

  function stopSettling() {
    cancelAnimationFrame(settleFrame);
    settleFrame = 0;
  }

  function settle(dx, dy, frequency = 18) {
    stopSettling();
    if (reducedMotion.matches || Math.hypot(dx, dy) < 1) {
      moveHeader(0, 0);
      return;
    }

    moveHeader(dx, dy);
    const start = performance.now();
    function tick(now) {
      // Critically damped spring with zero release velocity.
      const time = Math.max(0, (now - start) / 1000);
      const remaining = (1 + frequency * time) * Math.exp(-frequency * time);
      if (reducedMotion.matches || Math.hypot(dx * remaining, dy * remaining) < 0.5) {
        moveHeader(0, 0);
        settleFrame = 0;
        return;
      }
      moveHeader(dx * remaining, dy * remaining);
      settleFrame = requestAnimationFrame(tick);
    }
    settleFrame = requestAnimationFrame(tick);
  }

  function viewportSize() {
    return { width: root.clientWidth, height: root.clientHeight };
  }

  function updateDrag(point) {
    const drag = gesture;
    const swipeEdge = drag.touch ? touchSwipeEdge(point, drag) : null;
    const candidate = swipeEdge || nearbyEdge(point, drag.viewport, drag.candidate);
    const floatingEdge = candidate || edge;
    const movedDock = !drag.dock || drag.floatingEdge !== floatingEdge;
    const wasMagnetic = drag.magnetic;
    const previousPosition = wasMagnetic && movedDock ? header.getBoundingClientRect() : null;

    if (movedDock) {
      showEdge(floatingEdge);
      dropTarget.dataset.dockEdge = floatingEdge;
      dropTarget.toggleAttribute('data-compact', header.hasAttribute('data-compact'));
      dropTarget.toggleAttribute('data-scrolled', header.hasAttribute('data-scrolled'));
      drag.dock = dropTarget.getBoundingClientRect();
    }

    const dock = drag.dock;
    const distance = distanceToDock(point, dock);
    const reach = drag.touch ? 28 : 24;
    const stayedAtMagnet = wasMagnetic && candidate === drag.candidate;
    const releaseReach = reach + 14;
    // Let the user pick up the header before its original slot can attract it again.
    if (candidate !== edge || distance > releaseReach) drag.leftStart = true;
    const magnetic = !!candidate && drag.leftStart && distance <= (stayedAtMagnet ? releaseReach : reach);

    if (wasMagnetic && (!stayedAtMagnet || !magnetic)) {
      const current = previousPosition || header.getBoundingClientRect();
      stopSettling();
      drag.grab = grabPoint(current, drag.point, drag.floatingEdge);
    }

    dropTarget.toggleAttribute('data-visible', !!candidate);
    dropTarget.toggleAttribute('data-magnetized', magnetic);
    if (!magnetic || !stayedAtMagnet || movedDock) {
      const { along, across } = drag.grab;
      const vertical = verticalEdge(floatingEdge);
      const x = withinViewport(point.x - dock.width * (vertical ? across : along), dock.width, drag.viewport.width);
      const y = withinViewport(point.y - dock.height * (vertical ? along : across), dock.height, drag.viewport.height);
      if (magnetic) {
        settle((previousPosition?.left ?? x) - dock.left, (previousPosition?.top ?? y) - dock.top, 25);
      } else {
        moveHeader(x - dock.left, y - dock.top);
      }
    }

    drag.point = point;
    drag.candidate = candidate;
    drag.floatingEdge = floatingEdge;
    drag.magnetic = magnetic;
  }

  function refreshDock() {
    if (!gesture?.dragging) {
      showEdge(edge);
      return;
    }
    gesture.viewport = viewportSize();
    gesture.dock = null;
    updateDrag(gesture.point);
  }

  function startPointer(event) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClickUntil = 0;
    const touch = event.pointerType === 'touch';
    const recoverTap = touch && event.timeStamp <= recoverTouchTapUntil;
    recoverTouchTapUntil = 0;
    if (gesture || !header.contains(event.target) || header.hasAttribute('data-menu-open') ||
        (updates && !updates.hidden) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    gesture = {
      id: event.pointerId,
      touch,
      x: event.clientX,
      y: event.clientY,
      start: header.getBoundingClientRect(),
      time: event.timeStamp,
      tap: recoverTap ? event.target.closest('a, button') : null,
      leftStart: false,
      dragging: false
    };
  }

  function movePointer(event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.dragging) {
      if (Math.hypot(dx, dy) < (gesture.touch ? 10 : 8)) return;

      stopSettling();
      header.setAttribute('data-header-gesture', '');
      gesture.point = { x: gesture.x, y: gesture.y };
      gesture.grab = grabPoint(gesture.start, gesture.point, edge);
      gesture.viewport = viewportSize();
      gesture.dragging = true;
      header.setPointerCapture(event.pointerId);
      if (!gesture.touch) window.getSelection()?.removeAllRanges();
    }

    updateDrag({ x: event.clientX, y: event.clientY });
    if (!gesture.touch) event.preventDefault();
  }

  function finishPointer(commit, event) {
    if (!gesture || (event && gesture.id !== event.pointerId)) return;
    const { dragging, id, touch, point, time, tap } = gesture;
    if (dragging && commit && (point.x !== event.clientX || point.y !== event.clientY)) {
      updateDrag({ x: event.clientX, y: event.clientY });
    }
    const candidate = gesture.candidate;
    gesture = undefined;
    if (!dragging) {
      // Some browsers omit the first synthesized click after a touch drag.
      if (commit && tap && event.timeStamp - time <= 450 &&
          tap.contains(document.elementFromPoint(event.clientX, event.clientY))) {
        suppressClickUntil = event.timeStamp + 500;
        tap.click();
      }
      if (syncAfterPointer) syncSavedEdge();
      return;
    }

    const from = header.getBoundingClientRect();
    suppressClickUntil = commit ? event.timeStamp + 500 : Infinity;
    recoverTouchTapUntil = touch ? performance.now() + 1000 : 0;
    const next = commit && candidate ? candidate : edge;
    const changed = next !== edge;
    stopSettling();
    delete dropTarget.dataset.dockEdge;
    dropTarget.removeAttribute('data-visible');
    dropTarget.removeAttribute('data-magnetized');
    applyEdge(next);
    if (changed) {
      try {
        localStorage.setItem(storageKey, edge);
      } catch {
        // Keep the new position for the current page.
      }
    }
    if (header.hasPointerCapture(id)) header.releasePointerCapture(id);
    moveHeader(0, 0);
    const to = header.getBoundingClientRect();
    const viewport = viewportSize();
    const x = withinViewport(from.left + (from.width - to.width) / 2, to.width, viewport.width);
    const y = withinViewport(from.top + (from.height - to.height) / 2, to.height, viewport.height);
    header.removeAttribute('data-header-gesture');
    settle(x - to.left, y - to.top);
    if (syncAfterPointer) syncSavedEdge();
  }

  function syncSavedEdge() {
    syncAfterPointer = !!gesture;
    if (syncAfterPointer) return;
    const next = savedEdge();
    if (edge === next) return;
    stopSettling();
    moveHeader(0, 0);
    header.removeAttribute('data-dock-motion');
    applyEdge(next);
    enableScrollMotion();
  }

  function enableScrollMotion() {
    // Measure the docked layout before allowing scroll transitions.
    header.getBoundingClientRect();
    header.setAttribute('data-dock-motion', '');
  }

  applyEdge(edge);
  syncScroll();
  header.setAttribute('data-docked', '');
  enableScrollMotion();
  window.addEventListener('resize', refreshDock);
  window.addEventListener('scroll', syncScroll, { passive: true });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) syncSavedEdge();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) syncSavedEdge();
  });

  menu.addEventListener('click', () => setMenu(!header.hasAttribute('data-menu-open')));
  nav.addEventListener('click', (event) => {
    if (header.hasAttribute('data-menu-open') && event.target.closest('a')) setMenu(false);
  });
  document.addEventListener('click', (event) => {
    if (header.hasAttribute('data-menu-open') && !header.contains(event.target)) setMenu(false);
  });
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (gesture?.dragging) finishPointer(false);
    else if (updates && !updates.hidden) {
      closeNotifications();
      updatesButton?.focus({ preventScroll: true });
    } else if (header.hasAttribute('data-menu-open')) {
      setMenu(false);
      menu.focus({ preventScroll: true });
    } else return;
    event.stopPropagation();
  }, true);

  window.addEventListener('pointerdown', startPointer, true);
  window.addEventListener('pointermove', movePointer, { passive: false });
  window.addEventListener('pointerup', (event) => finishPointer(true, event));
  window.addEventListener('pointercancel', (event) => finishPointer(false, event));
  window.addEventListener('blur', () => finishPointer(false));
  header.addEventListener('lostpointercapture', (event) => {
    if (event.target === header) finishPointer(false, event);
  });
  header.addEventListener('dragstart', (event) => {
    if (gesture) event.preventDefault();
  });
  header.addEventListener('contextmenu', (event) => {
    if (gesture?.dragging || (gesture?.touch && !event.target.closest('a, button'))) event.preventDefault();
  });
  window.addEventListener('click', (event) => {
    if (event.detail === 0 || event.timeStamp > suppressClickUntil) return;
    suppressClickUntil = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
