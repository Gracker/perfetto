// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import m from 'mithril';
import {describe, expect, it, vi} from 'vitest';
import {Time} from '../../base/time';
import type {SliceGroup} from '../../components/sql_utils/slice_groups';
import {eventDelta, filterEvents, matchEvents} from './trace_pair_event_diff';
import {TracePairEventModel} from './trace_pair_event_model';
import type {TracePairEventSource} from './trace_pair_event_source';
import {TracePairWorkspace} from './trace_pair_workspace';
import {TracePairWorkspaceController} from './trace_pair_workspace_state';

function group(name: string, total: bigint, calls = 1): SliceGroup {
  return {name, total, calls, longest: total / BigInt(calls)};
}

function source(traceId: string, id: number, offset: bigint) {
  const start = Time.fromRaw(offset);
  const end = Time.add(start, 5n);
  return {
    traceId,
    instance: traceId,
    processes: vi.fn(async () => [{upid: id, name: 'app', pid: id}]),
    window: vi.fn(() => ({start, end})),
    groups: vi.fn<TracePairEventSource['groups']>(async (scope) =>
      scope.parentId === undefined
        ? [group('OpenCart', 5n)]
        : [group(traceId, 5n)],
    ),
    longest: vi.fn<TracePairEventSource['longest']>(async () => ({
      start,
      end,
      id,
    })),
    reveal: vi.fn<TracePairEventSource['reveal']>(async () => 'selected'),
  } satisfies TracePairEventSource;
}

function fixture() {
  const controller = new TracePairWorkspaceController();
  const scope = {key: 'a', backendUrl: 'http://localhost:3000'};
  const currentTrace = {id: 'left', filename: 'a'};
  controller.open({scope, currentTrace});
  controller.setCatalog([
    {id: 'right', filename: 'b'},
    {id: 'replacement', filename: 'c'},
  ]);
  controller.selectTrace({pane: 'second', traceId: 'right'});
  const current = source('left', 11, 100n);
  const reference = source('right', 9, 5000n);
  const connect = () => {
    controller
      .trackFrame('current', current.traceId, () => current)
      .set('ready');
    const connection = controller.trackFrame(
      'reference',
      reference.traceId,
      () => reference,
    );
    connection.set('ready');
    return connection;
  };
  const model = new TracePairEventModel(
    controller,
    {current, reference},
    vi.fn(),
  );
  const row = (name = 'OpenCart') => {
    const found = model.rows.find((r) => r.name === name);
    if (!found) throw new Error('Missing row ' + name);
    return found;
  };
  return {
    controller,
    current,
    reference,
    model,
    row,
    connect,
    scope,
    currentTrace,
  };
}

