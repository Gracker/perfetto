// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

// Copyright (C) 2024 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import {ensureDefined} from '../../base/assert';
import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import type {Mock} from 'vitest';
import m from 'mithril';
import {defer} from '../../base/deferred';

import {AIPanel} from './ai_panel';
import {AREA_SELECTION_TRACK_LIMITS} from './generated/data_contract.types';
import {getAISharedState, resetAISharedState, updateAISharedState} from './ai_shared_state';
import {getFloatingState, updateFloatingState} from './ai_floating_state';
import {
  switchFloatingMode,
  toggleSidebarCollapsedWithTransientState,
} from './ai_transient_state';
import {sessionManager} from './session_manager';
import {clearConversationRuntimeIdentities, loadConversationStore, loadConversationStoreForUpdate, saveConversationStore} from './conversation_store';
import {SettingsModal} from './settings_modal';
import type {TracePairWorkspaceController} from './trace_pair_workspace_state';
import type {TracePairWorkspaceScope} from './trace_pair_workspace_state_model';
import type {AIPanelState} from './types';
import {setUiLanguagePreference, uiText} from './ui_language';
import {loadAnalysisContext, saveAnalysisContext} from './analysis_context';
import {getSmartPerfettoRequestContext} from '../../core/smartperfetto_request_context';
import {
  backendUploadSourceKey,
  getBackendUploadIdentityKey,
} from '../../core/backend_uploader';
import {setBackendUploadState} from '../../core/backend_upload_state';
import {persistTracePairWorkspace} from './trace_pair_workspace_persistence';
import {TracePairWorkspaceController as ConcreteTracePairWorkspaceController} from './trace_pair_workspace_state';
import {RUN_CONFLICT_RETRY_INTERVAL_MS} from './analysis_run_conflict';
import {cancelConversationRun} from './conversation_client';
import {analysisCatalog, catalogIdentityKey} from './analysis_catalog';

beforeEach(() => {
  setUiLanguagePreference('zh-CN');
});

type TestAIPanel = {
  state: AIPanelState;
  trace: {
    traceInfo: {
      traceTitle: string;
      start: bigint;
      end: bigint;
      source?: {type: 'HTTP_RPC'};
    };
    notes?: {
      removeNote: () => void;
    };
  };
  ensureAgentSessionReady: () => Promise<void>;
  captureSelectionContext: (message?: string) => Promise<null>;
  listenToAgentSSE: (sessionId: string) => Promise<void>;
  saveCurrentSession: () => void;
  fetchBackend: (url: string, init?: RequestInit) => Promise<Response>;
  handleChatMessage: (message: string) => Promise<void>;
  renderTableSourceContext: (
    source: Parameters<AIPanel['renderTableSourceContext']>[0],
  ) => unknown;
};

type MutableTestAIPanel = TestAIPanel & {
  engine?: {mode: 'HTTP_RPC'};
  tracePairWorkspaceController: TracePairWorkspaceController;
  fetchAvailableTraces: Mock<() => Promise<void>>;
  renderHeaderActions: (
    isInRpcMode: boolean,
    hasBackendTrace: boolean,
    isConnected: boolean,
  ) => unknown;
  getTracePairWorkspaceScope: () => TracePairWorkspaceScope;
  loadSession: (
    sessionId: string,
    options?: {preserveLiveTracePair?: boolean},
  ) => boolean;
  verifyBackendTrace: Mock<() => Promise<void>>;
  buildTracePairContext: () => unknown;
  syncTracePairStateFromController: () => void;
  saveCurrentSession: Mock<() => void>;
  fetchBackend: Mock<(url: string, init?: RequestInit) => Promise<Response>>;
  cancelAnalysis: () => Promise<void>;
  handleStoryCancel: () => Promise<void>;
  exitComparisonMode: () => void;
  saveSettings: (settings: AIPanelState['settings']) => void;
  openSettings: () => void;
};

function createMutableTestPanel(): MutableTestAIPanel {
  return new AIPanel() as unknown as MutableTestAIPanel;
}

it('copies the server notice, canonical answer, and verification details in visible order', async () => {
  const panel = new AIPanel() as any;
  panel.copyTextToClipboard = vi.fn(async () => true);
  const canonicalBody = `CANONICAL\n${'long body '.repeat(900)}`;
  await panel.copyMessageContent({
    id: 'verified-answer', role: 'assistant', timestamp: 1,
    serverVerificationNotice: 'NOTICE', content: canonicalBody,
    serverVerificationDetails: 'DETAILS',
  });
  const copied = panel.copyTextToClipboard.mock.calls[0][0] as string;
  expect(copied).toBe(`NOTICE\n\n${canonicalBody}\n\nDETAILS`);
  expect(copied.indexOf('NOTICE')).toBeLessThan(copied.indexOf('CANONICAL'));
  expect(copied.indexOf('CANONICAL')).toBeLessThan(copied.indexOf('DETAILS'));
});

describe('AI Provider configuration shortcut', () => {
  afterEach(() => resetAISharedState());

  it.each(['claude-agent-sdk', 'openai-agents-sdk', 'pi-agent-core', 'opencode'])(
    'opens Providers directly for an unconfigured %s runtime', (runtime) => {
      const panel = new AIPanel() as any;
      panel.serverStatus = {connected: true, configured: false, runtime};
      const banner = panel.renderProviderConfigurationBanner();
      const button = findVNodeByTag(banner, 'button');
      expect(button).toBeDefined();
      button.attrs.onclick();
      expect(panel.state.showSettings).toBe(true);
      expect(panel.settingsInitialTab).toBe('providers');
      panel.closeSettings();
      panel.openSettings();
      expect(panel.settingsInitialTab).toBe('connection');
    },
  );

  it('does not infer provider setup from generic analysis failures', () => {
    const panel = new AIPanel() as any;
    panel.serverStatus = {connected: true, configured: true};
    updateAISharedState({status: 'error'});
    expect(panel.renderProviderConfigurationBanner()).toBeNull();
    updateAISharedState({status: 'analyzing'});
    expect(panel.renderProviderConfigurationBanner()).toBeNull();
    panel.state.streamingFlow.status = 'failed';
    expect(panel.renderProviderConfigurationBanner()).toBeNull();
    panel.resetStreamingFlow();
    resetAISharedState();
    expect(panel.renderProviderConfigurationBanner()).toBeNull();
  });

  it('preserves the analysis identity lock', () => {
    const panel = new AIPanel() as any;
    panel.serverStatus = {connected: true, configured: false};
    panel.state.isLoading = true;
    const button = findVNodeByTag(panel.renderProviderConfigurationBanner(), 'button');
    expect(button.attrs.disabled).toBe(true);
    button.attrs.onclick();
    expect(panel.state.showSettings).toBe(false);
  });
});

describe('AIPanel finalized result recovery', () => {
  afterEach(() => resetAISharedState());
  it.each(['failed', 'cancelled', 'quota_exceeded', 'completed'])(
    'preserves a stored %s result and its explicit terminal status while reconnecting', async status => {
      const panel = new AIPanel() as any;
      panel.state.agentSessionId = 'stored-session';
      panel.state.agentRunId = 'stored-run';
      const result = {success: status === 'completed', conclusion: 'Stored original body', findings: [],
        completion: {status, runId: 'stored-run'}};
      panel.fetchBackend = vi.fn(async () => ({ok: true, json: async () => ({status, result})}));
      panel.handleSSEEvent = vi.fn();
      panel.setLoadingState = vi.fn();
      panel.flushSessionSave = vi.fn();
      panel.addMessage = vi.fn();

      expect(await panel.checkSessionStatus('stored-session', new AbortController().signal)).toBe(true);
      expect(panel.handleSSEEvent).toHaveBeenCalledWith('analysis_completed', expect.objectContaining({
        data: {...result, terminalRunStatus: status},
      }));
      expect(panel.addMessage).not.toHaveBeenCalled();
      expect(panel.state.sseConnectionState).toBe('disconnected');
    },
  );

  it('keeps the existing failure notice when the server has no stored result', async () => {
    const panel = new AIPanel() as any;
    panel.fetchBackend = vi.fn(async () => ({ok: true, json: async () => ({status: 'failed'})}));
    panel.handleSSEEvent = vi.fn();
    panel.setLoadingState = vi.fn();
    panel.flushSessionSave = vi.fn();
    panel.addMessage = vi.fn();
    expect(await panel.checkSessionStatus('stored-session', new AbortController().signal)).toBe(true);
    expect(panel.handleSSEEvent).not.toHaveBeenCalled();
    expect(panel.addMessage).toHaveBeenCalledOnce();
    expect(getAISharedState().status).toBe('error');
  });
});

function collectVNodeText(node: any): string {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectVNodeText).join(' ');
  const parts = [node.text, node.children].filter((part) => part !== undefined);
  return parts.map(collectVNodeText).join(' ');
}

function findVNodeByTitle(node: any, title: string): any {
  if (node === null || node === undefined || node === false) return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findVNodeByTitle(child, title);
      if (found) return found;
    }
    return undefined;
  }
  if (node.attrs?.title === title) return node;
  return findVNodeByTitle(node.children, title);
}

function findVNodesByClass(node: any, className: string): any[] {
  if (node === null || node === undefined || node === false) return [];
  if (Array.isArray(node)) return node.flatMap((child) => findVNodesByClass(child, className));
  const classes = String(node.attrs?.className ?? '').split(' ');
  return [...(classes.includes(className) ? [node] : []), ...findVNodesByClass(node.children, className)];
}

function findVNodeById(node: any, id: string): any {
  if (node === null || node === undefined || node === false) return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findVNodeById(child, id);
      if (found) return found;
    }
    return undefined;
  }
  if (node.attrs?.id === id) return node;
  return findVNodeById(node.children, id);
}

function findVNodeByTag(node: any, tag: unknown): any {
  if (node === null || node === undefined || node === false) return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findVNodeByTag(child, tag);
      if (found) return found;
    }
    return undefined;
  }
  if (node.tag === tag) return node;
  return findVNodeByTag(node.children, tag);
}

describe('AIPanel conversation selection context', () => {
  it('captures a native slice hint only from the selected track renderer', async () => {
    const panel = new AIPanel() as any;
    const query = vi.fn(() => {throw new Error('selection capture must not query');});
    const getTrack = vi.fn(() => ({renderer: {rootTableName: 'slice'}}));
    panel.engine = {query};
    panel.trace = {
      tracks: {getTrack},
      selection: {selection: {kind: 'track_event', trackUri: '/opaque_track', eventId: 42, ts: 1000n, dur: 250n}},
    };

    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'track_event', source: 'track_event_selection', trackUri: '/opaque_track',
      eventId: 42, ts: 1000, dur: 250, nativeTable: 'slice',
    });
    expect(getTrack).toHaveBeenCalledTimes(1);
    expect(getTrack).toHaveBeenCalledWith('/opaque_track');
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ['missing track', undefined],
    ['missing root table', {renderer: {}}],
    ['thread state', {renderer: {rootTableName: 'thread_state'}}],
    ['actual frames', {renderer: {rootTableName: 'actual_frame_timeline_slice'}}],
    ['generic event', {renderer: {rootTableName: 'track_event'}}],
    ['slice view', {renderer: {rootTableName: 'slice_view'}}],
    ['different case', {renderer: {rootTableName: 'Slice'}}],
  ] as const)('keeps the old shape for %s even with a slice-looking URI and tags', async (_name, track) => {
    const panel = new AIPanel() as any;
    const getTrack = vi.fn(() => track && {
      ...track, title: 'SliceTrack', tags: {kind: 'slice', type: 'thread_slice', nativeTable: 'slice'},
    });
    panel.trace = {
      tracks: {getTrack},
      selection: {selection: {kind: 'track_event', trackUri: '/slice/thread_slice/42', eventId: 42, ts: 1000n, dur: 250n}},
    };

    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'track_event', source: 'track_event_selection', trackUri: '/slice/thread_slice/42',
      eventId: 42, ts: 1000, dur: 250,
    });
    expect(getTrack).toHaveBeenCalledTimes(1);
    expect(getTrack).toHaveBeenCalledWith('/slice/thread_slice/42');
  });

  it('reads the current renderer after changing selections and never retains a previous slice hint', async () => {
    const panel = new AIPanel() as any;
    const tracks = new Map([
      ['/first', {renderer: {rootTableName: 'slice'}}],
      ['/second', {renderer: {rootTableName: 'thread_state'}}],
    ]);
    const getTrack = vi.fn((uri: string) => tracks.get(uri));
    panel.trace = {tracks: {getTrack}, selection: {selection: {
      kind: 'track_event', trackUri: '/first', eventId: 42, ts: 1000n, dur: 250n,
    }}};
    await expect(panel.captureSelectionContext()).resolves.toHaveProperty('nativeTable', 'slice');

    panel.trace.selection.selection = {kind: 'track_event', trackUri: '/second', eventId: 42, ts: 2000n, dur: 500n};
    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'track_event', source: 'track_event_selection', trackUri: '/second', eventId: 42, ts: 2000, dur: 500,
    });
    tracks.set('/first', {renderer: {rootTableName: 'track_event'}});
    panel.trace.selection.selection = {kind: 'track_event', trackUri: '/first', eventId: 42, ts: 3000n, dur: 750n};
    await expect(panel.captureSelectionContext()).resolves.not.toHaveProperty('nativeTable');
    panel.trace.selection.selection = {kind: 'empty'};
    await expect(panel.captureSelectionContext()).resolves.toBeNull();
    expect(getTrack.mock.calls.map(([uri]) => uri)).toEqual(['/first', '/second', '/first']);
  });

  it('omits Perfetto\'s negative duration sentinel for an open track event', async () => {
    const panel = new AIPanel() as any;
    panel.trace = {
      tracks: {getTrack: vi.fn(() => undefined)},
      selection: {
        selection: {
          kind: 'track_event',
          trackUri: '/process_1/actual_frames',
          eventId: 2303,
          ts: 272934569375384n,
          dur: -1n,
        },
      },
    };

    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'track_event',
      source: 'track_event_selection',
      trackUri: '/process_1/actual_frames',
      eventId: 2303,
      ts: 272934569375384,
    });
  });

  it('captures the current Perfetto selection before starting a conversation turn', async () => {
    const panel = new AIPanel() as any;
    const selectionContext = {
      kind: 'track_event',
      source: 'track_event_selection',
      trackUri: '/process_1/thread_2',
      eventId: 42,
      ts: 1000,
      dur: 250,
    };
    panel.state.analysisMode = 'conversation';
    panel.captureSelectionContext = vi.fn(async () => selectionContext);
    panel.handleConversationMessage = vi.fn(async () => undefined);

    await panel.handleChatMessage('分析当前选择的这一段');

    expect(panel.captureSelectionContext).toHaveBeenCalledWith(
      '分析当前选择的这一段',
    );
    expect(panel.handleConversationMessage).toHaveBeenCalledWith(
      '分析当前选择的这一段',
      selectionContext,
    );
  });

  it('bounds area track hints while retaining the exact range and full selected count', async () => {
    const panel = new AIPanel() as any;
    const {count, uriLength, kindLength} = AREA_SELECTION_TRACK_LIMITS;
    const tracks = [
      {uri: 'x'.repeat(uriLength + 1)},
      {uri: '/first', tags: {utid: -1, cpu: 0, type: 'x'.repeat(kindLength + 1)}},
      ...Array.from({length: count}, (_, i) => ({uri: `/slice_${i}`, tags: {upid: i}})),
    ];
    panel.trace = {selection: {
      selection: {kind: 'area', start: 2482581900000n, end: 2501801400000n,
        trackUris: tracks.map(track => track.uri), tracks},
      getTimeSpanOfSelection: () => ({duration: 19219500000n}),
    }};
    const context = await panel.captureSelectionContext();
    expect(context).toMatchObject({source: 'area_selection', startNs: 2482581900000, endNs: 2501801400000,
      durationNs: 19219500000, trackCount: tracks.length});
    expect(context.tracks).toHaveLength(count);
    expect(context.tracks[0]).toEqual({uri: '/first', cpu: 0});
    expect(context.tracks.at(-1)).toEqual({uri: `/slice_${count - 2}`, upid: count - 2});
  });

  it('captures only stable area and track-tag identities without querying the trace', async () => {
    const panel = new AIPanel() as any;
    const query = vi.fn(() => {
      throw new Error('selection capture must not query');
    });
    panel.engine = {query};
    panel.trace = {
      selection: {
        selection: {
          kind: 'area',
          start: 100n,
          end: 200n,
          trackUris: ['/process_1/thread_2', '/cpu_6'],
          tracks: [
            {
              uri: '/process_1/thread_2',
              tags: {utid: 2, upid: 1, type: 'thread_slice'},
            },
            {uri: '/cpu_6', tags: {cpu: 6, type: 'cpu_slice'}},
          ],
        },
        getTimeSpanOfSelection: () => ({duration: 100n}),
      },
    };

    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'area',
      source: 'area_selection',
      startNs: 100,
      endNs: 200,
      durationNs: 100,
      trackCount: 2,
      tracks: [
        {
          uri: '/process_1/thread_2',
          utid: 2,
          upid: 1,
          kind: 'thread_slice',
        },
        {uri: '/cpu_6', cpu: 6, kind: 'cpu_slice'},
      ],
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('does not promote slice-card display metadata into selection context', async () => {
    const panel = new AIPanel() as any;
    panel.state.sliceCardInfo = {
      id: 42,
      name: 'display-only-name',
      ts: 1000,
      dur: 250,
      durMs: 0.00025,
      threadName: 'display-only-thread',
      processName: 'display-only-process',
      depth: 3,
      childCount: 4,
    };
    panel.trace = {
      tracks: {getTrack: vi.fn(() => undefined)},
      selection: {
        selection: {
          kind: 'track_event',
          trackUri: '/process_1/thread_2',
          eventId: 42,
          ts: 1000n,
          dur: 250n,
        },
      },
    };

    await expect(panel.captureSelectionContext()).resolves.toEqual({
      kind: 'track_event',
      source: 'track_event_selection',
      trackUri: '/process_1/thread_2',
      eventId: 42,
      ts: 1000,
      dur: 250,
    });
  });

  it('sends selection identity without automatic traceContext datasets', async () => {
    const panel = new AIPanel() as any;
    const selectionContext = {
      kind: 'track_event',
      source: 'track_event_selection',
      trackUri: '/process_1/thread_2',
      eventId: 42,
      ts: 1000,
      dur: 250,
    };
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'trace-1';
    panel.trace = {
      traceInfo: {traceTitle: 'current.trace', start: 0n, end: 10n},
      notes: {removeNote: vi.fn()},
    };
    panel.ensureAgentSessionReady = vi.fn(async () => undefined);
    panel.captureSelectionContext = vi.fn(async () => selectionContext);
    panel.querySelectionData = vi.fn(async () => [
      {label: 'hidden', columns: ['value'], rows: [[1]]},
    ]);
    panel.listenToAgentSSE = vi.fn(async () => undefined);
    panel.saveCurrentSession = vi.fn();
    panel.fetchBackend = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      sessionId: 'session-1',
      isNewSession: true,
    }), {status: 200}));

    await panel.handleChatMessage('分析当前选择');

    expect(panel.querySelectionData).not.toHaveBeenCalled();
    const requestBody = JSON.parse(String(
      panel.fetchBackend.mock.calls[0]?.[1]?.body,
    ));
    expect(requestBody.selectionContext).toEqual(selectionContext);
    expect(requestBody).not.toHaveProperty('traceContext');
  });
});

describe('AIPanel evidence-backed commands', () => {
  it.each([
    ['/anr', 'ANR'],
    ['/jank', 'FrameTimeline'],
  ])('routes %s through the backend analysis path', async (command, marker) => {
    const panel = new AIPanel() as any;
    panel.state.backendTraceId = 'trace-1';
    panel.handleChatMessage = vi.fn(async () => undefined);
    panel.engine = {query: vi.fn()};

    await panel.handleCommand(command);

    expect(panel.isModelBackedCommand(command)).toBe(true);
    expect(panel.handleChatMessage).toHaveBeenCalledTimes(1);
    expect(panel.handleChatMessage.mock.calls[0]?.[0]).toContain(marker);
    expect(panel.engine.query).not.toHaveBeenCalled();
  });
});

