// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import {
  getLongestSlice,
  getSliceGroups,
  getSliceProcesses,
  type SliceGroupScope,
  type SliceSample,
} from '../../components/sql_utils/slice_groups';
import type {Trace} from '../../public/trace';

export interface TracePairEventSource {
  readonly traceId: string;
  readonly instance: string;
  window(): NonNullable<SliceGroupScope['window']>;
  processes(): ReturnType<typeof getSliceProcesses>;
  groups(scope: SliceGroupScope): ReturnType<typeof getSliceGroups>;
  longest(
    scope: SliceGroupScope,
    name: string,
  ): ReturnType<typeof getLongestSlice>;
  reveal(
    sample: SliceSample,
    current: () => boolean,
  ): Promise<'selected' | 'time' | 'stale'>;
}

// The capability lives on the loaded same-origin document, not WindowProxy
// (which survives reloads). No engine, SQL command or credentials cross panes.
interface ViewerDocument extends Document {
  smartPerfettoEventSource?: TracePairEventSource;
}

export function eventSourceForFrame(
  frame: HTMLIFrameElement,
): TracePairEventSource | undefined {
  const doc: ViewerDocument | null = frame.contentDocument;
  return doc?.smartPerfettoEventSource;
}

export function installTracePairEventSource(trace: Trace): void {
  const frame = window.frameElement;
  const args = trace.initialRouteArgs;
  const traceId = args.smartperfettoTraceId;
  if (
    !frame?.classList.contains('ai-trace-pair-frame') ||
    trace.engine.mode !== 'HTTP_RPC' ||
    typeof traceId !== 'string' ||
    frame.getAttribute('data-trace-side') !== args.smartperfettoPane
  ) {
    return;
  }
  const doc: ViewerDocument = document;
  const source: TracePairEventSource = {
    traceId,
    instance: crypto.getRandomValues(new Uint32Array(4)).join('-'),
    window: () => trace.timeline.visibleWindow.toTimeSpan(),
    processes: () => getSliceProcesses(trace.engine),
    groups: (scope) => getSliceGroups(trace.engine, scope),
    longest: (scope, name) => getLongestSlice(trace.engine, scope, name),
    async reveal(sample, current) {
      const valid = () => doc.smartPerfettoEventSource === source && current();
      if (!valid()) return 'stale';
      const {id, start, end} = sample;
      try {
        const [target] = await trace.selection.resolveSqlEvents('slice', [id]);
        if (!valid()) return 'stale';
        if (target) {
          await trace.selection.selectTrackEvent(
            target.trackUri,
            target.eventId,
            {
              switchToCurrentSelectionTab: false,
            },
          );
          if (!valid()) return 'stale';
          trace.scrollTo({
            time: {start, end, behavior: 'focus'},
            track: {uri: target.trackUri, expandGroup: true},
          });
          return 'selected';
        }
      } catch {
        // A filtered workspace or an unsupported track can still show time.
      }
      if (!valid()) return 'stale';
      trace.selection.clearSelection();
      trace.scrollTo({time: {start, end, behavior: 'focus'}});
      return 'time';
    },
  };
  doc.smartPerfettoEventSource = source;
  trace.trash.defer(() => {
    if (doc.smartPerfettoEventSource === source) {
      delete doc.smartPerfettoEventSource;
    }
  });
}
