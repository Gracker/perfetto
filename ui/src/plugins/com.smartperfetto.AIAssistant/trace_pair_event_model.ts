// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import type {
  SliceGroupScope,
  SliceProcess,
  SliceSample,
} from '../../components/sql_utils/slice_groups';
import type {TracePairEventSource} from './trace_pair_event_source';
import {
  filterEvents,
  matchEvents,
  type EventMetric,
  type EventFilter,
  type EventOrder,
  type EventDiff,
  type EventDiffRow,
} from './trace_pair_event_diff';
import type {TracePairWorkspaceController} from './trace_pair_workspace_state';
import type {TracePairTraceSide} from './types';
import {uiText} from './ui_language';

type Side = TracePairTraceSide;
type Pair<T> = Record<Side, T>;

interface Level {
  readonly label?: string;
  readonly scopes: Pair<SliceGroupScope>;
  readonly search: string;
  readonly filter: EventFilter;
  readonly page: number;
}

export const EVENT_PAGE_SIZE = 50;
const emptyScope = (): Pair<SliceGroupScope> => ({current: {}, reference: {}});

// One model belongs to exactly two live viewer documents. Scope snapshots
// contain only trace-local bounds/ids and never follow a navigation zoom.
export class TracePairEventModel {
  private serial = 0;
  private disposed = false;
  private history: Level[] = [];
  private pending = false;
  private selecting = false;
  private scopes = emptyScope();
  processes: Pair<readonly SliceProcess[]> = {current: [], reference: []};
  processError = false;
  diff?: EventDiff;
  rows: readonly EventDiffRow[] = [];
  metric: EventMetric = 'total';
  filter: EventFilter = 'all';
  order: EventOrder = 'absolute';
  search = '';
  page = 0;
  error?: 'query' | 'overflow' | 'cancelled';
  message?: string;
  selected?: string;

  constructor(
    readonly controller: TracePairWorkspaceController,
    private readonly sources: Pair<TracePairEventSource>,
    private readonly redraw: () => void,
  ) {}

  get loading(): boolean {
    return this.pending;
  }
  get busy(): boolean {
    return this.pending || this.selecting || this.controller.isUploading();
  }
  get scope(): Readonly<Pair<SliceGroupScope>> {
    return this.scopes;
  }
  get parent(): string | undefined {
    return this.history.at(-1)?.label;
  }

  private current(serial = this.serial): boolean {
    return (
      !this.disposed &&
      serial === this.serial &&
      this.controller.eventSource('current') === this.sources.current &&
      this.controller.eventSource('reference') === this.sources.reference
    );
  }

  dispose(): void {
    this.disposed = true;
    this.serial++;
  }

  async open(): Promise<void> {
    if (!this.current()) return;
    // Process filtering is optional. Failure to enumerate processes should
    // leave an otherwise usable all-process comparison available.
    await Promise.all([this.reload(), this.loadProcesses()]);
  }

  private async loadProcesses(): Promise<void> {
    try {
      const [current, reference] = await Promise.all([
        this.sources.current.processes(),
        this.sources.reference.processes(),
      ]);
      if (this.current()) this.processes = {current, reference};
    } catch {
      if (this.current()) this.processError = true;
    }
    if (this.current()) this.redraw();
  }

  updateRows(resetPage = true): void {
    this.rows = this.diff
      ? filterEvents(
          this.diff,
          this.metric,
          this.filter,
          this.order,
          this.search,
        )
      : [];
    this.page = resetPage
      ? 0
      : Math.min(
          this.page,
          Math.max(0, Math.ceil(this.rows.length / EVENT_PAGE_SIZE) - 1),
        );
  }

  // Never interrupt the viewer's shared engine. Discard this request only.
  cancel(): void {
    if (!this.pending) return;
    this.serial++;
    this.pending = false;
    this.error = 'cancelled';
    this.redraw();
  }

  async reload(message?: string): Promise<void> {
    if (!this.current() || this.pending || this.selecting) return;
    const serial = ++this.serial;
    this.pending = true;
    this.diff = undefined;
    this.rows = [];
    this.selected = undefined;
    this.error = undefined;
    this.message = undefined;
    this.redraw();
    try {
      const [left, right] = await Promise.all([
        this.sources.current.groups(this.scopes.current),
        this.sources.reference.groups(this.scopes.reference),
      ]);
      if (!this.current(serial)) return;
      if (left === 'overflow' || right === 'overflow') {
        this.error = 'overflow';
      } else {
        this.message = message;
        this.diff = matchEvents(left, right);
        this.updateRows(false);
      }
    } catch {
      if (this.current(serial)) this.error = 'query';
    } finally {
      if (this.current(serial)) {
        this.pending = false;
        this.redraw();
      }
    }
  }