describe('AIPanel selection display cards', () => {
  beforeEach(() => vi.spyOn(m, 'redraw').mockImplementation(() => undefined));
  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
  });

  const singleRow = (row: Record<string, unknown>) => ({
    iter: () => {
      let valid = true;
      return {
        ...row,
        valid: () => valid,
        next: () => {
          valid = false;
        },
      };
    },
  });
  const noRows = () => ({
    iter: () => ({valid: () => false, next: () => undefined}),
  });
  const sliceRow = {
    id: 42, name: 'work', ts: 1000n, dur: 20_000_000n, dur_ms: 20,
    thread_name: 'main', process_name: 'app', depth: 0, child_count: 0,
  };
  const createPanel = (rootTableName: string | undefined = 'slice') => {
    const panel = new AIPanel() as any;
    panel.trace = {
      selection: {selection: {
        kind: 'track_event', trackUri: '/slice/42', eventId: 42,
        ts: 1000n, dur: 20_000_000n,
      }},
      tracks: {getTrack: vi.fn(() => ({renderer: {rootTableName}}))},
      timeline: {panIntoView: vi.fn()},
    };
    panel.engine = {query: vi.fn().mockResolvedValue(singleRow(sliceRow))};
    return panel;
  };
  const flushQueries = async () => {
    // Match AsyncMemo's owning tests: let the queued promise chain settle.
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const renderAfterQueries = async (panel: {updateSliceCard: () => void}) => {
    await flushQueries();
    panel.updateSliceCard();
  };

  it('projects completed card data only in the next render and memoizes the same selection', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    await flushQueries();
    expect(panel.state.sliceCardInfo).toBeNull();
    panel.updateSliceCard();
    expect(collectVNodeText(panel.renderSliceCard())).toContain('work');
    panel.updateSliceCard();
    await flushQueries();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
  });

  it('serializes card queries and keeps only the latest pending selection', async () => {
    const panel = createPanel();
    const first = defer<ReturnType<typeof singleRow>>();
    const latest = defer<ReturnType<typeof singleRow>>();
    panel.engine.query.mockReturnValueOnce(first).mockReturnValueOnce(latest);
    panel.updateSliceCard();
    await flushQueries();
    panel.trace.selection.selection.eventId = 43;
    panel.updateSliceCard();
    panel.trace.selection.selection.eventId = 44;
    panel.updateSliceCard();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    first.resolve(singleRow(sliceRow));
    await flushQueries();
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
    expect(panel.engine.query.mock.calls[1][0]).toContain('WHERE s.id = 44');
    expect(panel.state.sliceCardInfo).toBeNull();
    latest.resolve(singleRow({...sliceRow, id: 44, name: 'latest'}));
    await flushQueries();
    expect(panel.state.sliceCardInfo).toBeNull();
    panel.updateSliceCard();
    expect(panel.state.sliceCardInfo.name).toBe('latest');
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
  });

  it('does not run a queued query with a mutated selection before the next render', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    panel.trace.selection.selection.eventId = 43;
    await flushQueries();
    expect(panel.engine.query).not.toHaveBeenCalled();
    expect(panel.state.sliceCardInfo).toBeNull();
    panel.engine.query.mockResolvedValue(singleRow({...sliceRow, id: 43}));
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    expect(panel.engine.query.mock.calls[0][0]).toContain('WHERE s.id = 43');
    expect(collectVNodeText(panel.renderSliceCard())).toContain('work');
  });

  it('queries and displays details only for the actual native slice renderer', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    expect(panel.engine.query.mock.calls[0][0]).toContain('WHERE s.id = 42');
    const text = collectVNodeText(panel.renderSliceCard());
    expect(text).toContain('work');
    expect(text).toContain('20.00ms');
    expect(text).toContain('main');
    expect(text).toContain('app');
    expect(text).toContain('分析此 Slice');
  });

  it.each(['sched_slice', 'thread_state', 'actual_frame_timeline_slice', undefined])(
    'does not query or display a same-id slice for renderer %s', async (table) => {
      const panel = createPanel();
      panel.trace.tracks.getTrack.mockReturnValue(
        table === undefined ? undefined : {renderer: {rootTableName: table}},
      );
      panel.trace.selection.selection = {
        kind: 'track_event', trackUri: '/slice/forged-name', eventId: 30145,
        ts: 506733856657456n, dur: 4_000_000n,
      };
      panel.engine.query.mockResolvedValue(singleRow({
        ...sliceRow, id: 30145, name: 'Resuming mutator threads',
        thread_name: 'HeapTaskDaemon', process_name: 'unrelated.app',
      }));
      panel.updateSliceCard();
      await flushQueries();
      expect(panel.engine.query).not.toHaveBeenCalled();
      const text = collectVNodeText(panel.renderSliceCard());
      expect(text).toContain('已选轨道事件');
      expect(text).toContain('30145');
      expect(text).toContain('4.00ms');
      expect(text).not.toContain('Resuming mutator threads');
      expect(text).not.toContain('HeapTaskDaemon');
      expect(text).not.toContain('unrelated.app');
      expect(text).not.toContain('调用链');
      expect(panel.buildCurrentSelectionAnalysisQuery()).not.toContain('Slice');
      expect(panel.getSelectionButtonTitle()).not.toContain('Slice');
      expect(await panel.captureSelectionContext()).toEqual({
        kind: 'track_event', source: 'track_event_selection',
        trackUri: '/slice/forged-name', eventId: 30145,
        ts: 506733856657456, dur: 4_000_000,
      });
    },
  );

  it.each([undefined, -1n])('does not turn unknown event duration %s into zero', (dur) => {
    const panel = createPanel('sched_slice');
    panel.trace.selection.selection.dur = dur;
    panel.updateSliceCard();
    const text = collectVNodeText(panel.renderSliceCard());
    expect(text).toContain('持续时间未知');
    expect(text).not.toContain('0μs');
  });

  it('keeps instant events distinct from unknown duration in the English card', () => {
    setUiLanguagePreference('en');
    const panel = createPanel('sched_slice');
    panel.trace.selection.selection.dur = 0n;
    panel.updateSliceCard();
    const instant = collectVNodeText(panel.renderSliceCard());
    expect(instant).toContain('Track event selected');
    expect(instant).toContain('0μs');
    expect(instant).not.toContain('Duration unavailable');
    panel.trace.selection.selection.dur = undefined;
    panel.updateSliceCard();
    expect(collectVNodeText(panel.renderSliceCard())).toContain('Duration unavailable');
  });

  it('analyzes a non-slice card using the actual selection without slice assumptions', async () => {
    const panel = createPanel('sched_slice');
    panel.sendMessage = vi.fn();
    panel.updateSliceCard();
    const card = panel.renderSliceCard();
    const action = findVNodeByTag(card.children[2], 'button');
    expect(action).toBeDefined();
    expect(collectVNodeText(action)).toContain('分析当前选区');
    await action.attrs.onclick();
    expect(panel.sendMessage).toHaveBeenCalledTimes(1);
    expect(panel.state.input).toContain('轨道事件');
    expect(panel.state.input).not.toContain('Slice');
    expect(await panel.captureSelectionContext()).toMatchObject({
      trackUri: '/slice/42', eventId: 42, ts: 1000, dur: 20_000_000,
    });
    expect((await panel.captureSelectionContext()).nativeTable).toBeUndefined();
  });

  it('clears same-id slice details on a different track and preserves the real selection', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(collectVNodeText(panel.renderSliceCard())).toContain('work');
    panel.trace.selection.selection = {
      kind: 'track_event', trackUri: '/sched_cpu7', eventId: 42,
      ts: 5000n, dur: 4_000_000n,
    };
    panel.trace.tracks.getTrack.mockReturnValue({renderer: {rootTableName: 'sched_slice'}});
    // Readers must reject stale details even before the next view/update.
    expect(collectVNodeText(panel.renderSliceCard())).not.toContain('work');
    expect(panel.buildTeachingPipelineRequestContext()).toMatchObject({
      packageName: undefined,
      selectionContext: {eventId: 42, ts: 5000, dur: 4_000_000,
        name: undefined, threadName: undefined, processName: undefined},
    });
    panel.updateSliceCard();
    expect(panel.state.sliceCardInfo).toBeNull();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    expect(collectVNodeText(panel.renderSliceCard())).toContain('4.00ms');
  });

  it('invalidates cached details when the same track renderer changes table', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    panel.trace.tracks.getTrack.mockReturnValue({renderer: {rootTableName: 'sched_slice'}});
    expect(collectVNodeText(panel.renderSliceCard())).not.toContain('work');
    panel.updateSliceCard();
    expect(panel.state.sliceCardInfo).toBeNull();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
  });

  it.each(['trackUri', 'ts', 'dur'])('refreshes slice details when only %s changes', async (field) => {
    const panel = createPanel();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    panel.trace.selection.selection[field] = field === 'trackUri' ? '/other-slice' : 2000n;
    expect(panel.renderSliceCard()).toBeNull();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
  });

  it('ignores an old slice response after selecting a non-slice without a redraw', async () => {
    const panel = createPanel();
    const pending = defer<ReturnType<typeof singleRow>>();
    panel.engine.query.mockReturnValueOnce(pending);
    panel.updateSliceCard();
    await flushQueries();
    panel.trace.tracks.getTrack.mockReturnValue({renderer: {rootTableName: 'sched_slice'}});
    pending.resolve(singleRow(sliceRow));
    await flushQueries();
    expect(panel.state.sliceCardInfo).toBeNull();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    expect(collectVNodeText(panel.renderSliceCard())).toContain('已选轨道事件');
  });

  it('ignores the first response after selection A to B to A', async () => {
    const panel = createPanel();
    const first = defer<ReturnType<typeof singleRow>>();
    const latest = defer<ReturnType<typeof singleRow>>();
    panel.engine.query.mockReturnValueOnce(first).mockReturnValueOnce(latest);
    panel.updateSliceCard();
    await flushQueries();
    panel.trace.selection.selection = {kind: 'empty'};
    panel.updateSliceCard();
    panel.trace.selection.selection = {
      kind: 'track_event', trackUri: '/slice/42', eventId: 42,
      ts: 1000n, dur: 20_000_000n,
    };
    panel.updateSliceCard();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
    first.resolve(singleRow({...sliceRow, name: 'obsolete'}));
    await flushQueries();
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
    // The old A completing must not clear the new A's pending identity.
    panel.updateSliceCard();
    expect(panel.state.sliceCardInfo).toBeNull();
    latest.resolve(singleRow({...sliceRow, name: 'latest'}));
    await renderAfterQueries(panel);
    expect(panel.state.sliceCardInfo.name).toBe('latest');
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
  });

  it.each(['trace', 'engine'])('ignores pending details after %s ownership changes', async (owner) => {
    const panel = createPanel();
    const pending = defer<ReturnType<typeof singleRow>>();
    panel.engine.query.mockReturnValueOnce(pending);
    panel.updateSliceCard();
    await flushQueries();
    panel[owner] = {...panel[owner]};
    pending.resolve(singleRow(sliceRow));
    await flushQueries();
    expect(panel.state.sliceCardInfo).toBeNull();
    expect(panel.renderSliceCard()).toBeNull();
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(panel.engine.query).toHaveBeenCalledTimes(2);
    expect(collectVNodeText(panel.renderSliceCard())).toContain('work');
  });

  it('does not commit or start queued card queries after unmount', async () => {
    const panel = createPanel();
    const pending = defer<ReturnType<typeof singleRow>>();
    panel.engine.query.mockReturnValueOnce(pending);
    panel.updateSliceCard();
    await flushQueries();
    panel.trace.selection.selection.eventId = 43;
    panel.updateSliceCard();
    panel.flushSessionSave = vi.fn();
    panel.cancelSSEConnection = vi.fn();
    panel.onremove();
    vi.mocked(m.redraw).mockClear();
    pending.resolve(singleRow(sliceRow));
    await flushQueries();
    expect(panel.state.sliceCardInfo).toBeNull();
    // AsyncMemo may redraw in its finally block, but disposed work cannot
    // project data, dispatch queued SQL, or use the disposed memo again.
    expect(() => panel.updateSliceCard()).not.toThrow();
    expect(panel.engine.query).toHaveBeenCalledTimes(1);
  });

  it('does not start SQL when unmounted before the memo task starts', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    panel.flushSessionSave = vi.fn();
    panel.cancelSSEConnection = vi.fn();
    panel.onremove();
    await flushQueries();
    expect(() => panel.updateSliceCard()).not.toThrow();
    expect(panel.engine.query).not.toHaveBeenCalled();
    expect(panel.state.sliceCardInfo).toBeNull();
  });

  it.each(['resolve', 'reject'])('stops old area SQL after an owner change and late %s', async (settle) => {
    const panel = createPanel();
    const first = defer<ReturnType<typeof singleRow>>();
    const originalEngine = panel.engine;
    originalEngine.query.mockReturnValueOnce(first)
      .mockResolvedValueOnce(noRows()).mockResolvedValueOnce(singleRow({cnt: 0}));
    panel.trace.selection.selection = {kind: 'area', start: 100n, end: 200n, trackUris: []};
    panel.updateSliceCard();
    await flushQueries();
    panel.engine = {query: vi.fn()};
    panel.trace.selection.selection = {kind: 'empty'};
    panel.updateSliceCard();
    if (settle === 'resolve') first.resolve(singleRow({cnt: 0, tracks: 0}));
    else first.reject(new Error('previous engine unavailable'));
    await flushQueries();
    expect(originalEngine.query).toHaveBeenCalledTimes(1);
    expect(panel.engine.query).not.toHaveBeenCalled();
    expect(panel.state.areaCardInfo).toBeNull();
  });

  it('distinguishes an unavailable jank query from an observed zero', async () => {
    const unavailablePanel = new AIPanel() as any;
    unavailablePanel.engine = {
      query: vi.fn()
        .mockResolvedValueOnce(singleRow({cnt: 0, tracks: 0}))
        .mockResolvedValueOnce(noRows())
        .mockRejectedValueOnce(new Error('FrameTimeline unavailable')),
    };

    await expect(unavailablePanel.queryAreaCardInfo(100, 200)).resolves.toMatchObject({
      sliceStatsStatus: 'observed',
      topSlicesStatus: 'observed',
      jankStatus: 'unavailable',
      jankCount: 0,
    });

    const zeroPanel = new AIPanel() as any;
    zeroPanel.engine = {
      query: vi.fn()
        .mockResolvedValueOnce(singleRow({cnt: 0, tracks: 0}))
        .mockResolvedValueOnce(noRows())
        .mockResolvedValueOnce(singleRow({cnt: 0})),
    };

    await expect(zeroPanel.queryAreaCardInfo(100, 200)).resolves.toMatchObject({
      sliceStatsStatus: 'observed',
      topSlicesStatus: 'observed',
      jankStatus: 'observed',
      jankCount: 0,
    });
  });

  it('does not render a partial top-slice result as observed data', async () => {
    const panel = new AIPanel() as any;
    panel.engine = {
      query: vi.fn()
        .mockResolvedValueOnce(singleRow({cnt: 1, tracks: 1}))
        .mockResolvedValueOnce({
          iter: () => {
            let valid = true;
            return {
              name: 'partial',
              cnt: 1,
              total_ms: 1,
              valid: () => valid,
              next: () => {
                valid = false;
                throw new Error('iterator failed');
              },
            };
          },
        })
        .mockResolvedValueOnce(singleRow({cnt: 0})),
    };

    await expect(panel.queryAreaCardInfo(100, 200)).resolves.toMatchObject({
      topSlicesStatus: 'unavailable',
      topSlices: [],
    });
  });

  it('renders observed-zero and unavailable jank states distinctly', async () => {
    const panel = createPanel();
    panel.trace.selection.selection = {
      kind: 'area', start: 100n, end: 200n, trackUris: [],
    };
    const base = {
      startNs: 100,
      endNs: 200,
      durationMs: 0.0001,
      sliceCount: 0,
      trackCount: 0,
      topSlices: [],
      sliceStatsStatus: 'observed',
      topSlicesStatus: 'observed',
      hasJank: false,
      jankCount: 0,
    };

    panel.queryAreaCardInfo = vi.fn().mockResolvedValue({...base, jankStatus: 'observed'});
    panel.updateSliceCard();
    await renderAfterQueries(panel);
    expect(collectVNodeText(panel.renderAreaCard())).toContain('未发现卡顿帧');

    panel.state.areaCardInfo = {...base, jankStatus: 'unavailable'};
    expect(collectVNodeText(panel.renderAreaCard())).toContain('卡顿数据不可用');
  });

  it('does not classify an arbitrary selected slice using a fixed 16 ms budget', async () => {
    const panel = createPanel();
    panel.updateSliceCard();
    await renderAfterQueries(panel);

    const text = collectVNodeText(panel.renderSliceCard());
    expect(text).toContain('work');
    expect(text).toContain('20.00ms');
    expect(text).not.toContain('超过帧预算');
    expect(text).not.toContain('卡顿分析');
    expect(text).not.toContain('⚠️');
  });
});

