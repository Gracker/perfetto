// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import {Duration} from '../../base/time';
import type {SliceGroup} from '../../components/sql_utils/slice_groups';

export type EventMetric = 'total' | 'calls' | 'mean' | 'longest';
export type EventFilter = 'all' | 'common' | 'current' | 'reference';
export type EventOrder =
  'absolute' | 'increase' | 'decrease' | 'current' | 'reference';

export interface EventDiffRow {
  readonly name: string;
  readonly current?: SliceGroup;
  readonly reference?: SliceGroup;
}

export interface EventDiff {
  readonly rows: readonly EventDiffRow[];
  readonly counts: Record<EventFilter, number>;
}

export function matchEvents(
  current: readonly SliceGroup[],
  reference: readonly SliceGroup[],
): EventDiff {
  const remaining = new Map(reference.map((group) => [group.name, group]));
  const rows: EventDiffRow[] = [];
  let common = 0;
  for (const group of current) {
    const peer = remaining.get(group.name);
    if (peer) common++;
    rows.push({name: group.name, current: group, reference: peer});
    remaining.delete(group.name);
  }
  for (const group of remaining.values()) {
    rows.push({name: group.name, reference: group});
  }
  return {
    rows,
    counts: {
      all: rows.length,
      common,
      current: current.length - common,
      reference: remaining.size,
    },
  };
}

export function metricValue(group: SliceGroup, metric: EventMetric): number {
  switch (metric) {
    case 'total':
      return Duration.toMilliseconds(group.total);
    case 'mean':
      return Duration.toMilliseconds(group.total) / group.calls;
    case 'longest':
      return Duration.toMilliseconds(group.longest);
    case 'calls':
      return group.calls;
  }
}

export function eventDelta(
  row: EventDiffRow,
  metric: EventMetric,
): number | undefined {
  if (!row.current || !row.reference) return undefined;
  if (metric === 'total' || metric === 'longest') {
    return Duration.toMilliseconds(row.reference[metric] - row.current[metric]);
  }
  return metricValue(row.reference, metric) - metricValue(row.current, metric);
}

export function filterEvents(
  diff: EventDiff,
  metric: EventMetric,
  filter: EventFilter,
  order: EventOrder,
  search: string,
): readonly EventDiffRow[] {
  const needle = search.toLowerCase();
  const scored = [];
  for (const row of diff.rows) {
    const kind =
      row.current && row.reference
        ? 'common'
        : row.current
          ? 'current'
          : 'reference';
    if (filter !== 'all' && filter !== kind) continue;
    if (needle && !row.name.toLowerCase().includes(needle)) continue;
    const delta = eventDelta(row, metric);
    const group = row.current ?? row.reference;
    if (!group) continue;
    // One-sided values are ordered within their own population, never
    // ranked as a measured delta against a fabricated zero.
    const bySide = order === 'current' || order === 'reference';
    const side = bySide ? row[order] : undefined;
    const tier = bySide ? Number(!side) : Number(delta === undefined);
    let score: number;
    if (bySide || delta === undefined) {
      score = metricValue(side ?? group, metric);
    } else if (order === 'absolute') {
      score = Math.abs(delta);
    } else {
      score = order === 'increase' ? delta : -delta;
    }
    scored.push({row, tier, score});
  }
  scored.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.score - a.score ||
      a.row.name.localeCompare(b.row.name),
  );
  return scored.map((item) => item.row);
}
