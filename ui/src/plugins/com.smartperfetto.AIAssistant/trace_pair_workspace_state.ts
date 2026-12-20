// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import type {TracePairEventSource} from './trace_pair_event_source';
import {uiText} from './ui_language';
import type {TracePairLayout, TracePairTraceSide} from './types';
import type {WorkspaceTraceCatalogItem} from './workspace_trace_catalog';
import {
  createInitialTracePairWorkspaceState,
  type HydrateTracePairWorkspaceInput,
  type HydrateTracePairWorkspaceOptions,
  type OpenTracePairWorkspaceInput,
  type SelectTraceForPaneInput,
  type TracePairPaneSlot,
  type TracePairPaneUploadState,
  type TracePairWorkspaceScope,
  type TracePairWorkspaceState,
  type TracePairWorkspaceTrace,
} from './trace_pair_workspace_state_model';
import {
  clearTracePairReference,
  hydrateSingleTraceWorkspace,
  hydrateTracePairWorkspace,
  normalizeTracePairSplitPercent,
  openTracePairWorkspace,
  reconcileTracePairCatalog,
  selectTraceForPane,
  swapTracePair,
} from './trace_pair_workspace_state_transitions';

export type {
  HydrateTracePairWorkspaceInput,
  HydrateTracePairWorkspaceOptions,
  OpenTracePairWorkspaceInput,
  SelectTraceForPaneInput,
  TracePairPaneSlot,
  TracePairPaneUploadState,
  TracePairWorkspaceScope,
  TracePairWorkspaceState,
  TracePairWorkspaceTrace,
} from './trace_pair_workspace_state_model';

export type TracePairUploadHandler = (
  pane: TracePairPaneSlot,
  file: File,
) => Promise<WorkspaceTraceCatalogItem>;

export class TracePairWorkspaceController {
  private state = createInitialTracePairWorkspaceState();
  // Only mounted frames participate. Never persist transient connection
  // state or let an old iframe acknowledge a replacement's connection.
  private readonly frames = new Map<TracePairTraceSide, {
    traceId: string;
    status: 'loading' | 'ready' | 'failed';
    scope?: TracePairWorkspaceScope;
    source: () => TracePairEventSource | undefined;
  }>();

  eventSource(side: TracePairTraceSide): TracePairEventSource | undefined {
    const frame = this.frames.get(side);
    const trace = side === 'current' ? this.state.currentTrace : this.state.referenceTrace;
    if (
      !this.state.open ||
      frame?.status !== 'ready' ||
      frame.traceId !== trace?.id ||
      frame.scope?.key !== this.state.scope?.key ||
      frame.scope?.backendUrl !== this.state.scope?.backendUrl
    ) {
      return undefined;
    }
    const source = frame.source();
    return source?.traceId === frame.traceId ? source : undefined;
  }

  trackFrame(
    side: TracePairTraceSide,
    traceId: string,
    source: () => TracePairEventSource | undefined,
  ) {
    const frame = {
      traceId,
      source,
      scope: this.state.scope ?? undefined,
      status: 'loading' as 'loading' | 'ready' | 'failed',
    };
    this.frames.set(side, frame);
    return {
      set: (status: typeof frame.status) => { frame.status = status; },
      dispose: () => {
        if (this.frames.get(side) === frame) this.frames.delete(side);
      },
    };
  }

  connectionHint(): string | undefined {
    if (!this.state.open) return undefined;
    let loading = false;
    for (const [side, frame] of this.frames) {
      const trace = side === 'current' ? this.state.currentTrace : this.state.referenceTrace;
      if (frame.traceId === trace?.id && frame.status === 'failed') {
        return uiText('请先在连接失败的窗口重新连接', 'Reconnect the failed pane first');
      }
      if (frame.traceId !== trace?.id || frame.status !== 'ready') loading = true;
    }
    return loading ? uiText('正在连接 Trace…', 'Connecting to trace…') : undefined;
  }

  paneName(side: TracePairTraceSide): string | undefined {
    const {currentTrace, referenceTrace} = this.state;
    const trace = side === 'current' ? currentTrace : referenceTrace;
    if (!trace || currentTrace?.filename !== referenceTrace?.filename) return trace?.filename;
    const size = (item: WorkspaceTraceCatalogItem | null) =>
      item?.size !== undefined ? `${(item.size / 1048576).toFixed(1)} MB` : undefined;
    const tag = size(currentTrace) !== size(referenceTrace) ? size(trace) : undefined;
    return `${tag ?? '#' + trace.id.slice(0, 6)} · ${trace.filename}`;
  }

