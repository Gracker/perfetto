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

import './styles.scss';
import m from 'mithril';
import {isTimelineRouteActive} from '../../frontend/timeline_route';
import type {App} from '../../public/app';
import type {PerfettoPlugin} from '../../public/plugin';
import type {Trace} from '../../public/trace';
import {Intent} from '../../widgets/common';
import {showModal} from '../../widgets/modal';
import {
  emitClearChatCommand,
  emitOpenSettingsCommand,
} from './assistant_command_bus';
import {restoreOverlayTracks} from './track_overlay';
import {createAIAreaSelectionTab} from './ai_area_selection_tab';
import {getAISharedState, resetAISharedState} from './ai_shared_state';
import {resetActiveNoteIds} from './ai_timeline_notes';
import {locateFloatingWindow, setupFloatingWindow} from './ai_floating_window';
import {getFloatingState, updateFloatingState} from './ai_floating_state';
import {
  resetTransientState,
  switchFloatingMode,
  toggleSidebarCollapsedWithTransientState,
} from './ai_transient_state';
import {setupCriticalPathExtension} from './critical_path_extension';
import {
  setDefaultBackendCredential,
  setDefaultBackendUrl,
} from '../../core/backend_uploader';
import {getDefaultSmartPerfettoBackendUrl} from '../../core/smartperfetto_backend_url';
import {isSmartPerfettoOidcMode} from '../../core/smartperfetto_auth';
import {TracePairWorkspaceController} from './trace_pair_workspace_state';
import {installTracePairEventSource} from './trace_pair_event_source';
import {installTracePairFrameRedrawListener} from './trace_pair_workspace';
import {getAIAssistantSurfacePolicy} from './ai_surface_policy';
import {sessionManager} from './session_manager';
import {setUiLanguagePreference, uiText} from './ui_language';
import {consumePairAssistantRequest, ConversationPage} from './conversation_page';
import {PageAuthGate} from './page_auth_lifecycle';
import {ProviderPanel} from './provider_panel';
import {resolveAssistantOpenTarget} from './assistant_navigation';
import {AnalysisBackendConnectionOwner} from './analysis_backend_connection_owner';
import {
  BackendUploader,
  backendUploadSourceKey,
} from '../../core/backend_uploader';
import {getSmartPerfettoRequestContext} from '../../core/smartperfetto_request_context';
import {parseWorkspaceTraceLaunch} from '../../core/workspace_trace_launch';
import {
  loadPersistedTracePairWorkspace,
  persistTracePairWorkspace,
} from './trace_pair_workspace_persistence';

// Inject smart-detected backend URL at module load time, BEFORE any trace
// auto-upload kicks in.
(function injectBackendUrl() {
  try {
    const settings = sessionManager.loadSettings();
    setUiLanguagePreference(settings.uiLanguage);
    const oidcMode = isSmartPerfettoOidcMode();
    setDefaultBackendUrl(
      oidcMode
        ? getDefaultSmartPerfettoBackendUrl()
        : settings.backendUrl || getDefaultSmartPerfettoBackendUrl(),
    );
    setDefaultBackendCredential(oidcMode ? '' : settings.backendApiKey);
  } catch {}
})();

function toggleSidebarPanel(): void {
  if (!isTimelineRouteActive()) return;
  const state = getFloatingState();
  if (state.mode === 'floating') {
    // Keep floating windows discoverable instead of silently hiding them.
    locateFloatingWindow();
  } else if (state.mode === 'sidebar') {
    if (state.sidebar.collapsed) {
      toggleSidebarCollapsedWithTransientState();
    } else {
      switchFloatingMode('tab');
    }
  } else {
    switchFloatingMode('sidebar');
  }
}

export default class implements PerfettoPlugin {
  static readonly id = 'com.smartperfetto.AIAssistant';

