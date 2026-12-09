(function () {
  window.createProjectCarousel = function (track, previous, next) {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let slides = [];
    let positions = [];
    let viewportWidth = 0;
    let activeIndex;
    let targetIndex;
    let frame = 0;
    let drag;

    function measure() {
      viewportWidth = track.clientWidth;
      positions = slides.map(({ slide }) => slide.offsetLeft + (slide.offsetWidth - viewportWidth) / 2);
    }

    function nearestIndex() {
      const left = track.scrollLeft;
      return positions.reduce((nearest, position, index) =>
        Math.abs(position - left) < Math.abs(positions[nearest] - left) ? index : nearest, 0);
    }

    function update() {
      frame = 0;
      if (!slides.length) return;
      const nearest = nearestIndex();
      if (nearest !== activeIndex) {
        if (slides[activeIndex]) slides[activeIndex].button.tabIndex = -1;
        slides[nearest].button.tabIndex = 0;
        activeIndex = nearest;
      }
      const left = track.scrollLeft;
      const step = positions[1] - positions[0] || 1;
      if (targetIndex !== undefined && Math.abs(left - positions[targetIndex]) < 1) targetIndex = undefined;
      const destination = targetIndex ?? activeIndex;
      previous.disabled = destination === 0;
      next.disabled = destination === slides.length - 1;

      slides.forEach(({ card }, index) => {
        const distance = (positions[index] - left) / step;
        const offset = Math.abs(distance) < 0.01 ? 0 : distance;
        card.style.setProperty('--carousel-offset', Math.max(-1.6, Math.min(1.6, offset)));
        card.style.setProperty('--carousel-depth', Math.min(2, Math.abs(offset)));
      });
    }

    function scheduleUpdate() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    function goTo(index, animate = true) {
      if (!slides.length) return;
      targetIndex = Math.max(0, Math.min(slides.length - 1, index));
      const selected = targetIndex;
      track.scrollTo({ left: positions[selected], behavior: animate && !reducedMotion.matches ? 'smooth' : 'instant' });
      scheduleUpdate();
      return selected;
    }

    function step(direction) {
      return goTo((targetIndex ?? nearestIndex()) + direction);
    }

    track.addEventListener('scroll', scheduleUpdate, { passive: true });
    track.addEventListener('scrollend', () => { targetIndex = undefined; scheduleUpdate(); });
    track.addEventListener('wheel', () => { targetIndex = undefined; }, { passive: true });
    previous.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    track.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const selected = step(event.key === 'ArrowLeft' ? -1 : 1);
      slides[selected]?.button.focus({ preventScroll: true });
    });

    track.addEventListener('pointerdown', (event) => {
      targetIndex = undefined;
      if (event.pointerType === 'mouse' && event.button === 0 && slides.length > 1) {
        drag = { id: event.pointerId, x: event.clientX, left: track.scrollLeft, moved: false };
      }
    });

    track.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const distance = event.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(distance) < 7) return;
        drag.moved = true;
        track.dataset.dragging = '';
        track.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      track.scrollLeft = drag.left - distance;
    });

    function finishDrag(event) {
      if (drag?.id !== event.pointerId) return;
      const destination = drag.moved ? nearestIndex() : undefined;
      drag = undefined;
      track.removeAttribute('data-dragging');
      if (destination !== undefined) goTo(destination);
    }

    track.addEventListener('pointerup', finishDrag);
    track.addEventListener('pointercancel', finishDrag);
    track.addEventListener('lostpointercapture', finishDrag);
    track.addEventListener('pointerleave', (event) => {
      if (drag && !drag.moved) finishDrag(event);
    });
    track.addEventListener('dragstart', (event) => event.preventDefault());

    new ResizeObserver(() => {
      if (!slides.length || track.clientWidth === viewportWidth) return;
      const index = targetIndex ?? activeIndex;
      measure();
      goTo(index, false);
    }).observe(track);

    return {
      currentIndex: () => slides.length ? nearestIndex() : undefined,
      centerCard(button) {
        const index = slides.findIndex((entry) => entry.button === button);
        if (index < 0) return false;
        goTo(index, false);
        return true;
      },
      refresh(index = 1) {
        targetIndex = undefined;
        activeIndex = undefined;
        if (drag && track.hasPointerCapture(drag.id)) track.releasePointerCapture(drag.id);
        drag = undefined;
        track.removeAttribute('data-dragging');
        slides = Array.from(track.children, (slide) => {
          const button = slide.querySelector('.project-card-open');
          button.tabIndex = -1;
          return { slide, card: slide.querySelector('.project-card'), button };
        });
        measure();
        goTo(index, false);
      }
    };
  };
})();
