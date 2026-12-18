import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOTTOM_BAR_HEIGHT,
  computePanelRects,
  PANEL_HEADER_HEIGHT,
  pokeIdleCompactSpan,
  SIDEBAR_WIDTH,
  TOP_BAR_HEIGHT,
} from '../main/layout';
import type { PanelRect } from '../shared/types';

function assertWithinBounds(
  rects: PanelRect[],
  windowWidth: number,
  windowHeight: number,
  topBarHeight: number,
): void {
  for (const rect of rects) {
    assert.ok(rect.x >= 0, `expected rect.x >= 0, got ${rect.x}`);
    assert.ok(
      rect.y >= topBarHeight,
      `expected rect.y (${rect.y}) >= topBarHeight (${topBarHeight})`,
    );
    assert.ok(rect.width > 0, `expected rect.width > 0, got ${rect.width}`);
    assert.ok(rect.height > 0, `expected rect.height > 0, got ${rect.height}`);
    assert.ok(
      rect.x + rect.width <= windowWidth,
      `expected rect right edge (${rect.x + rect.width}) <= ${windowWidth}`,
    );
    assert.ok(
      rect.y + rect.height <= windowHeight,
      `expected rect bottom edge (${rect.y + rect.height}) <= ${windowHeight}`,
    );
  }
}

function assertNoOverlap(rects: PanelRect[]): void {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const separatedHorizontally =
        a.x + a.width <= b.x || b.x + b.width <= a.x;
      const separatedVertically =
        a.y + a.height <= b.y || b.y + b.height <= a.y;
      assert.ok(
        separatedHorizontally || separatedVertically,
        `rects ${a.profileId} and ${b.profileId} overlap`,
      );
    }
  }
}

describe('sidebar and compact accounts', () => {
  const base = {
    width: 1900,
    height: 1000,
    left: SIDEBAR_WIDTH,
    topBarHeight: TOP_BAR_HEIGHT,
    panelHeaderHeight: PANEL_HEADER_HEIGHT,
    profileIds: ['profile-1', 'profile-2', 'profile-3', 'profile-4'],
    layoutMode: 'grid-2x2' as const,
  };

  it('keeps every panel to the right of the sidebar and inside the window', () => {
    const rects = computePanelRects({ ...base, focusedProfileId: null });
    assert.deepEqual([...new Set(rects.map((r) => r.x))], [SIDEBAR_WIDTH, SIDEBAR_WIDTH + 847]);
    assert.ok(rects.every((r) => r.x + r.width <= 1900));
    const [full] = computePanelRects({ ...base, focusedProfileId: 'profile-2' });
    assert.deepEqual([full.x, full.width], [SIDEBAR_WIDTH, 1900 - SIDEBAR_WIDTH]);
  });

  it('never leaves a PokeIdle account wider than its compact screen, whatever the zoom', () => {
    const [rect] = computePanelRects({ ...base, focusedProfileId: null });
    for (const zoom of [0.8, 1, 1.1]) {
      const span = pokeIdleCompactSpan(rect, zoom);
      assert.ok(span.width / zoom <= 720);
      assert.ok(span.x >= rect.x && span.x + span.width <= rect.x + rect.width);
    }
    assert.deepEqual(pokeIdleCompactSpan({ ...rect, width: 500 }, 1), { x: rect.x, width: 500 });
  });
});