  static onActivate(app: App): void {
    if (!getAIAssistantSurfacePolicy().registerCommands) return;
    const settingsCommandId = `${this.id}.Settings`;
    const openSettings = () => {
      if (app.trace) {
        emitOpenSettingsCommand();
        return;
      }
      const {backendUrl, backendApiKey} = sessionManager.loadSettings();
      void showModal({
        title: uiText('模型提供商', 'Providers'),
        className: 'ai-providers-dialog',
        content: () => m(PageAuthGate, {
          backendUrl,
          content: [
            app.trace && m('p', {role: 'status'}, uiText(
              '已打开 Trace。请关闭此窗口，在时间线的 AI Assistant 设置中管理提供商。',
              'A trace is open. Close this window and manage providers in the timeline’s AI Assistant settings.',
            )),
            m('div', {hidden: Boolean(app.trace), inert: Boolean(app.trace)},
              m(ProviderPanel, {backendUrl, apiKey: backendApiKey || undefined}),
            ),
          ],
        }),
      });
    };
    app.pages.registerPage({
      route: '/assistant',
      render: () => m(PageAuthGate, {
        content: m(ConversationPage, {
          app,
          onOpenProviders: app.trace ? undefined : openSettings,
        }),
      }),
    });
    app.commands.registerCommand({
      id: 'com.smartperfetto.AIAssistant.OpenPanel',
      name: 'Open AI Assistant',
      callback: () => {
        const target = resolveAssistantOpenTarget({
          hasTrace: Boolean(app.trace),
          timelineRouteActive: isTimelineRouteActive(),
        });
        if (target === 'trace_panel') {
          toggleSidebarPanel();
        } else {
          app.navigate('#!/assistant');
        }
      },
    });

    // Dedicated "locate" command for users who explicitly know the popup
    // exists but can't find it on screen. Always works regardless of mode
    // — in tab mode it's a no-op, no confusing behavior.
    app.commands.registerCommand({
      id: 'com.smartperfetto.AIAssistant.LocateFloating',
      name: 'Locate AI Floating Window',
      callback: () => {
        if (getFloatingState().mode === 'floating') {
          locateFloatingWindow();
        }
      },
    });

    app.commands.registerCommand({
      id: 'com.smartperfetto.AIAssistant.ClearChat',
      name: 'Clear AI Chat',
      callback: () => {
        emitClearChatCommand();
      },
    });

    app.commands.registerCommand({
      id: settingsCommandId,
      name: 'AI Assistant Settings',
      callback: openSettings,
    });
    app.sidebar.addMenuItem({
      section: 'settings',
      text: () => uiText('模型提供商', 'Providers'),
      icon: 'tune',
      commandId: settingsCommandId,
      hidden: () => Boolean(app.trace),
    });

    // Toggle sidebar mode — switches between sidebar and tab.
    app.commands.registerCommand({
      id: 'com.smartperfetto.AIAssistant.ToggleSidebar',
      name: 'Toggle AI Sidebar',
      callback: () => {
        const mode = getFloatingState().mode;
        if (mode === 'sidebar') {
          switchFloatingMode('tab');
        } else {
          switchFloatingMode('sidebar');
        }
      },
    });
  }

