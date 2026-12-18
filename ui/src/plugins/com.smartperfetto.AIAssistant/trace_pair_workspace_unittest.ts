// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import m from 'mithril';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {TracePairWorkspace} from './trace_pair_workspace';
import {TracePairWorkspaceResizeController} from './trace_pair_workspace_resize';
import {TracePairWorkspaceController} from './trace_pair_workspace_state';

describe('TracePairWorkspace', () => {
  let root: HTMLDivElement;
  let controller: TracePairWorkspaceController;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.append(root);
    controller = new TracePairWorkspaceController();
    controller.open({
      scope: {
        key: 'tenant/user/workspace/current',
        backendUrl: 'http://127.0.0.1:3000',
      },
      currentTrace: {
        id: 'current',
        filename: 'current.pftrace',
        size: 11 * 1024 * 1024,
      },
    });
    controller.setCatalog([
      {
        id: 'history-a',
        filename: 'launch_light.pftrace',
        uploadedAt: '2026-07-10T01:30:00.000Z',
        size: 11 * 1024 * 1024,
      },
      {
        id: 'history-b',
        filename: 'launch_light.pftrace',
        uploadedAt: '2026-07-10T02:30:00.000Z',
      },
      {
        id: 'history-unique',
        filename: 'launch_heavy.pftrace',
        uploadedAt: '2026-07-10T03:30:00.000Z',
        size: 19 * 1024 * 1024,
      },
    ]);
  });

  afterEach(() => {
    m.mount(root, null);
    root.remove();
  });

  it('exposes the splitter to keyboard users', () => {
    controller.selectTrace({pane: 'second', traceId: 'history-a'});
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});
    const splitter = root.querySelector<HTMLElement>('[role="separator"]');

    expect(splitter?.tabIndex).toBe(0);
    expect(splitter?.getAttribute('aria-orientation')).toBe('vertical');
    splitter?.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));

    expect(controller.getState().splitPercent).toBe(52);
    controller.toggleMinimized('current');
    m.redraw.sync();
    expect(splitter?.tabIndex).toBe(-1);
    expect(splitter?.getAttribute('aria-disabled')).toBe('true');
    splitter?.dispatchEvent(new KeyboardEvent('keydown', {key: 'End', bubbles: true}));
    splitter?.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));
    expect(controller.getState().splitPercent).toBe(52);
  });

  it('renders upload controls for empty panes and replacement controls for selected traces', () => {
    const empty = new TracePairWorkspaceController();
    empty.open({
      scope: {
        key: 'tenant/user/workspace/zero-start',
        backendUrl: 'http://127.0.0.1:3000',
      },
    });
    empty.setUploadHandler(async (_pane, file) => ({
      id: file.name,
      filename: file.name,
      size: file.size,
    }));
    m.mount(root, {view: () => m(TracePairWorkspace, {controller: empty})});

    expect(
      root.querySelectorAll('input[data-trace-pair-upload]'),
    ).toHaveLength(2);
    expect(root.textContent).toContain('Upload trace');
    expect(
      root.querySelector('section[data-pane-slot="first"]')?.textContent,
    ).toContain('Select a baseline trace above');
    expect(
      root.querySelector('section[data-pane-slot="second"]')?.textContent,
    ).toContain('Select a comparison trace above');

    empty.setCatalog([{id: 'baseline', filename: 'baseline.pftrace'}]);
    empty.selectTrace({pane: 'first', traceId: 'baseline'});
    m.redraw.sync();
    expect(
      root.querySelector('section[data-pane-slot="first"]')?.textContent,
    ).toContain('Replace file');
  });

  it('shows a replacement upload error inside the populated pane', async () => {
    controller.setUploadHandler(async () => {
      throw new Error('replacement failed');
    });
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});

    await controller.uploadTrace(
      'first',
      new File(['replacement'], 'replacement.pftrace'),
    );
    m.redraw.sync();

    expect(
      root.querySelector('section[data-pane-slot="first"]')?.textContent,
    ).toContain('replacement failed');
  });

  it('reconnects only changed panes, including a new upload, history selection and swap', async () => {
    controller.selectTrace({pane: 'second', traceId: 'history-a'});
    controller.setUploadHandler(async () => ({id: 'uploaded', filename: 'launch_light.pftrace'}));
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});
    const frames = () => Array.from(root.querySelectorAll('iframe'));
    const original = frames();
    await controller.uploadTrace('first', new File(['trace'], 'launch_light.pftrace'));
    m.redraw.sync();
    const replaced = frames();
    expect(replaced[0]).not.toBe(original[0]);
    expect(replaced[0]?.src).toContain('smartperfettoTraceId=uploaded');
    expect(replaced[1]).toBe(original[1]);
    const select = root.querySelector('select')!;
    expect(select.value).toBe('uploaded');
    select.value = 'history-b';
    select.dispatchEvent(new Event('change', {bubbles: true}));
    m.redraw.sync();
    const selected = frames();
    expect(selected[0]).not.toBe(replaced[0]);
    expect(selected[1]).toBe(original[1]);
    controller.swapTraces();
    m.redraw.sync();
    const swapped = frames();
    expect(swapped[0]).not.toBe(selected[0]);
    expect(swapped[1]).not.toBe(selected[1]);
    expect(swapped[0]?.src).toContain('smartperfettoTraceId=history-a');
    expect(swapped[1]?.src).toContain('smartperfettoTraceId=history-b');
  });

  it('ignores stale connection receipts and reconnects a failed pane', () => {
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});
    const original = root.querySelector('iframe')!;
    const status = (frame: HTMLIFrameElement, traceId: string, value: string) => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: window.location.origin, source: frame.contentWindow,
        data: {type: 'smartperfetto:trace-pane-status', traceId, status: value},
      }));
      m.redraw.sync();
    };
    expect(controller.connectionHint()).toContain('Connecting');
    status(original, 'current', 'failed');
    expect(controller.connectionHint()).toContain('Reconnect');
    root.querySelector<HTMLButtonElement>('.ai-trace-pair-overlay button')!.click();
    m.redraw.sync();
    const fresh = root.querySelector('iframe')!;
    expect(fresh).not.toBe(original);
    status(original, 'current', 'ready');
    status(fresh, 'other', 'ready');
    expect(root.querySelector('.ai-trace-pair-overlay')).not.toBeNull();
    expect(controller.connectionHint()).toContain('Connecting');
    status(fresh, 'current', 'ready');
    expect(controller.connectionHint()).toBeUndefined();
    controller.toggleMinimized('current');
    m.redraw.sync();
    expect(controller.connectionHint()).toBeUndefined();
    expect(root.querySelector('.ai-trace-pair-overlay')).toBeNull();
  });

  it('keeps same-name labels distinct and does not alter file names', () => {
    controller.selectTrace({pane: 'first', traceId: 'history-a'});
    controller.selectTrace({pane: 'second', traceId: 'history-b'});
    const first = controller.paneName('current');
    const second = controller.paneName('reference');
    expect(first).not.toBe(second);
    expect(controller.getState().currentTrace?.filename).toBe('launch_light.pftrace');
    controller.swapTraces();
    expect(controller.paneName('reference')).toBe(first);
    expect(controller.paneName('current')).toBe(second);
  });

  it('keeps both iframe nodes alive across layout-only changes', () => {
    controller.selectTrace({pane: 'second', traceId: 'history-a'});
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});

    const currentFrame = root.querySelector<HTMLIFrameElement>(
      'iframe[data-trace-side="current"]',
    );
    const referenceFrame = root.querySelector<HTMLIFrameElement>(
      'iframe[data-trace-side="reference"]',
    );
    expect(currentFrame).not.toBeNull();
    expect(referenceFrame).not.toBeNull();
    const currentSrc = currentFrame?.src;
    const referenceSrc = referenceFrame?.src;
    expect(currentSrc).toContain('smartperfettoTraceId=current');
    expect(referenceSrc).toContain('smartperfettoTraceId=history-a');
    expect(currentSrc).toContain('#!/viewer?');
    expect(referenceSrc).toContain('#!/viewer?');
    expect(currentSrc).not.toContain('url=');
    expect(referenceSrc).not.toContain('url=');

    const assertFramesUnchanged = () => {
      m.redraw.sync();
      expect(root.querySelectorAll('iframe')).toHaveLength(2);
      expect(root.querySelector('iframe[data-trace-side="current"]')).toBe(
        currentFrame,
      );
      expect(root.querySelector('iframe[data-trace-side="reference"]')).toBe(
        referenceFrame,
      );
      expect(currentFrame?.src).toBe(currentSrc);
      expect(referenceFrame?.src).toBe(referenceSrc);
    };

    controller.toggleMaximized('current');
    assertFramesUnchanged();
    controller.toggleMaximized('current');
    assertFramesUnchanged();
    controller.toggleMinimized('reference');
    assertFramesUnchanged();
    controller.toggleMinimized('reference');
    assertFramesUnchanged();
    controller.setLayout('vertical');
    assertFramesUnchanged();

    controller.close();
    m.redraw.sync();
    expect(root.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('observes each iframe so pane geometry changes trigger a redraw', () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const observed = new Set<Element>();
    class TestResizeObserver {
      constructor(_callback: ResizeObserverCallback) {}
      observe(target: Element): void {
        observed.add(target);
      }
      unobserve(target: Element): void {
        observed.delete(target);
      }
      disconnect(): void {
        observed.clear();
      }
    }
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: TestResizeObserver,
    });

    try {
      controller.selectTrace({pane: 'second', traceId: 'history-a'});
      m.mount(root, {view: () => m(TracePairWorkspace, {controller})});
      const frames = Array.from(root.querySelectorAll('iframe'));

      expect(frames).toHaveLength(2);
      expect(frames.every((frame) => observed.has(frame))).toBe(true);
    } finally {
      m.mount(root, null);
      Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: originalResizeObserver,
      });
    }
  });

  it('uses filenames as selector labels while retaining distinct ids', () => {
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});

    const firstOption = root.querySelector<HTMLOptionElement>(
      'option[value="history-a"]',
    );
    const secondOption = root.querySelector<HTMLOptionElement>(
      'option[value="history-b"]',
    );

    expect(firstOption?.textContent).toMatch(/^launch_light\.pftrace/);
    expect(secondOption?.textContent).toMatch(/^launch_light\.pftrace/);
    expect(firstOption?.textContent).not.toContain('history-a');
    expect(secondOption?.textContent).not.toContain('history-b');
    expect(firstOption?.textContent).not.toBe(secondOption?.textContent);
    expect(firstOption?.value).toBe('history-a');
    expect(secondOption?.value).toBe('history-b');
    expect(
      root.querySelector<HTMLOptionElement>(
        'option[value="history-unique"]',
      )?.textContent,
    ).toBe('launch_heavy.pftrace');
  });

  it('renders arbitrary historical baseline/comparison choices and swaps them', () => {
    controller.selectTrace({pane: 'second', traceId: 'history-a'});
    controller.selectTrace({pane: 'first', traceId: 'history-unique'});
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});

    expect(
      root.querySelector('section[data-pane-slot="first"]')?.textContent,
    ).toContain('Baseline');
    expect(
      root.querySelector('section[data-pane-slot="second"]')?.textContent,
    ).toContain('Comparison');
    expect(
      root.querySelector<HTMLSelectElement>(
        'section[data-pane-slot="first"] select',
      )?.value,
    ).toBe('history-unique');
    expect(
      root.querySelector<HTMLSelectElement>(
        'section[data-pane-slot="second"] select',
      )?.value,
    ).toBe('history-a');

    root
      .querySelector<HTMLButtonElement>('button[data-trace-pair-swap]')
      ?.click();
    m.redraw.sync();

    expect(controller.getState()).toMatchObject({
      currentTrace: {id: 'history-a'},
      referenceTrace: {id: 'history-unique'},
    });
  });

  it('makes running identity controls visibly and behaviorally immutable', () => {
    controller.selectTrace({pane: 'second', traceId: 'history-a'});
    controller.setSelectionLocked(true);
    m.mount(root, {view: () => m(TracePairWorkspace, {controller})});

    const selectors = Array.from(
      root.querySelectorAll<HTMLSelectElement>('select.ai-trace-pair-selector'),
    );
    expect(selectors).toHaveLength(2);
    expect(selectors.every((selector) => selector.disabled)).toBe(true);
    expect(
      selectors.every(
        (selector) =>
          selector.title ===
          'Trace selection is locked while analysis is running',
      ),
    ).toBe(true);

    const exitButton = root.querySelector<HTMLButtonElement>(
      'button[data-trace-pair-exit]',
    );
    expect(exitButton?.disabled).toBe(true);
    expect(exitButton?.title).toBe(
      'Stop the analysis before exiting the dual-trace workspace',
    );
    expect(exitButton?.textContent).toContain('Exit');

    controller.close();
    m.redraw.sync();
    expect(controller.getState().open).toBe(true);
    expect(root.querySelector('.ai-trace-pair-workspace')).not.toBeNull();
  });
});