  async setRange(visible: boolean): Promise<void> {
    if (this.busy || !this.current()) return;
    this.history = [];
    const range = (side: Side) => ({
      upid: this.scopes[side].upid,
      window: visible ? this.sources[side].window() : undefined,
    });
    this.scopes = {current: range('current'), reference: range('reference')};
    this.search = '';
    this.page = 0;
    await this.reload();
  }

  async setProcess(side: Side, upid: number | undefined): Promise<void> {
    if (this.busy || this.parent || !this.current()) return;
    if (
      upid !== undefined &&
      !this.processes[side].some((p) => p.upid === upid)
    ) {
      return;
    }
    this.scopes = {...this.scopes, [side]: {...this.scopes[side], upid}};
    this.page = 0;
    await this.reload();
  }

  async narrow(): Promise<void> {
    if (!this.search || this.busy || !this.current()) return;
    const contains = this.search;
    this.scopes = {
      current: {...this.scopes.current, contains},
      reference: {...this.scopes.reference, contains},
    };
    this.search = '';
    this.page = 0;
    await this.reload();
  }

  async back(): Promise<void> {
    if (this.busy || !this.current()) return;
    const level = this.history.pop();
    if (!level) return;
    this.scopes = level.scopes;
    this.search = level.search;
    this.filter = level.filter;
    this.page = level.page;
    await this.reload();
  }

  async locate(
    row: EventDiffRow,
    target: Side | 'both' | 'children',
  ): Promise<void> {
    if (this.busy || !this.current() || !this.rows.includes(row)) return;
    const sides = (['current', 'reference'] as const).filter(
      (side) =>
        row[side] &&
        (target === 'both' || target === 'children' || target === side),
    );
    if (!sides.length || (target === 'children' && sides.length !== 2)) return;
    const serial = ++this.serial;
    const valid = () => this.current(serial);
    this.selecting = true;
    this.selected = row.name;
    this.message = undefined;
    this.redraw();
    try {
      const samples = await Promise.all(
        sides.map(async (side) => {
          const sample = await this.sources[side].longest(
            this.scopes[side],
            row.name,
          );
          if (!sample || sample.end - sample.start !== row[side]?.longest) {
            throw new Error('Sample unavailable');
          }
          return {side, sample};
        }),
      );
      if (!valid()) return;
      const state = this.controller.getState();
      if (
        state.maximizedTraceSide &&
        sides.some((side) => side !== state.maximizedTraceSide)
      ) {
        this.controller.toggleMaximized(state.maximizedTraceSide);
      }
      for (const side of sides) {
        if (state.minimizedTraceSides.has(side)) {
          this.controller.toggleMinimized(side);
        }
      }
      if (this.controller.getState() !== state) {
        // Let the restored pane lay out before scrolling its track into view.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
        if (!valid()) return;
      }
      const results = await Promise.all(
        samples.map(({side, sample}) =>
          this.sources[side].reveal(sample, valid),
        ),
      );
      if (!valid() || results.includes('stale')) return;
      const hint = results.includes('time')
        ? uiText(
            '部分轨道无法选中，已定位时间段',
            'Some tracks are unavailable. Focused the time range.',
          )
        : undefined;
      if (target === 'children') {
        const [left, right] = samples;
        if (!left || !right) return;
        this.history.push({
          label: row.name,
          scopes: this.scopes,
          search: this.search,
          filter: this.filter,
          page: this.page,
        });
        const childScope = (side: Side, sample: SliceSample) => ({
          ...this.scopes[side],
          contains: undefined,
          parentId: sample.id,
        });
        this.scopes = {
          current: childScope('current', left.sample),
          reference: childScope('reference', right.sample),
        };
        this.filter = 'all';
        this.search = '';
        this.page = 0;
        this.selecting = false;
        await this.reload(hint);
      } else {
        this.message = hint;
      }
    } catch {
      if (valid()) {
        this.message = uiText(
          '定位失败，请刷新差异后重试',
          'Could not locate the event. Refresh and retry.',
        );
      }
    } finally {
      if (valid()) {
        this.selecting = false;
        this.redraw();
      }
    }
  }
}