describe('AIPanel analysis mode menu', () => {
  it('fills a suggestion without sending or overwriting an existing draft', () => {
    const panel = new AIPanel() as any;
    const root = document.createElement('div');
    document.body.appendChild(root);
    m.render(root, [m('textarea#ai-input'), panel.renderQuestionSuggestions()]);
    const suggestion = root.querySelector<HTMLButtonElement>('.ai-question-suggestions button')!;
    suggestion.click();
    expect(panel.state.input).toBe(suggestion.title);
    expect(panel.state.messages).toHaveLength(0);
    expect(document.activeElement).toBe(root.querySelector('textarea'));
    panel.state.input = 'draft';
    suggestion.click();
    expect(panel.state.input).toBe('draft');
    m.render(root, null);
  });

  it('returns focus to the trigger after selecting a mode with the keyboard', () => {
    const panel = new AIPanel() as any;
    const root = document.createElement('div');
    document.body.appendChild(root);
    panel.state.showAnalysisModeMenu = true;
    m.render(root, panel.renderAnalysisModeSelector());
    const selected = root.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!;
    selected.focus();
    selected.click();
    expect(document.activeElement).toBe(root.querySelector('.ai-mode-trigger'));
    expect(panel.state.showAnalysisModeMenu).toBe(false);
    m.render(root, null);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('exposes the current choice and a visible explanation for every mode', () => {
    const panel = new AIPanel() as any;
    panel.state.showAnalysisModeMenu = true;
    panel.state.analysisMode = 'fast';
    const root = document.createElement('div');
    m.render(root, panel.renderAnalysisModeSelector());
    expect(root.querySelector('.ai-mode-trigger')?.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('[aria-pressed="true"]')?.textContent).toContain('快速');
    expect(root.querySelectorAll('[aria-pressed="false"]')).toHaveLength(3);
    expect(root.querySelectorAll('.ai-mode-menu-item small')).toHaveLength(4);
    m.render(root, null);
  });

  it('closes on Escape without changing other keys', () => {
    const panel = new AIPanel() as any;

    panel.state.showAnalysisModeMenu = true;
    panel.handleAnalysisModeMenuDocumentKeydown(
      new KeyboardEvent('keydown', {key: 'Enter'}),
    );
    expect(panel.state.showAnalysisModeMenu).toBe(true);

    panel.handleAnalysisModeMenuDocumentKeydown(
      new KeyboardEvent('keydown', {key: 'Escape'}),
    );

    expect(panel.state.showAnalysisModeMenu).toBe(false);
  });

  it('keeps inside clicks and closes on outside clicks', () => {
    const panel = new AIPanel() as any;
    const selector = document.createElement('div');
    selector.className = 'ai-mode-selector';
    const menuItem = document.createElement('button');
    selector.appendChild(menuItem);
    document.body.appendChild(selector);
    const outside = document.createElement('button');
    document.body.appendChild(outside);

    panel.state.showAnalysisModeMenu = true;
    menuItem.addEventListener('click', (event) => {
      panel.handleAnalysisModeMenuDocumentClick(event);
    });
    menuItem.click();
    expect(panel.state.showAnalysisModeMenu).toBe(true);

    outside.addEventListener('click', (event) => {
      panel.handleAnalysisModeMenuDocumentClick(event);
    });
    outside.click();

    expect(panel.state.showAnalysisModeMenu).toBe(false);
  });
});

describe('AIPanel per-turn analysis mode', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.__SMARTPERFETTO_CONFIG__ = undefined;
    window.__SMARTPERFETTO_AUTH_SESSION__ = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function createModePanel() {
    const panel = new AIPanel() as any;
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'trace-current';
    panel.trace = {
      traceInfo: {traceTitle: 'current.trace', start: 0n, end: 10n},
      selection: {selection: {kind: 'empty'}},
      notes: {removeNote: vi.fn()},
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => panel.setLoadingState(false));
    panel.saveCurrentSession = vi.fn();
    panel.fetchBackend = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      sessionId: 'agent-mode-session',
      runId: 'run-mode',
    }), {status: 200}));
    return panel;
  }

  it('collapses server verification details while retaining the answer and complete audit', () => {
    const panel = createModePanel();
    panel.updateSliceCard = vi.fn();
    const audit = 'Source reference audit '.repeat(1000);
    panel.state.messages = [{
      id: 'verified-answer', role: 'assistant', timestamp: 1,
      content: 'Canonical answer',
      serverVerificationNotice: 'Verification warning',
      serverVerificationDetails: audit,
    }];
    const tree = panel.view({attrs: {}});
    const details = findVNodeByTag(tree, 'details');
    expect(details.attrs.className).toContain('ai-server-verification-details');
    expect(details.attrs.open).toBeUndefined();
    expect(collectVNodeText(findVNodeByTag(details, 'summary'))).toContain('服务器核验详情');
    const body = findVNodeByTag(details, 'div');
    const dom = document.createElement('div');
    body.attrs.oncreate({dom});
    expect(dom.textContent).toContain(audit.trim());
    expect(panel.state.messages[0].content).toBe('Canonical answer');
    expect(panel.state.messages[0].serverVerificationNotice).toBe('Verification warning');
  });

  it.each(['fast', 'full', 'auto'] as const)(
    'sends preferred %s for both the first turn and its continuation',
    async (mode) => {
      const panel = createModePanel();
      panel.onAnalysisModeChange(mode);
      const previousMessage = {
        id: 'prior-answer', role: 'assistant', content: '已有结论', timestamp: 1,
      };
      panel.state.messages.push(previousMessage);

      await panel.handleChatMessage('第一轮');
      await panel.handleChatMessage('接着分析');

      const bodies = panel.fetchBackend.mock.calls.map(
        (call: [string, RequestInit]) => JSON.parse(String(call[1].body)),
      );
      expect(bodies).toHaveLength(2);
      expect(bodies[0]).not.toHaveProperty('sessionId');
      expect(bodies[1].sessionId).toBe('agent-mode-session');
      expect(bodies.map((body: any) => body.options.analysisMode))
        .toEqual([mode, mode]);
      expect(panel.state.messages).toContain(previousMessage);
    },
  );

  it('keeps the session and messages while switching Full to Fast to Auto', async () => {
    const panel = createModePanel();
    panel.state.agentSessionId = 'agent-mode-session';
    panel.state.agentRunId = 'previous-run';
    const messages = [...panel.state.messages];
    const retire = vi.spyOn(panel, 'retireBackendAgentSession');
    const resetConversation = vi.spyOn(panel, 'resetConversationSession');

    for (const mode of ['full', 'fast', 'auto'] as const) {
      panel.onAnalysisModeChange(mode);
      expect(panel.state.agentSessionId).toBe('agent-mode-session');
      expect(panel.state.messages).toEqual(messages);
      await panel.handleChatMessage(`使用 ${mode} 继续`);
      const body = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
      expect(body).toMatchObject({
        sessionId: 'agent-mode-session',
        options: {analysisMode: mode},
      });
    }

    expect(sessionManager.loadAnalysisMode()).toBe('auto');
    expect(retire).not.toHaveBeenCalled();
    expect(resetConversation).not.toHaveBeenCalled();
    expect(panel.state.messages).toEqual(messages);
  });

  it('does nothing when the preferred mode is selected again', () => {
    const panel = createModePanel();
    panel.state.agentSessionId = 'agent-mode-session';
    const messages = panel.state.messages;
    const saveMode = vi.spyOn(sessionManager, 'saveAnalysisMode');
    const retire = vi.spyOn(panel, 'retireBackendAgentSession');
    const resetConversation = vi.spyOn(panel, 'resetConversationSession');

    panel.onAnalysisModeChange('full');

    expect(panel.state.messages).toBe(messages);
    expect(panel.state.agentSessionId).toBe('agent-mode-session');
    expect(saveMode).not.toHaveBeenCalled();
    expect(retire).not.toHaveBeenCalled();
    expect(resetConversation).not.toHaveBeenCalled();
    expect(panel.saveCurrentSession).not.toHaveBeenCalled();
    expect(panel.fetchBackend).not.toHaveBeenCalled();
  });

  it.each([
    ['conversation', 'full'],
    ['fast', 'conversation'],
  ] as const)('keeps the session boundary from %s to %s', (from, to) => {
    const panel = createModePanel();
    panel.state.analysisMode = from;
    panel.state.agentSessionId = 'agent-mode-session';
    const retire = vi.spyOn(panel, 'retireBackendAgentSession')
      .mockImplementation(() => {});
    const resetConversation = vi.spyOn(panel, 'resetConversationSession')
      .mockImplementation(() => {});

    panel.onAnalysisModeChange(to);

    expect(retire).toHaveBeenCalledOnce();
    expect(resetConversation).toHaveBeenCalledWith(true);
    expect(sessionManager.loadAnalysisMode()).toBe(to);
  });

  it('captures the mode before restoring session state and locks user changes', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'fast';
    panel.state.agentSessionId = 'agent-mode-session';
    let finishRestore!: () => void;
    panel.ensureAgentSessionReady = vi.fn(() => new Promise<void>((resolve) => {
      finishRestore = resolve;
    }));
    const request = panel.handleChatMessage('保留本轮预算');
    expect(panel.ensureAgentSessionReady).toHaveBeenCalledOnce();
    panel.onAnalysisModeChange('full');
    expect(panel.state.analysisMode).toBe('fast');

    // A restored UI snapshot must not change the already captured request.
    panel.state.analysisMode = 'auto';
    finishRestore();
    await request;

    const body = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
    expect(body.options.analysisMode).toBe('fast');
    expect(body.sessionId).toBe('agent-mode-session');
  });

  it('cancels during session preparation without dispatching a new turn', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'fast';
    panel.state.agentSessionId = 'agent-mode-session';
    panel.state.agentRunId = 'previous-run';
    let finishRestore!: () => void;
    panel.ensureAgentSessionReady = vi.fn(() => new Promise<void>((resolve) => {
      finishRestore = resolve;
    }));
    const request = panel.handleChatMessage('不要发送这一轮');
    // Restored UI preference does not change the preparing Agent execution.
    panel.state.analysisMode = 'conversation';
    await panel.cancelAnalysis();
    panel.onAnalysisModeChange('auto');
    expect(panel.state.analysisMode).toBe('conversation');
    finishRestore();
    await request;

    expect(panel.fetchBackend.mock.calls.every(
      (call: [string, RequestInit]) => call[1].method === 'DELETE',
    )).toBe(true);
    expect(panel.listenToAgentSSE).not.toHaveBeenCalled();
    expect(panel.state.isLoading).toBe(false);
  });

  it('keeps the captured budget when retrying without unavailable source context', async () => {
    const panel = createModePanel();
    panel.onAnalysisModeChange('fast');
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.onAnalysisContextChange({
      codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: [],
    });
    let finishStream!: () => void;
    panel.listenToAgentSSE = vi.fn(() => new Promise<void>((resolve) => {
      finishStream = () => {
        panel.setLoadingState(false);
        resolve();
      };
    }));
    panel.fetchBackend.mockResolvedValueOnce(new Response(
      JSON.stringify({code: 'FEATURE_DISABLED'}), {status: 409},
    ));

    const request = panel.handleChatMessage('使用当前上下文');
    await vi.waitFor(() => expect(panel.listenToAgentSSE).toHaveBeenCalledOnce());

    const bodies = panel.fetchBackend.mock.calls.map(
      (call: [string, RequestInit]) => JSON.parse(String(call[1].body)),
    );
    expect(bodies.map((body: any) => body.options.analysisMode))
      .toEqual(['fast', 'fast']);
    expect(bodies[1].options.codeAwareMode).toBe('off');
    expect(bodies[1].options).not.toHaveProperty('codebaseIds');
    expect(panel.state.isLoading).toBe(true);
    const clearedContext = {
      codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: [], sourceDepth: 'auto',
    };
    expect(panel.state.analysisContext).toEqual(clearedContext);
    expect(loadAnalysisContext(
      panel.state.settings.backendUrl, getSmartPerfettoRequestContext(),
    )).toEqual(clearedContext);
    expect(sessionManager.loadAnalysisMode()).toBe('fast');
    finishStream();
    await request;
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).toContain('快速');
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).not.toContain('临时');
  });

  it.each(['superseded', 'cancelled', 'context changed', 'backend changed'])(
    'does not commit or retry an obsolete source fallback: %s',
    async (change) => {
      const panel = createModePanel();
      panel.ensureAnalysisContextCodebaseLabels = vi.fn();
      panel.onAnalysisModeChange('fast');
      panel.onAnalysisContextChange({
        codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: [],
      });
      let rejectSource!: (response: Response) => void;
      panel.fetchBackend = vi.fn(() => new Promise<Response>((resolve) => {
        rejectSource = resolve;
      }));
      const token = panel.analysisRequestCoordinator.begin();
      const request = panel.postAnalysisRequestWithContextFallback('/analyze', {
        options: panel.analysisContextRequestOptions(),
      }, token);
      if (change === 'superseded') panel.analysisRequestCoordinator.begin();
      if (change === 'cancelled') panel.analysisRequestCoordinator.requestCancel();
      if (change === 'context changed') {
        panel.onAnalysisContextChange({
          codeAwareMode: 'provider_send', codebaseIds: ['source-new'],
          knowledgeSourceIds: ['knowledge-new'],
        });
      }
      if (change === 'backend changed') {
        panel.state.settings.backendUrl = 'http://new-backend';
      }
      const context = panel.state.analysisContext;
      const persisted = loadAnalysisContext(
        panel.state.settings.backendUrl, getSmartPerfettoRequestContext(),
      );
      rejectSource(new Response(JSON.stringify({code: 'FEATURE_DISABLED'}), {status: 409}));

      expect((await request).status).toBe(409);
      expect(panel.fetchBackend).toHaveBeenCalledOnce();
      expect(panel.state.analysisContext).toBe(context);
      expect(loadAnalysisContext(
        panel.state.settings.backendUrl, getSmartPerfettoRequestContext(),
      )).toEqual(persisted);
      expect(sessionManager.loadAnalysisMode()).toBe('fast');
    },
  );

  it('keeps authorized knowledge while retiring the old source session for retry', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.onAnalysisContextChange({
      codeAwareMode: 'provider_send', codebaseIds: ['source-a'],
      knowledgeSourceIds: ['knowledge-a'], authorizationEpoch: 3,
    });
    panel.state.agentSessionId = 'old-source-session';
    panel.state.isLoading = true;
    const token = panel.analysisRequestCoordinator.begin();
    panel.fetchBackend.mockResolvedValueOnce(new Response(
      JSON.stringify({code: 'FEATURE_DISABLED'}), {status: 409},
    ));

    await panel.postAnalysisRequestWithContextFallback('/analyze', {
      sessionId: 'old-source-session',
      options: {analysisMode: 'auto', ...panel.analysisContextRequestOptions()},
    }, token);

    expect(panel.fetchBackend.mock.calls[1][1].method).toBe('DELETE');
    expect(panel.fetchBackend.mock.calls[1][0]).toContain('/old-source-session');
    const retry = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
    expect(retry).not.toHaveProperty('sessionId');
    expect(retry.options.knowledgeSourceIds).toEqual(['knowledge-a']);
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.analysisContext).toEqual({
      codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: ['knowledge-a'],
      sourceDepth: 'auto', authorizationEpoch: 3,
    });
    expect(panel.state.analysisMode).toBe('conversation');
    expect(panel.state.isLoading).toBe(true);
    expect(panel.analysisRequestCoordinator.disposition(token)).toBe('active');
  });

  it.each(['cancelled', 'backend changed'])(
    'stops a settling-session retry after its wait when %s',
    async (change) => {
      vi.useFakeTimers();
      const panel = createModePanel();
      const token = panel.analysisRequestCoordinator.begin();
      const conflict = new Response(
        JSON.stringify({code: 'CANCELLATION_IN_PROGRESS'}), {status: 409},
      );
      panel.fetchBackend.mockResolvedValue(conflict);
      const timeout = vi.spyOn(globalThis, 'setTimeout');
      const request = panel.postAnalysisRequestWithContextFallback('/analyze', {
        options: {analysisMode: 'fast'},
      }, token);
      await vi.waitFor(() => expect(timeout).toHaveBeenCalledWith(
        expect.any(Function), RUN_CONFLICT_RETRY_INTERVAL_MS,
      ));

      if (change === 'cancelled') panel.analysisRequestCoordinator.requestCancel();
      else panel.state.settings.backendUrl = 'http://different-backend';
      await vi.advanceTimersByTimeAsync(RUN_CONFLICT_RETRY_INTERVAL_MS);

      expect(await request).toBe(conflict);
      expect(panel.fetchBackend).toHaveBeenCalledOnce();
    },
  );

  it.each((['fast', 'full', 'auto'] as const).flatMap(mode => [
    {codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: ['knowledge-a']},
    {codeAwareMode: 'metadata_only', codebaseIds: ['source-a'], knowledgeSourceIds: []},
    {codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: []},
    {codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a']},
  ].map(selection => ({mode, selection}))))('preserves budget across context selection, restore and removal: %j', async ({mode, selection}) => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.onAnalysisModeChange(mode);
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.onAnalysisContextChange(selection);
    panel.loadAnalysisContextSelection();

    expect(panel.state.analysisMode).toBe(mode);
    expect(sessionManager.loadAnalysisMode()).toBe(mode);
    const label = {fast: '快速', full: '完整', auto: '智能'}[mode];
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).toContain(label);
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).not.toContain('临时');
    await panel.handleChatMessage('使用已授权上下文');
    const firstBody = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
    expect(firstBody.options).toMatchObject({analysisMode: mode, codeAwareMode: selection.codeAwareMode});
    expect(firstBody.options.codebaseIds ?? []).toEqual(selection.codebaseIds);
    expect(firstBody.options.knowledgeSourceIds ?? []).toEqual(selection.knowledgeSourceIds);
    await panel.handleChatMessage('继续使用相同上下文');
    const continuedBody = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
    expect(continuedBody).toMatchObject({sessionId: 'agent-mode-session', options: firstBody.options});

    const retire = vi.spyOn(panel, 'retireBackendAgentSession');
    panel.onAnalysisContextChange({
      codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: [],
    });
    expect(retire).toHaveBeenCalledOnce();
    expect(panel.state.agentSessionId).toBeNull();
    expect(sessionManager.loadAnalysisMode()).toBe(mode);
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).toContain(label);
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).not.toContain('临时');
    await panel.handleChatMessage('继续普通分析');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)).options
      .analysisMode).toBe(mode);
  });

  it('keeps the session for a depth-only change and sends the new depth on the Agent exit', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.onAnalysisModeChange('full');
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.onAnalysisContextChange({codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: []});
    await panel.handleChatMessage('first');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)).options.sourceDepth).toBe('auto');
    const retire = vi.spyOn(panel, 'retireBackendAgentSession');
    const messagesBefore = panel.state.messages.length;

    panel.onAnalysisContextChange({codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: [],
      sourceDepth: 'mechanism'});

    expect(retire).not.toHaveBeenCalled();
    expect(panel.state.agentSessionId).toBe('agent-mode-session');
    expect(panel.state.messages.length).toBe(messagesBefore);
    expect(loadAnalysisContext(panel.state.settings.backendUrl, getSmartPerfettoRequestContext()).sourceDepth)
      .toBe('mechanism');
    await panel.handleChatMessage('deeper');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)))
      .toMatchObject({sessionId: 'agent-mode-session', options: {sourceDepth: 'mechanism', codebaseIds: ['source-a']}});
  });

  it('records the submitted context on the user message, not the later setting', () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'full';
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.handleChatMessage = vi.fn(async () => undefined);
    const catalog = analysisCatalog.read(panel.analysisCatalogIdentity());
    vi.spyOn(analysisCatalog, 'read').mockReturnValue({...catalog, status: 'ready',
      codebases: [{codebaseId: 'source-a', displayName: 'Launcher', kind: 'app_source', indexGeneration: 1}]});
    panel.onAnalysisContextChange({codeAwareMode: 'metadata_only', codebaseIds: ['source-a'],
      knowledgeSourceIds: ['kb-a'], sourceDepth: 'locate'});
    panel.state.input = 'why is startup slow';
    void panel.sendMessage();
    const user = panel.state.messages.find((message: any) => message.role === 'user');
    expect(user.submittedAnalysisContext).toEqual({codeAwareMode: 'metadata_only', codebaseLabels: ['Launcher'],
      knowledgeSourceCount: 1, sourceDepth: 'locate'});
    panel.onAnalysisContextChange({codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: []});
    expect(user.submittedAnalysisContext.codebaseLabels).toEqual(['Launcher']);
    expect(JSON.stringify(user.submittedAnalysisContext)).not.toContain('source-a');
  });

  it.each(['fast', 'full', 'auto'] as const)('keeps %s with a trace pair and private context through comparison exit', async (mode) => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.onAnalysisModeChange(mode);
    panel.ensureAnalysisContextCodebaseLabels = vi.fn();
    panel.onAnalysisContextChange({
      codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a'],
    });
    panel.tracePairWorkspaceController.open({
      scope: panel.getTracePairWorkspaceScope(),
      currentTrace: {id: 'trace-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'trace-reference', filename: 'reference.trace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second', traceId: 'trace-reference',
    });
    panel.syncTracePairStateFromController();
    expect(collectVNodeText(panel.renderAnalysisModeSelector())).not.toContain('临时');
    await panel.handleChatMessage('对比 Trace');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)))
      .toMatchObject({referenceTraceId: 'trace-reference', options: {analysisMode: mode,
        codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a']}});
    expect(sessionManager.loadAnalysisMode()).toBe(mode);

    panel.exitComparisonMode();
    expect(panel.state.agentSessionId).toBeNull();
    await panel.handleChatMessage('继续单 Trace 分析');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)).options
      .analysisMode).toBe(mode);
  });

  it('allows Fast menu selection with comparison and private capabilities while keeping the active session', async () => {
    const panel = createModePanel();
    panel.state.analysisContext = {
      codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a'],
    };
    panel.state.referenceTraceId = 'trace-reference';
    panel.state.agentSessionId = 'agent-mode-session';
    panel.state.showAnalysisModeMenu = true;
    const retire = vi.spyOn(panel, 'retireBackendAgentSession');
    const selector = panel.renderAnalysisModeSelector();
    const items = selector.children[1].children;
    expect(items.every((item: any) => item.attrs.disabled === false)).toBe(true);
    const fast = items.find((item: any) => collectVNodeText(item).includes('快速'));
    fast.attrs.onclick(new MouseEvent('click'));

    expect(panel.state.analysisMode).toBe('fast');
    expect(sessionManager.loadAnalysisMode()).toBe('fast');
    expect(panel.state.agentSessionId).toBe('agent-mode-session');
    expect(retire).not.toHaveBeenCalled();
    await panel.handleChatMessage('使用已选预算');
    expect(JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body)).options.analysisMode).toBe('fast');
  });

  it('disables every menu option and its click handler during an active execution', () => {
    const panel = createModePanel();
    panel.state.showAnalysisModeMenu = true;
    panel.setLoadingState(true);
    const change = vi.spyOn(panel, 'onAnalysisModeChange');
    const items = panel.renderAnalysisModeSelector().children[1].children;
    for (const item of items) {
      expect(item.attrs.disabled).toBe(true);
      item.attrs.onclick(new MouseEvent('click'));
    }
    expect(change).not.toHaveBeenCalled();
    expect(panel.state.analysisMode).toBe('full');
  });

  it('keeps private user-content marking when Fast uses authorized sources', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'fast';
    panel.state.analysisContext = {
      codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a'],
    };
    panel.state.input = '使用已授权资料';
    panel.shouldBlockModelBackedRequest = vi.fn(() => false);
    panel.tryStartNaturalLanguageResultComparison = vi.fn(async () => false);
    panel.handleChatMessage = vi.fn(async () => {});

    await panel.sendMessage();

    expect(panel.state.messages.find((message: any) => message.content === '使用已授权资料'))
      .toMatchObject({role: 'user', privateContent: true});
    expect(panel.handleChatMessage).toHaveBeenCalledWith('使用已授权资料');
  });

  it.each(['conversation', 'fast', 'full', 'auto'] as const)(
    'sends an analysis budget for /smart with %s preferred',
    async (mode) => {
      const panel = createModePanel();
      panel.state.analysisMode = mode;
      panel.state.analysisContext = {
        codeAwareMode: 'provider_send', codebaseIds: ['source-a'], knowledgeSourceIds: ['knowledge-a'],
      };
      panel.isAiDisabled = vi.fn(() => false);
      await panel.handleSmartAnalysisCommand();

      const body = JSON.parse(String(panel.fetchBackend.mock.lastCall[1].body));
      expect(body.query).toBe('/smart');
      expect(body.options.analysisMode).toBe(mode === 'conversation' ? 'full' : mode);
      expect(body.options.codebaseIds).toEqual(['source-a']);
      expect(body.options.knowledgeSourceIds).toEqual(['knowledge-a']);
      expect(panel.state.analysisMode).toBe(mode);
    },
  );

  it.each(['composer', 'story'])(
    'cancels a preparing /smart Agent request from %s with Chat preferred',
    async (control) => {
      const panel = createModePanel();
      panel.onAnalysisModeChange('conversation');
      panel.isAiDisabled = vi.fn(() => false);
      panel.updateSliceCard = vi.fn();
      let resolveAnalyze!: (response: Response) => void;
      panel.fetchBackend = vi.fn(async (url: string) => {
        if (url.endsWith('/analyze')) return new Promise<Response>((resolve) => {
          resolveAnalyze = resolve;
        });
        return new Response(JSON.stringify({
          success: true, sessionId: 'smart-agent', runId: 'smart-run', status: 'cancelled',
        }), {status: 200});
      });
      const request = panel.handleSmartAnalysisCommand();
      const tree = panel.view({attrs: {}});
      const stop = findVNodeByTitle(tree, '停止分析');
      expect(stop).toBeDefined();
      expect(findVNodeById(tree, 'ai-input').attrs.disabled).toBe(true);
      panel.state.input = '等待当前分析停止';
      await panel.sendMessage();
      expect(panel.state.input).toBe('等待当前分析停止');
      expect(panel.fetchBackend).toHaveBeenCalledOnce();

      if (control === 'story') await panel.handleStoryCancel();
      else await stop.attrs.onclick();
      expect(panel.analysisRequestCoordinator.disposition(panel.activeAgentRequest))
        .toBe('cancelled');
      resolveAnalyze(new Response(JSON.stringify({
        success: true, sessionId: 'smart-agent', runId: 'smart-run',
      }), {status: 200}));
      await request;

      expect(panel.fetchBackend.mock.calls[1][0]).toContain('/smart-agent/cancel');
      expect(JSON.parse(String(panel.fetchBackend.mock.calls[1][1].body)))
        .toEqual({runId: 'smart-run'});
      expect(panel.listenToAgentSSE).not.toHaveBeenCalled();
      expect(panel.state.analysisMode).toBe('conversation');
      expect(panel.state.isLoading).toBe(false);
      expect(panel.activeAgentRequest).toBeUndefined();
    },
  );

  it.each(['composer', 'story'])(
    'cancels a running /smart Agent from %s after its receipt with Chat preferred',
    async (control) => {
      const panel = createModePanel();
      panel.onAnalysisModeChange('conversation');
      panel.isAiDisabled = vi.fn(() => false);
      panel.fetchBackend = vi.fn(async () => new Response(JSON.stringify({
        success: true, sessionId: 'smart-agent', runId: 'smart-run', status: 'cancelled',
      }), {status: 200}));
      let finishStream!: () => void;
      panel.listenToAgentSSE = vi.fn(() => new Promise<void>((resolve) => {
        finishStream = resolve;
      }));
      const request = panel.handleSmartAnalysisCommand();
      await vi.waitFor(() => expect(panel.listenToAgentSSE).toHaveBeenCalledOnce());
      expect(panel.analysisRequestCoordinator.disposition(panel.activeAgentRequest))
        .toBe('stale');
      expect(panel.isAnalysisInputLocked()).toBe(true);

      if (control === 'story') await panel.handleStoryCancel();
      else await panel.cancelAnalysis();
      expect(panel.fetchBackend.mock.calls[1][0]).toContain('/smart-agent/cancel');
      expect(JSON.parse(String(panel.fetchBackend.mock.calls[1][1].body)))
        .toEqual({runId: 'smart-run'});
      expect(panel.state.analysisMode).toBe('conversation');
      expect(panel.state.isLoading).toBe(false);
      finishStream();
      await request;
    },
  );

  it('restores Agent Stop and cancellation routing independently of Chat preference', async () => {
    const previous = createModePanel();
    previous.state.isLoading = true;
    previous.state.agentSessionId = 'restored-agent';
    previous.state.agentRunId = 'restored-run';
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.updateSliceCard = vi.fn();
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.fetchBackend = vi.fn(async () => new Response(JSON.stringify({
      success: true, runId: 'restored-run', status: 'cancelled',
    }), {status: 200}));
    panel.restoreTransientState(previous.snapshotTransientState());
    const tree = panel.view({attrs: {}});

    expect(panel.listenToAgentSSE).toHaveBeenCalledWith('restored-agent', true);
    expect(findVNodeById(tree, 'ai-input').attrs.disabled).toBe(true);
    await findVNodeByTitle(tree, '停止分析').attrs.onclick();

    expect(panel.fetchBackend.mock.calls[0][0]).toContain('/restored-agent/cancel');
    expect(JSON.parse(String(panel.fetchBackend.mock.calls[0][1].body)))
      .toEqual({runId: 'restored-run'});
    expect(panel.state.isLoading).toBe(false);
    expect(panel.state.analysisMode).toBe('conversation');
  });

  it('refuses to cancel a historical Story without run identity instead of cancelling an old Agent session', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.state.isLoading = true;
    panel.state.agentSessionId = 'previous-agent';
    panel.state.agentRunId = 'previous-agent-run';
    panel.state.storyState.status = 'running';
    panel.state.storyState.analysisId = 'legacy-scene';
    panel.updateSliceCard = vi.fn();
    const tree = panel.view({attrs: {}});

    await findVNodeByTitle(tree, '停止分析').attrs.onclick();

    expect(panel.fetchBackend).not.toHaveBeenCalled();
    expect(panel.state.storyState.lastError).toContain('运行标识');
    expect(panel.analysisCancellationPending).toBe(false);
    expect(panel.state.analysisMode).toBe('conversation');
  });

  it('hands Stop to a new Conversation while an older Agent request is still attached', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.state.agentSessionId = 'older-agent';
    panel.state.agentRunId = 'older-run';
    const oldRequest = panel.analysisRequestCoordinator.begin();
    panel.activeAgentRequest = oldRequest;
    panel.analysisRequestCoordinator.finish(oldRequest);
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { streamController = controller; },
    });
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({
        sessionId: 'new-chat', runId: 'new-chat-run',
        isNewSession: true, traceContextAttached: true,
      }), {status: 200});
      return new Response(stream, {status: 200});
    });
    const request = panel.handleConversationMessage('继续对话');
    await vi.waitFor(() => expect(panel.activeConversationRun?.runId).toBe('new-chat-run'));

    expect(panel.activeAgentRequest).toBeUndefined();
    expect(panel.isConversationExecutionActive()).toBe(true);
    await panel.cancelAnalysis();

    expect(fetch.mock.calls.some(([url]) => String(url).includes('/conversation/new-chat/cancel')))
      .toBe(true);
    expect(panel.fetchBackend).not.toHaveBeenCalled();
    streamController.close();
    await request;
    expect(panel.state.isLoading).toBe(false);
  });

  it.each(['http-rejection', 'failed-result'])(
    'does not mislabel a generic Chat %s as a provider setup failure', async (failure) => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.serverStatus = {connected: true, configured: true};
    panel.ensureConversationHistoryHydrated = vi.fn(async () => true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (failure === 'http-rejection') return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
      if (init?.method === 'POST') return new Response(JSON.stringify({
        sessionId: 'setup-chat', runId: 'setup-run', isNewSession: true, traceContextAttached: true,
      }), {status: 200});
      return new Response(`event: run_completed\ndata: ${JSON.stringify({outcome: {
        kind: 'answered', message: '', finalResult: {success: false, completion: {status: 'incomplete'}},
      }})}\n\n`, {status: 200, headers: {'Content-Type': 'text/event-stream'}});
    });
    await panel.handleConversationMessage('test configuration');
    expect(panel.state.messages.length).toBeGreaterThan(0);
    expect(panel.state.messages.every((message: any) => message.configurationAction === undefined)).toBe(true);
  });

  it('sends the live pair in chat, retaining layout changes and retiring the session on swap', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.hydrateConversationHistory = vi.fn(async () => undefined);
    clearConversationRuntimeIdentities();
    const workspace = panel.tracePairWorkspaceController;
    workspace.open({scope: panel.getTracePairWorkspaceScope(), currentTrace: {id: 'trace-current', filename: 'page.trace'}});
    workspace.setCatalog([{id: 'a', filename: 'first.trace'}, {id: 'b', filename: 'second.trace'}]);
    workspace.selectTrace({pane: 'first', traceId: 'a'});
    workspace.selectTrace({pane: 'second', traceId: 'b'});
    const posts: any[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({sessionId: 'chat', runId: 'run-' + posts.length,
          isNewSession: posts.length !== 2, traceContextAttached: true}));
      }
      return new Response('event: run_completed\ndata: {"outcome":{"kind":"answered","message":"ok"}}\n\n');
    });
    await panel.handleChatMessage('compare');
    workspace.setLayout('vertical');
    await panel.handleChatMessage('why');
    workspace.swapTraces();
    await panel.handleChatMessage('compare again');
    clearConversationRuntimeIdentities();
    expect(posts.map(body => [body.sessionId, body.traceId, body.referenceTraceId, body.options.tracePairContext.primarySide]))
      .toEqual([[undefined, 'a', 'b', 'left'], ['chat', 'a', 'b', 'top'], [undefined, 'b', 'a', 'top']]);
  });

  it('restarts a conversation whose authorization changed and resends the question once', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.serverStatus = {connected: true, configured: true};
    // The saved conversation is already restored; only its start is under test.
    panel.hydrateConversationHistory = vi.fn(async () => undefined);
    const backendUrl = panel.state.settings.backendUrl;
    saveConversationStore({...loadConversationStoreForUpdate(backendUrl), sessionId: 'old-chat',
      conversationId: 'old-chat', traceId: panel.state.backendTraceId ?? undefined});
    const posts: any[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return posts.length === 1
          ? new Response(JSON.stringify({success: false, code: 'ANALYSIS_CONTEXT_CHANGED_RESTART_REQUIRED',
              error: 'Start a new conversation after changing authorized sources'}), {status: 409})
          : new Response(JSON.stringify({sessionId: 'new-chat', runId: 'new-run', isNewSession: true,
              traceContextAttached: false}), {status: 200});
      }
      return new Response(`event: run_completed\ndata: ${JSON.stringify({outcome: {kind: 'answered', message: 'fresh answer'}})}\n\n`,
        {status: 200, headers: {'Content-Type': 'text/event-stream'}});
    });

    await panel.handleConversationMessage('same question');

    expect(posts.map(body => [body.query, body.sessionId])).toEqual([
      ['same question', 'old-chat'], ['same question', undefined],
    ]);
    expect(posts.every(body => body.options.sourceDepth === 'auto')).toBe(true);
    expect(panel.state.messages.some((message: any) => message.role === 'system' &&
      message.content.includes(uiText('已用当前选择开始新对话', 'A new conversation started with the current selection')))).toBe(true);
    expect(loadConversationStoreForUpdate(backendUrl).sessionId).toBe('new-chat');
  });

  it('keeps ordinary Conversation cancellation on its own API despite an old Agent session', async () => {
    const panel = createModePanel();
    panel.state.analysisMode = 'conversation';
    panel.state.isLoading = true;
    panel.state.agentSessionId = 'previous-agent';
    panel.state.agentRunId = 'previous-agent-run';
    panel.conversationAbortController = new AbortController();
    panel.activeConversationRun = {sessionId: 'chat-session', runId: 'chat-run'};
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"success":true,"status":"cancelled"}', {status: 200}));

    expect(panel.isAnalysisInputLocked()).toBe(false);
    await panel.cancelAnalysis();

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/conversation/chat-session/cancel'),
      expect.objectContaining({method: 'POST', body: JSON.stringify({runId: 'chat-run'})}),
    );
    expect(panel.fetchBackend).not.toHaveBeenCalled();
    expect(panel.state.analysisMode).toBe('conversation');
    expect(panel.state.isLoading).toBe(false);
  });

  describe('Conversation stop control', () => {
    const stopButtons = (tree: unknown) => findVNodesByClass(tree, 'ai-stop-btn');
    const cancelBodies = (fetch: Mock) => fetch.mock.calls
      .filter(([url]) => String(url).includes('/cancel'))
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)).runId);
    const receiptResponse = (runId: string) => new Response(JSON.stringify({
      sessionId: 'stop-chat', runId, isNewSession: true, traceContextAttached: true,
    }), {status: 200});
    // Hydrated first, so rendering does not reset the run state the test sets up.
    async function conversationPanel() {
      const panel = createModePanel();
      panel.state.analysisMode = 'conversation';
      panel.updateSliceCard = vi.fn();
      await panel.hydrateConversationHistory();
      return panel;
    }

    it('shows no Stop while no conversation run executes', async () => {
      const panel = await conversationPanel();
      expect(stopButtons(panel.view({attrs: {}}))).toHaveLength(0);
    });

    it('shows Stop beside Send while a run executes and detaches the run on a confirmed cancel', async () => {
      const panel = await conversationPanel();
      panel.state.isLoading = true;
      const controller = new AbortController();
      panel.conversationAbortController = controller;
      panel.activeConversationRun = {sessionId: 'chat-session', runId: 'chat-run'};
      const fetch = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('{"success":true,"status":"cancelled"}', {status: 200}));
      const tree = panel.view({attrs: {}});
      // The input stays open: a new message is the conversation redirect.
      expect(findVNodeById(tree, 'ai-input').attrs.disabled).toBe(false);
      expect(findVNodeByTitle(tree, '发送（Enter）')).toBeDefined();
      const stops = stopButtons(tree);
      expect(stops).toHaveLength(1);
      expect(stops[0].attrs.title).toBe('停止分析');

      await stops[0].attrs.onclick();

      expect(cancelBodies(fetch)).toEqual(['chat-run']);
      expect(String(ensureDefined(fetch.mock.calls[0])[0])).toContain('/conversation/chat-session/cancel');
      expect(controller.signal.aborted).toBe(true);
      expect(panel.isConversationExecutionActive()).toBe(false);
      expect(stopButtons(panel.view({attrs: {}}))).toHaveLength(0);
    });

    it('offers no Stop once the verdict landed: the run is over', async () => {
      const panel = await conversationPanel();
      panel.state.isLoading = false;
      panel.conversationAbortController = new AbortController();
      panel.activeConversationRun = {sessionId: 'chat-session', runId: 'chat-run'};
      panel.state.messages.push({id: 'conversation-chat-session-chat-run-assistant', role: 'assistant',
        content: 'answer', timestamp: 1});
      expect(stopButtons(panel.view({attrs: {}}))).toHaveLength(0);
    });

    it('sends a Stop pressed before the run receipt once it arrives, exactly once', async () => {
      const panel = await conversationPanel();
      let resolveStart!: (response: Response) => void;
      let resolveCancel!: (response: Response) => void;
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (String(url).includes('/cancel')) return new Promise<Response>((resolve) => {resolveCancel = resolve;});
        if (init?.method === 'POST') return new Promise<Response>((resolve) => {resolveStart = resolve;});
        return new Response(new ReadableStream<Uint8Array>({start(controller) { stream = controller; }}));
      });
      const request = panel.handleConversationMessage('question');
      await vi.waitFor(() => expect(resolveStart).toBeDefined());
      expect(panel.activeConversationRun).toBeUndefined();

      await stopButtons(panel.view({attrs: {}}))[0].attrs.onclick();
      expect(cancelBodies(fetch)).toEqual([]);
      const pending = stopButtons(panel.view({attrs: {}}));
      expect(pending[0].attrs.disabled).toBe(true);
      await pending[0].attrs.onclick();

      resolveStart(receiptResponse('started-run'));
      await vi.waitFor(() => expect(cancelBodies(fetch)).toEqual(['started-run']));
      // A press while the replayed stop is in flight is not a second stop.
      const replaying = stopButtons(panel.view({attrs: {}}));
      expect(replaying[0].attrs.disabled).toBe(true);
      await replaying[0].attrs.onclick();
      expect(cancelBodies(fetch)).toEqual(['started-run']);

      resolveCancel(new Response('{"success":true,"status":"cancelled"}', {status: 200}));
      await vi.waitFor(() => expect(panel.state.isLoading).toBe(false));
      stream?.close();
      await request;
      expect(cancelBodies(fetch)).toEqual(['started-run']);
      expect(stopButtons(panel.view({attrs: {}}))).toHaveLength(0);
    });

    it('bounds the stop request through the client signal and then labels the next press as force', async () => {
      const panel = await conversationPanel();
      vi.useFakeTimers();
      panel.state.isLoading = true;
      panel.conversationAbortController = new AbortController();
      panel.activeConversationRun = {sessionId: 'chat-session', runId: 'chat-run'};
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }));
      const stop = panel.cancelConversationAnalysis();
      expect(ensureDefined(fetch.mock.calls[0])[1]?.signal).toBeInstanceOf(AbortSignal);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(panel.conversationStopPending()).toBe(false);
      await stop;
      expect(panel.state.loadingPhase).toBe('停止未确认，分析仍在进行');
      const stops = stopButtons(panel.view({attrs: {}}));
      expect(stops[0].attrs.title).toBe('停止分析');
      expect(stops[0].attrs.disabled).toBe(false);
      expect(panel.activeConversationRun?.runId).toBe('chat-run');
    });

    it('points Stop at the new message while its receipt is pending, never at the run it supersedes', async () => {
      const panel = await conversationPanel();
      panel.state.isLoading = true;
      panel.conversationAbortController = new AbortController();
      panel.activeConversationRun = {sessionId: 'stop-chat', runId: 'old-run'};
      let resolveStart!: (response: Response) => void;
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (String(url).includes('/cancel')) return new Response('{"success":true,"status":"cancelled"}', {status: 200});
        if (init?.method === 'POST') return new Promise<Response>((resolve) => {resolveStart = resolve;});
        return new Response(new ReadableStream<Uint8Array>({start(controller) { stream = controller; }}));
      });
      const request = panel.handleConversationMessage('redirect');
      await vi.waitFor(() => expect(resolveStart).toBeDefined());

      await stopButtons(panel.view({attrs: {}}))[0].attrs.onclick();
      expect(cancelBodies(fetch)).toEqual([]);

      resolveStart(receiptResponse('new-run'));
      await vi.waitFor(() => expect(cancelBodies(fetch)).toEqual(['new-run']));
      await vi.waitFor(() => expect(panel.state.isLoading).toBe(false));
      stream?.close();
      await request;
      expect(cancelBodies(fetch)).toEqual(['new-run']);
    });
  });
});

