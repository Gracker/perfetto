// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import {sqliteString} from '../../base/string_utils';
import {Time, type duration, type time} from '../../base/time';
import type {Engine} from '../../trace_processor/engine';
import {LONG, NUM, STR} from '../../trace_processor/query_result';

export interface SliceGroupScope {
  readonly window?: {readonly start: time; readonly end: time};
  readonly parentId?: number;
  readonly upid?: number;
  readonly contains?: string;
}

export interface SliceGroup {
  readonly name: string;
  readonly calls: number;
  readonly total: duration;
  readonly longest: duration;
}

export interface SliceSample {
  readonly id: number;
  readonly start: time;
  readonly end: time;
}

export interface SliceProcess {
  readonly upid: number;
  readonly pid: number;
  readonly name: string;
}

export const MAX_SLICE_GROUPS = 50_000;

function localId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 0) throw new Error('Invalid local id');
  return id;
}

// Use the same population and half-open bounds for aggregation and for
// locating a representative event. A zero-duration instant counts once.
function population(scope: SliceGroupScope, name?: string): string {
  const bounds = scope.window;
  let start = 'ts';
  let span = 'dur';
  const filters = ['dur >= 0', 'name IS NOT NULL', "name != ''"];
  if (bounds) {
    const {start: a, end: b} = bounds;
    if (typeof a !== 'bigint' || typeof b !== 'bigint' || a >= b) {
      throw new Error('Invalid slice window');
    }
    filters.push(`ts < ${b} AND (ts >= ${a} OR ts + dur > ${a})`);
    start = `MAX(ts, ${a})`;
    span = `MIN(ts + dur, ${b}) - ${start}`;
  }
  if (scope.parentId !== undefined) {
    filters.push(`parent_id = ${localId(scope.parentId)}`);
  }
  if (scope.upid !== undefined) {
    const upid = localId(scope.upid);
    filters.push(`track_id IN (
      SELECT tt.id FROM thread_track tt JOIN thread t USING(utid) WHERE t.upid = ${upid}
      UNION ALL SELECT id FROM process_track WHERE upid = ${upid}
    )`);
  }
  if (name !== undefined) {
    filters.push(`name = ${sqliteString(name)}`);
  } else if (scope.contains) {
    filters.push(
      `instr(lower(name), lower(${sqliteString(scope.contains)})) > 0`,
    );
  }
  return `SELECT id, name, ${start} AS start_ns, ${span} AS span_ns
          FROM slice WHERE ${filters.join(' AND ')}`;
}

export async function getSliceProcesses(
  engine: Engine,
): Promise<SliceProcess[]> {
  const result = await engine.query(`
    SELECT upid, pid, COALESCE(name, '') AS name FROM process
    WHERE upid IN (
      SELECT t.upid FROM thread_track tt JOIN thread t USING(utid)
      UNION ALL SELECT upid FROM process_track
    ) ORDER BY name, pid, upid`);
  const processes: SliceProcess[] = [];
  for (
    const it = result.iter({upid: NUM, pid: NUM, name: STR});
    it.valid();
    it.next()
  ) {
    processes.push({upid: it.upid, pid: it.pid, name: it.name});
  }
  return processes;
}

// An overflow result is never a partial ranking. Missing names in a prefix
// would appear to be one-sided work.
export async function getSliceGroups(
  engine: Engine,
  scope: SliceGroupScope,
): Promise<readonly SliceGroup[] | 'overflow'> {
  const result = await engine.query(`
    WITH events AS (${population(scope)})
    SELECT name, COUNT(*) AS calls, SUM(span_ns) AS total_ns,
           MAX(span_ns) AS longest_ns
    FROM events GROUP BY name LIMIT ${MAX_SLICE_GROUPS + 1}`);
  if (result.numRows() > MAX_SLICE_GROUPS) return 'overflow';
  const groups: SliceGroup[] = [];
  const rows = result.iter({
    name: STR,
    calls: NUM,
    total_ns: LONG,
    longest_ns: LONG,
  });
  for (; rows.valid(); rows.next()) {
    groups.push({
      name: rows.name,
      calls: rows.calls,
      total: rows.total_ns,
      longest: rows.longest_ns,
    });
  }
  return groups;
}

// Resolve only the chosen group. Avoid sorting every slice in a large trace.
export async function getLongestSlice(
  engine: Engine,
  scope: SliceGroupScope,
  name: string,
): Promise<SliceSample | undefined> {
  const result = await engine.query(`
    ${population(scope, name)}
    ORDER BY span_ns DESC, id LIMIT 1`);
  const it = result.iter({id: NUM, start_ns: LONG, span_ns: LONG});
  if (!it.valid()) return undefined;
  const start = Time.fromRaw(it.start_ns);
  return {id: it.id, start, end: Time.add(start, it.span_ns)};
}