describe('TracePair event comparison', () => {
  it('keeps exact names, real zeroes and unmatched events distinct when ranking', () => {
    const a = [
      group('X', 12_000_000n, 3),
      group('x', 0n),
      group('Y', 30_000_000n),
    ];
    const b = [
      group('X', 16_000_000n, 2),
      group('Z', 99_000_000n),
      group('Y', 20_000_000n),
    ];
    const diff = matchEvents(a, b);
    expect(diff.counts).toEqual({all: 4, common: 2, current: 1, reference: 1});
    expect(
      filterEvents(diff, 'total', 'all', 'current', '').map((r) => r.name),
    ).toEqual(['Y', 'X', 'x', 'Z']);
    expect(
      filterEvents(diff, 'total', 'all', 'reference', '').map((r) => r.name),
    ).toEqual(['Z', 'Y', 'X', 'x']);
    const ranked = filterEvents(diff, 'total', 'all', 'absolute', '');
    expect(ranked.map((r) => r.name)).toEqual(['Y', 'X', 'Z', 'x']);
    expect(ranked.map((r) => eventDelta(r, 'total'))).toEqual([
      -10,
      4,
      undefined,
      undefined,
    ]);
    expect(
      filterEvents(diff, 'total', 'current', 'increase', 'X').map(
        (r) => r.current?.total,
      ),
    ).toEqual([0n]);
    expect(
      filterEvents(diff, 'mean', 'common', 'increase', 'x').map((r) =>
        eventDelta(r, 'mean'),
      ),
    ).toEqual([4]);
    expect(
      filterEvents(matchEvents(b, a), 'calls', 'common', 'decrease', 'X').map(
        (r) => eventDelta(r, 'calls'),
      ),
    ).toEqual([1]);
  });

  it('uses independent snapshots and local process/parent IDs, and restores the original filters', async () => {
    const {connect, model, row, current, reference, controller} = fixture();
    connect();
    await model.open();
    await model.setProcess('current', 11);
    await model.setProcess('reference', 11);
    await model.setRange(true);
    model.search = 'Cart';
    model.filter = 'common';
    model.updateRows();
    controller.toggleMinimized('current');
    reference.reveal.mockResolvedValueOnce('time');
    await model.locate(row(), 'children');
    expect(model.message).toBeTruthy();
    expect(controller.getState().minimizedTraceSides.size).toBe(0);
    expect(current.groups).toHaveBeenLastCalledWith({
      window: {start: 100n, end: 105n},
      parentId: 11,
      upid: 11,
    });
    expect(reference.groups).toHaveBeenLastCalledWith({
      window: {start: 5000n, end: 5005n},
      parentId: 9,
    });
    expect(model.diff?.counts).toEqual({
      all: 2,
      common: 0,
      current: 1,
      reference: 1,
    });
    await model.locate(row('right'), 'both');
    expect(current.reveal).toHaveBeenCalledTimes(1);
    expect(reference.reveal).toHaveBeenCalledTimes(2);
    await model.locate(row('right'), 'children');
    expect(model.parent).toBe('OpenCart');
    await model.back();
    expect(model.search).toBe('Cart');
    expect(model.filter).toBe('common');
    expect(current.window).toHaveBeenCalledTimes(1);
    expect(model.scope.current.parentId).toBeUndefined();
    await model.locate(row(), 'current');
    expect(reference.longest).toHaveBeenCalledTimes(2);
    expect(current.longest).toHaveBeenLastCalledWith(
      {window: {start: 100n, end: 105n}, upid: 11},
      'OpenCart',
    );
  });

  it('does not label missing groups on overflow or failure and can retry', async () => {
    const {connect, model, reference, current} = fixture();
    connect();
    reference.groups
      .mockResolvedValueOnce('overflow')
      .mockRejectedValueOnce(new Error('failed'));
    await model.open();
    expect(model.error).toBe('overflow');
    expect(model.rows).toHaveLength(0);
    model.search = "A'_%";
    await model.narrow();
    expect(current.groups).toHaveBeenLastCalledWith({contains: "A'_%"});
    expect(model.error).toBe('query');
    expect(model.rows).toHaveLength(0);
    await model.reload();
    expect(model.diff?.counts.common).toBe(1);
  });

  it('drops delayed results after cancellation and a new query', async () => {
    const {connect, model, current} = fixture();
    connect();
    const task = Promise.withResolvers<SliceGroup[]>();
    current.groups.mockReturnValueOnce(task.promise);
    const pending = model.open();
    model.cancel();
    expect(model.busy).toBe(false);
    await model.reload();
    task.resolve([group('outdated', 2n)]);
    await pending;
    expect(model.rows.map((r) => r.name)).toEqual(['OpenCart']);
  });

  it.each(['swap', 'reconnect', 'replace', 'close', 'dispose', 'scope'])(
    'blocks delayed jumps after %s',
    async (change) => {
      const {
        connect,
        model,
        current,
        reference,
        controller,
        row,
        scope,
        currentTrace,
      } = fixture();
      connect();
      await model.open();
      const pending = model.locate(row(), 'both');
      switch (change) {
        case 'swap':
          controller.swapTraces();
          break;
        case 'reconnect':
          controller
            .trackFrame('reference', 'right', () => source('right', 25, 800n))
            .set('ready');
          break;
        case 'replace':
          controller.selectTrace({pane: 'second', traceId: 'replacement'});
          break;
        case 'close':
          controller.close();
          break;
        case 'dispose':
          model.dispose();
          break;
        case 'scope':
          controller.open({
            scope: {...scope, backendUrl: 'http://localhost:3001'},
            currentTrace,
          });
          break;
      }
      await pending;
      expect(current.reveal).not.toHaveBeenCalled();
      expect(reference.reveal).not.toHaveBeenCalled();
    },
  );

  it('requires both samples to match their aggregates before navigating', async () => {
    const {connect, model, row, current, reference} = fixture();
    connect();
    await model.open();
    current.longest.mockResolvedValueOnce({
      id: 11,
      start: Time.fromRaw(20n),
      end: Time.fromRaw(22n),
    });
    await model.locate(row(), 'both');
    expect(reference.reveal).not.toHaveBeenCalled();
    expect(model.message).toBeTruthy();
    reference.reveal.mockResolvedValueOnce('time');
    await model.locate(row(), 'both');
    expect(model.message).toBeTruthy();
    expect(current.reveal).toHaveBeenCalledTimes(1);
  });

  it('opens only for a connected pair, preserves both viewers on layout changes and clears stale rows', async () => {
    const {controller, connect, current} = fixture();
    const root = document.createElement('div');
    document.body.append(root);
    const button = () =>
      root.querySelector<HTMLButtonElement>('[data-trace-pair-diff]');
    const frames = () => Array.from(root.querySelectorAll('iframe'));
    try {
      m.mount(root, {view: () => m(TracePairWorkspace, {controller})});
      expect(button()?.disabled).toBe(true);
      const initial = frames();
      expect(initial.length).toBe(2);
      const connection = connect();
      m.redraw.sync();
      expect(current.groups).not.toHaveBeenCalled();
      button()?.click();
      m.redraw.sync();
      await vi.waitFor(() =>
        expect(root.querySelector('tbody')?.textContent).toContain('OpenCart'),
      );
      controller.setLayout('vertical');
      m.redraw.sync();
      expect(frames()[0]).toBe(initial[0]);
      expect(frames()[1]).toBe(initial[1]);
      expect(current.groups).toHaveBeenCalledTimes(1);
      connection.set('failed');
      m.redraw.sync();
      expect(root.querySelector('.pf-event-diff')).toBeNull();
      expect(button()?.disabled).toBe(true);
    } finally {
      m.mount(root, null);
      root.remove();
    }
  });
});