describe('Trace pair resize lifecycle', () => {
  it('uses the final owning pointer and releases capture on blur', () => {
    const body = document.createElement('div');
    const handle = document.createElement('div');
    body.append(handle);
    document.body.append(body);
    handle.setPointerCapture = vi.fn();
    handle.hasPointerCapture = vi.fn(() => true);
    handle.releasePointerCapture = vi.fn();
    body.getBoundingClientRect = () => ({left: 0, top: 0, width: 1000, height: 600}) as DOMRect;
    const controller = new TracePairWorkspaceController();
    const resize = new TracePairWorkspaceResizeController(vi.fn());
    const pointer = (type: string, clientX: number, pointerId = 1) => {
      const event = new MouseEvent(type, {clientX, clientY: 100, button: 0});
      Object.defineProperties(event, {pointerId: {value: pointerId}, isPrimary: {value: true}, currentTarget: {value: handle}});
      return event as PointerEvent;
    };
    try {
      resize.start(pointer('pointerdown', 535), controller);
      expect(controller.getState().splitPercent).toBe(50); // Grabbing the edge must not jump.
      resize.stop();
      resize.start(pointer('pointerdown', 500), controller);
      window.dispatchEvent(pointer('pointermove', 200, 2));
      handle.dispatchEvent(pointer('lostpointercapture', 200, 2));
      expect(controller.getState().splitPercent).toBe(50);
      expect(resize.isResizing()).toBe(true);
      window.dispatchEvent(pointer('pointerup', 650));
      expect(controller.getState().splitPercent).toBe(65);
      expect(resize.isResizing()).toBe(false);
      resize.start(pointer('pointerdown', 650), controller);
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(pointer('pointermove', 200));
      expect(controller.getState().splitPercent).toBe(65);
      expect(resize.isResizing()).toBe(false);
      expect(handle.releasePointerCapture).toHaveBeenCalledTimes(3);
    } finally { resize.stop(); body.remove(); }
  });
});