describe('cancelConversationRun', () => {
  afterEach(() => vi.restoreAllMocks());

  it('passes its signal to the request, and aborting it rejects the call', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));
    const controller = new AbortController();
    const request = cancelConversationRun({backendUrl: 'http://backend'}, 'chat-session', 'chat-run', controller.signal);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(ensureDefined(fetch.mock.calls[0])[1]?.signal).toBe(controller.signal);
    controller.abort();
    await expect(request).rejects.toThrow('aborted');
  });
});

describe('AIPanel backend binding reset', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keys the shared catalog by backend, credential tag and scope, never the secret', () => {
    const panel = new AIPanel() as any;
    panel.state.settings = {
      ...panel.state.settings,
      backendUrl: 'http://backend.example///',
      backendApiKey: 'secret-token',
    };

    const firstKey = catalogIdentityKey(panel.analysisCatalogIdentity());
    panel.state.settings = {
      ...panel.state.settings,
      backendApiKey: 'rotated-secret-token',
    };
    const rotatedCredentialKey = catalogIdentityKey(panel.analysisCatalogIdentity());

    expect(rotatedCredentialKey).not.toBe(firstKey);
    expect(firstKey).not.toContain('secret-token');
    expect(rotatedCredentialKey).not.toContain('rotated-secret-token');
    expect(firstKey.split('\0')[0]).toBe('http://backend.example');
  });

  it('loads the destination partition for a URL-only change', () => {
    const panel = createMutableTestPanel();
    const original = {
      ...panel.state.settings,
      backendUrl: 'http://old-backend',
      backendApiKey: 'same-key',
    };
    panel.state.settings = original;
    saveAnalysisContext(
      'http://new-backend',
      getSmartPerfettoRequestContext(),
      {
        codeAwareMode: 'metadata_only',
        codebaseIds: ['new-backend-source'],
        knowledgeSourceIds: [],
      },
    );

    panel.saveSettings({...original, backendUrl: 'http://new-backend'});

    expect(panel.state.analysisContext).toEqual({
      codeAwareMode: 'metadata_only',
      codebaseIds: ['new-backend-source'],
      knowledgeSourceIds: [],
      sourceDepth: 'auto',
    });
  });

  it.each([
    ['credential-only', 'http://old-backend'],
    ['URL and credential', 'http://new-backend'],
  ])('clears private selection for a %s change', (_label, nextUrl) => {
    const panel = createMutableTestPanel();
    const original = {
      ...panel.state.settings,
      backendUrl: 'http://old-backend',
      backendApiKey: 'old-key',
    };
    panel.state.settings = original;
    panel.state.analysisContext = {
      codeAwareMode: 'provider_send',
      codebaseIds: ['old-credential-source'],
      knowledgeSourceIds: ['old-credential-rag'],
    };
    saveAnalysisContext(nextUrl, getSmartPerfettoRequestContext(), {
      codeAwareMode: 'provider_send',
      codebaseIds: ['destination-old-credential-source'],
      knowledgeSourceIds: ['destination-old-credential-rag'],
    });

    panel.saveSettings({
      ...original,
      backendUrl: nextUrl,
      backendApiKey: 'new-key',
    });

    expect(panel.state.analysisContext).toEqual({
      codeAwareMode: 'off',
      codebaseIds: [],
      knowledgeSourceIds: [],
      sourceDepth: 'auto',
    });
  });
});