describe('computePanelRects', () => {
  const windowWidth = 1600;
  const windowHeight = 960;

  it('lays out grid-2x2 with 4 non-overlapping panels within bounds below topBarHeight', () => {
    const profileIds = ['profile-1', 'profile-2', 'profile-3', 'profile-4'];
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds,
      layoutMode: 'grid-2x2',
      focusedProfileId: null,
    });

    assert.equal(rects.length, 4);
    assert.deepEqual(
      rects.map((r) => r.profileId),
      profileIds,
    );
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);
    assertNoOverlap(rects);

    // Top row starts at topBarHeight, bottom row is below top row.
    assert.equal(rects[0].y, TOP_BAR_HEIGHT);
    assert.equal(rects[1].y, TOP_BAR_HEIGHT);
    assert.ok(rects[2].y >= rects[0].y + rects[0].height);
    assert.ok(rects[3].y >= rects[1].y + rects[1].height);
    // Left column starts at 0, right column starts after left column.
    assert.equal(rects[0].x, 0);
    assert.equal(rects[2].x, 0);
    assert.ok(rects[1].x >= rects[0].x + rects[0].width);
    assert.ok(rects[3].x >= rects[2].x + rects[2].width);
  });

  it('lays out three-wide with 3 profiles where the 3rd spans full width on the bottom row', () => {
    const profileIds = ['profile-1', 'profile-2', 'profile-3'];
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds,
      layoutMode: 'three-wide',
      focusedProfileId: null,
    });

    assert.equal(rects.length, 3);
    assert.deepEqual(
      rects.map((r) => r.profileId),
      profileIds,
    );
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);
    assertNoOverlap(rects);

    assert.equal(rects[2].x, 0);
    assert.equal(rects[2].width, windowWidth);
    assert.ok(rects[2].y >= rects[0].y + rects[0].height);
  });

  it('lays out three-centered with 3 profiles where the 3rd is horizontally centered on the bottom row', () => {
    const profileIds = ['profile-1', 'profile-2', 'profile-3'];
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds,
      layoutMode: 'three-centered',
      focusedProfileId: null,
    });

    assert.equal(rects.length, 3);
    assert.deepEqual(
      rects.map((r) => r.profileId),
      profileIds,
    );
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);
    assertNoOverlap(rects);

    assert.equal(rects[2].width, Math.floor(windowWidth / 2));
    assert.equal(rects[2].x, Math.floor((windowWidth - rects[2].width) / 2));
    assert.ok(rects[2].y >= rects[0].y + rects[0].height);
  });

  it('lays out single-full with 1 profile occupying the entire usable area', () => {
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds: ['profile-1'],
      layoutMode: 'single-full',
      focusedProfileId: null,
    });

    assert.equal(rects.length, 1);
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);
    assert.deepEqual(rects[0], {
      profileId: 'profile-1',
      x: 0,
      y: TOP_BAR_HEIGHT,
      width: windowWidth,
      height: windowHeight - TOP_BAR_HEIGHT,
      headerHeight: PANEL_HEADER_HEIGHT,
    });
  });

  it('lays out single-quadrant with 1 profile as a centered quarter-area panel', () => {
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds: ['profile-1'],
      layoutMode: 'single-quadrant',
      focusedProfileId: null,
    });

    assert.equal(rects.length, 1);
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);

    const usableHeight = windowHeight - TOP_BAR_HEIGHT;
    const expectedWidth = Math.floor(windowWidth / 2);
    const expectedHeight = Math.floor(usableHeight / 2);
    assert.deepEqual(rects[0], {
      profileId: 'profile-1',
      x: Math.floor((windowWidth - expectedWidth) / 2),
      y: TOP_BAR_HEIGHT + Math.floor((usableHeight - expectedHeight) / 2),
      width: expectedWidth,
      height: expectedHeight,
      headerHeight: PANEL_HEADER_HEIGHT,
    });
  });

  it('occupies the entire area below topBarHeight when focusedProfileId is active', () => {
    const rects = computePanelRects({
      width: windowWidth,
      height: windowHeight,
      topBarHeight: TOP_BAR_HEIGHT,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      profileIds: ['profile-1', 'profile-2', 'profile-3', 'profile-4'],
      layoutMode: 'grid-2x2',
      focusedProfileId: 'profile-3',
    });

    assert.equal(rects.length, 1);
    assertWithinBounds(rects, windowWidth, windowHeight, TOP_BAR_HEIGHT);
    assert.deepEqual(rects[0], {
      profileId: 'profile-3',
      x: 0,
      y: TOP_BAR_HEIGHT,
      width: windowWidth,
      height: windowHeight - TOP_BAR_HEIGHT,
      headerHeight: PANEL_HEADER_HEIGHT,
    });
  });

  it('respects bottomBarHeight across all layouts without overlapping the bottom bar', () => {
    const modes = ['grid-2x2', 'three-wide', 'three-centered', 'single-full', 'single-quadrant'] as const;
    for (const layoutMode of modes) {
      const profileIds =
        layoutMode === 'single-full' || layoutMode === 'single-quadrant'
          ? ['profile-1']
          : layoutMode === 'grid-2x2'
            ? ['profile-1', 'profile-2', 'profile-3', 'profile-4']
            : ['profile-1', 'profile-2', 'profile-3'];
      const rects = computePanelRects({
        width: windowWidth,
        height: windowHeight,
        topBarHeight: TOP_BAR_HEIGHT,
        bottomBarHeight: BOTTOM_BAR_HEIGHT,
        panelHeaderHeight: PANEL_HEADER_HEIGHT,
        profileIds,
        layoutMode,
        focusedProfileId: null,
      });
      for (const rect of rects) {
        assert.ok(rect.y >= TOP_BAR_HEIGHT);
        assert.ok(
          rect.y + rect.height <= windowHeight - BOTTOM_BAR_HEIGHT,
          `mode ${layoutMode}: bottom edge ${rect.y + rect.height} exceeded ${windowHeight - BOTTOM_BAR_HEIGHT}`,
        );
      }
    }
  });

  it('lays out 6 and 8 profiles cleanly in 3x2 and 4x2 non-overlapping grids', () => {
    for (const count of [6, 8]) {
      const profileIds = Array.from({ length: count }, (_, i) => `profile-${i + 1}`);
      const rects = computePanelRects({
        width: windowWidth,
        height: windowHeight,
        topBarHeight: TOP_BAR_HEIGHT,
        bottomBarHeight: BOTTOM_BAR_HEIGHT,
        panelHeaderHeight: PANEL_HEADER_HEIGHT,
        profileIds,
        layoutMode: 'grid-2x2',
        focusedProfileId: null,
      });
      assert.equal(rects.length, count);
      assertNoOverlap(rects);
      for (const r of rects) {
        assert.ok(r.x >= 0 && r.x + r.width <= windowWidth);
        assert.ok(r.y >= TOP_BAR_HEIGHT && r.y + r.height <= windowHeight - BOTTOM_BAR_HEIGHT);
      }
    }
  });
});