  private catalogRequest = 0;
  private uploadHandler?: TracePairUploadHandler;
  private readonly uploadRequests: Record<TracePairPaneSlot, number> = {
    first: 0,
    second: 0,
  };
  private readonly listeners = new Set<() => void>();
  private readonly beforeSelection = new Set<() => void>();

  // Give session owners a chance to save with the outgoing trace IDs.
  // Catalog refresh, layout, and session hydration never change ownership.
  beforeSelectionChange(listener: () => void): () => void {
    this.beforeSelection.add(listener);
    return () => this.beforeSelection.delete(listener);
  }

  private commitSelection(next: TracePairWorkspaceState): void {
    if (next.currentTrace?.id !== this.state.currentTrace?.id ||
        next.referenceTrace?.id !== this.state.referenceTrace?.id) {
      for (const listener of this.beforeSelection) listener();
    }
    this.state = next;
    this.notify();
  }

  getState(): Readonly<TracePairWorkspaceState> {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  open(input: OpenTracePairWorkspaceInput): void {
    if (
      this.state.scope?.key !== input.scope.key ||
      this.state.pageTrace?.id !== input.currentTrace?.id
    ) {
      this.invalidateUploadRequests();
      this.catalogRequest++;
    }
    this.state = openTracePairWorkspace(this.state, input);
    this.notify();
  }

  hydrateSessionPair(
    input: HydrateTracePairWorkspaceInput,
    options: HydrateTracePairWorkspaceOptions,
  ): void {
    const state = hydrateTracePairWorkspace(this.state, input, options);
    if (!state) return;
    this.catalogRequest += 1;
    this.invalidateUploadRequests();
    this.state = state;
    this.notify();
  }

  hydrateSingleSession(
    input: OpenTracePairWorkspaceInput,
    options: HydrateTracePairWorkspaceOptions,
  ): void {
    const state = hydrateSingleTraceWorkspace(this.state, input, options);
    if (!state) return;
    this.catalogRequest += 1;
    this.invalidateUploadRequests();
    this.state = state;
    this.notify();
  }

  close(): void {
    if (!this.state.open || this.state.selectionLocked) return;
    this.invalidateUploadRequests();
    this.state = {
      ...this.state,
      open: false,
      maximizedTraceSide: null,
      minimizedTraceSides: new Set(),
      paneUploads: createInitialTracePairWorkspaceState().paneUploads,
    };
    this.notify();
  }

  resetScope(): void {
    this.catalogRequest += 1;
    this.invalidateUploadRequests();
    this.state = createInitialTracePairWorkspaceState();
    this.notify();
  }

  setCatalog(catalog: ReadonlyArray<WorkspaceTraceCatalogItem>): void {
    this.state = reconcileTracePairCatalog(this.state, catalog);
    this.notify();
  }

  beginCatalogLoad(): number {
    const request = ++this.catalogRequest;
    this.state = {...this.state, catalogLoading: true, catalogError: null};
    this.notify();
    return request;
  }

  completeCatalogLoad(
    request: number,
    catalog: ReadonlyArray<WorkspaceTraceCatalogItem>,
  ): boolean {
    if (request !== this.catalogRequest || this.state.scope === null)
      return false;
    this.setCatalog(catalog);
    return true;
  }

  failCatalogLoad(request: number, error: string): boolean {
    if (request !== this.catalogRequest || this.state.scope === null)
      return false;
    this.state = {...this.state, catalogLoading: false, catalogError: error};
    this.notify();
    return true;
  }

  selectTrace(input: SelectTraceForPaneInput): boolean {
    if (this.isUploading()) return false;
    const result = selectTraceForPane(this.state, input);
    if (result.state !== this.state) {
      this.commitSelection({...result.state, paneUploads: createInitialTracePairWorkspaceState().paneUploads});
    }
    return result.selected;
  }

  setUploadHandler(handler: TracePairUploadHandler | undefined): void {
    if (handler === this.uploadHandler) return;
    this.invalidateUploadRequests();
    this.uploadHandler = handler;
    this.state = {
      ...this.state,
      paneUploads: createInitialTracePairWorkspaceState().paneUploads,
    };
    this.notify();
  }

  hasUploadHandler(): boolean {
    return this.uploadHandler !== undefined;
  }

  isUploading(): boolean {
    return Object.values(this.state.paneUploads).some(upload => upload.status === 'uploading');
  }

  async uploadTrace(pane: TracePairPaneSlot, file: File): Promise<boolean> {
    if (this.state.selectionLocked || !this.uploadHandler) return false;
    const request = ++this.uploadRequests[pane];
    if (file.size === 0) {
      this.setPaneUploadState(pane, {status: 'failed', error: uiText('文件为空', 'The file is empty')});
      return false;
    }
    this.setPaneUploadState(pane, {status: 'uploading', error: null});
    try {
      const trace = await this.uploadHandler(pane, file);
      if (request !== this.uploadRequests[pane]) return false;
      const catalog = [
        ...this.state.catalog.filter((item) => item.id !== trace.id),
        trace,
      ];
      const result = selectTraceForPane(reconcileTracePairCatalog(this.state, catalog), {pane, traceId: trace.id});
      if (!result.selected) {
        throw new Error(uiText('未能切换 Trace，请重试', 'Could not switch traces. Try again.'));
      }
      // An older list response cannot include this upload.
      this.catalogRequest++;
      const next = result.state;
      this.commitSelection({
        ...next,
        paneUploads: {
          ...next.paneUploads,
          [pane]: {status: 'idle', error: null},
        },
      });
      return true;
    } catch (error) {
      if (request !== this.uploadRequests[pane]) return false;
      this.setPaneUploadState(pane, {
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  swapTraces(): boolean {
    if (this.isUploading()) return false;
    const result = swapTracePair(this.state);
    if (result.state !== this.state) {
      this.commitSelection({...result.state, paneUploads: createInitialTracePairWorkspaceState().paneUploads});
    }
    return result.selected;
  }

  clearReference(): void {
    const state = clearTracePairReference(this.state);
    if (!state) return;
    this.invalidateUploadRequests();
    this.commitSelection({...state, paneUploads: createInitialTracePairWorkspaceState().paneUploads});
  }

  setSelectionLocked(selectionLocked: boolean): void {
    if (selectionLocked === this.state.selectionLocked) return;
    this.state = {...this.state, selectionLocked};
    this.notify();
  }

  getTraceForPane(
    pane: TracePairPaneSlot,
  ): TracePairWorkspaceTrace | WorkspaceTraceCatalogItem | null {
    return pane === 'first'
      ? this.state.currentTrace
      : this.state.referenceTrace;
  }

  setLayout(layout: TracePairLayout): void {
    if (layout === this.state.layout) return;
    this.state = {...this.state, layout, maximizedTraceSide: null};
    this.notify();
  }

  setActiveTraceSide(activeTraceSide: TracePairTraceSide): void {
    if (activeTraceSide === this.state.activeTraceSide) return;
    this.state = {...this.state, activeTraceSide};
    this.notify();
  }

  setSplitPercent(splitPercent: number): void {
    if (!Number.isFinite(splitPercent)) return;
    const normalized = normalizeTracePairSplitPercent(splitPercent);
    if (normalized === this.state.splitPercent) return;
    this.state = {...this.state, splitPercent: normalized};
    this.notify();
  }

  toggleMaximized(traceSide: TracePairTraceSide): void {
    this.state = {
      ...this.state,
      maximizedTraceSide:
        this.state.maximizedTraceSide === traceSide ? null : traceSide,
      minimizedTraceSides: new Set(),
      activeTraceSide: traceSide,
    };
    this.notify();
  }

  toggleMinimized(traceSide: TracePairTraceSide): void {
    const restoring = this.state.minimizedTraceSides.has(traceSide);
    this.state = {
      ...this.state,
      maximizedTraceSide: null,
      minimizedTraceSides: restoring
        ? new Set<TracePairTraceSide>()
        : new Set<TracePairTraceSide>([traceSide]),
      activeTraceSide: restoring
        ? traceSide
        : traceSide === 'current'
          ? 'reference'
          : 'current',
    };
    this.notify();
  }

  resetLayout(): void {
    this.state = {
      ...this.state,
      splitPercent: 50,
      maximizedTraceSide: null,
      minimizedTraceSides: new Set(),
    };
    this.notify();
  }

  private setPaneUploadState(
    pane: TracePairPaneSlot,
    upload: TracePairPaneUploadState,
  ): void {
    this.state = {
      ...this.state,
      paneUploads: {...this.state.paneUploads, [pane]: upload},
    };
    this.notify();
  }

  private invalidateUploadRequests(): void {
    this.uploadRequests.first += 1;
    this.uploadRequests.second += 1;
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