describe('AIPanel language identity', () => {
  afterEach(() => {
    setUiLanguagePreference('auto');
    vi.restoreAllMocks();
  });

  it('retires the current backend session and updates future request language', () => {
    const panel = new AIPanel() as any;
    const original = {
      ...panel.state.settings,
      uiLanguage: 'zh-CN',
    };
    panel.state.settings = original;
    panel.state.agentSessionId = 'agent-session-1';
    panel.state.analysisContext = {
      codeAwareMode: 'off',
      codebaseIds: [],
      knowledgeSourceIds: [],
    };
    const retireSession = vi
      .spyOn(panel, 'retireBackendAgentSession')
      .mockImplementation(() => {});
    vi.spyOn(panel, 'flushSessionSave').mockImplementation(() => {});
    vi.spyOn(panel, 'initBackendStatus').mockImplementation(() => {});

    panel.saveSettings({...original, uiLanguage: 'en'});

    expect(retireSession).toHaveBeenCalledOnce();
    expect(panel.state.settings.uiLanguage).toBe('en');
    expect(panel.analysisContextRequestOptions()).toMatchObject({
      outputLanguage: 'en',
    });
  });
});

describe('AIPanel source authorization boundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('binds Settings authorization mutations to an authoritative session reset', () => {
    const panel = new AIPanel() as any;
    panel.state.showSettings = true;
    panel.state.agentSessionId = 'agent-session-source-scope';
    panel.state.analysisContext = {
      codeAwareMode: 'provider_send',
      codebaseIds: ['codebase-a'],
      knowledgeSourceIds: [],
      authorizationEpoch: 3,
    };
    const retireSession = vi
      .spyOn(panel, 'retireBackendAgentSession')
      .mockImplementation(() => true);
    const resetConversation = vi
      .spyOn(panel, 'resetConversationSession')
      .mockImplementation(() => {});
    vi.spyOn(panel, 'ensureAnalysisContextCodebaseLabels').mockImplementation(() => {});
    vi.spyOn(panel, 'saveCurrentSession').mockImplementation(() => {});
    vi.spyOn(panel, 'addMessage').mockImplementation(() => {});

    const tree = panel.view({attrs: {}} as any);
    const settingsModal = findVNodeByTag(tree, SettingsModal);

    expect(settingsModal).toBeDefined();
    expect(settingsModal.attrs.onAnalysisAuthorizationChange).toBeTypeOf(
      'function',
    );
    settingsModal.attrs.onAnalysisAuthorizationChange();

    expect(retireSession).toHaveBeenCalledOnce();
    expect(resetConversation).toHaveBeenCalledOnce();
    expect(panel.analysisContextRequestOptions()).not.toHaveProperty(
      'authorizationEpoch',
    );
    expect(panel.state.analysisContext.authorizationEpoch).toBe(4);
  });

  it.each([
    ['zh-CN', '搜索覆盖不完整', '已选 2 个源码库；查询 1 个；定位 1 个。', '源码已支持机制结论'],
    ['en', 'Incomplete search coverage', '2 codebases selected; 1 queried; 1 located.', 'Source supports a mechanism claim'],
  ] as const)('renders the receipt in %s without raw ids or status codes', (language, coverage, counts, mechanism) => {
    setUiLanguagePreference(language);
    const panel = new AIPanel() as any;
    const rendered = panel.renderSourceUseReceipt({
      schemaVersion: 'source_use_receipt@1',
      bindingVerificationStatus: 'partial',
      sourceTextAvailable: true,
      codeAwareMode: 'provider_send',
      selectedCodebaseIds: ['cb-a', 'cb-b'],
      queriedCodebaseIds: ['cb-b'],
      usedCodebaseIds: ['cb-b'],
      status: 'search_incomplete',
      reasonCode: 'search_incomplete',
      coverageComplete: false,
      incompleteReasons: ['time_budget'],
      mechanismStatuses: ['corroborated', 'compatible'],
      snippet: 'PRIVATE_SOURCE_BODY_CANARY',
      rootPath: '/Users/private/source-root',
      references: [{filePath: 'private/Main.kt', lineRange: {start: 1, end: 20}}],
    });
    const renderedText = collectVNodeText(rendered);

    expect(rendered?.tag).toBe('details');
    expect(rendered?.attrs?.className).toContain('ai-source-use-receipt');
    expect(renderedText).toContain(coverage);
    expect(renderedText).toContain(counts);
    expect(renderedText).toContain(mechanism);
    expect(renderedText).not.toMatch(/cb-a|cb-b|time_budget|search_incomplete/);
    expect(renderedText).not.toMatch(/PRIVATE_SOURCE_BODY_CANARY|\/Users\/private\/source-root|private\/Main.kt/);
    expect(renderedText).not.toMatch(/(?:filePath|lineRange|snippet|rootPath|query)\s*[:=]/);
  });
});

describe('AIPanel Provider identity reconciliation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retires committed Provider identity even if analysis locks in flight', () => {
    const panel = new AIPanel() as any;
    panel.state.agentSessionId = 'agent-session-before-runtime-switch';
    panel.state.isLoading = true;
    const retireSession = vi
      .spyOn(panel, 'retireBackendAgentSession')
      .mockImplementation(() => {});
    const resetConversation = vi
      .spyOn(panel, 'resetConversationSession')
      .mockImplementation(() => {});
    const refreshStatus = vi
      .spyOn(panel, 'refreshServerStatus')
      .mockImplementation(() => {});
    vi.spyOn(panel, 'addMessage').mockImplementation(() => {});

    panel.onProviderSelectionChange();

    expect(retireSession).toHaveBeenCalledOnce();
    expect(resetConversation).toHaveBeenCalledOnce();
    expect(refreshStatus).toHaveBeenCalledOnce();
  });

  it('cancels an analysis receipt that arrives after Provider commit', async () => {
    const panel = new AIPanel() as any;
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {removeNote: vi.fn()},
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.saveCurrentSession = vi.fn();
    vi.spyOn(panel, 'resetConversationSession').mockImplementation(() => {});
    vi.spyOn(panel, 'refreshServerStatus').mockImplementation(() => {});
    let resolveAnalyze: ((response: Response) => void) | undefined;
    const analyzeResponse = new Promise<Response>((resolve) => {
      resolveAnalyze = resolve;
    });
    panel.fetchBackend = vi.fn(async (url: string) => {
      if (url.endsWith('/analyze')) return analyzeResponse;
      return new Response(JSON.stringify({
        success: true,
        sessionId: 'agent-provider-stale',
        runId: 'run-provider-stale',
        status: 'cancelled',
        outcome: 'cancelled',
      }), {status: 200});
    });

    const analysisPromise = panel.handleChatMessage('analysis under old Provider');
    await vi.waitFor(() => expect(panel.fetchBackend).toHaveBeenCalledTimes(1));
    expect(panel.state.agentSessionId).toBeNull();

    panel.onProviderSelectionChange();
    resolveAnalyze?.(new Response(JSON.stringify({
      success: true,
      sessionId: 'agent-provider-stale',
      runId: 'run-provider-stale',
      isNewSession: true,
    }), {status: 200}));
    await analysisPromise;

    expect(panel.fetchBackend).toHaveBeenCalledTimes(3);
    expect(panel.fetchBackend.mock.calls[1][0]).toContain(
      '/agent-provider-stale/cancel',
    );
    expect(panel.fetchBackend.mock.calls[2][1]?.method).toBe('DELETE');
    expect(panel.listenToAgentSSE).not.toHaveBeenCalled();
    expect(panel.state.agentSessionId).toBeNull();
  });
});

describe('AIPanel page-scoped backend connection', () => {
  afterEach(() => {
    window.__SMARTPERFETTO_CONFIG__ = undefined;
    window.__SMARTPERFETTO_AUTH_SESSION__ = undefined;
    setBackendUploadState({state: 'idle'});
    localStorage.clear();
    sessionStorage.clear();
  });

  it('shows pending upload only while connecting and records one ready greeting', () => {
    localStorage.clear();
    sessionStorage.clear();
    resetAISharedState();
    const panel = createMutableTestPanel() as any;
    const source = {
      type: 'ARRAY_BUFFER',
      buffer: new ArrayBuffer(3),
      title: 'pending.trace',
    } as const;
    panel.trace = {
      traceInfo: {traceTitle: source.title, start: 0n, end: 10n, source},
      selection: {selection: {kind: 'empty'}},
    };
    panel.engine = {mode: 'WASM'};
    panel.postWindowHeartbeat = vi.fn();
    const sourceKey = backendUploadSourceKey(source);
    const identity = {
      sourceKey,
      backendIdentityKey: getBackendUploadIdentityKey(panel.state.settings.backendUrl, sourceKey),
    };
    setBackendUploadState({...identity, state: 'uploading'});
    panel.handleTraceChange();
    expect(panel.state.messages).toHaveLength(0);
    expect(findVNodesByClass(panel.view({attrs: {}}), 'ai-connecting-indicator')).toHaveLength(1);

    setBackendUploadState({...identity, state: 'ready', traceId: 'trace-ready'});
    expect(panel.state.backendTraceId).toBe('trace-ready');
    expect(panel.state.messages).toHaveLength(1);
    expect(panel.state.messages[0].content).toContain('Trace 已连接');
    expect(findVNodesByClass(panel.view({attrs: {}}), 'ai-connecting-indicator')).toHaveLength(0);
  });

  it('does not attach an OIDC upload candidate before the page connection is ready', () => {
    window.__SMARTPERFETTO_CONFIG__ = {oidcEnabled: true};
    window.__SMARTPERFETTO_AUTH_SESSION__ = {
      success: true,
      authenticated: true,
      authMode: 'oidc',
      status: 'ready',
      user: {id: 'user-a', email: 'user-a@example.test'},
      tenant: {id: 'tenant-a', name: 'Tenant A'},
      workspace: {id: 'workspace-a', name: 'Workspace A', kind: 'personal'},
      csrfToken: 'csrf-a',
    };
    const panel = createMutableTestPanel() as any;
    const source = {
      type: 'ARRAY_BUFFER',
      buffer: new Uint8Array([1, 2, 3]).buffer,
      fileName: 'current.trace',
    } as const;
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
        source,
      },
    };
    panel.engine = {mode: 'WASM'};
    panel.analysisBackendConnection = {
      getSnapshot: () => ({state: 'preparing'}),
      connectOidc: vi.fn(() => new Promise<void>(() => {})),
    };
    const sourceKey = backendUploadSourceKey(source as any);
    const backendIdentityKey = getBackendUploadIdentityKey(
      panel.state.settings.backendUrl,
      sourceKey,
    );
    setBackendUploadState({
      backendIdentityKey,
      uploadToken: 'upload-current',
      sourceKey,
      state: 'ready',
      traceId: 'backend-candidate',
      leaseId: 'lease-candidate',
      rpcTarget: {
        mode: 'backend-lease-proxy',
        targetOwner: 'smartperfetto-backend',
        leaseId: 'lease-candidate',
        statusUrl: 'http://backend/status',
        websocketUrl: 'ws://backend/websocket',
        heartbeatUrl: 'http://backend/heartbeat',
        credentials: 'include',
      },
    });

    panel.handleTraceChange();

    expect(panel.state.backendTraceId).toBeNull();
  });

  it('describes OIDC ready state as WASM Viewer plus page-scoped AI backend', () => {
    window.__SMARTPERFETTO_CONFIG__ = {oidcEnabled: true};
    const panel = createMutableTestPanel() as any;
    panel.analysisBackendConnection = {
      getSnapshot: () => ({
        state: 'ready',
        traceId: 'backend-ready',
        target: {
          mode: 'backend-lease-proxy',
          targetOwner: 'smartperfetto-backend',
          leaseMode: 'shared',
          statusUrl: 'http://backend/status',
          websocketUrl: 'ws://backend/websocket',
        },
      }),
    };

    panel.state.backendTraceId = 'backend-ready';
    panel.addRpcModeWelcomeMessage();

    const content = panel.state.messages.at(-1)?.content ?? '';
    expect(content).toContain('Viewer 仍使用 WASM');
    expect(content).toContain('当前页面独立的 AI 后端');
    expect(content).not.toContain('前后端共享同一个 trace_processor');
  });

  it('reports trace registration independently of model readiness', () => {
    const panel = createMutableTestPanel() as any;
    panel.serverStatus = {connected: true, configured: false};
    panel.state.backendTraceId = null;
    panel.addRpcModeWelcomeMessage();
    expect(panel.state.messages.at(-1).content).toContain('尚未确认连接');
    panel.state.backendTraceId = 'registered';
    panel.addRpcModeWelcomeMessage();
    const content = panel.state.messages.at(-1).content;
    expect(content).toContain('Trace 已连接');
    expect(content).not.toContain('可以开始分析');
    expect(content).not.toContain('AI 助手已就绪');
  });

  it('keeps full analysis disabled while an OIDC upload candidate is preparing', () => {
    window.__SMARTPERFETTO_CONFIG__ = {oidcEnabled: true};
    window.__SMARTPERFETTO_AUTH_SESSION__ = {
      success: true,
      authenticated: true,
      authMode: 'oidc',
      status: 'ready',
      user: {id: 'user-a', email: 'user-a@example.test'},
      tenant: {id: 'tenant-a', name: 'Tenant A'},
      workspace: {id: 'workspace-a', name: 'Workspace A', kind: 'personal'},
      csrfToken: 'csrf-a',
    };
    const panel = createMutableTestPanel() as any;
    const source = {
      type: 'ARRAY_BUFFER',
      buffer: new Uint8Array([1, 2, 3]).buffer,
      fileName: 'current.trace',
    } as const;
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
        source,
      },
      selection: {selection: {kind: 'empty'}},
    };
    panel.engine = {mode: 'WASM'};
    panel.state.analysisMode = 'full';
    panel.serverStatus = {connected: true};
    panel.analysisBackendConnection = {
      getSnapshot: () => ({state: 'preparing'}),
    };
    const sourceKey = backendUploadSourceKey(source as any);
    setBackendUploadState({
      backendIdentityKey: getBackendUploadIdentityKey(
        panel.state.settings.backendUrl,
        sourceKey,
      ),
      uploadToken: 'upload-preparing',
      sourceKey,
      state: 'uploading',
    });

    const tree = panel.view({attrs: {}} as any);
    const textarea = findVNodeById(tree, 'ai-input');

    expect(panel.state.backendTraceId).toBeNull();
    expect(findVNodesByClass(tree, 'ai-connecting-indicator')).toHaveLength(1);
    expect(findVNodesByClass(tree, 'ai-rpc-dialog')).toHaveLength(0);
    expect(textarea === undefined || textarea.attrs?.disabled === true).toBe(true);
  });


});

describe('AIPanel header tool panels', () => {
  it('distinguishes RPC loading from an AI backend attachment', () => {
    const panel = new AIPanel() as any;

    panel.state.backendTraceId = null;
    expect(panel.formatBackendTraceStatusTitle()).toBe(
      'Trace 已通过 RPC 加载；正在等待 AI 后端上传',
    );
    expect(panel.formatBackendTraceStatusTitle()).not.toContain('null');

    panel.state.backendTraceId = 'trace-123';
    expect(panel.formatBackendTraceStatusTitle()).toBe(
      'Trace 已附加到 AI 后端：trace-123',
    );
  });

  it('opens the dual-trace shell before a history trace is selected', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.currentTraceFingerprint = 'fingerprint-current';
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
    };
    panel.fetchAvailableTraces = vi.fn(async () => {});

    const header = panel.renderHeaderActions(true, true, true);
    findVNodeByTitle(
      header,
      uiText('打开双 Trace 工作区', 'Open dual-trace workspace'),
    ).attrs.onclick();

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: true,
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
      referenceTrace: null,
    });
    expect(panel.fetchAvailableTraces).toHaveBeenCalledTimes(1);
    expect(panel.state.showTracePicker).toBe(false);
  });

  it('does not open a new trace pair while a single-trace analysis is running', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.isLoading = true;

    const header = panel.renderHeaderActions(true, true, true);
    const button = findVNodeByTitle(
      header,
      uiText('打开双 Trace 工作区', 'Open dual-trace workspace'),
    );
    const newChatButton = findVNodeByTitle(
      header,
      uiText('新对话', 'New chat'),
    );
    const settingsButton = findVNodeByTitle(
      header,
      uiText(
        '分析运行中，设置保持只读',
        'Settings are read-only while analysis is running',
      ),
    );

    expect(button.attrs.disabled).toBe(true);
    expect(button.attrs.onclick).toBeUndefined();
    expect(newChatButton.attrs.disabled).toBe(true);
    expect(newChatButton.attrs.onclick).toBeUndefined();
    expect(settingsButton.attrs.disabled).toBe(true);
    expect(settingsButton.attrs.onclick).toBeUndefined();
    expect(panel.tracePairWorkspaceController.getState().open).toBe(false);
  });

  it('hard-blocks settings writes while analysis identity is locked', () => {
    const panel = createMutableTestPanel();
    const originalSettings = panel.state.settings;
    const saveSettings = vi.spyOn(sessionManager, 'saveSettings');
    panel.state.isLoading = true;

    panel.openSettings();
    panel.saveSettings({...originalSettings, backendUrl: 'http://other'});

    expect(panel.state.showSettings).toBe(false);
    expect(panel.state.settings).toBe(originalSettings);
    expect(saveSettings).not.toHaveBeenCalled();
    saveSettings.mockRestore();
  });

  it('does not silently rebind an HTTP RPC-only trace to a new backend', () => {
    const panel = createMutableTestPanel();
    const originalSettings = panel.state.settings;
    const saveSettings = vi.spyOn(sessionManager, 'saveSettings');
    panel.engine = {mode: 'HTTP_RPC'};
    panel.trace = {
      traceInfo: {
        traceTitle: 'rpc-only.trace',
        start: 0n,
        end: 10n,
        source: {type: 'HTTP_RPC'},
      },
    };

    panel.saveSettings({
      ...originalSettings,
      backendUrl: 'http://other-backend',
    });

    expect(panel.state.settings).toBe(originalSettings);
    expect(panel.state.retryError).toContain(
      uiText('无法安全迁移', 'cannot be migrated safely'),
    );
    expect(saveSettings).not.toHaveBeenCalled();
    saveSettings.mockRestore();
  });

  it('does not load another conversation while analysis is running', () => {
    const panel = createMutableTestPanel();
    panel.state.isLoading = true;
    const loadSession = vi.spyOn(sessionManager, 'loadSession');

    expect(panel.loadSession('history-session')).toBe(false);
    expect(loadSession).not.toHaveBeenCalled();

    loadSession.mockRestore();
  });

  it('reopens an existing locked pair while analysis is running', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.referenceTraceId = 'history-a';
    panel.state.referenceTraceName = 'history-a.pftrace';
    panel.state.isLoading = true;
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
    };
    panel.fetchAvailableTraces = vi.fn(async () => {});
    panel.tracePairWorkspaceController.open({
      scope: panel.getTracePairWorkspaceScope(),
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.pftrace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });
    panel.tracePairWorkspaceController.setSelectionLocked(true);
    panel.tracePairWorkspaceController.close();

    const header = panel.renderHeaderActions(true, true, true);
    const button = findVNodeByTitle(
      header,
      uiText('打开双 Trace 工作区', 'Open dual-trace workspace'),
    );
    expect(button.attrs.disabled).not.toBe(true);
    button.attrs.onclick();

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: true,
      selectionLocked: true,
      referenceTrace: {id: 'history-a'},
    });
  });

  it('keeps capture config mutually exclusive with Story and history panels', () => {
    const panel = new AIPanel() as any;
    panel.fetchAvailableTraces = vi.fn();

    panel.state.captureConfigSuggestion.visible = true;
    const header = panel.renderHeaderActions(true, true, true);
    findVNodeByTitle(
      header,
      uiText('场景还原', 'Scene Story'),
    ).attrs.onclick();

    expect(panel.state.showStorySidebar).toBe(true);
    expect(panel.state.captureConfigSuggestion.visible).toBe(false);

    panel.toggleCaptureConfigSuggestion();
    expect(panel.state.captureConfigSuggestion.visible).toBe(true);
    expect(panel.state.showStorySidebar).toBe(false);

    const headerWithCapture = panel.renderHeaderActions(true, true, true);
    findVNodeByTitle(
      headerWithCapture,
      uiText('历史对话', 'Chat history'),
    ).attrs.onclick();

    expect(panel.state.showSessionSidebar).toBe(true);
    expect(panel.state.captureConfigSuggestion.visible).toBe(false);
  });
});