  async onTraceLoad(ctx: Trace): Promise<void> {
    const surfacePolicy = getAIAssistantSurfacePolicy();
    if (surfacePolicy.installFrameRedrawBridge) {
      ctx.trash.defer(installTracePairFrameRedrawListener(ctx.raf));
    }
    if (!surfacePolicy.setupAssistantOwner) {
      installTracePairEventSource(ctx);
      return;
    }
    // Reset shared state to prevent cross-trace leakage (Codex #5).
    resetAISharedState();
    // Reset timeline note tracking so old trace IDs don't leak into the new
    // trace's cleanup path (the old trace's NoteManager is gone).
    resetActiveNoteIds();
    // Drop any transient state left over from a previous trace — a new
    // trace should not inherit the old trace's input draft, SSE cursor, etc.
    resetTransientState();
    // Force floating mode off on trace load (popup never auto-opens)
    updateFloatingState({mode: 'tab'});

    const tracePairWorkspaceController = new TracePairWorkspaceController();
    const settings = sessionManager.loadSettings();
    if (!isSmartPerfettoOidcMode()) {
      const uploader = new BackendUploader(
        settings.backendUrl,
        settings.backendApiKey,
      );
      tracePairWorkspaceController.setUploadHandler(async (_pane, file) => {
        const result = await uploader.upload({type: 'FILE', file});
        if (!result.success || !result.traceId) {
          throw new Error(result.error || 'Trace upload failed');
        }
        return {
          id: result.traceId,
          filename: file.name,
          size: file.size,
          uploadedAt: new Date().toISOString(),
        };
      });
      const launch = parseWorkspaceTraceLaunch(window.location.href);
      const saved = loadPersistedTracePairWorkspace(settings.backendUrl);
      if (
        launch &&
        saved?.open &&
        saved.baseline &&
        (saved.pageTraceId ?? saved.baseline.id) === launch.traceId &&
        saved.comparison
      ) {
        const context = getSmartPerfettoRequestContext();
        tracePairWorkspaceController.open({
          scope: {
            key: [
              context.tenantId,
              context.userId,
              context.workspaceId,
              settings.backendUrl,
              launch.traceId,
            ].join(':'),
            backendUrl: settings.backendUrl,
          },
          currentTrace: {id: launch.traceId, filename: launch.traceFileName},
        });
        tracePairWorkspaceController.setCatalog([
          saved.baseline,
          saved.comparison,
        ]);
        tracePairWorkspaceController.selectTrace({
          pane: 'first',
          traceId: saved.baseline.id,
        });
        tracePairWorkspaceController.selectTrace({
          pane: 'second',
          traceId: saved.comparison.id,
        });
        tracePairWorkspaceController.setLayout(saved.layout);
        tracePairWorkspaceController.setSplitPercent(saved.splitPercent);
      }
    }
    const traceSource = (
      ctx.traceInfo as unknown as {source?: Parameters<typeof backendUploadSourceKey>[0]}
    ).source;
    const analysisBackendConnectionOwner =
      isSmartPerfettoOidcMode() && traceSource
        ? new AnalysisBackendConnectionOwner(
            getDefaultSmartPerfettoBackendUrl(),
            traceSource,
          )
        : undefined;
    analysisBackendConnectionOwner?.start();
    const tracePairIdentity = (): string => {
      const state = tracePairWorkspaceController.getState();
      return [
        state.scope?.key || '',
        state.currentTrace?.id || '',
        state.referenceTrace?.id || '',
      ].join(':');
    };
    let previousTracePairIdentity = tracePairIdentity();
    const unsubscribeTracePair = tracePairWorkspaceController.subscribe(() => {
      persistTracePairWorkspace(
        tracePairWorkspaceController.getState(),
        settings.backendUrl,
      );
      const nextTracePairIdentity = tracePairIdentity();
      if (nextTracePairIdentity === previousTracePairIdentity) return;
      previousTracePairIdentity = nextTracePairIdentity;
      resetTransientState();
    });
    const surfaceHandle = setupFloatingWindow(
      ctx,
      tracePairWorkspaceController,
      analysisBackendConnectionOwner?.connection,
    );
    if (consumePairAssistantRequest(tracePairWorkspaceController)) {
      switchFloatingMode('sidebar');
      if (getFloatingState().sidebar.collapsed) toggleSidebarCollapsedWithTransientState();
    }
    ctx.trash.defer(() => {
      unsubscribeTracePair();
      surfaceHandle.dispose();
      analysisBackendConnectionOwner?.dispose();
      tracePairWorkspaceController.setUploadHandler(undefined);
      tracePairWorkspaceController.resetScope();
    });
    const criticalPathHandle = setupCriticalPathExtension(
      ctx,
      analysisBackendConnectionOwner?.connection,
    );
    ctx.trash.defer(() => criticalPathHandle.dispose());

    // ── F1: Area Selection Analysis Tab ──
    // When user selects a time range, show quick stats + AI analyze button
    // in the bottom details panel — no tab switch needed.
    ctx.selection.registerAreaSelectionTab(createAIAreaSelectionTab(ctx));

    // ── F3: Status Bar Widget ──
    // Persistent indicator in the bottom status bar showing AI analysis state.
    ctx.statusbar.registerItem({
      renderItem: () => {
        const state = getAISharedState();
        const labels: Record<string, string> = {
          idle: uiText('AI 助手', 'AI Assistant'),
          ready: uiText('AI 助手', 'AI Assistant'),
          analyzing: `AI: ${state.currentPhase || 'Analyzing...'}`,
          completed:
            state.issueCount > 0
              ? `AI: ${state.issueCount} issue${state.issueCount > 1 ? 's' : ''}`
              : 'AI: Done',
          partial: 'AI: Partial',
          quota_exceeded: 'AI: Quota',
          cancelled: 'AI: Cancelled',
          error: 'AI: Error',
        };
        const intents: Record<string, Intent> = {
          idle: Intent.None,
          ready: Intent.None,
          analyzing: Intent.Primary,
          completed: state.issueCount > 0 ? Intent.Warning : Intent.Success,
          partial: Intent.Warning,
          quota_exceeded: Intent.Warning,
          cancelled: Intent.Warning,
          error: Intent.Danger,
        };
        return {
          label: labels[state.status] ?? 'AI',
          icon: 'smart_toy',
          intent: intents[state.status] ?? Intent.None,
          onclick: () => {
            toggleSidebarPanel();
          },
        };
      },
    });

    // Restore persisted overlay tracks after hot-reload (build.mjs --watch).
    // Deferred to onTraceReady to ensure workspace is fully initialized.
    ctx.onTraceReady.addListener(() => {
      restoreOverlayTracks(ctx).catch((e) => {
        console.warn('[AIAssistant] Failed to restore overlay tracks:', e);
      });
    });
  }
}
