(function () {
  const COAST_RATE = 2.1;
  const SNAP_RATE = 13;
  const MAX_VELOCITY = 18;
  const VELOCITY_WINDOW = 80;
  const WHEEL_IDLE = 90;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = (value, length) => ((value % length) + length) % length;

  window.createProjectCarousel = function (track, previous, next) {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let slides = [];
    let position = 1;
    let stride = 1;
    let activeIndex;
    let frame = 0;
    let motion;
    let drag;
    let suppressClick = false;
    let wheelTimer = 0;
    let wheelStart;

    function measure() {
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      stride = (slides[0]?.slide.offsetWidth || 1) + gap;
    }

    function render() {
      const count = slides.length;
      if (!count) return;
      const nearest = wrap(Math.round(position), count);
      if (nearest !== activeIndex) {
        if (slides[activeIndex]) slides[activeIndex].button.tabIndex = -1;
        slides[nearest].button.tabIndex = 0;
        activeIndex = nearest;
      }

      const half = count / 2;
      const visibleRadius = Math.min(2.5, half);
      slides.forEach(({ slide, card }, index) => {
        const offset = wrap(index - position + half, count) - half;
        const distance = Math.abs(offset);
        const visible = distance < visibleRadius;
        slide.toggleAttribute('data-outside', !visible);
        if (!visible) return;

        // Fade a card out before it wraps to the opposite edge of the ring.
        const opacity = clamp((visibleRadius - distance) / 0.4, 0, 1);
        slide.style.opacity = opacity * opacity * (3 - 2 * opacity);
        slide.style.transform = `translate3d(${offset * stride}px, 0, 0)`;
        slide.style.zIndex = Math.round((visibleRadius - distance) * 100);
        card.style.setProperty('--carousel-offset', clamp(offset, -1.6, 1.6));
        card.style.setProperty('--carousel-depth', Math.min(2, distance));
      });
    }

    function interruptMotion() {
      clearTimeout(wheelTimer);
      wheelTimer = 0;
      motion = undefined;
    }

    function animate(now) {
      frame = 0;
      if (motion) {
        const elapsed = clamp((now - motion.updatedAt) / 1000, 0, 0.05);
        motion.updatedAt = now;
        const { target, velocity } = motion;
        const remaining = target - position;
        const distanceToSnap = Math.max(0.65, Math.abs(velocity) / SNAP_RATE);

        if (motion.coasting && remaining * Math.sign(velocity) > distanceToSnap && Math.abs(velocity) > 0.85) {
          const decay = Math.exp(-COAST_RATE * elapsed);
          position += velocity * (1 - decay) / COAST_RATE;
          motion.velocity = velocity * decay;
        } else {
          // A critically damped spring takes over at the current position and velocity.
          motion.coasting = false;
          const displacement = -remaining;
          const coefficient = velocity + SNAP_RATE * displacement;
          const decay = Math.exp(-SNAP_RATE * elapsed);
          position = target + (displacement + coefficient * elapsed) * decay;
          motion.velocity = (velocity - SNAP_RATE * coefficient * elapsed) * decay;
        }

        if (Math.abs(target - position) < 0.0015 && Math.abs(motion.velocity) < 0.02) {
          position = wrap(target, slides.length);
          motion = undefined;
        }
      }
      render();
      if (motion) scheduleFrame();
    }

    function scheduleFrame() {
      if (!frame) frame = requestAnimationFrame(animate);
    }

    function moveTo(target, { velocity = 0, coasting = false, stepping = false, instant = false } = {}) {
      interruptMotion();
      if (!slides.length) return;
      if (instant || reducedMotion.matches || (position === target && velocity === 0)) {
        position = wrap(target, slides.length);
        render();
      } else {
        motion = { target, velocity, coasting, stepping, updatedAt: performance.now() };
        scheduleFrame();
      }
      return wrap(target, slides.length);
    }

    function step(direction) {
      const from = motion?.stepping ? motion.target : Math.round(position);
      return moveTo(from + direction, { velocity: motion?.velocity, stepping: true });
    }

    previous.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    track.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const selected = step(event.key === 'ArrowLeft' ? -1 : 1);
      slides[selected]?.button.focus({ preventScroll: true });
    });

    track.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || slides.length < 2) return;
      suppressClick = false;
      interruptMotion();
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        samples: [{ position, time: event.timeStamp }]
      };
    });

    function samplePointer(event, gesture) {
      position += (gesture.x - event.clientX) / stride;
      gesture.x = event.clientX;
      gesture.samples.push({ position, time: event.timeStamp });
      while (gesture.samples.length > 2 && gesture.samples[1].time < event.timeStamp - VELOCITY_WINDOW) {
        gesture.samples.shift();
      }
    }

    track.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      if (!drag.moved) {
        const distance = Math.abs(event.clientX - drag.x);
        const vertical = Math.abs(event.clientY - drag.y);
        if (distance < 7 || (event.pointerType === 'touch' && vertical > distance)) return;
        drag.moved = true;
        track.dataset.dragging = '';
        track.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      samplePointer(event, drag);
      scheduleFrame();
    });

    function releaseVelocity(samples, time) {
      const last = samples.at(-1);
      let first = samples.at(-2) ?? last;
      const age = Math.max(0, time - last.time);
      const direction = Math.sign(last.position - first.position);
      if (!direction || age >= VELOCITY_WINDOW) return 0;
      for (let index = samples.length - 3; index >= 0; index--) {
        const sample = samples[index];
        if ((first.position - sample.position) * direction < 0) break;
        first = sample;
      }

      const elapsed = clamp(last.time - first.time, 16, VELOCITY_WINDOW) / 1000;
      const velocity = (last.position - first.position) / elapsed * (1 - age / VELOCITY_WINDOW);
      return clamp(velocity, -MAX_VELOCITY, MAX_VELOCITY);
    }

    function finishDrag(event) {
      if (drag?.id !== event.pointerId) return;
      const gesture = drag;
      drag = undefined;
      track.removeAttribute('data-dragging');
      const released = gesture.moved && event.type === 'pointerup';
      if (released && event.clientX !== gesture.x) samplePointer(event, gesture);
      if (gesture.moved) suppressClick = true;
      const velocity = released && !reducedMotion.matches ? releaseVelocity(gesture.samples, event.timeStamp) : 0;
      moveTo(Math.round(position + velocity / COAST_RATE), { velocity, coasting: velocity !== 0 });
    }

    track.addEventListener('pointerup', finishDrag);
    track.addEventListener('pointercancel', finishDrag);
    track.addEventListener('lostpointercapture', (event) => {
      if (event.target === track) finishDrag(event);
    });
    track.addEventListener('pointerleave', (event) => {
      if (drag && !drag.moved) finishDrag(event);
    });
    track.addEventListener('dragstart', (event) => event.preventDefault());
    track.addEventListener('click', (event) => {
      if (!suppressClick || !event.detail) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);

    track.addEventListener('wheel', (event) => {
      const vertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      const delta = event.shiftKey && vertical ? event.deltaY : event.deltaX;
      if (!delta || (vertical && !event.shiftKey) || event.ctrlKey || event.metaKey || slides.length < 2) return;
      event.preventDefault();
      if (drag) return;
      if (reducedMotion.matches) {
        step(Math.sign(delta));
        return;
      }

      if (!wheelTimer) wheelStart = position;
      interruptMotion();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? track.clientWidth : 1;
      position += delta * unit / stride;
      scheduleFrame();
      wheelTimer = setTimeout(() => {
        const distance = position - wheelStart;
        let target = Math.round(position);
        if (target === Math.round(wheelStart) && Math.abs(distance) >= 0.15) target += Math.sign(distance);
        moveTo(target);
      }, WHEEL_IDLE);
    }, { passive: false });

    new ResizeObserver(() => {
      if (!slides.length) return;
      measure();
      scheduleFrame();
    }).observe(track);

    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches && motion) moveTo(Math.round(position), { instant: true });
    });

    return {
      currentIndex: () => slides.length ? wrap(Math.round(position), slides.length) : undefined,
      centerCard(button) {
        const index = slides.findIndex((entry) => entry.button === button);
        if (index < 0) return false;
        moveTo(index, { instant: true });
        return true;
      },
      refresh(index = 1) {
        interruptMotion();
        const pointer = drag?.id;
        drag = undefined;
        if (pointer !== undefined && track.hasPointerCapture(pointer)) track.releasePointerCapture(pointer);
        suppressClick = false;
        track.removeAttribute('data-dragging');
        activeIndex = undefined;
        slides = Array.from(track.children, (slide) => {
          const button = slide.querySelector('.project-card-open');
          button.tabIndex = -1;
          return { slide, card: slide.querySelector('.project-card'), button };
        });
        previous.disabled = next.disabled = slides.length < 2;
        measure();
        moveTo(index, { instant: true });
      }
    };
  };
})();