describe('AIPanel /goto navigation', () => {
  it('renders all table source metadata chips', () => {
    const panel = new AIPanel() as unknown as TestAIPanel;

    const view = panel.renderTableSourceContext({
      ref: '表 9',
      title: 'Detailed Table',
      source: 'execute_sql',
      reason: 'why this table exists',
      meaning: 'what this table means',
      kind: 'table',
      rowCount: 42,
      phase: 'DataEnvelope.list',
      traceSide: 'reference',
      planPhaseId: 'phase-2',
      planPhaseTitle: 'Validate contention',
      planPhaseAttribution: 'inferred',
      sourceToolCallId: 'execute_sql_on:12:abcdef1234567890',
      evidenceRefId: 'data:sql_table:reference:trace:query:params',
    });

    const text = collectVNodeText(view);

    expect(text).toContain('表 9');
    expect(text).toContain('表格');
    expect(text).toContain('对比 Trace');
    expect(text).toContain('阶段 phase-2 · Validate contention');
    expect(text).toContain('阶段归因 inferred');
    expect(text).toContain('42 行');
    expect(text).toContain('工具');
    expect(text).toContain('证据');
    expect(text).toContain('execute_sql');
  });

  it('keeps rendered assistant content stable across unrelated redraws', () => {
    const panel = new AIPanel() as any;
    panel.renderMermaidInElement = vi.fn();
    const dom = document.createElement('div');
    const msg = {
      id: 'msg-1',
      role: 'assistant',
      content: '## 结论\n\n可以复制的分析结果。',
      timestamp: Date.now(),
    };

    panel.renderMessageContent(dom, msg);
    const heading = dom.querySelector('h2') as HTMLElement;
    heading.setAttribute('data-selection-anchor', 'kept');

    panel.renderMessageContent(dom, msg);

    expect(dom.querySelector('h2')?.getAttribute('data-selection-anchor')).toBe(
      'kept',
    );
  });

  it.each(['summary', 'metric'])('marks %s messages for a compact schema-driven type hierarchy', (kind) => {
    const panel = new AIPanel() as any;
    panel.renderMermaidInElement = vi.fn();
    const dom = document.createElement('div');
    const summaryMessage = {
      id: 'summary-msg',
      role: 'assistant',
      content: '## SQL Summary\n\n| 指标 | 数值 |\n| --- | ---: |\n| total_rows | 42 |',
      timestamp: Date.now(),
      sourceContext: {
        ref: '摘要 1',
        title: 'SQL Summary',
        source: 'execute_sql',
        reason: 'Summarize SQL output',
        meaning: 'Summary metrics',
        kind,
      },
    };

    panel.renderMessageContent(dom, summaryMessage);
    expect(dom.classList.contains('ai-message-content-summary')).toBe(true);

    panel.renderMessageContent(
      dom,
      {...summaryMessage, id: 'normal-msg', content: '## 普通结论', sourceContext: undefined},
    );
    expect(dom.classList.contains('ai-message-content-summary')).toBe(false);
  });

  it('copies any normal conversation message content', async () => {
    vi.useFakeTimers();
    const panel = new AIPanel() as any;
    panel.copyTextToClipboard = vi.fn(async () => true);
    const msg = {
      id: 'user-msg-1',
      role: 'user',
      content: '用户输入也应该可以复制',
      timestamp: Date.now(),
    };

    await panel.copyMessageContent(msg);

    expect(panel.copyTextToClipboard).toHaveBeenCalledWith(
      '用户输入也应该可以复制',
    );
    expect(panel.copiedMessageIds.has('user-msg-1')).toBe(true);

    vi.runOnlyPendingTimers();
    expect(panel.copiedMessageIds.has('user-msg-1')).toBe(false);
    vi.useRealTimers();
  });

  it('returns an error when jumpToTimestamp is called without trace context', () => {
    const panel = new AIPanel() as any;
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = panel.jumpToTimestamp(123n);

    expect(result).toEqual({
      ok: false,
      error: 'trace context is not available',
    });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('scrolls timeline window when jumpToTimestamp succeeds', () => {
    const panel = new AIPanel() as any;
    const scrollTo = vi.fn();
    panel.trace = {
      scrollTo,
      traceInfo: {
        start: 0n,
        end: 10000000n,
      },
    };

    const result = panel.jumpToTimestamp(1n);

    expect(result).toEqual({ok: true});
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const arg = ensureDefined(scrollTo.mock.calls[0])[0] as any;
    expect(arg.time.start).toBe(0n);
    expect(arg.time.end).toBe(5000001n);
  });

  it('returns failure when timestamp is outside trace range', () => {
    const panel = new AIPanel() as any;
    const scrollTo = vi.fn();
    panel.trace = {
      scrollTo,
      traceInfo: {
        start: 100n,
        end: 200n,
      },
    };

    const result = panel.jumpToTimestamp(300n);

    expect(result.ok).toBe(false);
    expect((result as any).error).toContain('outside trace range');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('reports failure message when goto navigation fails', async () => {
    const panel = new AIPanel() as any;
    panel.generateId = vi.fn(() => 'msg-id');
    panel.addMessage = vi.fn();
    panel.jumpToTimestamp = vi.fn(() => ({ok: false, error: 'boom'}));

    await panel.handleGotoCommand('123ns');

    expect(panel.jumpToTimestamp).toHaveBeenCalledWith(123n);
    expect(panel.addMessage).toHaveBeenCalledTimes(1);
    const message = panel.addMessage.mock.calls[0][0];
    expect(message.role).toBe('assistant');
    expect(message.content).toContain('无法跳转到时间戳 123ns');
    expect(message.content).toContain('boom');
  });

  it('reports success message when goto navigation succeeds', async () => {
    const panel = new AIPanel() as any;
    panel.generateId = vi.fn(() => 'msg-id');
    panel.addMessage = vi.fn();
    panel.jumpToTimestamp = vi.fn(() => ({ok: true}));

    await panel.handleGotoCommand('456');

    expect(panel.jumpToTimestamp).toHaveBeenCalledWith(456n);
    expect(panel.addMessage).toHaveBeenCalledTimes(1);
    const message = panel.addMessage.mock.calls[0][0];
    expect(message.role).toBe('assistant');
    expect(message.content).toBe('已跳转到时间戳 456ns。');
  });

  it('rejects invalid goto timestamp input', async () => {
    const panel = new AIPanel() as any;
    panel.generateId = vi.fn(() => 'msg-id');
    panel.addMessage = vi.fn();
    panel.jumpToTimestamp = vi.fn();

    await panel.handleGotoCommand('abc');

    expect(panel.jumpToTimestamp).not.toHaveBeenCalled();
    expect(panel.addMessage).toHaveBeenCalledTimes(1);
    const message = panel.addMessage.mock.calls[0][0];
    expect(message.content).toBe('无效时间戳：abc');
  });
});

describe('AIPanel teaching pipeline compatibility view', () => {
  it('passes visible window and selected slice context to backend request', async () => {
    const panel = new AIPanel() as any;
    panel.trace = {
      timeline: {
        visibleWindow: {
          toTimeSpan: () => ({start: 100n, end: 500n}),
        },
      },
      selection: {
        selection: {
          kind: 'track_event',
          trackUri: '/slice/42',
          eventId: 42,
          ts: 120n,
          dur: 16n,
        },
      },
      tracks: {getTrack: () => ({renderer: {rootTableName: 'slice'}})},
    };
    panel.engine = {};
    panel.querySliceCardInfo = vi.fn().mockResolvedValue({
      id: 42,
      ts: 120,
      dur: 16,
      durMs: 16 / 1e6,
      name: 'Choreographer#doFrame',
      threadName: 'main',
      processName: 'com.example.app',
      depth: 0,
      childCount: 0,
    });
    panel.updateSliceCard();
    await new Promise((resolve) => setTimeout(resolve, 0));
    panel.updateSliceCard();
    expect(collectVNodeText(panel.renderSliceCard())).toContain('Choreographer#doFrame');

    expect(panel.buildTeachingPipelineRequestContext()).toEqual({
      packageName: 'com.example.app',
      visibleWindow: {startTs: 100, endTs: 500},
      selectionContext: {
        kind: 'track_event',
        eventId: 42,
        ts: 120,
        dur: 16,
        name: 'Choreographer#doFrame',
        threadName: 'main',
        processName: 'com.example.app',
      },
    });

    // Display enrichment must never replace the actual selected interval.
    panel.state.sliceCardInfo.ts = 123;
    panel.state.sliceCardInfo.dur = 17;
    expect(panel.buildTeachingPipelineRequestContext().selectionContext).toMatchObject({
      ts: 120, dur: 16,
    });
  });

  it('keeps structured teaching results copyable as markdown evidence', () => {
    const panel = new AIPanel() as any;
    const markdown = panel.buildTeachingPipelineMarkdown(
      {
        success: true,
        detection: {
          primaryPipelineId: 'android_hwui',
          primaryConfidence: 0.91,
          candidates: [
            {id: 'android_hwui', confidence: 0.91},
            {id: 'compose', confidence: 0.67},
          ],
          features: [{name: 'webview', confidence: 0.74}],
        },
        observedFlow: {
          schemaVersion: 'v2',
          context: {
            packageName: 'com.example.app',
            timeRange: {startTs: 100, endTs: 900, source: 'selection'},
          },
          lanes: [
            {
              id: 'main',
              role: 'app',
              title: 'App main',
              threadName: 'main',
              confidence: 0.95,
              evidenceSource: 'slice',
            },
          ],
          events: [
            {
              id: 'evt-1',
              stage: 'app',
              name: 'Choreographer#doFrame',
              ts: 120,
              dur: 16000000,
              durMs: 16,
              threadName: 'main',
              processName: 'com.example.app',
            },
          ],
          dependencies: [
            {
              fromLaneId: 'main',
              toLaneId: 'render',
              relation: 'wakes_to',
              evidenceSource: 'thread_state_waker_id',
            },
          ],
          criticalTasks: [
            {
              id: 'task-1',
              kind: 'direct_wakeup',
              rootEventId: 'evt-1',
              rootLaneId: 'main',
              name: 'direct waker: Binder',
              ts: 110,
              dur: 1000000,
              durMs: 1,
              threadName: 'main',
              processName: 'com.example.app',
              waker: {
                threadName: 'Binder:123',
                processName: 'system_server',
                kind: 'thread',
              },
              evidenceSource: 'thread_state_waker_id',
            },
          ],
          completeness: {
            level: 'medium',
            missingSignals: ['present fence not available'],
          },
        },
        teaching: {
          title: 'HWUI 教学',
          summary: '基于已观测 slice 解释。',
          keySlices: ['Choreographer#doFrame'],
        },
      },
      {
        count: 1,
        skipped: 0,
        failed: 1,
        attempted: 2,
        missingPatterns: ['^RenderThread$'],
        pinnedTrackNames: ['com.example.app > main'],
      },
    );

    expect(markdown).toContain('当前 Trace 实际链路');
    expect(markdown).toContain('App main');
    expect(markdown).toContain('Choreographer#doFrame');
    expect(markdown).toContain('wakes_to');
    expect(markdown).toContain('Binder:123 / system_server');
    expect(markdown).toContain('present fence not available');
    expect(markdown).toContain('**候选类型**:');
    expect(markdown).not.toContain('**候选子路径**:');
    expect(markdown).toContain('未命中的 pattern：^RenderThread$');
    expect(markdown).toContain('已固定的轨道：com.example.app > main');
  });

  it('shows the Android 17 rendering type separately from the detected subpath', () => {
    const panel = new AIPanel() as any;
    const result = {
      success: true,
      detection: {
        primaryPipelineId: 'FLUTTER_SURFACEVIEW_IMPELLER',
        primaryRenderingTypeId: 'S10_FLUTTER',
        primaryConfidence: 0.93,
        renderingType: {
          id: 'S10_FLUTTER',
          docPath: 'rendering_pipelines/S10_flutter_type.md',
        },
        renderingTypeCandidates: [{id: 'S10_FLUTTER', confidence: 0.93}],
        relatedRenderingTypes: [
          {
            id: 'S06_MULTI_WINDOW',
            confidence: 0.72,
            docPath: 'rendering_pipelines/S06_multi_window_type.md',
          },
        ],
        candidates: [{id: 'FLUTTER_SURFACEVIEW_IMPELLER', confidence: 0.93}],
      },
      teaching: {
        title: 'Android Perfetto 系列 - App 出图类型 - Flutter 类型',
        summary: 'Flutter rendering.',
      },
    };
    const markdown = panel.buildTeachingPipelineMarkdown(result);
    const renderedSummary = JSON.stringify(
      panel.renderTeachingPipelineSummary(result),
    );

    expect(markdown).toContain('**出图类型**：`S10_FLUTTER`');
    expect(markdown).toContain(
      '**检测子路径**：`FLUTTER_SURFACEVIEW_IMPELLER`',
    );
    expect(markdown).toContain('**伴随出图类型**：S06_MULTI_WINDOW');
    expect(markdown).toContain('rendering_pipelines/S06_multi_window_type.md');
    expect(markdown).not.toContain(
      '**管线类型**: `FLUTTER_SURFACEVIEW_IMPELLER`',
    );
    expect(markdown).not.toContain('置信度');
    expect(renderedSummary).not.toContain('置信度');
    expect(renderedSummary).toContain('出图类型');
    expect(renderedSummary).toContain('S10_FLUTTER');
    expect(renderedSummary).toContain('检测子路径');
    expect(renderedSummary).toContain('伴随出图类型');
  });

  it('explains missing output evidence and retains observed events in teaching exports', () => {
    const panel = new AIPanel() as any;
    const result = {
      detection: {detected: false, primaryPipelineId: 'UNKNOWN', primaryConfidence: 0},
      observedFlow: {events: [{name: 'observed slice', stage: 'app', ts: 50}]},
    };
    const markdown = panel.buildTeachingPipelineMarkdown(result);
    expect(markdown).toContain('出图证据不足');
    expect(markdown).toContain('observed slice');
    expect(markdown).not.toContain('UNKNOWN');
    expect(JSON.stringify(panel.renderTeachingPipelineSummary(result))).toContain('出图证据不足');
  });

  it('returns explicit pin execution failure when trace context is absent', async () => {
    const panel = new AIPanel() as any;

    await expect(
      panel.pinTracksFromInstructions([
        {
          pattern: '^main$',
          matchBy: 'name',
          priority: 1,
          reason: 'test',
        },
      ]),
    ).resolves.toEqual({
      count: 0,
      skipped: 0,
      failed: 0,
      attempted: 1,
      missingPatterns: [],
      pinnedTrackNames: [],
      reason: 'trace context is not available',
    });
  });

  it('merges observed lane track hints into executable teaching pin instructions', () => {
    const panel = new AIPanel() as any;

    const instructions = panel.buildTeachingPinInstructions({
      success: true,
      detection: {
        primaryPipelineId: 'android_hwui',
        primaryConfidence: 0.9,
      },
      pinInstructions: [
        {
          pattern: '^RenderThread$',
          matchBy: 'name',
          priority: 1,
          reason: 'static render thread',
        },
      ],
      pinPlan: {
        status: 'planned',
        expectedTrackHints: [
          {
            matchBy: 'thread',
            pattern: 'main',
            processName: 'com.example.app',
            threadName: 'main',
            mainThreadOnly: true,
          },
          {
            matchBy: 'process',
            pattern: 'surfaceflinger',
            processName: 'surfaceflinger',
          },
        ],
      },
    });

    expect(instructions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          pattern: '^RenderThread$',
          matchBy: 'name',
          priority: 1,
        }),
        expect.objectContaining({
          pattern: '^main$',
          matchBy: 'name',
          mainThreadOnly: true,
          smartPin: true,
          activeProcessNames: ['com.example.app'],
        }),
        expect.objectContaining({
          pattern: 'surfaceflinger',
          matchBy: 'path',
          smartPin: true,
          activeProcessNames: ['surfaceflinger'],
        }),
      ]),
    );
  });
});

