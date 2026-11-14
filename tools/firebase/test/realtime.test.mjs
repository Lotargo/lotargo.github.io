import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveStatsController, MAX_LIVE_STATS } from '../../../assets/js/engagement/realtime.js';

function setup(pinned = []) {
  const active = new Set();
  const opened = [];
  const controller = createLiveStatsController({ pinned, onValue() {},
    subscribe(scope) {
      assert.equal(active.has(scope), false, 'duplicate subscription');
      active.add(scope);
      opened.push(scope);
      return () => active.delete(scope);
    }
  });
  return { controller, active, opened };
}

test('only a bounded set of visible counters is live, with the open article taking priority', () => {
  const { controller, active, opened } = setup(['open-post']);
  controller.setVisible(['open-post', ...Array.from({ length: 20 }, (_, i) => `post-${i}`)]);
  assert.equal(active.size, 0, 'no subscriptions before the client is ready');
  controller.setReady();
  assert.equal(active.size, MAX_LIVE_STATS);
  assert.equal(active.has('open-post'), true);
  const firstOpened = opened.length;
  controller.setVisible(['post-0', 'post-0', 'post-1']);
  assert.deepEqual(active, new Set(['open-post', 'post-0', 'post-1']));
  assert.equal(opened.length, firstOpened, 'unchanged counters are not subscribed again');
  controller.setVisible(['new-post']);
  assert.deepEqual(active, new Set(['open-post', 'new-post']));
  controller.stop();
  assert.equal(active.size, 0);
});

test('a hidden page holds no listeners and resumes with the current visible counters', () => {
  const { controller, active, opened } = setup(['open-post']);
  controller.setReady();
  controller.setVisible(['first-post']);
  controller.setEnabled(false);
  assert.equal(active.size, 0);
  const beforeHiddenChanges = opened.length;
  controller.setVisible(['second-post']);
  assert.equal(opened.length, beforeHiddenChanges);
  controller.setEnabled(true);
  assert.deepEqual(active, new Set(['open-post', 'second-post']));
  controller.stop();
});