describe('AIPanel trace-pair session restore', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('restores a persisted zero-start pair when its baseline becomes the main viewer trace', () => {
    const persisted = new ConcreteTracePairWorkspaceController();
    persisted.open({
      scope: {key: 'zero-start', backendUrl: 'http://localhost:3000'},
    });
    persisted.setCatalog([
      {id: 'backend-baseline', filename: 'baseline.pftrace'},
      {id: 'backend-comparison', filename: 'comparison.pftrace'},
    ]);
    persisted.selectTrace({pane: 'first', traceId: 'backend-baseline'});
    persisted.selectTrace({pane: 'second', traceId: 'backend-comparison'});
    persistTracePairWorkspace(
      persisted.getState(),
      'http://localhost:3000',
    );

    const panel = createMutableTestPanel();
    panel.state.settings.backendUrl = 'http://localhost:3000';
    panel.state.backendTraceId = 'backend-baseline';
    panel.state.currentTraceFingerprint = 'fingerprint-baseline';
    panel.fetchAvailableTraces = vi.fn(async () => {});

    (panel as any).restorePersistedTracePairWorkspace();

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: true,
      currentTrace: {id: 'backend-baseline', filename: 'baseline.pftrace'},
      referenceTrace: {id: 'backend-comparison', filename: 'comparison.pftrace'},
    });
    expect(panel.state.referenceTraceId).toBe('backend-comparison');
    expect(panel.fetchAvailableTraces).toHaveBeenCalledTimes(1);
  });

  it('restores explicit raw trace comparison identity from local session metadata', () => {
    const session = sessionManager.createSession(
      'trace-a',
      'current.trace',
      'backend-current',
    );
    sessionManager.updateSession('trace-a', session.sessionId, {
      agentSessionId: 'agent-compare',
      type: 'comparison',
      tracePairBaselineBackendTraceId: 'history-baseline',
      tracePairBaselineTraceName: 'baseline.trace',
      referenceBackendTraceId: 'backend-reference',
      referenceTraceName: 'reference.trace',
      tracePairLayout: 'vertical',
      tracePairSplitPercent: 64,
      tracePairActiveTraceSide: 'reference',
    });

    const panel = new AIPanel() as any;
    panel.engine = {mode: 'HTTP_RPC'};
    panel.verifyBackendTrace = vi.fn();

    expect(panel.loadSession(session.sessionId)).toBe(true);

    expect(panel.state.referenceTraceId).toBe('backend-reference');
    expect(panel.state.tracePairBaselineTraceId).toBe('history-baseline');
    expect(panel.state.referenceTraceName).toBe('reference.trace');
    expect(panel.state.tracePairWorkspaceOpen).toBe(false);
    expect(panel.state.tracePairLayout).toBe('vertical');
    expect(panel.state.tracePairSplitPercent).toBe(64);
    expect(panel.state.isReferenceActive).toBe(true);
    expect(panel.state.agentSessionId).toBe('agent-compare');
    expect(panel.buildTracePairContext()).toMatchObject({
      layout: 'vertical',
      activeSide: 'bottom',
      workspaceOpen: false,
      panes: [
        expect.objectContaining({
          traceSide: 'current',
          traceId: 'history-baseline',
          traceName: 'baseline.trace',
        }),
        expect.objectContaining({
          traceSide: 'reference',
          traceId: 'backend-reference',
        }),
      ],
    });
  });

  it('drops agent continuation when comparison identity cannot be restored', () => {
    const session = sessionManager.createSession(
      'trace-a',
      'current.trace',
      'backend-current',
    );
    sessionManager.updateSession('trace-a', session.sessionId, {
      agentSessionId: 'agent-stale-compare',
      type: 'comparison',
      referenceBackendTraceId: undefined,
    });

    const panel = new AIPanel() as any;
    panel.engine = {mode: 'HTTP_RPC'};
    panel.verifyBackendTrace = vi.fn();

    expect(panel.loadSession(session.sessionId)).toBe(true);

    expect(panel.state.referenceTraceId).toBeNull();
    expect(panel.state.tracePairWorkspaceOpen).toBe(false);
    expect(panel.state.agentSessionId).toBeNull();
  });

  it('applies an explicitly loaded comparison session over the live pair', () => {
    const session = sessionManager.createSession(
      'trace-a',
      'current.trace',
      'backend-current',
    );
    sessionManager.updateSession('trace-a', session.sessionId, {
      agentSessionId: 'agent-b',
      type: 'comparison',
      referenceBackendTraceId: 'history-b',
      referenceTraceName: 'history-b.pftrace',
      tracePairLayout: 'vertical',
      tracePairSplitPercent: 64,
      tracePairCurrentPane: 'second',
    });

    const panel = createMutableTestPanel();
    panel.engine = {mode: 'HTTP_RPC'};
    panel.verifyBackendTrace = vi.fn();
    panel.state.backendTraceId = 'backend-current';
    panel.tracePairWorkspaceController.open({
      scope: panel.getTracePairWorkspaceScope(),
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.pftrace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });

    expect(panel.loadSession(session.sessionId)).toBe(true);

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      referenceTrace: {id: 'history-b', filename: 'history-b.pftrace'},
      currentPane: 'first',
      layout: 'vertical',
      splitPercent: 64,
    });
    expect(panel.state.agentSessionId).toBe('agent-b');
  });

  it('keeps the live pair when the panel auto-restores an older session', () => {
    const session = sessionManager.createSession(
      'trace-a',
      'current.trace',
      'backend-current',
    );
    sessionManager.updateSession('trace-a', session.sessionId, {
      agentSessionId: 'agent-a',
      type: 'comparison',
      referenceBackendTraceId: 'history-a',
      referenceTraceName: 'history-a.pftrace',
    });

    const panel = createMutableTestPanel();
    panel.engine = {mode: 'HTTP_RPC'};
    panel.verifyBackendTrace = vi.fn();
    panel.state.backendTraceId = 'backend-current';
    panel.tracePairWorkspaceController.open({
      scope: panel.getTracePairWorkspaceScope(),
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-b', filename: 'history-b.pftrace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-b',
    });

    expect(
      panel.loadSession(session.sessionId, {
        preserveLiveTracePair: true,
      }),
    ).toBe(true);

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: true,
      referenceTrace: {id: 'history-b', filename: 'history-b.pftrace'},
    });
    expect(panel.state.referenceTraceId).toBe('history-b');
    expect(panel.state.agentSessionId).toBeNull();
  });

  it('atomically loads a single session over the live comparison pair', () => {
    const session = sessionManager.createSession(
      'trace-a',
      'current.trace',
      'backend-current',
    );
    sessionManager.updateSession('trace-a', session.sessionId, {
      agentSessionId: 'agent-single',
      type: 'single',
    });

    const panel = createMutableTestPanel();
    panel.engine = {mode: 'HTTP_RPC'};
    panel.verifyBackendTrace = vi.fn();
    panel.state.backendTraceId = 'backend-current';
    panel.tracePairWorkspaceController.open({
      scope: panel.getTracePairWorkspaceScope(),
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.pftrace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });

    expect(panel.loadSession(session.sessionId)).toBe(true);

    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: false,
      referenceTrace: null,
    });
    expect(panel.state.referenceTraceId).toBeNull();
    expect(panel.buildTracePairContext()).toBeUndefined();
    expect(panel.state.agentSessionId).toBe('agent-single');
  });

  it('persists a canonical reference name without invalidating continuation', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.referenceTraceId = 'history-a';
    panel.state.referenceTraceName = 'history-a';
    panel.state.agentSessionId = 'agent-a';
    panel.saveCurrentSession = vi.fn();
    panel.tracePairWorkspaceController.open({
      scope: {key: 'workspace/current', backendUrl: 'http://localhost:3000'},
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });
    panel.syncTracePairStateFromController();
    panel.state.agentSessionId = 'agent-a';
    panel.saveCurrentSession.mockClear();

    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.pftrace'},
    ]);
    panel.syncTracePairStateFromController();

    expect(panel.state.referenceTraceName).toBe('history-a.pftrace');
    expect(panel.state.agentSessionId).toBe('agent-a');
    expect(panel.saveCurrentSession).toHaveBeenCalledTimes(1);
  });

  it('archives the outgoing pair before swapping and starts with a clean transcript', () => {
    const panel = new AIPanel() as any;
    const ctl = panel.tracePairWorkspaceController;
    panel.state.backendTraceId = 'page';
    panel.state.currentTraceFingerprint = 'pair-fingerprint';
    ctl.open({scope: panel.getTracePairWorkspaceScope(), currentTrace: {id: 'page', filename: 'page.trace'}});
    ctl.setCatalog([{id: 'other', filename: 'other.trace'}]);
    ctl.selectTrace({pane: 'second', traceId: 'other'});
    panel.syncTracePairStateFromController();
    const session = panel.createNewSession();
    panel.state.messages = [{id: 'question', role: 'user', content: 'Compare both', timestamp: Date.now()}];
    panel.subscribeToWorkspace();
    ctl.setLayout('vertical');
    expect(panel.state.currentSessionId).toBe(session.sessionId);
    ctl.swapTraces();
    expect(sessionManager.loadSession(session.sessionId)).toMatchObject({
      tracePairBaselineBackendTraceId: 'page', referenceBackendTraceId: 'other',
      messages: [expect.objectContaining({content: 'Compare both'})],
    });
    expect(panel.state.currentSessionId).not.toBe(session.sessionId);
    expect(panel.state.messages.some((m: {id: string}) => m.id === 'question')).toBe(false);
    expect(panel.state.referenceTraceId).toBe('page');
    panel.unsubscribeTracePairWorkspace();
  });

  it('invalidates continuation only when the semantic pair changes', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.referenceTraceId = 'history-a';
    panel.state.referenceTraceName = 'history-a.trace';
    panel.state.agentSessionId = 'agent-a';
    panel.state.agentRunId = 'run-a';
    panel.state.agentRequestId = 'request-a';
    panel.state.agentRunSequence = 4;
    panel.state.sseLastEventId = 27;
    panel.saveCurrentSession = vi.fn();
    panel.tracePairWorkspaceController.open({
      scope: {key: 'workspace/current', backendUrl: 'http://localhost:3000'},
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.trace'},
      {id: 'history-b', filename: 'history-b.trace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });
    panel.syncTracePairStateFromController();
    panel.state.agentSessionId = 'agent-a';
    panel.state.agentRunId = 'run-a';
    panel.state.agentRequestId = 'request-a';
    panel.state.agentRunSequence = 4;
    panel.state.sseLastEventId = 27;

    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });
    panel.syncTracePairStateFromController();
    expect(panel.state.agentSessionId).toBe('agent-a');

    panel.tracePairWorkspaceController.selectTrace({
      pane: 'first',
      traceId: 'history-b',
    });
    panel.syncTracePairStateFromController();
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.agentRunId).toBeNull();
    expect(panel.state.agentRequestId).toBeNull();
    expect(panel.state.agentRunSequence).toBe(0);
    expect(panel.state.sseLastEventId).toBeNull();
  });

  it.each(['TRACE_NOT_UPLOADED', 'REFERENCE_TRACE_NOT_UPLOADED'])(
    'keeps the host page usable when a selected pane is missing (%s)', async code => {
      const panel = new AIPanel() as any;
      panel.state.analysisMode = 'full';
      panel.state.backendTraceId = 'page';
      const ctl = panel.tracePairWorkspaceController;
      ctl.open({scope: panel.getTracePairWorkspaceScope(), currentTrace: {id: 'page', filename: 'page.trace'}});
      ctl.setCatalog([{id: 'a', filename: 'a.trace'}, {id: 'b', filename: 'b.trace'}]);
      ctl.selectTrace({pane: 'first', traceId: 'a'});
      ctl.selectTrace({pane: 'second', traceId: 'b'});
      panel.syncTracePairStateFromController();
      panel.ensureAgentSessionReady = vi.fn(async () => {});
      panel.captureSelectionContext = vi.fn(async () => null);
      panel.fetchBackend = vi.fn(async () => new Response(
        JSON.stringify({error: 'Trace not found in backend', code}), {status: 404},
      ));
      await panel.handleChatMessage('compare');
      expect(panel.fetchBackend).toHaveBeenCalled();
      expect(panel.state.backendTraceId).toBe('page');
      expect(ctl.getState().selectionLocked).toBe(false);
      ctl.selectTrace({pane: 'second', traceId: 'page'});
      expect(panel.analysisTraces()).toMatchObject({traceId: 'a', referenceTraceId: 'page'});
    },
  );

  it('sends live dual-trace workspace context with analysis requests', async () => {
    const panel = new AIPanel() as any;
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.state.currentTraceFingerprint = 'fingerprint-current';
    panel.state.referenceTraceId = 'backend-reference';
    panel.state.referenceTraceName = 'reference.trace';
    panel.tracePairWorkspaceController.open({
      scope: {key: 'workspace/current', backendUrl: 'http://localhost:3000'},
      currentTrace: {
        id: 'backend-current',
        filename: 'current.trace',
        fingerprint: 'fingerprint-current',
      },
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-baseline', filename: 'baseline.trace'},
      {id: 'history-comparison', filename: 'comparison.trace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-comparison',
    });
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'first',
      traceId: 'history-baseline',
    });
    panel.tracePairWorkspaceController.setLayout('vertical');
    panel.tracePairWorkspaceController.setSplitPercent(66);
    panel.tracePairWorkspaceController.toggleMaximized('reference');
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {
        removeNote: vi.fn(),
      },
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.saveCurrentSession = vi.fn();
    const fetchBackend = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            success: true,
            sessionId: 'agent-session',
            isNewSession: true,
          }),
          {
            status: 200,
            headers: {'x-request-id': 'request-1'},
          },
        ),
    );
    panel.fetchBackend = fetchBackend;

    await panel.handleChatMessage('对比上方和下方 Trace 的启动速度差异');

    expect(fetchBackend).toHaveBeenCalledTimes(1);
    const init = ensureDefined(fetchBackend.mock.calls[0])[1];
    const requestBody = JSON.parse(String(init?.body));
    expect(requestBody).toMatchObject({
      query: '对比上方和下方 Trace 的启动速度差异',
      traceId: 'history-baseline',
      referenceTraceId: 'history-comparison',
      options: {
        tracePairContext: {
          schemaVersion: 1,
          layout: 'vertical',
          primarySide: 'top',
          referenceSide: 'bottom',
          activeSide: 'bottom',
          workspaceOpen: true,
          splitPercent: 66,
          maximizedTraceSide: 'reference',
          panes: [
            {
              side: 'top',
              traceSide: 'current',
              traceId: 'history-baseline',
              traceName: 'baseline.trace',
              active: false,
              visualState: 'context_only',
            },
            {
              side: 'bottom',
              traceSide: 'reference',
              traceId: 'history-comparison',
              traceName: 'comparison.trace',
              active: true,
              visualState: 'live',
            },
          ],
        },
      },
    });
    expect(requestBody.options.tracePairContext.aliases).toMatchObject({
      baseline: 'current',
      comparison: 'reference',
      上方: 'current',
      上边: 'current',
      下方: 'reference',
      下边: 'reference',
      top: 'current',
      bottom: 'reference',
    });
    expect(panel.listenToAgentSSE).toHaveBeenCalledWith('agent-session');
  });

  it('cancels a session that arrives after stop was requested', async () => {
    const panel = createMutableTestPanel();
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {
        removeNote: vi.fn(),
      },
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.saveCurrentSession = vi.fn();
    let resolveAnalyze: ((response: Response) => void) | undefined;
    const analyzeResponse = new Promise<Response>((resolve) => {
      resolveAnalyze = resolve;
    });
    const fetchBackend = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/analyze')) return analyzeResponse;
      return new Response(
        JSON.stringify({
          success: true,
          sessionId: 'agent-late',
          runId: 'run-late',
          status: 'cancelled',
          outcome: 'cancelled',
          reason: 'Analysis cancelled by user',
        }),
        {status: 200},
      );
    });
    panel.fetchBackend = fetchBackend;

    const analysisPromise = panel.handleChatMessage('compare traces');
    await vi.waitFor(() => expect(fetchBackend).toHaveBeenCalledTimes(1));
    updateFloatingState({
      mode: 'sidebar',
      sidebar: {collapsed: false},
    });
    switchFloatingMode('tab');
    expect(getFloatingState().mode).toBe('sidebar');
    expect(getFloatingState().sidebar.collapsed).toBe(true);
    toggleSidebarCollapsedWithTransientState();
    expect(getFloatingState().sidebar.collapsed).toBe(false);
    const cancellationPromise = panel.cancelAnalysis();
    resolveAnalyze?.(
      new Response(
        JSON.stringify({
          success: true,
          sessionId: 'agent-late',
          runId: 'run-late',
          isNewSession: true,
        }),
        {status: 200},
      ),
    );

    await Promise.all([analysisPromise, cancellationPromise]);

    expect(fetchBackend).toHaveBeenCalledTimes(3);
    expect(ensureDefined(fetchBackend.mock.calls[1])[0]).toContain('/agent-late/cancel');
    expect(JSON.parse(String(ensureDefined(fetchBackend.mock.calls[1])[1]?.body))).toEqual({
      runId: 'run-late',
    });
    expect(ensureDefined(fetchBackend.mock.calls[2])[0]).toContain('/agent-late');
    expect(ensureDefined(fetchBackend.mock.calls[2])[1]?.method).toBe('DELETE');
    expect(panel.listenToAgentSSE).not.toHaveBeenCalled();
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.isLoading).toBe(false);
    expect(getAISharedState().status).toBe('cancelled');
    expect(
      panel.state.messages.filter(
        (message: {content: string}) => message.content === '分析已取消。',
      ),
    ).toHaveLength(1);
  });

  it('waits for the new run identity before stopping a continued session', async () => {
    const panel = createMutableTestPanel();
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.state.agentSessionId = 'agent-existing';
    panel.state.agentRunId = 'run-completed';
    panel.state.messages.push({
      id: 'prior-progress',
      role: 'assistant',
      content: '上一轮有效进度证据',
      timestamp: 1,
      flowTag: 'streaming_flow',
    });
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {
        removeNote: vi.fn(),
      },
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.saveCurrentSession = vi.fn();
    let resolveAnalyze: ((response: Response) => void) | undefined;
    const analyzeResponse = new Promise<Response>((resolve) => {
      resolveAnalyze = resolve;
    });
    const fetchBackend = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/analyze')) return analyzeResponse;
      return new Response(
        JSON.stringify({
          success: true,
          sessionId: 'agent-existing',
          runId: 'run-current',
          status: 'cancelled',
          outcome: 'cancelled',
          reason: 'Analysis cancelled by user',
        }),
        {status: 200},
      );
    });
    panel.fetchBackend = fetchBackend;

    const analysisPromise = panel.handleChatMessage('continued analysis');
    await vi.waitFor(() => expect(fetchBackend).toHaveBeenCalledTimes(1));
    const continuationBody = JSON.parse(String(ensureDefined(fetchBackend.mock.calls[0])[1]?.body));
    expect(continuationBody.sessionId).toBe('agent-existing');
    expect(continuationBody.options.analysisMode).toBe('full');

    const cancellationPromise = panel.cancelAnalysis();
    expect(fetchBackend).toHaveBeenCalledTimes(1);
    expect(panel.state.isLoading).toBe(true);

    resolveAnalyze?.(
      new Response(
        JSON.stringify({
          success: true,
          sessionId: 'agent-existing',
          runId: 'run-current',
          isNewSession: false,
        }),
        {status: 200},
      ),
    );
    await Promise.all([analysisPromise, cancellationPromise]);

    expect(fetchBackend).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(ensureDefined(fetchBackend.mock.calls[1])[1]?.body))).toEqual({
      runId: 'run-current',
    });
    expect(ensureDefined(fetchBackend.mock.calls[2])[0]).toContain('/agent-existing');
    expect(ensureDefined(fetchBackend.mock.calls[2])[1]?.method).toBe('DELETE');
    expect(
      panel.state.messages.find(
        (message: {id: string}) => message.id === 'prior-progress',
      )?.content,
    ).toBe('上一轮有效进度证据');
    expect(
      panel.state.messages.filter(
        (message: {content: string}) => message.content === '分析已取消。',
      ),
    ).toHaveLength(1);
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.agentRunId).toBeNull();
  });

  it('sends the established run identity when stopping an active SSE run', async () => {
    const panel = createMutableTestPanel();
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {
        removeNote: vi.fn(),
      },
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.saveCurrentSession = vi.fn();
    let finishSse: (() => void) | undefined;
    panel.listenToAgentSSE = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSse = resolve;
        }),
    );
    const fetchBackend = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/analyze')) {
        return new Response(
          JSON.stringify({
            success: true,
            sessionId: 'agent-running',
            runId: 'run-running',
            isNewSession: true,
          }),
          {status: 200},
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          sessionId: 'agent-running',
          runId: 'run-running',
          status: 'cancelled',
          outcome: 'cancelled',
          reason: 'Analysis cancelled by user',
        }),
        {status: 200},
      );
    });
    panel.fetchBackend = fetchBackend;

    const analysisPromise = panel.handleChatMessage('active analysis');
    await vi.waitFor(() =>
      expect(panel.listenToAgentSSE).toHaveBeenCalledOnce(),
    );

    const cancellationPromise = panel.cancelAnalysis();
    await vi.waitFor(() => expect(fetchBackend).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(ensureDefined(fetchBackend.mock.calls[1])[1]?.body))).toEqual({
      runId: 'run-running',
    });

    finishSse?.();
    await Promise.all([analysisPromise, cancellationPromise]);
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.agentRunId).toBeNull();
  });

  it('sends the established run identity when Story cancels an agent analysis', async () => {
    const panel = createMutableTestPanel();
    panel.state.analysisMode = 'full';
    panel.state.agentSessionId = 'agent-story';
    panel.state.agentRunId = 'run-story';
    panel.state.storyState.status = 'running';
    panel.state.storyState.analysisId = 'agent-story';
    panel.state.isLoading = true;
    panel.saveCurrentSession = vi.fn();
    panel.fetchBackend = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            sessionId: 'agent-story',
            runId: 'run-story',
            status: 'cancelled',
            outcome: 'cancelled',
            reason: 'Analysis cancelled by user',
          }),
          {status: 200},
        ),
    );

    await panel.handleStoryCancel();

    expect(panel.fetchBackend).toHaveBeenCalledTimes(2);
    expect(ensureDefined(panel.fetchBackend.mock.calls[0])[0]).toContain(
      '/agent-story/cancel',
    );
    expect(
      JSON.parse(String(ensureDefined(panel.fetchBackend.mock.calls[0])[1]?.body)),
    ).toEqual({
      runId: 'run-story',
    });
    expect(ensureDefined(panel.fetchBackend.mock.calls[1])[0]).toContain('/agent-story');
    expect(ensureDefined(panel.fetchBackend.mock.calls[1])[1]?.method).toBe('DELETE');
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.agentRunId).toBeNull();
    expect(getAISharedState().status).toBe('cancelled');
  });

  it('does not reconnect an empty session when a pre-session stop fails', async () => {
    const panel = createMutableTestPanel();
    panel.state.analysisMode = 'full';
    panel.state.backendTraceId = 'backend-current';
    panel.state.agentSessionId = '';
    panel.trace = {
      traceInfo: {
        traceTitle: 'current.trace',
        start: 0n,
        end: 10n,
      },
      notes: {
        removeNote: vi.fn(),
      },
    };
    panel.ensureAgentSessionReady = vi.fn(async () => {});
    panel.captureSelectionContext = vi.fn(async () => null);
    panel.listenToAgentSSE = vi.fn(async () => {});
    panel.saveCurrentSession = vi.fn();
    let rejectAnalyze: ((error: Error) => void) | undefined;
    panel.fetchBackend = vi.fn(
      async () =>
        new Promise<Response>((_resolve, reject) => {
          rejectAnalyze = reject;
        }),
    );

    const analysisPromise = panel.handleChatMessage('compare traces');
    await vi.waitFor(() => expect(panel.fetchBackend).toHaveBeenCalledTimes(1));
    await panel.cancelAnalysis();
    rejectAnalyze?.(new Error('network unavailable'));
    await analysisPromise;

    expect(panel.listenToAgentSSE).not.toHaveBeenCalled();
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.isLoading).toBe(false);
    expect(getAISharedState().status).toBe('error');
  });

  it('keeps a running comparison intact when semantic exit is requested', () => {
    const panel = createMutableTestPanel();
    panel.state.backendTraceId = 'backend-current';
    panel.state.referenceTraceId = 'history-a';
    panel.state.referenceTraceName = 'history-a.pftrace';
    panel.state.agentSessionId = 'agent-running';
    panel.state.agentRunId = 'run-running';
    panel.state.agentRequestId = 'request-running';
    panel.state.agentRunSequence = 3;
    panel.state.isLoading = true;
    panel.saveCurrentSession = vi.fn();
    panel.tracePairWorkspaceController.open({
      scope: {key: 'workspace/current', backendUrl: 'http://localhost:3000'},
      currentTrace: {id: 'backend-current', filename: 'current.trace'},
    });
    panel.tracePairWorkspaceController.setCatalog([
      {id: 'history-a', filename: 'history-a.pftrace'},
    ]);
    panel.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: 'history-a',
    });
    panel.tracePairWorkspaceController.setSelectionLocked(true);
    const messageCount = panel.state.messages.length;

    panel.exitComparisonMode();

    expect(panel.state.referenceTraceId).toBe('history-a');
    expect(panel.state.agentSessionId).toBe('agent-running');
    expect(panel.state.agentRunId).toBe('run-running');
    expect(panel.state.agentRequestId).toBe('request-running');
    expect(panel.state.agentRunSequence).toBe(3);
    expect(panel.state.messages).toHaveLength(messageCount);
    expect(panel.tracePairWorkspaceController.getState()).toMatchObject({
      open: true,
      selectionLocked: true,
      referenceTrace: {id: 'history-a'},
    });
    expect(panel.saveCurrentSession).not.toHaveBeenCalled();
  });
});

describe('AIPanel trace chat history', () => {
  beforeEach(() => {
    localStorage.clear();
    clearConversationRuntimeIdentities();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearConversationRuntimeIdentities();
    localStorage.clear();
  });

  function openPanel() {
    const panel = new AIPanel() as any;
    panel.scrollToBottom = vi.fn();
    panel.state.backendTraceId = 'live-trace';
    panel.state.currentTraceFingerprint = 'recording';
    panel.createNewSession();
    return panel;
  }

  it.each(['header', 'sidebar'])('archives the chat before the %s starts a new one', (entry) => {
    const panel = openPanel();
    const previous = panel.state.currentSessionId;
    const backendUrl = panel.state.settings.backendUrl;
    saveConversationStore({backendUrl, sessionId: 'previous-chat', messages: [], updatedAt: 1});
    panel.addMessage({id: 'q', role: 'user', content: 'Why was startup slow?', timestamp: 1});
    panel.addMessage({id: 'a', role: 'assistant', content: 'Startup answer', timestamp: 2});
    panel.state.bookmarks = [{id: 'mark'}];
    panel.state.pinnedResults = [{id: 'pin'}];
    panel.state.latestAnalysisSnapshot = {id: 'snapshot'};
    panel.state.agentSessionId = 'previous-analysis';
    const remove = vi.spyOn(panel, 'deleteBackendSessionBestEffort');
    const button = entry === 'header'
      ? findVNodeByTitle(panel.renderHeaderActions(true, true), '新对话')
      : findVNodeByTitle(panel.renderSessionSidebar(panel.getCurrentTraceSessions()), '新建对话');
    button.attrs.onclick();
    vi.advanceTimersByTime(500);

    expect(panel.state.currentSessionId).not.toBe(previous);
    expect(remove).not.toHaveBeenCalled();
    expect(panel.state.agentSessionId).toBeNull();
    expect(panel.state.backendTraceId).toBe('live-trace');
    expect(loadConversationStoreForUpdate(backendUrl).sessionId).toBeUndefined();
    expect(sessionManager.loadSession(previous)).toMatchObject({
      messages: [{id: 'q'}, {id: 'a'}],
      agentSessionId: 'previous-analysis',
      bookmarks: [{id: 'mark'}], pinnedResults: [{id: 'pin'}],
      latestAnalysisSnapshot: {id: 'snapshot'},
    });
    expect(panel.getCurrentSession()).toMatchObject({
      messages: [{role: 'assistant'}], bookmarks: [], pinnedResults: [],
    });
    expect(panel.getCurrentSession().latestAnalysisSnapshot).toBeUndefined();
    const sidebar = panel.renderSessionSidebar(panel.getCurrentTraceSessions());
    expect(findVNodeByTitle(sidebar, 'Why was startup slow?')).toBeDefined();
  });

  it('omits welcome-only rows while preserving older untagged history', () => {
    const panel = openPanel();
    const old = sessionManager.createSession('recording', 'trace');
    sessionManager.updateSession('recording', old.sessionId, {
      messages: [{id: 'a', role: 'assistant', content: 'Saved answer', timestamp: 1}],
    });
    panel.addRpcModeWelcomeMessage();
    panel.startFreshChat('new');
    const sidebar = panel.renderSessionSidebar(panel.getCurrentTraceSessions());
    expect(findVNodesByClass(sidebar, 'ai-session-sidebar-item')).toHaveLength(2);
    expect(sessionManager.loadSession(old.sessionId)?.messages[0]?.content).toBe('Saved answer');
  });

  it('restores the last selected chat when saves share a millisecond', () => {
    const panel = openPanel();
    const first = panel.state.currentSessionId;
    panel.addMessage({id: 'q', role: 'user', content: 'Earlier chat', timestamp: Date.now()});
    panel.startFreshChat('new');
    const second = panel.state.currentSessionId;
    expect(sessionManager.loadSession(first)?.lastActiveAt).toBe(
      sessionManager.loadSession(second)?.lastActiveAt,
    );

    function reopen() {
      const next = new AIPanel() as any;
      next.getTraceFingerprint = () => 'recording';
      next.state.backendTraceId = 'live-trace';
      next.handleTraceChange();
      return next;
    }

    const restored = reopen();
    expect(restored.state.currentSessionId).toBe(second);
    const sidebar = restored.renderSessionSidebar(restored.getCurrentTraceSessions());
    findVNodeByTitle(sidebar, 'Earlier chat').attrs.onclick();
    expect(reopen().state.currentSessionId).toBe(first);
  });

  it('saves the outgoing turn and isolates the selected chat from a late restore', async () => {
    const panel = openPanel();
    const currentId = panel.state.currentSessionId;
    const history = sessionManager.createSession('recording', 'trace');
    sessionManager.updateSession('recording', history.sessionId, {
      messages: [{id: 'old', role: 'user', content: 'Older question', timestamp: 1}],
    });
    const backendUrl = panel.state.settings.backendUrl;
    saveConversationStore({backendUrl, sessionId: 'outgoing', messages: [], updatedAt: 1});
    const response = defer<Response>();
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(response);
    const pending = panel.hydrateConversationHistory();
    panel.addMessage({id: 'latest', role: 'user', content: 'Last question', timestamp: 2});
    const sidebar = panel.renderSessionSidebar(panel.getCurrentTraceSessions());
    findVNodeByTitle(sidebar, 'Older question').attrs.onclick();
    response.resolve(new Response(JSON.stringify({success: true, sessionId: 'outgoing', status: 'idle',
      traceContext: {kind: 'none'}, historyOmittedMessages: 0,
      history: [{role: 'user', content: 'Not for this chat'}]})));
    await expect(pending).rejects.toThrow('invalidated');
    await panel.hydrateConversationHistory();
    vi.advanceTimersByTime(500);

    expect(sessionManager.loadSession(currentId)?.messages).toMatchObject([{id: 'latest'}]);
    expect(panel.state.backendTraceId).toBe('live-trace');
    expect(panel.state.messages).toMatchObject([{id: 'old'}]);
    expect(loadConversationStoreForUpdate(backendUrl).sessionId).toBeUndefined();
  });

  it('persists a pending turn when the panel closes before the debounce', () => {
    const panel = openPanel();
    panel.addMessage({id: 'last', role: 'user', content: 'Last question', timestamp: 2});
    panel.onremove();
    expect(panel.getCurrentSession().messages).toMatchObject([{id: 'last'}]);
    expect(panel.saveSessionTimer).toBeNull();
  });

  it('keeps the stored trace pair and agent intact when reading history offline', () => {
    const panel = openPanel();
    panel.state.backendTraceId = null;
    const saved = sessionManager.createSession('recording', 'trace', 'saved-trace');
    const pair = {type: 'comparison' as const, agentSessionId: 'agent', referenceBackendTraceId: 'ref'};
    sessionManager.updateSession('recording', saved.sessionId, pair);
    const remove = vi.spyOn(panel, 'deleteBackendSessionBestEffort');
    expect(panel.loadSession(saved.sessionId, {fromHistory: true})).toBe(true);
    expect(panel.state.backendTraceId).toBeNull();
    expect(panel.state.agentSessionId).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(sessionManager.loadSession(saved.sessionId)).toMatchObject({...pair, backendTraceId: 'saved-trace'});
  });

  it('does not create a session under an unknown trace', () => {
    const panel = new AIPanel() as any;
    panel.scrollToBottom = vi.fn();
    findVNodeByTitle(panel.renderHeaderActions(false, false), '新对话').attrs.onclick();
    expect(panel.state.currentSessionId).toBeNull();
    expect(sessionManager.loadSessionsStorage().byTrace).toEqual({});
  });

  it('keeps explicit /clear distinct from archiving a new chat', async () => {
    const panel = openPanel();
    panel.addMessage({id: 'q', role: 'user', content: 'Please clear', timestamp: 1});
    await panel.handleCommand('/clear');
    vi.advanceTimersByTime(500);
    expect(panel.getCurrentTraceSessions()).toHaveLength(1);
    expect(panel.getCurrentSession().messages).toMatchObject([{role: 'assistant'}]);
  });
});

describe('AIPanel authority-aware disposal', () => {
  function installOidcSession(userId: string, workspaceId: string): void {
    window.__SMARTPERFETTO_CONFIG__ = {oidcEnabled: true};
    window.__SMARTPERFETTO_AUTH_SESSION__ = {
      success: true,
      authenticated: true,
      authMode: 'oidc',
      status: 'ready',
      user: {id: userId, email: `${userId}@example.test`},
      tenant: {id: 'tenant-a', name: 'Tenant A'},
      workspace: {id: workspaceId, name: workspaceId, kind: 'personal'},
    };
  }

  afterEach(() => {
    window.__SMARTPERFETTO_CONFIG__ = undefined;
    window.__SMARTPERFETTO_AUTH_SESSION__ = undefined;
    vi.restoreAllMocks();
  });

  it('flushes the pending session when the mounted authority is unchanged', () => {
    installOidcSession('user-a', 'workspace-a');
    const panel = new AIPanel() as any;
    panel.mountedOidcAuthorityKey = panel.currentOidcAuthorityKey();
    const flush = vi.spyOn(panel, 'flushSessionSave').mockImplementation(() => {});

    panel.onremove();

    expect(flush).toHaveBeenCalledOnce();
  });

  it('does not flush old panel state after switching user and workspace', () => {
    installOidcSession('user-a', 'workspace-a');
    const panel = new AIPanel() as any;
    panel.mountedOidcAuthorityKey = panel.currentOidcAuthorityKey();
    const flush = vi.spyOn(panel, 'flushSessionSave').mockImplementation(() => {});

    installOidcSession('user-b', 'workspace-b');
    panel.onremove();

    expect(flush).not.toHaveBeenCalled();
  });
});

describe('AIPanel conversation restoration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearConversationRuntimeIdentities();
    saveConversationStore({backendUrl: 'http://restoration-backend', sessionId: 'saved-chat',
      updatedAt: 1, messages: [{id: 'old-local-answer', role: 'assistant', content: 'cached private answer', timestamp: 1, privateContent: true}]});
    clearConversationRuntimeIdentities();
  });

  afterEach(() => {
    clearConversationRuntimeIdentities();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function restoredSnapshot(overrides: Record<string, unknown> = {}): Response {
    return new Response(JSON.stringify({success: true, sessionId: 'saved-chat', status: 'idle',
      traceContext: {kind: 'none'}, historyOmittedMessages: 0,
      history: [{role: 'assistant', content: 'authorized restored answer', sourceDerived: true, turnId: 'old-run',
        turn: {id: 'old-run', turnIndex: 0, partial: true, completionStatus: 'incomplete',
          terminationReason: 'turn_limit', uncertainties: ['missing scheduler evidence'], nextSteps: [], evidence: []}}],
      ...overrides,
    }), {status: 200});
  }

  function panelForRestore(): any {
    const panel = new AIPanel() as any;
    panel.state.settings.backendUrl = 'http://restoration-backend';
    panel.state.analysisMode = 'conversation';
    panel.state.backendTraceId = null;
    panel.addMessage = vi.fn((message: any) => { panel.state.messages.push(message); });
    return panel;
  }

  it('hydrates an authorized partial answer with its completeness notice', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(restoredSnapshot());
    const panel = panelForRestore();
    const local = sessionManager.createSession('trace', 'trace');
    expect(panel.loadSession(local.sessionId, {preserveLiveTracePair: true})).toBe(true);
    await panel.hydrateConversationHistory();
    expect(String(ensureDefined(fetch.mock.calls[0])[0])).toContain('/conversation/saved-chat');
    const answer = panel.state.messages.find((message: any) => message.content.includes('authorized restored answer'));
    expect(answer).toMatchObject({privateContent: true});
    expect(answer.content).toContain('结果完整性提示');
    expect(answer.content).toContain('missing scheduler evidence');
    expect(loadConversationStore('http://restoration-backend').sessionId).toBe('saved-chat');
  });

  it('rejects a late restoration after the panel switches backend', async () => {
    let resolve!: (response: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    const panel = panelForRestore();
    const restore = panel.hydrateConversationHistory();
    panel.state.settings.backendUrl = 'http://other-backend';
    resolve(restoredSnapshot());
    await expect(restore).rejects.toThrow('invalidated');
    expect(panel.state.messages.some((message: any) => message.content.includes('authorized restored answer'))).toBe(false);
    expect(loadConversationStore('http://other-backend').conversationId).toBeUndefined();
  });

  it.each(['credential', 'trace'])('reauthorizes and sends after %s changes during a pending GET', async (change) => {
    let finishOld!: (response: Response) => void;
    let finishNew!: (response: Response) => void;
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise<Response>(done => { finishOld = done; }))
      .mockImplementationOnce(() => new Promise<Response>(done => { finishNew = done; }))
      .mockResolvedValueOnce(new Response(JSON.stringify({sessionId: 'saved-chat', runId: 'next-run',
        isNewSession: false, traceContextAttached: change === 'trace'}), {status: 202}))
      .mockResolvedValueOnce(new Response('event: run_completed\ndata: {"outcome":{"kind":"answered","message":"next answer"}}\n\n', {status: 200}));
    const panel = panelForRestore();
    panel.state.settings.backendApiKey = 'old-test-key';
    const oldRestore = panel.hydrateConversationHistory();
    if (change === 'credential') {
      vi.spyOn(panel, 'flushSessionSave').mockImplementation(() => {});
      vi.spyOn(panel, 'retireBackendAgentSession').mockImplementation(() => {});
      vi.spyOn(panel, 'initBackendStatus').mockImplementation(() => {});
      vi.spyOn(panel, 'refreshApplicationUpdateStatus').mockImplementation(() => {});
      panel.saveSettings({...panel.state.settings, backendApiKey: 'new-test-key'});
    } else {
      panel.state.backendTraceId = 'current-trace';
    }
    const newRestore = panel.hydrateConversationHistory();
    expect(newRestore).not.toBe(oldRestore);
    expect(fetch).toHaveBeenCalledTimes(2);
    finishOld(restoredSnapshot());
    await expect(oldRestore).rejects.toThrow('invalidated');
    expect(panel.conversationRestorePromise).toBe(newRestore);
    finishNew(restoredSnapshot({traceContext: change === 'trace'
      ? {kind: 'attached', traceId: 'current-trace'} : {kind: 'none'}}));
    await newRestore;
    await panel.handleConversationMessage('continue the restored question');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(new Headers(ensureDefined(fetch.mock.calls[1])[1]?.headers).get('x-api-key'))
      .toBe(change === 'credential' ? 'new-test-key' : 'old-test-key');
    expect(JSON.parse(String(ensureDefined(fetch.mock.calls[2])[1]?.body))).toMatchObject({sessionId: 'saved-chat'});
    expect(loadConversationStoreForUpdate('http://restoration-backend').messages.some(message =>
      message.content === 'authorized restored answer' && message.turn?.partial === true)).toBe(true);
    expect(loadConversationStore('http://restoration-backend').messages.some(message =>
      message.content === 'authorized restored answer')).toBe(false);
  });

  it('resubscribes an authorized active run without posting a replacement turn', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(new ReadableStream<Uint8Array>({start(controller) { stream = controller; }}), {status: 200});
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(restoredSnapshot({activeRunId: 'active-run', history: [
        {role: 'user', content: 'active question', turnId: 'active-run'},
      ]}))
      .mockResolvedValueOnce(response);
    const panel = panelForRestore();
    await panel.hydrateConversationHistory();
    expect(panel.activeConversationRun?.runId).toBe('active-run');
    expect(panel.state.isLoading).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(ensureDefined(fetch.mock.calls[1])[0])).toContain('/conversation/saved-chat/stream?runId=active-run');
    expect(fetch.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
    stream.enqueue(new TextEncoder().encode('event: run_completed\ndata: {"outcome":{"kind":"answered","message":"resumed answer"}}\n\n'));
    stream.close();
    await vi.waitFor(() => expect(panel.activeConversationRun).toBeUndefined());
    expect(panel.state.messages.some((message: any) => message.content === 'resumed answer')).toBe(true);
    expect(panel.state.isLoading).toBe(false);
  });

  it.each(['rejected', 'late-terminal'])('keeps the replacement stream and Stop/loading after an old stream is %s', async (oldExit) => {
    let oldStream!: ReadableStreamDefaultController<Uint8Array>;
    let newStream!: ReadableStreamDefaultController<Uint8Array>;
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({start(controller) { oldStream = controller; }})))
      .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({start(controller) { newStream = controller; }})))
      .mockResolvedValueOnce(new Response('{}', {status: 200}));
    const panel = panelForRestore();
    const store = {...loadConversationStore('http://restoration-backend'), sessionId: 'saved-chat', activeRunId: 'active-run'};
    const config = {backendUrl: 'http://restoration-backend'};
    const oldRun = panel.resumeConversationRun(store, config, () => true);
    const oldController = panel.conversationAbortController;
    const newRun = panel.resumeConversationRun(store, config, () => true);
    const replacementController = panel.conversationAbortController;
    const replacementReceipt = panel.activeConversationRun;
    expect(oldController.signal.aborted).toBe(true);
    if (oldExit === 'rejected') oldStream.error(new Error('old stream failed'));
    else {
      oldStream.enqueue(new TextEncoder().encode(
        'event: runtime_update\ndata: {"update":{"content":"stale-phase"}}\n\n' +
        'event: run_completed\ndata: {"outcome":{"kind":"answered","message":"stale-answer"}}\n\n'));
      oldStream.close();
    }
    await oldRun;
    expect(panel.activeConversationRun).toBe(replacementReceipt);
    expect(panel.conversationAbortController).toBe(replacementController);
    expect(replacementController.signal.aborted).toBe(false);
    expect(panel.state.isLoading).toBe(true);
    expect(panel.isConversationExecutionActive()).toBe(true);
    expect(panel.state.loadingPhase).not.toBe('stale-phase');
    expect(panel.state.messages.some((message: any) => /stale-answer|stale-source|old stream failed/.test(message.content))).toBe(false);
    await panel.cancelConversationAnalysis();
    expect(String(ensureDefined(fetch.mock.calls[2])[0])).toContain('/conversation/saved-chat/cancel');
    expect(JSON.parse(String(ensureDefined(fetch.mock.calls[2])[1]?.body))).toEqual({runId: 'active-run'});
    newStream.close();
    await newRun;
  });

});

describe('AIPanel analysis-result sharing', () => {
  afterEach(() => vi.restoreAllMocks());

  const item = (privateContext: unknown) => (new AIPanel() as any).normalizeAnalysisResultItem({
    id: 'snapshot-a', traceId: 'trace-a', visibility: 'private', privateContext,
  });

  it('hides Share for private, unknown and unmarked snapshots and shows it only for a public one', () => {
    const panel = new AIPanel() as any;
    const share = (value: unknown) =>
      findVNodeByTitle(panel.renderResultPickerItem(item(value)), uiText('设为 workspace 可见', 'Make visible to workspace'));
    expect(share({codebase: false, knowledge: false})).toBeDefined();
    expect(share({codebase: true, knowledge: false})).toBeUndefined();
    expect(share({codebase: false, knowledge: true})).toBeUndefined();
    expect(share('unknown')).toBeUndefined();
    expect(share(undefined)).toBeUndefined();
    expect(collectVNodeText(panel.renderResultPickerItem(item({codebase: true, knowledge: false}))))
      .toContain(uiText('仅自己可见', 'Only you'));
  });

  it('maps PRIVATE_CONTEXT_NOT_SHAREABLE to an explanation and stops offering Share', async () => {
    const panel = new AIPanel() as any;
    panel.availableAnalysisResults = [item({codebase: false, knowledge: false})];
    panel.fetchBackend = vi.fn(async () => new Response(JSON.stringify({
      success: false, code: 'PRIVATE_CONTEXT_NOT_SHAREABLE', error: 'An analysis that read private source',
    }), {status: 409}));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    panel.addMessage = vi.fn();

    await panel.updateAnalysisResultVisibility('snapshot-a', 'workspace');

    expect(panel.addMessage.mock.calls[0][0].content).toContain(
      uiText('只对创建者可见，不能共享', 'stays with its creator and cannot be shared'));
    expect(panel.availableAnalysisResults[0].privateContext).toBe('unknown');
    expect(findVNodeByTitle(panel.renderResultPickerItem(panel.availableAnalysisResults[0]),
      uiText('设为 workspace 可见', 'Make visible to workspace'))).toBeUndefined();
  });
});
