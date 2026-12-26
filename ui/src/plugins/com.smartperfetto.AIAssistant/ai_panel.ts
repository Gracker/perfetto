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

import m from 'mithril';
import {MenuItem, MenuDivider, PopupMenu} from '../../widgets/menu';
import {PopupPosition} from '../../widgets/popup';
import {SettingsModal, type SettingsTab} from './settings_modal';
import {ProviderQuickSwitcher} from './provider_switcher';
import {AnalysisContextControl, analysisContextSummary} from './analysis_context_control';
import {SqlResultTable} from './sql_result_table';
import type {UserInteraction} from './sql_result_table';
import {ChartVisualizer} from './chart_visualizer';
import {NavigationBookmarkBar} from './navigation_bookmark_bar';
import type {NavigationBookmark} from './navigation_bookmark_bar';
import {SceneNavigationBar} from './scene_navigation_bar';
import {
  getActivityHintFromBufferTxTrackName,
  getMaxPinsForPattern,
  needsActiveDisambiguation,
} from './auto_pin_utils';
import type {Engine} from '../../trace_processor/engine';
import {LONG, NUM_NULL, STR_NULL} from '../../trace_processor/query_result';
import type {Trace} from '../../public/trace';
import {HttpRpcEngine} from '../../trace_processor/http_rpc_engine';
import {
  backendUploadSourceKey,
  getBackendUploadIdentityKey,
  getBackendUploader,
  setDefaultBackendCredential,
  setDefaultBackendUrl,
  type BackendUploadResult,
} from '../../core/backend_uploader';
import {parseWorkspaceTraceLaunch} from '../../core/workspace_trace_launch';
import {
  getDefaultSmartPerfettoBackendUrl,
  getSmartPerfettoExternalIssueUrl,
} from '../../core/smartperfetto_backend_url';
import {bindBackendUploadTargetToViewer} from '../../core/smartperfetto_viewer_transport';
import {
  isSmartPerfettoOidcMode,
  smartPerfettoFetch,
} from '../../core/smartperfetto_auth';
import {
  buildSmartPerfettoContextHeaders,
  buildSmartPerfettoWorkspaceApiUrl,
  getSmartPerfettoRequestContext,
  setSmartPerfettoWorkspaceId,
} from '../../core/smartperfetto_request_context';
import {
  getBackendUploadState,
  backendUploadSnapshotMatchesIdentity,
  invalidateBackendUploadState,
  isBackendUploadOperationCurrent,
  setBackendUploadState,
  subscribeBackendUploadState,
  type BackendUploadSnapshot,
} from '../../core/backend_upload_state';
import type {TraceSource} from '../../core/trace_source';
import {Time} from '../../base/time';
import {
  AsyncMemo,
  TASK_CANCELLED,
  type CancellationSignal,
} from '../../base/async_memo';
import {download} from '../../base/download_utils';
import {getCanonicalTraceName} from './trace_name';
// Note: generated types are used by SSE event handlers module
// import {FullAnalysis, ExpandableSections, isFrameDetailData} from './generated';

// Refactored modules - centralized types and utilities
import type {
  Message,
  SqlQueryResult,
  AIPanelState,
  PinnedResult,
  AISettings,
  AnalysisContextSelection,
  AISession,
  ServerStatus,
  AiCapabilityPolicy,
  StreamingFlowState,
  SelectionContext,
  SelectionTrackInfo,
  SliceCardInfo,
  AreaCardInfo,
  DataSourceContext,
  LatestAnalysisSnapshot,
  AnalysisResultPickerItem,
  AnalysisResultWindowState,
  AnalysisResultComparisonCell,
  AnalysisResultComparisonDelta,
  AnalysisResultComparisonMatrixRow,
  AnalysisResultComparisonRun,
  AnalysisResultSimilarityResponse,
  SimilarityHintV1,
  SimilarityMatchReason,
  TraceConfigProposalApiResponse,
  TraceConfigProposalV1,
  TracePairContext,
  TracePairTraceSide,
  TeachingActiveRenderingProcess,
  TeachingContent,
  TeachingObservedCriticalTask,
  TeachingObservedEvent,
  TeachingObservedFlow,
  TeachingObservedLane,
  TeachingPinExecutionResult,
  TeachingPinInstruction,
  TeachingPipelineResult,
  TeachingTrackHint,
  TeachingWarning,
} from './types';
import {resolveChatInputKeyAction} from './chat_input';
import {
  cancelConversationRun,
  conversationContextRestartNotice,
  conversationTraceContextChanged,
  streamConversationRun,
  type ConversationClientConfig,
  type ConversationFullHandoff,
  type ConversationRunReceipt,
} from './conversation_client';
import {
  appendConversationMessage,
  clearConversationRuntimeIdentities,
  clearConversationStore,
  conversationAuthorityKey,
  conversationMessageContent,
  conversationMessageId,
  conversationOutcomeTurn,
  conversationRecoveryNotice,
  conversationRestoreErrorMessage,
  ConversationRestoreInvalidatedError,
  invalidateConversationRestore,
  restoreConversationStore,
  loadConversationStore,
  loadConversationStoreForUpdate,
  type StoredConversation,
  saveConversationStore,
} from './conversation_store';
import {ConversationStartQueue} from './conversation_start_queue';
import {answerVerificationCueText} from './answer_verification';
import {
  classifyConversationRuntimeUpdate,
  reduceAnswerDraft,
  type AnswerDraftEvent,
  type AnswerDraftTracking,
} from './answer_draft';
import {conversationTraceContextResetNotice} from './conversation_context_notice';
import {readPageAuthGateState} from './page_auth_lifecycle';
import {
  createStreamingFlowState,
  createStreamingAnswerState,
  createStoryPanelState,
  DEFAULT_SETTINGS,
  PRESET_QUESTIONS,
  COMPARISON_PRESET_QUESTIONS,
} from './types';
import {
  decodeBase64Unicode,
  encodeBase64Unicode,
  formatMessage,
} from './data_formatter';
import {sessionManager} from './session_manager';
import {mermaidRenderer} from './mermaid_renderer';
import {buildAssistantApiV1Url} from './assistant_api_v1';
import {AREA_SELECTION_TRACK_LIMITS} from './generated/data_contract.types';
import type {
  ExternalIssueContributionKind,
  ExternalIssueDecision,
  ExternalIssueReviewCandidateV1,
  ExternalIssueReviewUnavailableReason,
} from './generated/data_contract.types';
import {
  createExternalIssueUiState,
  externalIssueCandidateCanDraft,
  externalIssueFeedbackRequest,
  externalIssueResponseError,
  externalIssueSourceRefs,
  isSafeExternalIssueUrl,
  parseExternalIssueDraftResponse,
  parseExternalIssueOpportunityResponse,
  parseExternalIssueReviewResponse,
  type ExternalIssueUiState,
} from './external_issue_reporting';
import {
  formatAnalysisResultRef,
  isAnalysisResultComparisonRequest,
  resolveAnalysisResultComparisonRequest,
} from './analysis_result_references';
import {
  analysisResultShareable,
  latestSnapshotFromAnalysisCompletedEvent,
  parseAnalysisResultPrivateContext,
  PrivateContextNotShareableError,
  readAnalysisResultVisibilityResponse,
} from './analysis_result_snapshot_state';
import {
  buildAgentSseStreamInit,
  buildAgentSseStreamUrl,
} from './agent_sse_transport';
import {formatPerfettoSql} from './sql_formatter';
import {clearComparisonState} from './comparison_state_manager';
import {
  analysisCompletedEventRunStatus,
  handleSSEEvent as handleSSEEventExternal,
  isAgentSseTerminalEvent,
} from './sse_event_handlers';
import type {SSEHandlerContext} from './sse_event_handlers';
import {orderMessagesForDisplay} from './message_order';
import {
  STEP_TO_OVERLAY,
  cleanupOverlayTracks,
  clearPersistedOverlays,
  createOverlayTrack,
} from './track_overlay';
import {traceLocationLabel} from './trace_location_label';
import {copyTextToClipboard} from './clipboard';
import {
  canSubmitRunSupplement,
  changedRunSupplementEntries,
  createRunSupplementLedger,
  isRunSupplementText,
  reduceRunSupplementLedger,
  runSupplementHttpResultAction,
  runSupplementTerminalOutcome,
  startsConversationRound,
  type RunSupplementLedger,
  type RunSupplementLedgerAction,
} from './run_supplement_state';
import {
  renderRunSupplementStatus,
  runSupplementComposerHint,
  runSupplementComposerPlaceholder,
  runSupplementRestartSubmission,
  type RunSupplementRestartSubmission,
} from './run_supplement_view';
import {isPrivateQueryStoragePlaceholder} from './private_message_storage';
import {
  clearPendingComposerDraft,
  subscribeClearChat,
  subscribeComposerDraft,
  subscribeOpenSettings,
  type ComposerDraft,
} from './assistant_command_bus';
import {
  buildPinnedResultForUiAction,
  executeUiNavigationProposal,
  findUiActionEvidenceMessage,
  isUiActionProposalCollected,
  uiActionProposalDisplayTitle,
  uiActionProposalIcon,
} from './ui_action_proposals';
import {buildTracePairContext as buildTracePairContextPayload} from './trace_pair_context';
import {TracePairWorkspaceController} from './trace_pair_workspace_state';
import {
  loadPersistedTracePairWorkspace,
  persistTracePairWorkspace,
} from './trace_pair_workspace_persistence';
import type {
  AnalysisBackendConnection,
  AnalysisBackendConnectionSnapshot,
} from './analysis_backend_connection';
import {resolveAnalysisBackendPresentation} from './analysis_backend_presentation';
import {
  parseWorkspaceTraceCatalogResponse,
  type WorkspaceTraceCatalogItem,
} from './workspace_trace_catalog';
import {
  buildTraceConfigProposalPayload,
  createCaptureConfigSuggestionState,
  formatTraceConfigCommand,
} from './capture_config_proposal_ui';
import {
  AnalysisRequestCoordinator,
  type AnalysisRequestToken,
} from './analysis_request_coordinator';
import {
  ReportDownloadError,
  resolveReportDownloadTarget,
  suggestedReportFilename,
} from './report_download';
import {
  applicationUpdateDismissKey,
  parseApplicationUpdateStatus,
  type ApplicationUpdateStatus,
} from './application_update';
// Scene reconstruction logic lives in story_controller.ts; shared constants in scene_constants.ts.
import {getSceneDisplayName} from './scene_constants';
import {
  StoryController,
  StoryControllerInvalidatedError,
  StoryControllerCancelledError,
} from './story_controller';
import type {StoryControllerContext} from './story_controller';
import {agentStreamEventMatchesScope, projectSceneTimeline, sceneTimelineNavigation, sceneTimelineOverlayRows, SCENE_TIMELINE_COLUMNS} from './scene_timeline_projection';
// AI Everywhere: cross-component shared state + timeline notes
import {
  updateAISharedState,
  resetAISharedState,
  getAISharedState,
} from './ai_shared_state';
import {addBookmarkNotes, clearAIFindingNotes} from './ai_timeline_notes';
import {
  consumeTransientState,
  registerTransientSaver,
  resetTransientState,
  switchFloatingMode,
  toggleSidebarCollapsedWithTransientState,
  unregisterTransientSaver,
} from './ai_transient_state';
import type {TransientState} from './ai_transient_state';
import {
  clampSidebarHeight,
  clampSidebarWidth,
  getFloatingState,
  updateFloatingState,
} from './ai_floating_state';
import {providerRuntimeLabel} from './provider_types';
import {setUiLanguagePreference, uiOutputLanguage, uiText} from './ui_language';
import {
  analysisAuthorizationKey,
  analysisContextAfterBackendError,
  analysisContextRequestFields,
  analysisContextRequiresFullMode as hasPrivateAnalysisContext,
  analysisContextScopeKey,
  clearScopeSessionAnalysisContexts,
  clearSessionAnalysisContext,
  loadSessionAnalysisContext,
  saveSessionAnalysisContext,
  bumpAnalysisContextAuthorizationEpoch,
  EMPTY_ANALYSIS_CONTEXT,
  loadAnalysisContext,
  normalizeAnalysisContext,
  sameAnalysisAuthorization,
  sameAnalysisContext,
  saveAnalysisContext,
  submittedAnalysisContext,
} from './analysis_context';
import {
  knowledgeUseReceiptPresentation,
  memoizedReceiptPresentation,
  type ReceiptPresentation,
  sourceUseReceiptPresentation,
} from './source_use_receipt';
import {
  RUN_CONFLICT_RETRY_INTERVAL_MS,
  RUN_CONFLICT_WAIT_MS,
  isTransientRunConflict,
} from './analysis_run_conflict';
import {analysisCatalog, catalogIdentityKey, type CatalogIdentity} from './analysis_catalog';
import {ComposerSourceFolder} from './composer_source_folder';
import type {
  SmartDisplayedScene,
  SmartScenePreviewPayload,
  SmartSceneVerificationPayload,
  UiActionProposalV1,
} from './types';

const DEBUG_AI_PANEL = false;

type RestartRedirectIntent = RunSupplementRestartSubmission & {
  kind: 'restart';
  supplementKey: string;
};
/** After a stop: hand the composer back, or resubmit a restart_required supplement. */
type RedirectIntent = {kind: 'focus'} | RestartRedirectIntent;
// Bounds the stop request itself, which the backend answers only once the run settles.
const CONVERSATION_STOP_REQUEST_TIMEOUT_MS = 25_000;
const MODEL_BACKED_COMMANDS = new Set([
  '/analyze',
  '/anr',
  '/jank',
  '/slow',
  '/memory',
  '/smart',
]);

function parseAiCapabilityPolicy(
  value: unknown,
): AiCapabilityPolicy | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const policy = value as Partial<AiCapabilityPolicy>;
  if (policy.schemaVersion !== 1) return undefined;
  if (typeof policy.aiEnabled !== 'boolean') return undefined;
  if (policy.source !== 'env' && policy.source !== 'system_default') {
    return undefined;
  }
  if (!Array.isArray(policy.allowedDeterministicFeatures)) return undefined;
  if (!Array.isArray(policy.blockedFeatures)) return undefined;
  return policy as AiCapabilityPolicy;
}

const RANGE_REFERENCE_PATTERNS = [
  /这[一]?段/,
  /这个?区间/,
  /当前(范围|区间|窗口|时间段|视图)/,
  /可见(范围|区间|窗口)/,
  /选中(范围|区间|时间段|这一段|这段)/,
  /选区/,
  /\b(current|visible)\s+(range|window|viewport)\b/i,
  /\b(selected|marked)\s+(range|area|window)\b/i,
  /\bthis\s+(range|window|selection)\b/i,
] as const;

// Metric card palette keyed by status. Extracted from a triple-ternary that
// repeated the four intent mappings three times (bg / fg / icon name). The
// `info` entry doubles as the default for unknown status values.
type MetricStatusStyle = {bg: string; fg: string; icon: string};
const METRIC_STATUS_STYLES: Record<string, MetricStatusStyle> & {
  info: MetricStatusStyle;
} = {
  good: {
    bg: 'var(--chat-metric-bg-good)',
    fg: 'var(--chat-success)',
    icon: 'check_circle',
  },
  warning: {
    bg: 'var(--chat-metric-bg-warning)',
    fg: 'var(--chat-warning)',
    icon: 'warning',
  },
  critical: {
    bg: 'var(--chat-metric-bg-critical)',
    fg: 'var(--chat-error)',
    icon: 'error',
  },
  info: {
    bg: 'var(--chat-metric-bg-info)',
    fg: 'var(--pf-color-accent)',
    icon: 'analytics',
  },
};

function metricStatusStyle(status: string | undefined): MetricStatusStyle {
  return (
    (status ? METRIC_STATUS_STYLES[status] : undefined) ??
    METRIC_STATUS_STYLES.info
  );
}

function formatTeachingConfidence(confidence: number | undefined): string {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) {
    return '-';
  }
  return `${Math.round(confidence * 100)}%`;
}

function formatTeachingNs(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  return value.toLocaleString('en-US');
}

function formatTeachingMs(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  if (value >= 1000) return `${(value / 1000).toFixed(2)}s`;
  if (value >= 1) return `${value.toFixed(2)}ms`;
  return `${(value * 1000).toFixed(0)}µs`;
}

function teachingPrimaryPipelineId(result: TeachingPipelineResult): string | undefined {
  const detection = result.detection;
  const id = detection?.primary_pipeline?.id || detection?.primaryPipelineId;
  return detection?.detected === false || id === 'UNKNOWN' ? undefined : id;
}

function missingOutputPathMessage(): string {
  return uiText(
    '现有出图证据不足以识别目标应用的管线。',
    'There is insufficient output evidence to identify the app’s rendering path.',
  );
}

function teachingPrimaryRenderingTypeId(
  result: TeachingPipelineResult,
): string | undefined {
  return (
    result.detection?.primaryRenderingTypeId ||
    result.detection?.renderingType?.id
  );
}

function teachingContent(
  result: TeachingPipelineResult,
): TeachingContent | null {
  return result.teaching || result.teachingContent || null;
}

function teachingFeatureName(feature: {
  id?: string;
  name?: string;
  feature?: string;
}): string {
  return feature.id || feature.name || feature.feature || 'unknown';
}

function teachingEnumLabel(value: string | undefined): string {
  if (!value) return '-';
  const labels: Record<string, [string, string]> = {
    app: ['应用', 'App'],
    render_thread: ['渲染线程', 'Render thread'],
    producer: ['生产者', 'Producer'],
    buffer_queue: ['BufferQueue', 'BufferQueue'],
    surfaceflinger: ['SurfaceFlinger', 'SurfaceFlinger'],
    hwc_present: ['HWC 显示', 'HWC present'],
    critical_task: ['关键任务', 'Critical task'],
    unknown: ['未知', 'Unknown'],
    planned: ['已规划', 'Planned'],
    ready: ['就绪', 'Ready'],
    empty: ['无数据', 'Empty'],
    partial: ['部分完成', 'Partial'],
    failed: ['失败', 'Failed'],
    direct_wakeup: ['直接唤醒', 'Direct wakeup'],
    critical_path_segment: ['关键路径片段', 'Critical-path segment'],
    produces_to: ['生产到', 'Produces to'],
    composes_to: ['合成到', 'Composes to'],
    presents_to: ['显示到', 'Presents to'],
    overlaps_with: ['时间重叠', 'Overlaps with'],
    wakes_to: ['唤醒', 'Wakes'],
    critical_path_to: ['关键路径指向', 'Critical path to'],
    app_frame: ['应用帧', 'App frame'],
    buffer_queue_transaction: [
      'BufferQueue / 事务',
      'BufferQueue / transaction',
    ],
    surfaceflinger_composition: [
      'SurfaceFlinger 合成',
      'SurfaceFlinger composition',
    ],
    present: ['显示', 'Present'],
  };
  const localized = labels[value];
  return localized ? uiText(...localized) : value;
}

function teachingEnumEvidenceLabel(value: string | undefined): string {
  const stable = value || 'unknown';
  return `${teachingEnumLabel(stable)} (\`${stable}\`)`;
}

function escapeTeachingRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface AIPanelAttrs {
  engine: Engine;
  trace: Trace;
  tracePairWorkspaceController: TracePairWorkspaceController;
  analysisBackendConnection?: AnalysisBackendConnection;
}

// Re-export types for backward compatibility with external consumers
export type {
  Message,
  SqlQueryResult,
  AISettings,
  AISession,
  PinnedResult,
  ServerStatus,
} from './types';

// Inline style objects cannot resolve CSS custom properties for dark mode;
// all visual tokens live in styles.scss so the --chat-* cascade handles theming.

interface CachedSqlFormat {
  raw: string;
  text: string;
  status: 'pending' | 'formatted' | 'failed';
  error?: string;
}

interface SmartSceneSelectionRequest {
  scope: 'all' | 'scene_types' | 'scene_ids';
  sceneTypes?: string[];
  sceneIds?: string[];
  label?: string;
  reportId?: string;
  sceneSnapshotId?: string;
}

const SMART_SCENE_SELECTION_GROUPS: Array<{
  labelZh: string;
  labelEn: string;
  icon: string;
  sceneTypes: string[];
}> = [
  {
    labelZh: '启动',
    labelEn: 'Startup',
    icon: 'rocket_launch',
    sceneTypes: ['cold_start', 'warm_start', 'hot_start'],
  },
  {
    labelZh: '滑动',
    labelEn: 'Scroll',
    icon: 'swipe',
    sceneTypes: ['scroll', 'inertial_scroll'],
  },
  {
    labelZh: '点击',
    labelEn: 'Input',
    icon: 'touch_app',
    sceneTypes: ['tap', 'long_press', 'screen_unlock'],
  },
  {
    labelZh: '导航',
    labelEn: 'Navigation',
    icon: 'navigation',
    sceneTypes: [
      'back_key',
      'home_key',
      'recents_key',
      'navigation',
      'window_transition',
      'app_switch',
    ],
  },
  {
    labelZh: '设备',
    labelEn: 'Device',
    icon: 'power_settings_new',
    sceneTypes: ['screen_on', 'screen_off', 'screen_sleep', 'idle'],
  },
  {
    labelZh: 'ANR',
    labelEn: 'ANR',
    icon: 'warning',
    sceneTypes: ['anr', 'jank_region'],
  },
];

export class AIPanel implements m.ClassComponent<AIPanelAttrs> {
  private engine?: Engine;
  private trace?: Trace;
  private readonly selectionCardMemo = new AsyncMemo<
    | {kind: 'slice'; info: SliceCardInfo | null}
    | {kind: 'area'; info: AreaCardInfo}
    | {kind: 'empty'}
  >();
  private selectionCardRemoved = false;
  private selectionCardGeneration = 0;
  private selectionCardContext?: {
    trace?: Trace;
    engine?: Engine;
    key: string;
    generation: number;
  };
  private tracePairWorkspaceController = new TracePairWorkspaceController();
  private unsubscribeTracePairWorkspace?: () => void;
  private state: AIPanelState = {
    messages: [],
    input: '',
    isLoading: false,
    loadingPhase: '',
    showSettings: false,
    settings: {...DEFAULT_SETTINGS},
    commandHistory: [],
    historyIndex: -1,
    lastQuery: '',
    pinnedResults: [],
    backendTraceId: null,
    bookmarks: [], // 初始化为空数组
    currentTraceFingerprint: null, // 当前 Trace 指纹
    currentSessionId: null, // 当前 Session ID
    isRetryingBackend: false, // 正在重试连接后端
    retryError: null, // 重试连接的错误信息
    agentSessionId: null, // Agent 多轮对话 Session ID
    agentRunId: null,
    agentRequestId: null,
    agentRunSequence: 0,
    displayedSkillProgress: new Set(), // 已显示的 skill 进度
    completionHandled: false, // 分析完成事件是否已处理
    // SSE Connection State Initialization
    sseConnectionState: 'disconnected',
    sseRetryCount: 0,
    sseMaxRetries: 5,
    sseLastEventTime: null,
    sseLastEventId: null,
    // Error Aggregation Initialization
    collectedErrors: [],
    // Output structure optimization
    collapsedTables: new Set(),
    // Scene Navigation Bar
    detectedScenes: [],
    scenesLoading: false,
    scenesError: null,
    // Progressive streaming transcript state
    streamingFlow: createStreamingFlowState(),
    // Incremental final answer stream state
    streamingAnswer: createStreamingAnswerState(),
    // Comparison mode state
    tracePairBaselineTraceId: null,
    tracePairBaselineTraceName: null,
    referenceTraceId: null,
    referenceTraceName: null,
    isReferenceActive: false,
    tracePairWorkspaceOpen: false,
    tracePairLayout: 'horizontal',
    tracePairSplitPercent: 50,
    tracePairMaximizedTraceSide: null,
    tracePairMinimizedTraceSides: new Set(),
    showTracePicker: false,
    comparisonTraceLoading: false,
    latestAnalysisSnapshot: null,
    showResultPicker: false,
    resultPickerLoading: false,
    resultPickerError: null,
    resultComparisonLoading: false,
    resultComparisonError: null,
    resultSimilarity: {
      loadingSnapshotId: null,
      error: null,
      result: null,
    },
    selectedResultBaselineId: null,
    selectedResultCandidateIds: new Set(),
    // Story Panel
    storyState: createStoryPanelState(),
    // Analysis mode is workspace-scoped so different workspaces keep separate
    // quick/full/auto preferences.
    analysisMode: sessionManager.loadAnalysisMode(),
    analysisContext: {...EMPTY_ANALYSIS_CONTEXT},
    showAnalysisModeMenu: false,
    showSessionSidebar: false,
    showStorySidebar: false,
    // Slice Selected card
    sliceCardInfo: null,
    areaCardInfo: null,
    sliceCardPrevSelId: '',
    sliceCardDismissed: false,
    captureConfigSuggestion: createCaptureConfigSuggestionState(),
  };

  private unsubscribeClearChat?: () => void;
  private unsubscribeOpenSettings?: () => void;
  private unsubscribeComposerDraft?: () => void;
  private unsubscribeBackendUpload?: () => void;
  private unsubscribeAnalysisBackendConnection?: () => void;
  private analysisBackendConnection?: AnalysisBackendConnection;
  private analysisBackendSnapshot?: AnalysisBackendConnectionSnapshot;
  private lastBackendUploadState: BackendUploadSnapshot =
    getBackendUploadState();
  private messagesContainer: HTMLElement | null = null;
  private lastMessageCount = 0;
  private scrollThrottleTimer: ReturnType<typeof setTimeout> | null = null;
  private availableTraces: WorkspaceTraceCatalogItem[] = [];
  private availableAnalysisResults: AnalysisResultPickerItem[] = [];
  private activeResultWindowStates: AnalysisResultWindowState[] = [];
  private resultVisibilityUpdatingIds = new Set<string>();
  private windowHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  // Debounced session save (P1-8): coalesce rapid addMessage() calls
  private saveSessionTimer: ReturnType<typeof setTimeout> | null = null;
  private beforeUnloadHandler: (() => void) | null = null;
  // SSE Connection Management
  private sseAbortController: AbortController | null = null;
  private analysisRequestCoordinator = new AnalysisRequestCoordinator();
  private activeAgentRequest?: AnalysisRequestToken;
  private analysisCancellationPending = false;
  /** Set by "stop and redirect"; consumed when the run reaches a terminal state. */
  /** What to do once the stopped run is terminal. */
  private redirectIntent?: RedirectIntent;
  private runSupplementLedger: RunSupplementLedger = createRunSupplementLedger();
  /**
   * Sessions whose runtime reported it cannot record interactions.
   *
   * Keyed by session because support is a property of the runtime backing that
   * session, not of the panel: a new session on a runtime that does implement
   * focus tracking must start reporting again, and a reply that arrives after
   * the user switched sessions must not silence the new one.
   */
  private readonly focusTrackingUnsupportedSessions = new Set<string>();
  private analysisCancellationRequest: Promise<void> | null = null;
  private summaryRequest?: {
    sessionId: string;
    runId: string;
    backendUrl: string;
    controller: AbortController;
    status: 'pending' | 'accepted' | 'unsupported';
  };
  private renderedMessageContent = new WeakMap<HTMLElement, string>();
  private copiedMessageIds = new Set<string>();
  private formattedSqlCache = new Map<string, CachedSqlFormat>();
  private externalIssueStates = new Map<string, ExternalIssueUiState>();
  // Transient state saver — bound closure registered in oncreate, cleared in onremove.
  // Captures input draft, collapsed tables, and active SSE analysis when the
  // user switches between tab and floating window mode.
  private transientSaverRef: (() => TransientState) | null = null;
  private analysisModeMenuClickHandler: ((event: MouseEvent) => void) | null =
    null;
  private isInputComposing = false;
  private readonly sourceFolder = new ComposerSourceFolder({
    identity: () => this.analysisCatalogIdentity(),
    conversationKey: () => this.state.currentSessionId,
    locked: () => this.isAnalysisIdentityLocked(),
    selection: () => this.state.analysisContext,
    apply: (selection) => this.onAnalysisContextChange(selection),
  });
  /** Fails toward private: set by restoring private text, cleared only when the composer is sent. */
  private composerHoldsPrivateText = false;
  private conversationHistoryHydrated = false;
  private conversationRestorePromise?: Promise<void>;
  private conversationRestoreAuthority = '';
  private conversationRestoreCredential?: string;
  private conversationRestoreTraceKey: string | null = null;
  private conversationRestoreContextKey = '';
  private conversationRestoreOrdinal = 0;
  private readonly conversationMessageIds = new Set<string>();
  private conversationRequestOrdinal = 0;
  private activeConversationRun?: ConversationRunReceipt;
  private conversationAbortController?: AbortController;
  /** Conversation request whose stop was pressed before its run receipt arrived. */
  private conversationStopRequestedFor?: AbortController;
  /** The one stop request in flight; compared by reference so a late response never clears a newer one. */
  private conversationStopInFlight?: {runId: string};
  private pendingFullAnalysisHandoff?: ConversationFullHandoff;
  private conversationStartQueue?: ConversationStartQueue;
  private conversationStartQueueBackendUrl = '';
  private mountedOidcAuthorityKey = '';
  private analysisModeMenuKeydownHandler:
    | ((event: KeyboardEvent) => void)
    | null = null;
  private applicationUpdateStatus?: ApplicationUpdateStatus;
  private applicationUpdateChecking = false;
  private applicationUpdatePollTimer: ReturnType<typeof setTimeout> | null =
    null;
  private applicationUpdatePollAttempts = 0;

  // Delegate to mermaidRenderer module
  private async renderMermaidInElement(container: HTMLElement): Promise<void> {
    await mermaidRenderer.renderMermaidInElement(container);
  }

  private renderMessageContent(
    dom: HTMLElement,
    msg: Message,
  ): void {
    dom.classList.toggle(
      'ai-message-content-summary',
      msg.sourceContext?.kind === 'summary' || msg.sourceContext?.kind === 'metric',
    );
    const content = this.messageMarkdown(msg);
    const lastRenderedContent = this.renderedMessageContent.get(dom);
    if (lastRenderedContent === content) return;

    dom.innerHTML = formatMessage(content);
    this.renderedMessageContent.set(dom, content);
    void this.renderMermaidInElement(dom);
  }

  private messageMarkdown(msg: Message): string {
    if (msg.flowTag === 'welcome' && this.state.referenceTraceId && !this.isAiDisabled()) {
      return uiText(
        '默认比较两份 Trace，也可以指定只看其中一侧。',
        'Questions compare both traces by default. You can also ask about just one side.',
      );
    }
    return msg.conclusionEvidenceMarkdown
      ? `${msg.conclusionEvidenceMarkdown}\n\n## ${uiText('模型分析', 'Model analysis')}\n\n${msg.content}`
      : msg.content;
  }

  private copyTextToClipboard(text: string): Promise<boolean> {
    return copyTextToClipboard(text);
  }

  private async copyMessageContent(msg: Message): Promise<void> {
    const copyableContent = [
      msg.serverVerificationNotice,
      this.messageMarkdown(msg),
      msg.serverVerificationDetails,
    ]
      .filter((part): part is string => Boolean(part?.trim()))
      .join('\n\n');
    const ok = await this.copyTextToClipboard(copyableContent);
    if (!ok) return;

    this.copiedMessageIds.add(msg.id);
    m.redraw();
    window.setTimeout(() => {
      this.copiedMessageIds.delete(msg.id);
      m.redraw();
    }, 1200);
  }

  private renderTableSourceContext(
    context: DataSourceContext | undefined,
  ): m.Children {
    if (!context) return null;
    const traceLocation = traceLocationLabel(
      context.traceSide,
      context.paneSide,
    );
    const kindLabel = (kind: DataSourceContext['kind']) => {
      switch (kind) {
        case 'summary':
          return uiText('摘要', 'Summary');
        case 'metric':
          return uiText('指标', 'Metric');
        case 'chart':
          return uiText('图表', 'Chart');
        case 'text':
          return uiText('文本', 'Text');
        case 'timeline':
          return uiText('时间线', 'Timeline');
        case 'table':
          return uiText('表格', 'Table');
        default:
          return '';
      }
    };
    const compactId = (value: string) =>
      value.length > 36 ? `${value.slice(0, 33)}...` : value;
    const chips: string[] = [];
    const kind = kindLabel(context.kind);
    if (kind) chips.push(kind);
    if (traceLocation) chips.push(traceLocation);
    if (context.phase) chips.push(context.phase);
    const planPhase = [context.planPhaseId, context.planPhaseTitle]
      .filter(Boolean)
      .join(' · ');
    if (planPhase) {
      chips.push(uiText(`阶段 ${planPhase}`, `Phase ${planPhase}`));
    }
    if (context.planPhaseAttribution) {
      chips.push(
        uiText(
          `阶段归因 ${context.planPhaseAttribution}`,
          `Phase attribution ${context.planPhaseAttribution}`,
        ),
      );
    }
    if (typeof context.rowCount === 'number') {
      chips.push(
        uiText(
          `${context.rowCount.toLocaleString()} 行`,
          `${context.rowCount.toLocaleString()} rows`,
        ),
      );
    }
    if (context.sourceToolCallId) {
      chips.push(
        uiText(
          `工具 ${compactId(context.sourceToolCallId)}`,
          `Tool ${compactId(context.sourceToolCallId)}`,
        ),
      );
    }
    if (context.evidenceRefId) {
      chips.push(
        uiText(
          `证据 ${compactId(context.evidenceRefId)}`,
          `Evidence ${compactId(context.evidenceRefId)}`,
        ),
      );
    }
    if (context.source) chips.push(context.source);

    return m('div.ai-table-context', [
      m('div.ai-table-context-main', [
        m('span.ai-table-ref', context.ref),
        m('span.ai-table-context-reason', context.reason),
      ]),
      m('div.ai-table-context-meaning', context.meaning),
      chips.length > 0
        ? m(
            'div.ai-table-context-meta',
            chips.map((chip) => m('span.ai-table-context-chip', chip)),
          )
        : null,
    ]);
  }

  private trackFullPathToString(trackNode: any): string {
    const fullPath = trackNode?.fullPath as string[] | undefined;
    return Array.isArray(fullPath) ? fullPath.join(' > ') : '';
  }

  private shouldIgnoreAutoPinTrackName(trackName: string): boolean {
    // Avoid noisy or misleading pins in teaching mode.
    if (/^VSYNC-appsf$/i.test(trackName)) return true;
    if (/^AChoreographer/i.test(trackName)) return true;
    return false;
  }

  private renderTeachingPipelineView(
    result: TeachingPipelineResult,
    pinExecution?: TeachingPinExecutionResult,
  ): m.Children {
    const content = teachingContent(result);
    const observedFlow = result.observedFlow;
    const warnings = result.warnings || [];
    const pipelineId = teachingPrimaryPipelineId(result);

    return m(
      'div.sp-teaching-result',
      {
        onclick: (e: MouseEvent) => {
          const target = e.target as HTMLElement;
          const copyBtn = target.closest?.(
            '.ai-mermaid-copy',
          ) as HTMLElement | null;
          const b64 = copyBtn?.getAttribute('data-mermaid-b64');
          if (!b64) return;
          try {
            void this.copyTextToClipboard(decodeBase64Unicode(b64));
          } catch (err) {
            console.warn('[AIPanel] Failed to copy mermaid code:', err);
          }
        },
        oncreate: (vnode: m.VnodeDOM) => {
          void this.renderMermaidInElement(vnode.dom as HTMLElement);
        },
        onupdate: (vnode: m.VnodeDOM) => {
          void this.renderMermaidInElement(vnode.dom as HTMLElement);
        },
      },
      [
        m('div.sp-teaching-header', [
          m('div', [
            m(
              'div.sp-teaching-eyebrow',
              uiText('出图教学', 'Rendering Tutorial'),
            ),
            (content?.title || pipelineId) && m('h3', content?.title || pipelineId),
          ]),
          m('div.sp-teaching-actions', [
            m(
              'button.sp-teaching-copy',
              {
                title: uiText('复制诊断摘要', 'Copy diagnostic summary'),
                onclick: () => {
                  void this.copyTextToClipboard(
                    this.buildTeachingPipelineMarkdown(result, pinExecution),
                  );
                },
              },
              [
                m('i.pf-icon', 'content_copy'),
                m('span', uiText('复制摘要', 'Copy summary')),
              ],
            ),
          ]),
        ]),
        this.renderTeachingPipelineSummary(result),
        warnings.length > 0 ? this.renderTeachingWarnings(warnings) : null,
        observedFlow ? this.renderTeachingObservedFlow(observedFlow) : null,
        this.renderTeachingExecutionState(result, pinExecution),
        content ? this.renderTeachingKnowledge(content) : null,
      ],
    );
  }

  private renderTeachingPipelineSummary(
    result: TeachingPipelineResult,
  ): m.Children {
    const detection = result.detection;
    const subvariants = detection.subvariants || {};
    const renderingTypeId = teachingPrimaryRenderingTypeId(result);
    const pipelineId = teachingPrimaryPipelineId(result);
    if (!pipelineId) return m('p.sp-teaching-summary', missingOutputPathMessage());
    const identityChips: Array<{
      label: string;
      value: string | undefined;
    }> = renderingTypeId
      ? [
          {
            label: uiText('出图类型', 'Rendering type'),
            value: renderingTypeId,
          },
          {
            label: uiText('检测子路径', 'Detected subpath'),
            value: pipelineId,
          },
        ]
      : [{label: uiText('管线', 'Pipeline'), value: pipelineId}];
    const chips: Array<{label: string; value: string | undefined}> = [
      ...identityChips,
      {label: uiText('缓冲区', 'Buffer'), value: subvariants.buffer_mode},
      {label: 'Flutter', value: subvariants.flutter_engine},
      {label: 'WebView', value: subvariants.webview_mode},
      {label: uiText('游戏', 'Game'), value: subvariants.game_engine},
    ];
    const visibleChips = chips.filter(
      (chip) => chip.value && chip.value !== 'UNKNOWN' && chip.value !== 'N/A',
    );

    return m('div.sp-teaching-summary', [
      m(
        'div.sp-teaching-chip-row',
        visibleChips.map((chip) =>
          m('span.sp-teaching-chip', [
            m('span.sp-teaching-chip-label', chip.label),
            m('span.sp-teaching-chip-value', chip.value),
          ]),
        ),
      ),
      detection.renderingTypeCandidates &&
      detection.renderingTypeCandidates.length > 1
        ? m('div.sp-teaching-inline-list', [
            m('span', uiText('候选出图类型', 'Rendering candidates')),
            ...detection.renderingTypeCandidates
              .slice(0, 5)
              .map((candidate) =>
                m(
                  'code',
                  `${candidate.id} ${formatTeachingConfidence(candidate.confidence)}`,
                ),
              ),
          ])
        : null,
      detection.candidates && detection.candidates.length > 1
        ? m('div.sp-teaching-inline-list', [
            m(
              'span',
              renderingTypeId
                ? uiText('候选子路径', 'Subpath candidates')
                : uiText('候选类型', 'Type candidates'),
            ),
            ...detection.candidates
              .slice(0, 5)
              .map((candidate) =>
                m(
                  'code',
                  `${candidate.id} ${formatTeachingConfidence(candidate.confidence)}`,
                ),
              ),
          ])
        : null,
      detection.relatedRenderingTypes &&
      detection.relatedRenderingTypes.length > 0
        ? m('div.sp-teaching-inline-list', [
            m('span', uiText('伴随出图类型', 'Related rendering types')),
            ...detection.relatedRenderingTypes
              .slice(0, 5)
              .map((candidate) =>
                m(
                  'code',
                  `${candidate.id} ${formatTeachingConfidence(candidate.confidence)}`,
                ),
              ),
          ])
        : null,
      detection.features && detection.features.length > 0
        ? m('div.sp-teaching-inline-list', [
            m('span', uiText('伴随特性', 'Related features')),
            ...detection.features
              .slice(0, 8)
              .map((feature) => m('code', teachingFeatureName(feature))),
          ])
        : null,
    ]);
  }

  private renderTeachingWarnings(warnings: TeachingWarning[]): m.Children {
    return m('div.sp-teaching-warning-list', [
      m('div.sp-teaching-section-title', uiText('警告', 'Warnings')),
      ...warnings
        .slice(0, 8)
        .map((warning) =>
          m('div.sp-teaching-warning', [
            m('span.sp-teaching-warning-severity', warning.severity || 'info'),
            m('span', warning.message || warning.code || 'warning'),
          ]),
        ),
      warnings.length > 8
        ? m(
            'div.sp-teaching-more',
            uiText(
              `还有 ${warnings.length - 8} 条提示未展开`,
              `${warnings.length - 8} more warnings`,
            ),
          )
        : null,
    ]);
  }

  private renderTeachingObservedFlow(flow: TeachingObservedFlow): m.Children {
    return m('div.sp-teaching-observed', [
      m(
        'div.sp-teaching-section-title',
        uiText('当前 Trace 实际链路', 'Observed trace flow'),
      ),
      this.renderTeachingContext(flow),
      this.renderTeachingLanes(flow.lanes || []),
      this.renderTeachingDependencies(flow),
      this.renderTeachingCriticalTasks(flow.criticalTasks || []),
      this.renderTeachingEvents(flow.events || []),
      flow.completeness?.missingSignals?.length
        ? m('div.sp-teaching-missing', [
            m(
              'div.sp-teaching-subtitle',
              uiText('采集/观测缺口', 'Capture and observation gaps'),
            ),
            m(
              'ul',
              flow.completeness.missingSignals.map((signal) => m('li', signal)),
            ),
          ])
        : null,
    ]);
  }

  private renderTeachingContext(flow: TeachingObservedFlow): m.Children {
    const range = flow.context?.timeRange;
    return m('div.sp-teaching-context', [
      range
        ? m('span', [
            m('b', uiText('时间窗 ', 'Time range ')),
            `${formatTeachingNs(range.startTs)} - ${formatTeachingNs(range.endTs)} ns (${range.source})`,
          ])
        : null,
      flow.context?.packageName
        ? m('span', [
            m('b', uiText('包名 ', 'Package ')),
            flow.context.packageName,
          ])
        : null,
      flow.context?.processName
        ? m('span', [
            m('b', uiText('进程 ', 'Process ')),
            flow.context.processName,
          ])
        : null,
      flow.context?.fallbackUsed
        ? m('span', [
            m('b', uiText('回退路径 ', 'Fallback ')),
            flow.context.fallbackUsed,
          ])
        : null,
      flow.completeness?.level
        ? m('span', [
            m('b', uiText('完整性 ', 'Completeness ')),
            flow.completeness.level,
          ])
        : null,
    ]);
  }

  private renderTeachingLanes(lanes: TeachingObservedLane[]): m.Children {
    if (lanes.length === 0) {
      return m(
        'div.sp-teaching-empty',
        uiText(
          '当前上下文没有观测到可展示泳道。',
          'No displayable lanes were observed in the current context.',
        ),
      );
    }
    return m(
      'div.sp-teaching-lanes',
      lanes
        .slice(0, 12)
        .map((lane) =>
          m('div.sp-teaching-lane', [
            m('div.sp-teaching-lane-role', teachingEnumLabel(lane.role)),
            m('div.sp-teaching-lane-title', lane.title || lane.id),
            m(
              'div.sp-teaching-lane-meta',
              lane.threadName || lane.processName || lane.layerName || '-',
            ),
            m('div.sp-teaching-lane-foot', [
              m('span', formatTeachingConfidence(lane.confidence)),
              m('span', lane.evidenceSource || '-'),
            ]),
          ]),
        ),
    );
  }

  private renderTeachingDependencies(flow: TeachingObservedFlow): m.Children {
    const dependencies = flow.dependencies || [];
    if (dependencies.length === 0) return null;
    const lanesById = new Map(
      (flow.lanes || []).map((lane) => [lane.id, lane]),
    );
    return m('div.sp-teaching-dependencies', [
      m(
        'div.sp-teaching-subtitle',
        uiText(
          `调度/链路依赖 (${dependencies.length})`,
          `Scheduling and flow dependencies (${dependencies.length})`,
        ),
      ),
      m('table.sp-teaching-table', [
        m('thead', [
          m('tr', [
            m('th', uiText('来源', 'From')),
            m('th', uiText('关系', 'Relation')),
            m('th', uiText('目标', 'To')),
            m('th', uiText('证据', 'Evidence')),
          ]),
        ]),
        m(
          'tbody',
          dependencies.slice(0, 16).map((dependency) => {
            const from = lanesById.get(dependency.fromLaneId);
            const to = lanesById.get(dependency.toLaneId);
            return m('tr', [
              m('td', from?.title || dependency.fromLaneId),
              m('td', teachingEnumLabel(dependency.relation)),
              m('td', to?.title || dependency.toLaneId),
              m('td', dependency.evidenceSource || dependency.detail || '-'),
            ]);
          }),
        ),
      ]),
      dependencies.length > 16
        ? m(
            'div.sp-teaching-more',
            uiText(
              `还有 ${dependencies.length - 16} 条依赖未展开`,
              `${dependencies.length - 16} more dependencies`,
            ),
          )
        : null,
    ]);
  }

  private renderTeachingCriticalTasks(
    criticalTasks: TeachingObservedCriticalTask[],
  ): m.Children {
    if (criticalTasks.length === 0) return null;
    return m('div.sp-teaching-critical-tasks', [
      m(
        'div.sp-teaching-subtitle',
        uiText(
          `关键任务 / 唤醒 (${criticalTasks.length})`,
          `Critical task / Wakeup (${criticalTasks.length})`,
        ),
      ),
      m('table.sp-teaching-table', [
        m('thead', [
          m('tr', [
            m('th', uiText('类型', 'Kind')),
            m('th', uiText('任务', 'Task')),
            m('th', uiText('唤醒方', 'Waker')),
            m('th', 'ts'),
            m('th', 'dur'),
          ]),
        ]),
        m(
          'tbody',
          criticalTasks.slice(0, 16).map((task) => {
            const owner =
              [task.threadName, task.processName].filter(Boolean).join(' / ') ||
              task.name ||
              '-';
            const waker = task.waker
              ? [task.waker.threadName, task.waker.processName]
                  .filter(Boolean)
                  .join(' / ') ||
                task.waker.kind ||
                '-'
              : '-';
            return m('tr', [
              m('td', teachingEnumLabel(task.kind)),
              m('td', [
                m('div', owner),
                task.state ? m('code', task.state) : null,
                task.evidenceSource
                  ? m('div.sp-teaching-muted', task.evidenceSource)
                  : null,
              ]),
              m('td', waker),
              m('td', formatTeachingNs(task.ts)),
              m('td', formatTeachingMs(task.durMs)),
            ]);
          }),
        ),
      ]),
      criticalTasks.length > 16
        ? m(
            'div.sp-teaching-more',
            uiText(
              `还有 ${criticalTasks.length - 16} 个任务未展开`,
              `${criticalTasks.length - 16} more tasks`,
            ),
          )
        : null,
    ]);
  }

  private renderTeachingEvents(events: TeachingObservedEvent[]): m.Children {
    if (events.length === 0) {
      return m(
        'div.sp-teaching-empty',
        uiText(
          '当前上下文没有观测到关键出图事件。',
          'No key rendering events were observed in the current context.',
        ),
      );
    }
    return m('div.sp-teaching-events', [
      m(
        'div.sp-teaching-subtitle',
        uiText(
          `实际事件 (${events.length})`,
          `Observed events (${events.length})`,
        ),
      ),
      m('table.sp-teaching-table', [
        m('thead', [
          m('tr', [
            m('th', uiText('阶段', 'Stage')),
            m('th', 'Slice'),
            m('th', uiText('线程 / 进程', 'Thread / Process')),
            m('th', 'ts'),
            m('th', 'dur'),
          ]),
        ]),
        m(
          'tbody',
          events.slice(0, 16).map((event) => {
            const owner =
              [event.threadName, event.processName]
                .filter(Boolean)
                .join(' / ') || '-';
            return m('tr', [
              m('td', teachingEnumLabel(event.stage)),
              m('td', event.name),
              m('td', owner),
              m('td', [
                m(
                  'button.sp-teaching-ts',
                  {
                    title: uiText('跳转到该事件', 'Jump to this event'),
                    onclick: () => {
                      const navigation = this.jumpToTimestamp(BigInt(event.ts));
                      if (!navigation.ok) {
                        this.addMessage({
                          id: this.generateId(),
                          role: 'assistant',
                          content: uiText(
                            `无法跳转到时间戳 ${event.ts}ns：${navigation.error}`,
                            `Failed to navigate to timestamp ${event.ts}ns: ${navigation.error}`,
                          ),
                          timestamp: Date.now(),
                        });
                      }
                    },
                  },
                  formatTeachingNs(event.ts),
                ),
              ]),
              m('td', formatTeachingMs(event.durMs)),
            ]);
          }),
        ),
      ]),
      events.length > 16
        ? m(
            'div.sp-teaching-more',
            uiText(
              `还有 ${events.length - 16} 个事件未展开`,
              `${events.length - 16} more events`,
            ),
          )
        : null,
    ]);
  }

  private renderTeachingExecutionState(
    result: TeachingPipelineResult,
    pinExecution?: TeachingPinExecutionResult,
  ): m.Children {
    return m('div.sp-teaching-execution', [
      result.pinPlan
        ? m('div.sp-teaching-plan-state', [
            m('span.sp-teaching-state-label', uiText('Pin 计划', 'Pin plan')),
            m(
              'span.sp-teaching-state-value',
              teachingEnumLabel(result.pinPlan.status),
            ),
            result.pinPlan.summary ? m('span', result.pinPlan.summary) : null,
          ])
        : null,
      result.overlayPlan
        ? m('div.sp-teaching-plan-state', [
            m(
              'span.sp-teaching-state-label',
              uiText('Overlay 计划', 'Overlay plan'),
            ),
            m(
              'span.sp-teaching-state-value',
              teachingEnumLabel(result.overlayPlan.status),
            ),
            result.overlayPlan.summary
              ? m('span', result.overlayPlan.summary)
              : null,
          ])
        : null,
      pinExecution
        ? [
            m('div.sp-teaching-plan-state', [
              m(
                'span.sp-teaching-state-label',
                uiText('Pin 结果', 'Pin result'),
              ),
              m(
                'span.sp-teaching-state-value',
                uiText(
                  `${pinExecution.count} 个已固定`,
                  `${pinExecution.count} pinned`,
                ),
              ),
              m(
                'span',
                uiText(
                  `${pinExecution.skipped} 个跳过 / ${pinExecution.failed} 个失败`,
                  `${pinExecution.skipped} skipped / ${pinExecution.failed} failed`,
                ),
              ),
            ]),
            pinExecution.pinnedTrackNames?.length > 0
              ? m('div.sp-teaching-inline-list', [
                  m('span', uiText('已固定', 'Pinned')),
                  ...pinExecution.pinnedTrackNames
                    .slice(0, 8)
                    .map((trackName) => m('code', trackName)),
                ])
              : null,
            pinExecution.missingPatterns?.length > 0
              ? m('div.sp-teaching-inline-list', [
                  m('span', uiText('未命中', 'Not matched')),
                  ...pinExecution.missingPatterns
                    .slice(0, 8)
                    .map((pattern) => m('code', pattern)),
                ])
              : null,
          ]
        : null,
    ]);
  }

  private renderTeachingKnowledge(content: TeachingContent): m.Children {
    const mermaid = content.mermaidBlocks?.[0];
    return m('div.sp-teaching-knowledge', [
      m('div.sp-teaching-section-title', uiText('知识点', 'Key concepts')),
      content.summary ? m('p', content.summary) : null,
      content.threadRoles?.length
        ? m('div', [
            m(
              'div.sp-teaching-subtitle',
              uiText('关键线程角色', 'Key thread roles'),
            ),
            m('table.sp-teaching-table', [
              m('thead', [
                m('tr', [
                  m('th', uiText('线程', 'Thread')),
                  m('th', uiText('职责', 'Responsibility')),
                  m('th', uiText('Trace 标签', 'Trace label')),
                ]),
              ]),
              m(
                'tbody',
                content.threadRoles.map((role) =>
                  m('tr', [
                    m('td', role.thread),
                    m('td', role.responsibility),
                    m('td', role.traceTag || '-'),
                  ]),
                ),
              ),
            ]),
          ])
        : null,
      content.keySlices?.length
        ? m('div.sp-teaching-inline-list', [
            m('span', uiText('关键 Slice', 'Key slices')),
            ...content.keySlices.map((sliceName) => m('code', sliceName)),
          ])
        : null,
      mermaid
        ? m('div.ai-mermaid-block', [
            m('div.ai-mermaid-diagram', {
              'data-mermaid-b64': encodeBase64Unicode(mermaid),
            }),
            m('details.ai-mermaid-details', [
              m('summary', uiText('查看 Mermaid 源码', 'View Mermaid source')),
              m('div.ai-mermaid-actions', [
                m(
                  'button.ai-mermaid-copy',
                  {
                    'type': 'button',
                    'data-mermaid-b64': encodeBase64Unicode(mermaid),
                  },
                  uiText('复制代码', 'Copy code'),
                ),
              ]),
              m('pre.ai-mermaid-source', {
                'data-mermaid-b64': encodeBase64Unicode(mermaid),
              }),
            ]),
          ])
        : null,
    ]);
  }

  // oninit is called before view(), so backend status is initialized before first render
  oninit(vnode: m.Vnode<AIPanelAttrs>) {
    this.mountedOidcAuthorityKey = this.currentOidcAuthorityKey();
    this.engine = vnode.attrs.engine;
    this.trace = vnode.attrs.trace;
    this.analysisBackendConnection = vnode.attrs.analysisBackendConnection;
    this.analysisBackendSnapshot =
      this.analysisBackendConnection?.getSnapshot();
    this.tracePairWorkspaceController =
      vnode.attrs.tracePairWorkspaceController ||
      this.tracePairWorkspaceController;

    // Load settings from localStorage
    this.loadSettings();
    const sourceKey = this.getBackendUploadSourceKey();
    const backendIdentityKey = getBackendUploadIdentityKey(
      this.state.settings.backendUrl,
      sourceKey,
    );
    if (
      !backendUploadSnapshotMatchesIdentity(
        getBackendUploadState(),
        backendIdentityKey,
        sourceKey,
      )
    ) {
      invalidateBackendUploadState(backendIdentityKey, sourceKey);
    }
    this.loadAnalysisContextSelection();
    // Initialize backend status - must happen before first render
    this.initBackendStatus();
    this.refreshApplicationUpdateStatus();

    // 检测 Trace 变化并加载对应的历史
    this.handleTraceChange();
    this.restorePersistedTracePairWorkspace();
    const uploadState = getBackendUploadState();
    if (
      this.trace &&
      this.engine?.mode !== 'HTTP_RPC' &&
      !isSmartPerfettoOidcMode() &&
      uploadState.state === 'idle' &&
      backendUploadSnapshotMatchesIdentity(
        uploadState,
        backendIdentityKey,
        sourceKey,
      )
    ) {
      void this.retryBackendConnection();
    }
    this.syncTracePairStateFromController();
  }

  /**
   * 生成 Trace 指纹，用于识别唯一的 Trace
   * 基于 traceInfo 的 start/end 和 traceTitle
   */
  private getTraceFingerprint(): string | null {
    if (!this.trace) return null;
    const info = this.trace.traceInfo;
    // 使用 start + end + title 生成指纹
    return `${info.start}_${info.end}_${info.traceTitle || 'untitled'}`;
  }

  private getBackendUploadSourceKey(): string {
    const traceSource = (
      this.trace?.traceInfo as unknown as {source?: TraceSource}
    )?.source;
    return traceSource
      ? backendUploadSourceKey(traceSource)
      : 'no-trace-source';
  }

  private getAnalysisBackendPresentation() {
    const sourceKey = this.getBackendUploadSourceKey();
    const backendIdentityKey = getBackendUploadIdentityKey(
      this.state.settings.backendUrl,
      sourceKey,
    );
    const shared = getBackendUploadState();
    const upload = backendUploadSnapshotMatchesIdentity(
      shared,
      backendIdentityKey,
      sourceKey,
    )
      ? shared
      : {state: 'idle' as const};
    return resolveAnalysisBackendPresentation(
      isSmartPerfettoOidcMode(),
      upload,
      this.analysisBackendConnection?.getSnapshot() ??
        this.analysisBackendSnapshot,
    );
  }

  private getCurrentTraceName(): string {
    const page = this.tracePairWorkspaceController.getState().pageTrace;
    if (page?.filename && page.id === this.state.backendTraceId) return page.filename;
    return getCanonicalTraceName(
      this.trace?.traceInfo,
      uiText('当前 Trace', 'Current trace'),
    );
  }

  private getTracePairWorkspaceScope() {
    const context = getSmartPerfettoRequestContext();
    return {
      key: [
        context.tenantId,
        context.userId,
        context.workspaceId,
        this.state.settings.backendUrl,
        this.state.backendTraceId || '',
      ].join(':'),
      backendUrl: this.state.settings.backendUrl,
    };
  }

  private restorePersistedTracePairWorkspace(): void {
    if (!this.state.backendTraceId || isSmartPerfettoOidcMode()) return;
    const saved = loadPersistedTracePairWorkspace(
      this.state.settings.backendUrl,
    );
    if (
      !saved?.open ||
      !saved.baseline ||
      (saved.pageTraceId ?? saved.baseline.id) !== this.state.backendTraceId ||
      !saved.comparison
    ) {
      return;
    }
    this.tracePairWorkspaceController.open({
      scope: this.getTracePairWorkspaceScope(),
      currentTrace: {
        id: this.state.backendTraceId,
        filename: [saved.baseline, saved.comparison].find(
          trace => trace.id === this.state.backendTraceId,
        )?.filename ?? this.getCurrentTraceName(),
        fingerprint:
          this.state.currentTraceFingerprint ||
          this.getTraceFingerprint() ||
          undefined,
      },
    });
    this.tracePairWorkspaceController.setCatalog([
      saved.baseline,
      saved.comparison,
    ]);
    this.tracePairWorkspaceController.selectTrace({
      pane: 'first',
      traceId: saved.baseline.id,
    });
    this.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: saved.comparison.id,
    });
    this.tracePairWorkspaceController.setLayout(saved.layout);
    this.tracePairWorkspaceController.setSplitPercent(saved.splitPercent);
    this.syncTracePairStateFromController();
    void this.fetchAvailableTraces();
  }

  private subscribeToWorkspace(): void {
    const controller = this.tracePairWorkspaceController;
    const before = controller.beforeSelectionChange(() => {
      if (controller.getState().pageTrace?.id !== this.state.backendTraceId) return;
      if (this.state.messages.some(startsConversationRound) || this.state.latestAnalysisSnapshot) {
        this.startFreshChat('new');
      }
    });
    const after = controller.subscribe(() => {
      this.syncTracePairStateFromController();
      m.redraw();
    });
    this.unsubscribeTracePairWorkspace = () => { before(); after(); };
  }

  private syncTracePairStateFromController(): void {
    const workspace = this.tracePairWorkspaceController.getState();
    if (
      !workspace.pageTrace ||
      workspace.pageTrace.id !== this.state.backendTraceId
    ) {
      return;
    }
    persistTracePairWorkspace(workspace, this.state.settings.backendUrl);

    const previousBaselineTraceId = this.state.tracePairBaselineTraceId;
    const previousBaselineTraceName = this.state.tracePairBaselineTraceName;
    const previousReferenceTraceId = this.state.referenceTraceId;
    const previousReferenceTraceName = this.state.referenceTraceName;
    const nextBaselineTraceId = workspace.currentTrace?.id || null;
    const nextReferenceTraceId = workspace.referenceTrace?.id || null;
    this.state.tracePairBaselineTraceId = nextBaselineTraceId;
    this.state.tracePairBaselineTraceName =
      workspace.currentTrace?.filename || null;
    this.state.referenceTraceId = nextReferenceTraceId;
    this.state.referenceTraceName = workspace.referenceTrace?.filename || null;
    this.state.isReferenceActive = workspace.activeTraceSide === 'reference';
    this.state.tracePairWorkspaceOpen = workspace.open;
    this.state.tracePairLayout = workspace.layout;
    this.state.tracePairSplitPercent = workspace.splitPercent;
    this.state.tracePairMaximizedTraceSide = workspace.maximizedTraceSide;
    this.state.tracePairMinimizedTraceSides = new Set(
      workspace.minimizedTraceSides,
    );

    const previousIdentity = previousReferenceTraceId
      ? `${previousBaselineTraceId || this.state.backendTraceId}\0${previousReferenceTraceId}`
      : null;
    const nextIdentity = nextReferenceTraceId
      ? `${nextBaselineTraceId}\0${nextReferenceTraceId}`
      : null;
    if (previousIdentity === nextIdentity) {
      if (
        previousBaselineTraceName !== this.state.tracePairBaselineTraceName ||
        previousReferenceTraceName !== this.state.referenceTraceName
      ) {
        this.saveCurrentSession();
      }
      return;
    }
    this.retireBackendAgentSession();
    this.state.sseLastEventId = null;
    this.saveCurrentSession();
  }

  private openTracePairWorkspace(): void {
    const currentTraceId = this.state.backendTraceId;
    if (
      !currentTraceId ||
      (this.isAnalysisIdentityLocked() && !this.state.referenceTraceId)
    ) {
      return;
    }
    const restoredReferenceTraceId = this.state.referenceTraceId;
    this.tracePairWorkspaceController.open({
      scope: this.getTracePairWorkspaceScope(),
      currentTrace: {
        id: currentTraceId,
        filename: this.getCurrentTraceName(),
        fingerprint:
          this.state.currentTraceFingerprint ||
          this.getTraceFingerprint() ||
          undefined,
      },
    });
    void this.fetchAvailableTraces().then(() => {
      const state = this.tracePairWorkspaceController.getState();
      if (!state.referenceTrace && restoredReferenceTraceId) {
        this.tracePairWorkspaceController.selectTrace({
          pane: 'second',
          traceId: restoredReferenceTraceId,
        });
      }
    });
    m.redraw();
  }

  private getTracePairPaneTitle(traceSide: TracePairTraceSide): string {
    const workspace = this.tracePairWorkspaceController.getState();
    const useWorkspace = workspace.pageTrace?.id === this.state.backendTraceId;
    const layout = useWorkspace ? workspace.layout : this.state.tracePairLayout;
    const pane = traceSide === 'current' ? 'first' : 'second';
    const location =
      layout === 'vertical'
        ? pane === 'first'
          ? uiText('上', 'Top')
          : uiText('下', 'Bottom')
        : pane === 'first'
          ? uiText('左', 'Left')
          : uiText('右', 'Right');
    const role =
      traceSide === 'current'
        ? uiText('基线', 'Baseline')
        : uiText('对比', 'Comparison');
    return `${location}/${role}`;
  }

  private buildTracePairContext(): TracePairContext | undefined {
    const workspace = this.tracePairWorkspaceController.getState();
    const useWorkspace =
      workspace.pageTrace?.id === this.state.backendTraceId;
    const baselineTraceId = useWorkspace
      ? workspace.currentTrace?.id || null
      : this.state.tracePairBaselineTraceId || this.state.backendTraceId;
    const baselineTraceName = useWorkspace
      ? workspace.currentTrace?.filename || this.getCurrentTraceName()
      : this.state.tracePairBaselineTraceName || this.getCurrentTraceName();
    return buildTracePairContextPayload({
      currentTraceId: baselineTraceId,
      currentTraceName: baselineTraceName,
      currentTraceFingerprint:
        baselineTraceId === this.state.backendTraceId
          ? this.state.currentTraceFingerprint || this.getTraceFingerprint()
          : useWorkspace
            ? workspace.currentTrace?.fingerprint
            : undefined,
      referenceTraceId: useWorkspace
        ? workspace.referenceTrace?.id || null
        : this.state.referenceTraceId,
      referenceTraceName: useWorkspace
        ? workspace.referenceTrace?.filename || null
        : this.state.referenceTraceName,
      referenceTraceFallbackName: uiText('对比 Trace', 'Comparison Trace'),
      activeTraceSide: useWorkspace
        ? workspace.activeTraceSide
        : this.state.isReferenceActive
          ? 'reference'
          : 'current',
      currentPane: 'first',
      layout: useWorkspace ? workspace.layout : this.state.tracePairLayout,
      workspaceOpen: useWorkspace
        ? workspace.open
        : this.state.tracePairWorkspaceOpen,
      splitPercent: useWorkspace
        ? workspace.splitPercent
        : this.state.tracePairSplitPercent,
      maximizedTraceSide: useWorkspace
        ? workspace.maximizedTraceSide
        : this.state.tracePairMaximizedTraceSide,
      minimizedTraceSides: useWorkspace
        ? new Set(workspace.minimizedTraceSides)
        : this.state.tracePairMinimizedTraceSides,
    });
  }

  private analysisTraces() {
    const tracePairContext = this.buildTracePairContext();
    const baseline = tracePairContext?.panes.find(pane => pane.traceSide === 'current');
    const reference = tracePairContext?.panes.find(pane => pane.traceSide === 'reference');
    return {
      traceId: baseline?.traceId ?? this.state.backendTraceId ?? undefined,
      referenceTraceId: reference?.traceId,
      tracePairContext,
    };
  }

  private conversationTraceKey(): string {
    const {traceId, referenceTraceId} = this.analysisTraces();
    return JSON.stringify([traceId, referenceTraceId]);
  }

  private buildTracePairSessionFields(): Partial<AISession> {
    const workspace = this.tracePairWorkspaceController.getState();
    const useWorkspace =
      workspace.pageTrace?.id === this.state.backendTraceId;
    const baselineTraceId = (
      useWorkspace
        ? workspace.currentTrace?.id
        : this.state.tracePairBaselineTraceId || this.state.backendTraceId
    )?.trim();
    const referenceTraceId = (
      useWorkspace ? workspace.referenceTrace?.id : this.state.referenceTraceId
    )?.trim();
    if (!referenceTraceId) {
      return {
        type: 'single',
        referenceTraceFingerprint: undefined,
        tracePairBaselineBackendTraceId: undefined,
        tracePairBaselineTraceName: undefined,
        referenceBackendTraceId: undefined,
        referenceTraceName: undefined,
        tracePairLayout: undefined,
        tracePairSplitPercent: undefined,
        tracePairActiveTraceSide: undefined,
        tracePairCurrentPane: undefined,
      };
    }

    return {
      type: 'comparison',
      tracePairBaselineBackendTraceId: baselineTraceId,
      tracePairBaselineTraceName: useWorkspace
        ? workspace.currentTrace?.filename
        : this.state.tracePairBaselineTraceName || this.getCurrentTraceName(),
      referenceBackendTraceId: referenceTraceId,
      referenceTraceName: useWorkspace
        ? workspace.referenceTrace?.filename
        : this.state.referenceTraceName || undefined,
      tracePairLayout: useWorkspace
        ? workspace.layout
        : this.state.tracePairLayout,
      tracePairSplitPercent: this.normalizeTracePairSplitPercent(
        useWorkspace
          ? workspace.splitPercent
          : this.state.tracePairSplitPercent,
      ),
      tracePairActiveTraceSide: useWorkspace
        ? workspace.activeTraceSide
        : this.state.isReferenceActive
          ? 'reference'
          : 'current',
      tracePairCurrentPane: 'first',
    };
  }

  private clearTracePairSessionState(): void {
    this.state.tracePairBaselineTraceId = null;
    this.state.tracePairBaselineTraceName = null;
    this.state.referenceTraceId = null;
    this.state.referenceTraceName = null;
    this.state.isReferenceActive = false;
    this.state.tracePairWorkspaceOpen = false;
    this.state.tracePairLayout = 'horizontal';
    this.state.tracePairSplitPercent = 50;
    this.state.tracePairMaximizedTraceSide = null;
    this.state.tracePairMinimizedTraceSides = new Set();
    this.state.showTracePicker = false;
    this.state.comparisonTraceLoading = false;
    clearComparisonState();
  }

  private restoreTracePairStateFromSession(
    session: AISession,
    preserveLivePair: boolean,
  ): boolean {
    const referenceTraceId =
      typeof session.referenceBackendTraceId === 'string'
        ? session.referenceBackendTraceId.trim()
        : '';
    const baselineTraceId =
      typeof session.tracePairBaselineBackendTraceId === 'string'
        ? session.tracePairBaselineBackendTraceId.trim()
        : this.state.backendTraceId || '';
    if (
      session.type !== 'comparison' ||
      !baselineTraceId ||
      !referenceTraceId ||
      !this.state.backendTraceId
    ) {
      this.clearTracePairSessionState();
      if (this.state.backendTraceId) {
        this.tracePairWorkspaceController.hydrateSingleSession(
          {
            scope: this.getTracePairWorkspaceScope(),
            currentTrace: {
              id: this.state.backendTraceId,
              filename: this.getCurrentTraceName(),
              fingerprint:
                this.state.currentTraceFingerprint ||
                this.getTraceFingerprint() ||
                undefined,
            },
          },
          {preserveLivePair},
        );
        this.syncTracePairStateFromController();
      }
      return this.state.referenceTraceId !== null;
    }

    this.state.tracePairBaselineTraceId = baselineTraceId;
    this.state.tracePairBaselineTraceName =
      session.tracePairBaselineTraceName ||
      (baselineTraceId === this.state.backendTraceId
        ? this.getCurrentTraceName()
        : uiText('基线 Trace', 'Baseline Trace'));
    this.state.referenceTraceId = referenceTraceId;
    this.state.referenceTraceName = session.referenceTraceName || null;
    this.state.isReferenceActive =
      session.tracePairActiveTraceSide === 'reference';
    this.state.tracePairWorkspaceOpen = false;
    this.state.tracePairLayout =
      session.tracePairLayout === 'vertical' ? 'vertical' : 'horizontal';
    this.state.tracePairSplitPercent = this.normalizeTracePairSplitPercent(
      session.tracePairSplitPercent,
    );
    this.state.tracePairMaximizedTraceSide = null;
    this.state.tracePairMinimizedTraceSides = new Set();
    this.state.comparisonTraceLoading = false;
    this.tracePairWorkspaceController.hydrateSessionPair(
      {
        scope: this.getTracePairWorkspaceScope(),
        currentTrace: {
          id: this.state.backendTraceId,
          filename: this.getCurrentTraceName(),
          fingerprint:
            this.state.currentTraceFingerprint ||
            this.getTraceFingerprint() ||
            undefined,
        },
        baselineTrace: {
          id: baselineTraceId,
          filename: this.state.tracePairBaselineTraceName,
          ...(baselineTraceId === this.state.backendTraceId &&
          this.state.currentTraceFingerprint
            ? {fingerprint: this.state.currentTraceFingerprint}
            : {}),
        },
        referenceTrace: {
          id: referenceTraceId,
          filename:
            session.referenceTraceName ||
            uiText('对比 Trace', 'Comparison Trace'),
        },
        currentPane: 'first',
        layout: this.state.tracePairLayout,
        splitPercent: this.state.tracePairSplitPercent,
        activeTraceSide: this.state.isReferenceActive ? 'reference' : 'current',
      },
      {preserveLivePair},
    );
    this.syncTracePairStateFromController();
    clearComparisonState();
    return this.state.referenceTraceId !== null;
  }

  private normalizeTracePairSplitPercent(value: unknown): number {
    const numeric = typeof value === 'number' ? value : 50;
    if (!Number.isFinite(numeric)) return 50;
    return Math.min(82, Math.max(18, Math.round(numeric)));
  }

  /**
   * 检测 Trace 变化，如果变化则重置状态
   */
  private handleTraceChange(): void {
    const newFingerprint = this.getTraceFingerprint();
    const engineInRpcMode =
      !isSmartPerfettoOidcMode() && this.engine?.mode === 'HTTP_RPC';
    const backendPresentation = this.getAnalysisBackendPresentation();

    const workspaceTraceLaunch = parseWorkspaceTraceLaunch(
      window.location.href,
    );
    const appBackendTraceId =
      backendPresentation.traceId ?? workspaceTraceLaunch?.traceId;
    const appBackendUploadState = backendPresentation.state;
    const appBackendUploadError = backendPresentation.error;

    if (DEBUG_AI_PANEL) {
      console.log('[AIPanel] Trace fingerprint check:', {
        new: newFingerprint,
        current: this.state.currentTraceFingerprint,
        backendTraceId: this.state.backendTraceId,
        appBackendTraceId,
        appBackendUploadState,
        appBackendUploadError,
        engineMode: this.engine?.mode,
        engineInRpcMode,
      });
    }

    // A scoped OIDC connection is authoritative. A candidate from upload state
    // must never remain attached after the lease stops being ready.
    if (isSmartPerfettoOidcMode()) {
      this.state.backendTraceId = appBackendTraceId ?? null;
    } else if (appBackendTraceId && !this.state.backendTraceId) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Using backendTraceId from auto-upload:',
          appBackendTraceId,
        );
      }
      this.state.backendTraceId = appBackendTraceId;
    }

    // 如果指纹没变且已经有 session，不需要重新加载
    if (
      newFingerprint &&
      newFingerprint === this.state.currentTraceFingerprint &&
      this.state.currentSessionId
    ) {
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Same trace, keeping current session');
      }
      // 如果在 RPC 模式但没有 backendTraceId，尝试自动注册
      if (engineInRpcMode && !this.state.backendTraceId) {
        this.autoRegisterWithBackend();
      }
      return;
    }

    if (
      this.state.currentTraceFingerprint &&
      newFingerprint !== this.state.currentTraceFingerprint
    ) {
      this.flushSessionSave();
      this.retireBackendAgentSession();
      this.saveCurrentSession();
    }

    // 更新当前指纹
    this.state.currentTraceFingerprint = newFingerprint;

    if (!newFingerprint) {
      // 没有 trace，重置状态
      this.resetStateForNewTrace();
      return;
    }

    // 尝试迁移旧格式数据
    this.migrateOldHistoryToSession();

    // Auto-restore a recent session (<30 min old with messages) for this trace,
    // otherwise create a new session.
    const recentSessions = sessionManager.getSessionsForTrace(newFingerprint);
    const THIRTY_MINUTES = 30 * 60 * 1000;
    const now = Date.now();
    const workspace = this.tracePairWorkspaceController.getState();
    const livePair = workspace.referenceTrace && workspace.pageTrace?.id === this.state.backendTraceId;
    const recent = recentSessions.find(
      (s) => (!livePair || (s.referenceBackendTraceId === workspace.referenceTrace?.id &&
        (s.tracePairBaselineBackendTraceId ?? s.backendTraceId) === workspace.currentTrace?.id)) &&
        s.messages.length > 0 &&
        now - (s.lastActiveAt || s.createdAt) < THIRTY_MINUTES,
    );
    if (recent) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Auto-restoring recent session:',
          recent.sessionId,
        );
      }
      this.loadSession(recent.sessionId, {preserveLiveTracePair: true});
      if (this.state.backendTraceId) {
        // Scene navigation bar now populates only after explicit /scene command.
        // detectScenesQuick() quality is too low for navigation (0ms entries, inaccurate types).
      } else if (appBackendUploadState === 'preparing') {
        // Background upload/lease connection is still in progress.
        if (!isSmartPerfettoOidcMode()) this.listenForBackendUpload();
      } else if (engineInRpcMode) {
        // In RPC mode but no backendTraceId — try to register
        this.autoRegisterWithBackend();
      }
      m.redraw();
      return;
    }

    if (DEBUG_AI_PANEL) console.log('[AIPanel] Creating new session for trace');
    this.createNewSession();

    // 显示欢迎消息 — handle three states:
    // 1. backendTraceId already available (upload completed before panel init)
    // 2. Upload still in progress (show connecting message, listen for completion)
    // 3. Manual RPC mode (trace_processor_shell -D)
    // 4. No backend at all
    if (this.state.backendTraceId) {
      // Backend already available — show welcome (scene detection deferred to /scene command)
      this.addRpcModeWelcomeMessage();
    } else if (appBackendUploadState === 'preparing') {
      // Background upload/lease preparation is still in progress.
      this.addBackendConnectingMessage();
      if (!isSmartPerfettoOidcMode()) this.listenForBackendUpload();
    } else if (appBackendUploadState === 'failed') {
      // Background upload failed — show unavailable state immediately
      this.addBackendUnavailableMessage(appBackendUploadError);
    } else if (engineInRpcMode) {
      // Manual RPC mode (trace_processor_shell -D) — try to register
      this.autoRegisterWithBackend();
    } else {
      // No backend connection at all
      this.addBackendUnavailableMessage(appBackendUploadError);
    }
  }

  /**
   * 当已经在 HTTP RPC 模式时，自动向后端注册当前 trace
   * 这样后端可以执行 SQL 查询
   */
  private async autoRegisterWithBackend(): Promise<void> {
    const rpcTarget = HttpRpcEngine.getCurrentTarget();
    const rpcPort = rpcTarget.port ?? HttpRpcEngine.rpcPort;
    if (DEBUG_AI_PANEL) {
      console.log(
        '[AIPanel] Auto-registering with backend, RPC target:',
        rpcTarget,
      );
    }

    // First, check if there's a pending backendTraceId from a recent upload
    const pendingTraceId = this.recoverPendingBackendTrace(
      rpcTarget.port ? parseInt(rpcTarget.port, 10) : undefined,
      rpcTarget.leaseId,
    );
    if (pendingTraceId) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Recovered pending backend traceId:',
          pendingTraceId,
        );
      }
      this.state.backendTraceId = pendingTraceId;

      this.addRpcModeWelcomeMessage();

      this.saveCurrentSession();
      return;
    }

    if (rpcTarget.mode === 'backend-lease-proxy') {
      this.addRpcModeWelcomeMessage();
      return;
    }

    try {
      // 调用后端 API 注册当前 RPC 连接
      const response = await this.fetchBackend(
        buildSmartPerfettoWorkspaceApiUrl(
          this.state.settings.backendUrl,
          'traces',
          '/register-rpc',
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            port: parseInt(rpcPort, 10),
            traceName: this.getCurrentTraceName(),
          }),
        },
      );

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.traceId) {
          this.state.backendTraceId = data.traceId;
          if (DEBUG_AI_PANEL) {
            console.log(
              '[AIPanel] Auto-registered with backend, traceId:',
              data.traceId,
            );
          }

          this.addRpcModeWelcomeMessage();

          this.saveCurrentSession();
          return;
        }
      }

      // 注册失败时，显示基本欢迎消息
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Auto-registration failed, showing welcome message',
        );
      }
      this.addRpcModeWelcomeMessage();
    } catch (error) {
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Auto-registration error:', error);
      }
      this.addRpcModeWelcomeMessage();
    }
  }

  /**
   * 手动重试连接后端 - 用于从 cache 加载的 Trace
   * 当后端启动后，用户可以点击"重试连接"按钮来上传 Trace 并切换到 RPC 模式
   */
  private async retryBackendConnection(): Promise<void> {
    if (!this.trace || this.state.isRetryingBackend) {
      return;
    }

    if (DEBUG_AI_PANEL) {
      console.log('[AIPanel] Manually retrying backend connection...');
    }
    this.state.isRetryingBackend = true;
    this.state.retryError = null;
    m.redraw();

    const sourceKey = this.getBackendUploadSourceKey();
    const backendIdentityKey = getBackendUploadIdentityKey(
      this.state.settings.backendUrl,
      sourceKey,
    );
    const uploadToken = `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let uploadErrorCode: BackendUploadResult['errorCode'] | undefined;
    try {
      const uploader = getBackendUploader(this.state.settings.backendUrl);

      const traceInfo = this.trace.traceInfo as unknown as {
        source: TraceSource;
      };
      const traceSource = traceInfo.source;
      setBackendUploadState({
        backendIdentityKey,
        uploadToken,
        sourceKey,
        state: 'uploading',
      });

      // 首先检查后端是否可用
      const backendAvailable = await uploader.checkAvailable();
      if (
        !isBackendUploadOperationCurrent(
          uploadToken,
          backendIdentityKey,
          sourceKey,
        )
      ) {
        return;
      }
      if (!backendAvailable) {
        throw new Error(
          uiText(
            'AI 后端服务未启动。请先运行 `cd backend && npm run dev` 启动后端服务。',
            'The AI backend is not running. Start it with `cd backend && npm run dev`.',
          ),
        );
      }

      // 获取当前 Trace 的 source
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Retrying with trace source type:',
          traceSource.type,
        );
      }

      // 尝试上传 Trace
      const uploadResult = await uploader.upload(traceSource);
      if (
        !isBackendUploadOperationCurrent(
          uploadToken,
          backendIdentityKey,
          sourceKey,
        )
      ) {
        return;
      }

      if (
        !uploadResult.success ||
        (!uploadResult.rpcTarget && !uploadResult.port)
      ) {
        uploadErrorCode = uploadResult.errorCode;
        throw new Error(
          uploadResult.error ||
            uiText('上传 Trace 失败', 'Failed to upload the trace'),
        );
      }

      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Upload successful:', uploadResult);
      }

      const oidcMode = isSmartPerfettoOidcMode();
      bindBackendUploadTargetToViewer(uploadResult);

      if (!oidcMode && uploadResult.traceId) {
        this.addMessage({
          id: this.generateId(),
          role: 'system',
          content: uiText(
            '✅ 后端 Trace 已就绪，可以开始 AI 分析。',
            '✅ The backend trace is ready for AI analysis.',
          ),
          timestamp: Date.now(),
        });
      }

      // OIDC keeps the upload as a candidate until its page-scoped lease
      // connection reports ready. Legacy modes retain pending binding behavior.
      if (!oidcMode && uploadResult.traceId) {
        this.state.backendTraceId = uploadResult.traceId;
        sessionManager.storePendingBackendTrace(
          uploadResult.traceId,
          uploadResult.port,
          uploadResult.leaseId,
        );
      }
      setBackendUploadState({
        backendIdentityKey,
        uploadToken,
        sourceKey,
        state: 'ready',
        traceId: uploadResult.traceId,
        port: uploadResult.port,
        leaseId: uploadResult.leaseId,
        leaseMode: uploadResult.leaseMode,
        leaseModeReason: uploadResult.leaseModeReason,
        leaseQueueLength: uploadResult.leaseQueueLength,
        rpcTarget: uploadResult.rpcTarget,
      });

      // 重置重试状态
      this.state.isRetryingBackend = false;
      m.redraw();
    } catch (error: unknown) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (
        !isBackendUploadOperationCurrent(
          uploadToken,
          backendIdentityKey,
          sourceKey,
        )
      ) {
        return;
      }
      console.error('[AIPanel] Retry backend connection failed:', errorMsg);
      this.state.retryError = errorMsg;
      setBackendUploadState({
        backendIdentityKey,
        uploadToken,
        sourceKey,
        state: 'failed',
        error: errorMsg,
        errorCode: uploadErrorCode,
      });
      this.state.isRetryingBackend = false;
      m.redraw();
    }
  }

  /**
   * 从临时存储中恢复 pending backendTraceId
   * 用于在 trace reload 后恢复上传时设置的 traceId
   */
  private recoverPendingBackendTrace(
    currentPort?: number,
    currentLeaseId?: string,
  ): string | null {
    return sessionManager.recoverPendingBackendTrace(
      currentPort,
      currentLeaseId,
    );
  }

  /**
   * RPC 模式欢迎消息（无需上传）
   */
  private addRpcModeWelcomeMessage(): void {
    let content: string;
    if (!this.state.backendTraceId) {
      content = uiText(
        'Viewer 已打开这份 Trace，分析后端尚未确认连接。',
        'The trace is open in the Viewer. Its connection to the analysis backend is unconfirmed.',
      );
    } else if (isSmartPerfettoOidcMode()) {
      content = uiText(
        '**Trace 已连接**。Viewer 仍使用 WASM，当前页面独立的 AI 后端已加载这份 Trace。',
        '**Trace connected**. The Viewer uses WASM, and this page’s independent analysis backend has loaded the trace.',
      );
    } else {
      content = uiText(
        `**Trace 已连接**。分析后端已通过 ${this.rpcModeDescription()} 加载这份录制，可供查询。`,
        `**Trace connected**. The recording is available for queries through ${this.rpcModeDescription()}.`,
      );
    }
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      flowTag: 'welcome',
      content,
      timestamp: Date.now(),
      transient: isSmartPerfettoOidcMode(),
    });
    m.redraw();
  }

  private rpcModeDescription(): string {
    const target = isSmartPerfettoOidcMode()
      ? this.analysisBackendConnection?.getSnapshot().target
      : HttpRpcEngine.getCurrentTarget();
    if (!target) {
      return uiText(
        '当前页面的 AI 后端连接',
        'the current page AI backend connection',
      );
    }
    if (target.mode === 'backend-lease-proxy') {
      const modeText =
        target.leaseMode === 'isolated'
          ? uiText('独立', 'isolated')
          : target.leaseMode === 'shared'
            ? uiText('共享', 'shared')
            : uiText('未知', 'unknown');
      const queueText =
        typeof target.leaseQueueLength === 'number'
          ? uiText(
              `，队列 ${target.leaseQueueLength}`,
              `, queue ${target.leaseQueueLength}`,
            )
          : '';
      return isSmartPerfettoOidcMode()
        ? uiText(
            `当前页面的后端 ${modeText} Lease 代理${queueText}`,
            `the current page backend ${modeText} lease proxy${queueText}`,
          )
        : uiText(
            `后端 ${modeText} Lease 代理 (${target.leaseId ?? 'unknown'}${queueText})`,
            `Backend ${modeText} lease proxy (${target.leaseId ?? 'unknown'}${queueText})`,
          );
    }
    return uiText(
      `HTTP RPC（端口 ${target.port ?? HttpRpcEngine.rpcPort}）`,
      `HTTP RPC (port ${target.port ?? HttpRpcEngine.rpcPort})`,
    );
  }

  /**
   * 后端不可用时的提示消息
   */
  private backendUploadErrorSection(errorDetail?: string): string {
    return errorDetail
      ? `\n\n${uiText('**错误详情：**', '**Error details:**')}\n- ${errorDetail}`
      : '';
  }

  private addBackendUnavailableMessage(errorDetail?: string): void {
    const errorSection = this.backendUploadErrorSection(errorDetail);
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      flowTag: 'welcome',
      content: uiText(
        `⚠️ **AI 后端未连接**\n\n无法连接到 AI 分析后端 (${this.state.settings.backendUrl})。\n\n**可能的原因：**\n- 后端服务未启动\n- 网络连接问题${errorSection}\n\n请确保后端服务正在运行，然后使用“重试连接”。Trace 已加载到 WASM 引擎，但 AI 分析功能暂不可用。`,
        `⚠️ **AI backend unavailable**\n\nCould not connect to the AI analysis backend (${this.state.settings.backendUrl}).\n\n**Possible causes:**\n- The backend service is not running\n- A network connection failed${errorSection}\n\nConfirm that the backend is running, then use Retry connection. The trace remains available in the WASM engine, but AI analysis is temporarily unavailable.`,
      ),
      timestamp: Date.now(),
      transient: isSmartPerfettoOidcMode(),
    });
    m.redraw();
  }

  private addBackendUploadFailureMessage(
    snapshot: BackendUploadSnapshot,
  ): void {
    if (snapshot.errorCode === 'INSUFFICIENT_STORAGE') {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `⚠️ **AI 后端磁盘空间不足**\n\n后端服务正在运行，但其存储 Trace 的磁盘剩余空间不足，Trace 上传被后端拒绝（上传会预留约 2 倍 Trace 大小的可用空间）。${this.backendUploadErrorSection(snapshot.error)}\n\n请按错误详情中的目录清理对应磁盘，或将后端 UPLOAD_DIR 指向空间充足的磁盘，然后使用“重试连接”。这是磁盘空间问题，不是后端连接故障。`,
          `⚠️ **AI backend is out of disk space**\n\nThe backend service is running, but the disk backing its trace storage ran low on space, so the upload was rejected (uploads reserve roughly 2x the trace size as free space).${this.backendUploadErrorSection(snapshot.error)}\n\nFree space on the disk shown in the error details (or point the backend UPLOAD_DIR at a disk with enough room), then use Retry connection. This is a disk space issue, not a backend connection failure.`,
        ),
        timestamp: Date.now(),
        transient: isSmartPerfettoOidcMode(),
      });
      m.redraw();
      return;
    }
    if (snapshot.errorCode === 'TRACE_TOO_LARGE') {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `⚠️ **Trace 超过后端上传大小上限**\n\n后端服务正在运行，但 Trace 大小超过后端允许的上传上限。${this.backendUploadErrorSection(snapshot.error)}\n\n请导出更小时间范围或更精简的 Trace 后，使用“重试连接”。这是大小限制，不是后端连接故障。`,
          `⚠️ **Trace exceeds the backend upload size limit**\n\nThe backend service is running, but the trace is larger than the upload limit the backend allows.${this.backendUploadErrorSection(snapshot.error)}\n\nExport a smaller or trimmed trace, then use Retry connection. This is a size limit, not a backend connection failure.`,
        ),
        timestamp: Date.now(),
        transient: isSmartPerfettoOidcMode(),
      });
      m.redraw();
      return;
    }
    if (
      snapshot.errorCode !== 'STREAM_SOURCE_UNSUPPORTED' &&
      snapshot.errorCode !== 'MULTIPLE_FILES_SOURCE_UNSUPPORTED'
    ) {
      this.addBackendUnavailableMessage(snapshot.error);
      return;
    }
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content:
        snapshot.errorCode === 'STREAM_SOURCE_UNSUPPORTED'
          ? uiText(
              '⚠️ **当前流式 Trace 不支持 AI 分析**\n\n请将捕获结果保存或重新打开为单个 Trace 文件。这是输入类型限制，不是后端连接故障。',
              '⚠️ **Streaming traces are not supported for AI analysis**\n\nSave or reopen the capture as a single trace file. This is an input capability limit, not a backend connection failure.',
            )
          : uiText(
              '⚠️ **多文件 Trace 不能合并上传用于 AI 分析**\n\n请打开一个独立 Trace 文件。这是输入类型限制，不是后端连接故障。',
              '⚠️ **Multi-file traces cannot be uploaded as one AI analysis trace**\n\nOpen one standalone trace file. This is an input capability limit, not a backend connection failure.',
            ),
      timestamp: Date.now(),
    });
    m.redraw();
  }

  /**
   * 后端正在连接中的提示消息（非阻塞上传进行中）
   */
  private addBackendConnectingMessage(): void {
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      flowTag: 'welcome',
      content: uiText(
        '⏳ **正在连接 AI 后端…**\n\nTrace 已加载到 WASM 引擎，AI 分析后端正在后台准备中。',
        '⏳ **Connecting to the AI backend…**\n\nThe trace is loaded in the WASM engine while the AI backend prepares in the background.',
      ),
      timestamp: Date.now(),
      transient: isSmartPerfettoOidcMode(),
    });
    m.redraw();
  }

  /**
   * 监听后台上传完成事件
   * 上传完成/失败后更新状态
   */
  private listenForBackendUpload(): void {
    if (this.unsubscribeBackendUpload) {
      this.unsubscribeBackendUpload();
      this.unsubscribeBackendUpload = undefined;
    }

    const handleSnapshot = (snapshot: BackendUploadSnapshot): void => {
      const sourceKey = this.getBackendUploadSourceKey();
      const expectedBackendIdentityKey = getBackendUploadIdentityKey(
        this.state.settings.backendUrl,
        sourceKey,
      );
      if (
        !backendUploadSnapshotMatchesIdentity(
          snapshot,
          expectedBackendIdentityKey,
          sourceKey,
        )
      ) {
        return;
      }
      const previous = this.lastBackendUploadState;
      this.lastBackendUploadState = snapshot;

      if (snapshot.state === 'ready' && snapshot.traceId) {
        const isNewReadyState =
          previous.state !== 'ready' || previous.traceId !== snapshot.traceId;
        if (!isNewReadyState) return;

        this.state.backendTraceId = snapshot.traceId;
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Backend upload complete, traceId:',
            snapshot.traceId,
          );
        }
        this.addRpcModeWelcomeMessage();
        this.saveCurrentSession();
        void this.postWindowHeartbeat();

        if (this.unsubscribeBackendUpload) {
          this.unsubscribeBackendUpload();
          this.unsubscribeBackendUpload = undefined;
        }
        return;
      }

      if (snapshot.state === 'failed') {
        const isNewFailedState =
          previous.state !== 'failed' || previous.error !== snapshot.error;
        if (!isNewFailedState) return;

        console.warn(
          '[AIPanel] Backend upload failed:',
          snapshot.error ?? 'unknown error',
        );
        this.addBackendUploadFailureMessage(snapshot);
        if (this.unsubscribeBackendUpload) {
          this.unsubscribeBackendUpload();
          this.unsubscribeBackendUpload = undefined;
        }
      }
    };

    const current = getBackendUploadState();
    const sourceKey = this.getBackendUploadSourceKey();
    const expectedBackendIdentityKey = getBackendUploadIdentityKey(
      this.state.settings.backendUrl,
      sourceKey,
    );
    if (
      !backendUploadSnapshotMatchesIdentity(
        current,
        expectedBackendIdentityKey,
        sourceKey,
      )
    ) {
      this.lastBackendUploadState = {state: 'idle'};
      this.unsubscribeBackendUpload =
        subscribeBackendUploadState(handleSnapshot);
      return;
    }
    this.lastBackendUploadState = current;
    if (current.state === 'ready' || current.state === 'failed') {
      handleSnapshot(current);
      return;
    }

    this.unsubscribeBackendUpload = subscribeBackendUploadState(handleSnapshot);
  }

  /**
   * 重置状态，准备迎接新 Trace
   */
  private resetStateForNewTrace(): void {
    clearPendingComposerDraft();
    ++this.conversationRestoreOrdinal;
    invalidateConversationRestore(this.state.settings.backendUrl);
    this.conversationRestorePromise = undefined;
    this.conversationHistoryHydrated = false;
    this.conversationMessageIds.clear();
    this.state.messages = [];
    this.state.commandHistory = [];
    this.state.historyIndex = -1;
    this.state.backendTraceId = null;
    this.state.pinnedResults = [];
    this.state.bookmarks = [];
    this.state.lastQuery = '';
    this.state.currentSessionId = null;
    this.state.agentSessionId = null; // Reset Agent session for multi-turn dialogue
    this.state.latestAnalysisSnapshot = null;
    this.state.showResultPicker = false;
    this.state.resultPickerLoading = false;
    this.state.resultPickerError = null;
    this.state.resultComparisonLoading = false;
    this.state.resultComparisonError = null;
    this.state.resultSimilarity = {
      loadingSnapshotId: null,
      error: null,
      result: null,
    };
    this.state.selectedResultBaselineId = null;
    this.state.selectedResultCandidateIds = new Set();
    this.availableAnalysisResults = [];
    this.activeResultWindowStates = [];
    this.externalIssueStates.clear();
    this.resultVisibilityUpdatingIds.clear();
    this.clearAgentObservability();
    this.clearTracePairSessionState();

    // 如果有有效的 trace 指纹，创建新 session
    if (this.state.currentTraceFingerprint) {
      this.createNewSession();
    }

    // 保存到旧的 history 存储（向后兼容）
    this.saveHistory();
    // 显示欢迎消息（进入 RPC 模式界面）
    this.addWelcomeMessage();
  }

  oncreate(_vnode: m.VnodeDOM<AIPanelAttrs>) {
    if (this.analysisBackendConnection) {
      this.unsubscribeAnalysisBackendConnection =
        this.analysisBackendConnection.subscribe((snapshot) => {
          const wasReady = this.analysisBackendSnapshot?.state === 'ready';
          this.analysisBackendSnapshot = snapshot;
          const presentation = this.getAnalysisBackendPresentation();
          const nextTraceId = presentation.state === 'ready' ? presentation.traceId ?? null : null;
          if (this.state.backendTraceId !== nextTraceId) {
            this.storyGeneration++;
            this.storyController?.dispose();
            this.storyController = null;
            this.storyStartFlight = null;
            this.state.storyState = createStoryPanelState();
            this.state.detectedScenes = [];
          }
          this.state.backendTraceId = nextTraceId;
          if (presentation.state !== 'ready') {
            this.analysisRequestCoordinator.invalidate();
            this.cancelSSEConnection();
            this.state.retryError = presentation.error ?? null;
          } else if (!wasReady && snapshot.traceId) {
            this.addMessage({
              id: this.generateId(),
              role: 'assistant',
              content: uiText(
                '✅ **AI 后端已连接**\n\n当前页面的 AI 分析后端已就绪，可以开始分析。',
                '✅ **AI backend connected**\n\nThe page-scoped AI analysis backend is ready.',
              ),
              timestamp: Date.now(),
              transient: true,
            });
            this.saveCurrentSession();
          }
          m.redraw();
        });
    }
    this.subscribeToWorkspace();
    // Subscribe to assistant command bus.
    this.unsubscribeClearChat = subscribeClearChat(() => {
      this.startFreshChat('clear');
    });
    this.unsubscribeOpenSettings = subscribeOpenSettings(() => {
      this.openSettings();
    });
    this.unsubscribeComposerDraft = subscribeComposerDraft((draft) =>
      this.acceptComposerDraft(draft),
    );

    // Flush pending session save on page unload
    this.beforeUnloadHandler = () => this.flushSessionSave();
    window.addEventListener('beforeunload', this.beforeUnloadHandler);

    this.analysisModeMenuClickHandler = (event: MouseEvent) => {
      this.handleAnalysisModeMenuDocumentClick(event);
    };
    this.analysisModeMenuKeydownHandler = (event: KeyboardEvent) => {
      this.handleAnalysisModeMenuDocumentKeydown(event);
    };
    document.addEventListener('click', this.analysisModeMenuClickHandler);
    document.addEventListener('keydown', this.analysisModeMenuKeydownHandler);

    // Register transient state saver. The saver encapsulates the full
    // handoff protocol so both Pop Out and Dock Back get identical treatment
    // (Codex HIGH 1: symmetric handoff):
    //   1. Cancel SSE — stops event processing so the snapshot is stable
    //      and the next instance can replay cleanly from lastEventId.
    //   2. Save session — persists messages + bookmarks + agent session IDs
    //      so the new AIPanel's auto-restore brings the conversation back.
    //   3. Capture in-memory state — fields that don't live in sessions
    //      (input draft, collapsed tables, streaming state, dedup sets).
    this.transientSaverRef = () => this.handOffTransientState();
    registerTransientSaver(this.transientSaverRef);

    // Consume any transient state left over from a mode switch — restores
    // input draft, collapsed tables, and any in-flight SSE analysis.
    this.restoreTransientState(consumeTransientState());
    this.tracePairWorkspaceController.setSelectionLocked(this.state.isLoading);

    // Focus input (requires DOM)
    setTimeout(() => {
      const textarea = document.getElementById(
        'ai-input',
      ) as HTMLTextAreaElement;
      if (textarea) textarea.focus();
    }, 100);
    this.startWindowHeartbeat();
    // Animation keyframes are now defined in styles.scss
  }

  onremove() {
    this.clearSummaryRequest();
    this.selectionCardRemoved = true;
    this.selectionCardContext = undefined;
    this.selectionCardMemo.invalidate();
    this.selectionCardMemo.dispose();
    const currentOidcAuthorityKey = this.currentOidcAuthorityKey();
    const authorityInvalidated = isSmartPerfettoOidcMode() && (
      !currentOidcAuthorityKey ||
      currentOidcAuthorityKey !== this.mountedOidcAuthorityKey
    );
    this.analysisRequestCoordinator.invalidate();
    ++this.conversationRequestOrdinal;
    ++this.conversationRestoreOrdinal;
    invalidateConversationRestore(this.state.settings.backendUrl);
    this.conversationStartQueue?.reset({persist: false});
    this.conversationAbortController?.abort();
    this.conversationAbortController = undefined;
    this.activeConversationRun = undefined;
    this.pendingFullAnalysisHandoff = undefined;
    this.storyGeneration++;
    this.storyController?.dispose();
    this.storyController = null;
    if (authorityInvalidated) clearConversationRuntimeIdentities();
    this.unsubscribeAnalysisBackendConnection?.();
    this.unsubscribeAnalysisBackendConnection = undefined;
    this.unsubscribeTracePairWorkspace?.();
    this.unsubscribeTracePairWorkspace = undefined;
    // Unregister transient saver first so any in-flight switchFloatingMode()
    // that hasn't captured yet won't try to call into a torn-down instance.
    if (this.transientSaverRef) {
      unregisterTransientSaver(this.transientSaverRef);
      this.transientSaverRef = null;
    }
    this.cancelSSEConnection();
    if (authorityInvalidated) {
      resetAISharedState();
      resetTransientState();
      if (this.trace) {
        clearAIFindingNotes(this.trace);
        cleanupOverlayTracks(this.trace);
      }
      clearPersistedOverlays();
    }
    // Clear any pending conversation flush timer — otherwise its delayed
    // callback fires on the torn-down instance (Codex MEDIUM 2).
    if (this.state.streamingFlow.conversationFlushTimer !== undefined) {
      clearTimeout(this.state.streamingFlow.conversationFlushTimer);
      this.state.streamingFlow.conversationFlushTimer = undefined;
    }
    // Persist the final turn before disposal, unless the old identity is gone.
    if (!authorityInvalidated) {
      this.flushSessionSave();
    } else if (this.saveSessionTimer) {
      clearTimeout(this.saveSessionTimer);
      this.saveSessionTimer = null;
    }
    // Clear throttled scroll-to-bottom timer to prevent firing on
    // torn-down instance after mode switch or trace unload.
    if (this.scrollThrottleTimer) {
      clearTimeout(this.scrollThrottleTimer);
      this.scrollThrottleTimer = null;
    }
    if (this.windowHeartbeatTimer) {
      clearInterval(this.windowHeartbeatTimer);
      this.windowHeartbeatTimer = null;
    }
    if (this.unsubscribeClearChat) {
      this.unsubscribeClearChat();
      this.unsubscribeClearChat = undefined;
    }
    if (this.unsubscribeOpenSettings) {
      this.unsubscribeOpenSettings();
      this.unsubscribeOpenSettings = undefined;
    }
    if (this.unsubscribeComposerDraft) {
      this.unsubscribeComposerDraft();
      this.unsubscribeComposerDraft = undefined;
    }
    if (this.unsubscribeBackendUpload) {
      this.unsubscribeBackendUpload();
      this.unsubscribeBackendUpload = undefined;
    }
    if (this.beforeUnloadHandler) {
      window.removeEventListener('beforeunload', this.beforeUnloadHandler);
      this.beforeUnloadHandler = null;
    }
    if (this.analysisModeMenuClickHandler) {
      document.removeEventListener('click', this.analysisModeMenuClickHandler);
      this.analysisModeMenuClickHandler = null;
    }
    if (this.analysisModeMenuKeydownHandler) {
      document.removeEventListener(
        'keydown',
        this.analysisModeMenuKeydownHandler,
      );
      this.analysisModeMenuKeydownHandler = null;
    }
    if (this.applicationUpdatePollTimer) {
      clearTimeout(this.applicationUpdatePollTimer);
      this.applicationUpdatePollTimer = null;
    }
  }

  private currentOidcAuthorityKey(): string {
    if (!isSmartPerfettoOidcMode()) return '';
    const state = readPageAuthGateState();
    if (state.kind !== 'ready') return '';
    return [
      state.authority.authGeneration,
      state.authority.identityKey,
    ].join('\0');
  }

  private closeAnalysisModeMenu(): boolean {
    if (!this.state.showAnalysisModeMenu) return false;
    this.state.showAnalysisModeMenu = false;
    m.redraw();
    return true;
  }

  private handleAnalysisModeMenuDocumentClick(event: MouseEvent): void {
    if (!this.state.showAnalysisModeMenu) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.ai-mode-selector')) {
      return;
    }
    if (
      target instanceof Node &&
      target.parentElement?.closest('.ai-mode-selector')
    ) {
      return;
    }
    this.closeAnalysisModeMenu();
  }

  private handleAnalysisModeMenuDocumentKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (this.closeAnalysisModeMenu()) this.focusAnalysisModeTrigger(event.target);
  }

  private focusAnalysisModeTrigger(target: EventTarget | null): void {
    if (!(target instanceof Element)) return;
    target.closest('.ai-analysis-mode-selector')
      ?.querySelector<HTMLButtonElement>('.ai-mode-trigger')?.focus();
  }

  private renderHeaderActions(
    isInRpcMode: boolean,
    hasBackendTrace: boolean,
    isBackendConnected: boolean,
  ): m.Children {
    const floatingState = getFloatingState();
    const isDockedSidebar = floatingState.mode === 'sidebar';
    return m('div.ai-header-actions', [
        isInRpcMode && hasBackendTrace
          ? this.renderHeaderIconButton({
              icon: 'compare_arrows',
              title: uiText('打开双 Trace 工作区', 'Open dual-trace workspace'),
              label: uiText('双窗', 'Dual'),
              prominent: true,
              active: this.tracePairWorkspaceController.getState().open,
              disabled:
                this.isAnalysisIdentityLocked() && !this.state.referenceTraceId,
              onclick: () => {
                this.openTracePairWorkspace();
                this.state.showResultPicker = false;
                this.state.showSessionSidebar = false;
                this.state.showStorySidebar = false;
                this.state.captureConfigSuggestion.visible = false;
              },
            })
          : null,
        this.renderHeaderIconButton({
          icon: 'add_comment',
          title: uiText('新对话', 'New chat'),
          disabled: this.isAnalysisIdentityLocked(),
          onclick: () => this.startFreshChat('new'),
        }),
        this.renderHeaderIconButton({
          icon: 'forum',
          title: this.state.showSessionSidebar
            ? uiText('隐藏历史对话', 'Hide chat history')
            : uiText('历史对话', 'Chat history'),
          active: this.state.showSessionSidebar,
          onclick: () => {
            this.state.showSessionSidebar = !this.state.showSessionSidebar;
            if (this.state.showSessionSidebar) {
              this.state.showStorySidebar = false;
              this.state.showTracePicker = false;
              this.state.showResultPicker = false;
              this.state.captureConfigSuggestion.visible = false;
            }
            m.redraw();
          },
        }),
      m(PopupMenu, {
        position: PopupPosition.BottomEnd,
        trigger: this.renderHeaderIconButton({
          icon: 'more_horiz',
          title: uiText('工具与布局', 'Tools and layout'),
        }),
      }, [
        isInRpcMode
          ? m(MenuItem, {
              icon: 'fact_check',
              label: uiText('分析结果对比…', 'Compare analysis results…'),
              title: uiText('分析结果对比…', 'Compare analysis results…'),
              active: this.state.showResultPicker,
              onclick: () => {
                this.state.showResultPicker = true;
                this.state.resultComparisonError = null;
                this.state.showTracePicker = false;
                this.state.showSessionSidebar = false;
                this.state.showStorySidebar = false;
                this.state.captureConfigSuggestion.visible = false;
                void (async () => {
                  await this.postWindowHeartbeat();
                  await this.fetchAnalysisResults();
                })();
                m.redraw();
              },
            })
          : null,
        m(MenuItem, {
          icon: 'tune',
          label: uiText('建议抓取配置', 'Suggest capture config'),
          title: isBackendConnected
            ? uiText('建议抓取配置', 'Suggest capture config')
            : uiText(
                '连接后端后才能建议抓取配置',
                'Connect the backend before suggesting a capture config',
              ),
          active: this.state.captureConfigSuggestion.visible,
          disabled: !isBackendConnected,
          onclick: isBackendConnected ? () => this.toggleCaptureConfigSuggestion() : undefined,
        }),
        m(MenuItem, {
          icon: 'movie',
          label: uiText('场景还原', 'Scene Story'),
          title: this.state.showStorySidebar
            ? uiText('隐藏场景还原', 'Hide Scene Story')
            : uiText('场景还原', 'Scene Story'),
          active: this.state.showStorySidebar,
          onclick: () => {
            if (this.state.showStorySidebar) {
              this.state.showStorySidebar = false;
            } else {
              void this.handleSceneReconstructCommand();
              this.state.showSessionSidebar = false;
              this.state.showTracePicker = false;
              this.state.showResultPicker = false;
              this.state.captureConfigSuggestion.visible = false;
            }
            m.redraw();
          },
        }),
        m(MenuDivider),
        isDockedSidebar
          ? this.renderSidebarLayoutSwitch(floatingState.sidebar.layout)
          : null,
        isDockedSidebar
          ? m(MenuItem, {
              icon: 'open_in_new',
              label: uiText('浮动窗口', 'Floating window'),
              title: this.isAnalysisIdentityLocked()
                ? uiText(
                    '分析运行中，完成或停止后可切换挂载位置',
                    'Finish or stop the analysis before changing the window location',
                  )
                : uiText(
                    '弹出为浮动窗口（可拖动、可调整大小、跨标签页保持可见）',
                    'Open as a draggable, resizable floating window that stays visible across tabs',
                  ),
              disabled: this.isAnalysisIdentityLocked(),
              onclick: this.isAnalysisIdentityLocked() ? undefined : () => this.popOutToFloatingWindow(),
            })
          : null,
        m(MenuItem, {
          icon: 'settings',
          label: uiText('设置', 'Settings'),
          title: this.isAnalysisIdentityLocked()
            ? uiText(
                '分析运行中，设置保持只读',
                'Settings are read-only while analysis is running',
              )
            : uiText('设置', 'Settings'),
          disabled: this.isAnalysisIdentityLocked(),
          onclick: this.isAnalysisIdentityLocked() ? undefined : () => this.openSettings(),
        }),
      ]),
      isDockedSidebar ? this.renderHeaderIconButton({
        icon: floatingState.sidebar.layout === 'right' ? 'right_panel_close' : 'bottom_panel_close',
        title: uiText('收起 AI 面板', 'Collapse AI panel'),
        onclick: () => toggleSidebarCollapsedWithTransientState(),
      }) : null,
    ]);
  }

  private renderHeaderIconButton(attrs: {
    icon: string;
    title: string;
    onclick?: () => void;
    active?: boolean;
    disabled?: boolean;
    label?: string;
    prominent?: boolean;
  }): m.Vnode {
    return m(
      'button.ai-header-icon-btn',
      {
        'type': 'button',
        'aria-label': attrs.title,
        'aria-pressed': attrs.active,
        title: attrs.title,
        onclick: attrs.disabled ? undefined : attrs.onclick,
        disabled: attrs.disabled,
        class: [
          attrs.active ? 'active' : '',
          attrs.disabled ? 'disabled' : '',
          attrs.prominent ? 'ai-header-icon-btn--prominent' : '',
        ]
          .filter(Boolean)
          .join(' '),
      },
      [m('i.pf-icon', attrs.icon), attrs.label ? m('span', attrs.label) : null],
    );
  }

  private renderSidebarLayoutSwitch(layout: 'right' | 'bottom'): m.Children {
    const setLayout = (next: 'right' | 'bottom') => {
      const s = getFloatingState();
      updateFloatingState({
        sidebar: {
          ...s.sidebar,
          layout: next,
          collapsed: false,
        },
      });
      if (next === 'bottom') {
        clampSidebarHeight();
      } else {
        clampSidebarWidth();
      }
      m.redraw();
    };

    return [
      m(MenuItem, {
        label: uiText('停靠右侧', 'Dock right'),
        icon: 'right_panel_open',
        active: layout === 'right',
        onclick: () => setLayout('right'),
      }),
      m(MenuItem, {
        label: uiText('停靠底部', 'Dock bottom'),
        icon: 'bottom_panel_open',
        active: layout === 'bottom',
        onclick: () => setLayout('bottom'),
      }),
    ];
  }

  private toggleCaptureConfigSuggestion(): void {
    const suggestion = this.state.captureConfigSuggestion;
    suggestion.visible = !suggestion.visible;
    if (suggestion.visible) {
      if (!suggestion.request.trim()) {
        suggestion.request = this.state.input.trim();
      }
      this.state.showTracePicker = false;
      this.state.showResultPicker = false;
      this.state.showSessionSidebar = false;
      this.state.showStorySidebar = false;
    }
    m.redraw();
  }

  private renderCaptureConfigSuggestionPanel(): m.Children {
    const suggestion = this.state.captureConfigSuggestion;
    return m('section.ai-capture-config-panel', [
      m('div.ai-capture-config-header', [
        m('div.ai-capture-config-title', [
          m('i.pf-icon', 'tune'),
          m('span', uiText('建议抓取配置', 'Suggest capture config')),
        ]),
        m(
          'button.ai-capture-config-close',
          {
            title: uiText('关闭', 'Close'),
            onclick: () => {
              suggestion.visible = false;
              m.redraw();
            },
          },
          m('i.pf-icon', 'close'),
        ),
      ]),
      m(
        'form.ai-capture-config-form',
        {
          onsubmit: (event: Event) => {
            event.preventDefault();
            void this.requestCaptureConfigProposal();
          },
        },
        [
          m('label.ai-capture-config-field.ai-capture-config-field--wide', [
            m('span', uiText('分析目标', 'Intent')),
            m('textarea', {
              value: suggestion.request,
              rows: 2,
              placeholder: uiText('排查启动卡顿', 'debug startup jank'),
              oninput: (event: Event) => {
                suggestion.request = (
                  event.target as HTMLTextAreaElement
                ).value;
              },
            }),
          ]),
          m('label.ai-capture-config-field', [
            m('span', uiText('应用包名', 'App package')),
            m('input', {
              type: 'text',
              value: suggestion.app,
              placeholder: 'com.example.app',
              oninput: (event: Event) => {
                suggestion.app = (event.target as HTMLInputElement).value;
              },
            }),
          ]),
          m('label.ai-capture-config-field', [
            m('span', uiText('时长', 'Duration')),
            m('input', {
              type: 'number',
              min: '1',
              step: '1',
              value: suggestion.durationSeconds,
              placeholder: '15',
              oninput: (event: Event) => {
                suggestion.durationSeconds = (
                  event.target as HTMLInputElement
                ).value;
              },
            }),
          ]),
          m('label.ai-capture-config-field.ai-capture-config-field--wide', [
            m('span', uiText('额外 atrace 分类', 'Extra atrace categories')),
            m('input', {
              type: 'text',
              value: suggestion.categories,
              placeholder: 'gfx, view',
              oninput: (event: Event) => {
                suggestion.categories = (
                  event.target as HTMLInputElement
                ).value;
              },
            }),
          ]),
          m('div.ai-capture-config-actions', [
            m(
              'button.ai-capture-config-submit',
              {
                type: 'submit',
                disabled: suggestion.loading,
              },
              [
                m(
                  'i.pf-icon',
                  suggestion.loading ? 'hourglass_empty' : 'preview',
                ),
                suggestion.loading
                  ? uiText('正在预览…', 'Previewing…')
                  : uiText('预览', 'Preview'),
              ],
            ),
          ]),
        ],
      ),
      suggestion.error
        ? m('div.ai-capture-config-error', [
            m('i.pf-icon', 'error'),
            m('span', suggestion.error),
          ])
        : null,
      suggestion.proposal
        ? this.renderCaptureConfigProposal(suggestion.proposal)
        : null,
    ]);
  }

  private renderCaptureConfigProposal(
    proposal: TraceConfigProposalV1,
  ): m.Children {
    const configCommand = formatTraceConfigCommand(proposal.command.config);
    const captureCommand = formatTraceConfigCommand(proposal.command.capture);
    return m('div.ai-capture-config-result', [
      m('div.ai-capture-config-summary', [
        m('span.ai-capture-config-chip.primary', proposal.presetLabel),
        m('span.ai-capture-config-chip', proposal.confidence),
        m('span.ai-capture-config-chip', `${proposal.config.durationSeconds}s`),
        m('span.ai-capture-config-chip', `${proposal.config.bufferSizeKb} KB`),
      ]),
      this.renderCaptureConfigList(
        uiText('配置依据', 'Rationale'),
        proposal.rationale,
      ),
      this.renderCaptureConfigList(
        uiText('警告', 'Warnings'),
        proposal.warnings,
        'warning',
      ),
      proposal.blockedDangerousOptions.length > 0
        ? m('div.ai-capture-config-danger', [
            m('div.ai-capture-config-section-title', [
              m('i.pf-icon', 'gpp_bad'),
              m(
                'span',
                uiText('已拦截的危险选项', 'Blocked dangerous options'),
              ),
            ]),
            m(
              'div.ai-capture-config-danger-chips',
              proposal.blockedDangerousOptions.map((option) =>
                m('span.ai-capture-config-danger-chip', option),
              ),
            ),
          ])
        : null,
      this.renderCaptureConfigCommand(
        uiText('配置命令', 'Config command'),
        configCommand,
      ),
      this.renderCaptureConfigCommand(
        uiText('抓取命令', 'Capture command'),
        captureCommand,
      ),
      m('details.ai-capture-config-textproto', {open: true}, [
        m('summary', [
          m('span', uiText('Textproto 预览', 'Textproto preview')),
          m(
            'button.ai-capture-config-copy',
            {
              type: 'button',
              title: uiText('复制 textproto', 'Copy textproto'),
              onclick: (event: Event) => {
                event.preventDefault();
                void this.copyTextToClipboard(proposal.config.textproto);
              },
            },
            [m('i.pf-icon', 'content_copy'), m('span', uiText('复制', 'Copy'))],
          ),
        ]),
        m('pre', proposal.config.textproto),
      ]),
      m('div.ai-capture-config-preview-only', [
        m('i.pf-icon', 'verified_user'),
        m(
          'span',
          uiText(
            '仅为预览，尚未开始抓取。',
            'Preview only. No capture has been started.',
          ),
        ),
      ]),
    ]);
  }

  private renderCaptureConfigList(
    title: string,
    items: string[],
    tone?: 'warning',
  ): m.Children {
    if (items.length === 0) return null;
    return m(`div.ai-capture-config-section${tone ? `.${tone}` : ''}`, [
      m('div.ai-capture-config-section-title', title),
      m(
        'ul',
        items.map((item) => m('li', item)),
      ),
    ]);
  }

  private renderCaptureConfigCommand(
    label: string,
    command: string,
  ): m.Children {
    return m('div.ai-capture-config-command', [
      m('div.ai-capture-config-command-label', label),
      m('code', command),
      m(
        'button.ai-capture-config-copy',
        {
          type: 'button',
          title: uiText(`复制${label}`, `Copy ${label.toLowerCase()}`),
          onclick: () => {
            void this.copyTextToClipboard(command);
          },
        },
        [m('i.pf-icon', 'content_copy'), m('span', uiText('复制', 'Copy'))],
      ),
    ]);
  }

  private async requestCaptureConfigProposal(): Promise<void> {
    const suggestion = this.state.captureConfigSuggestion;
    const payloadResult = buildTraceConfigProposalPayload(suggestion);
    if (!payloadResult.ok) {
      suggestion.error = payloadResult.error;
      suggestion.proposal = null;
      m.redraw();
      return;
    }

    const backendUrl = this.state.settings.backendUrl.trim();
    if (!backendUrl) {
      suggestion.error = uiText('必须填写后端 URL', 'Backend URL is required');
      suggestion.proposal = null;
      m.redraw();
      return;
    }

    suggestion.loading = true;
    suggestion.error = null;
    suggestion.proposal = null;
    m.redraw();

    try {
      const response = await this.fetchBackend(
        buildSmartPerfettoWorkspaceApiUrl(
          backendUrl,
          'trace-config',
          '/proposals',
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payloadResult.payload),
        },
      );
      const data = (await response
        .json()
        .catch(() => null)) as TraceConfigProposalApiResponse | null;
      if (!response.ok || !data?.success || !data.proposal) {
        suggestion.error =
          data?.error ||
          uiText(
            `请求失败：HTTP ${response.status}`,
            `Request failed: HTTP ${response.status}`,
          );
        return;
      }
      suggestion.proposal = data.proposal;
    } catch (error) {
      suggestion.error = error instanceof Error ? error.message : String(error);
    } finally {
      suggestion.loading = false;
      m.redraw();
    }
  }

  private formatBackendTraceStatusTitle(): string {
    const traceId = this.state.backendTraceId?.trim();
    return traceId
      ? uiText(
          `Trace 已附加到 AI 后端：${traceId}`,
          `Trace attached to AI backend: ${traceId}`,
        )
      : uiText(
          'Trace 已通过 RPC 加载；正在等待 AI 后端上传',
          'Trace loaded via RPC; waiting for AI backend upload',
        );
  }

  view(vnode: m.Vnode<AIPanelAttrs>) {
    if (this.state.analysisMode === 'conversation') {
      void this.hydrateConversationHistory().catch(() => undefined);
    }
    // Detect selection changes and update slice card state.
    this.updateSliceCard();

    // AI Everywhere: consume pending selection analysis (one-shot, Codex #4).
    // Read + clear atomically to prevent re-trigger on the next redraw.
    const pending = getAISharedState().pendingSelectionAnalysis;
    if (pending && !this.state.isLoading) {
      updateAISharedState({pendingSelectionAnalysis: null});
      const durMs = ((pending.endNs - pending.startNs) / 1e6).toFixed(1);
      this.state.input = uiText(
        `分析当前时间/轨道选区的性能（${durMs}ms），包括关键线程的 CPU 调度、大小核分布和频率、主要耗时 Slice 诊断`,
        `Analyze the current time/track selection (${durMs}ms), including CPU scheduling, core type and frequency for key threads, plus the longest slices`,
      );
      // Defer to avoid triggering async work inside view()
      setTimeout(() => this.sendMessage(), 0);
    }

    const providerLabel = this.serverStatus.connected
      ? this.serverStatus.runtime
        ? providerRuntimeLabel(this.serverStatus.runtime)
        : 'AI Agent'
      : 'Backend';
    const workspaceContext = getSmartPerfettoRequestContext();
    const isConnected = this.serverStatus.connected;
    const aiDisabled = this.isAiDisabled();
    // Check backend availability: engine in HTTP_RPC mode, OR backend upload completed/in-progress
    // With non-blocking upload, WASM engine is used for UI while backend runs separately
    const oidcMode = isSmartPerfettoOidcMode();
    const engineInRpcMode = !oidcMode && this.engine?.mode === 'HTTP_RPC';
    const hasBackendTrace = !!this.state.backendTraceId;
    const backendUploadState = getBackendUploadState();
    const hasUploadInProgress =
      !oidcMode && backendUploadState.state === 'uploading';
    const isInRpcMode = oidcMode
      ? hasBackendTrace
      : engineInRpcMode || hasBackendTrace || hasUploadInProgress;
    const canSendFromCurrentSurface =
      isInRpcMode || this.state.analysisMode === 'conversation';
    const analysisInputLocked = this.isAnalysisInputLocked();
    const paneConnectionHint = this.tracePairWorkspaceController.connectionHint();
    const baselineName = this.tracePairWorkspaceController.paneName('current') ||
      this.state.tracePairBaselineTraceName || this.getCurrentTraceName();
    const comparisonName = this.tracePairWorkspaceController.paneName('reference') ||
      this.state.referenceTraceName || uiText('对比 Trace', 'Comparison Trace');
    const runSupplementOpen = this.isRunSupplementComposerOpen();
    const composerDisabled =
      (analysisInputLocked && !runSupplementOpen) || !canSendFromCurrentSurface;
    const conversationRunning = this.conversationRunning();
    // Names for the context chip and the labels questions record.
    this.ensureAnalysisContextCodebaseLabels();

    return m(
      'div.ai-panel',
      {
        'lang': uiOutputLanguage() === 'zh-CN' ? 'zh-CN' : 'en',
      },
      [
        // Settings Modal
        this.state.showSettings
          ? m(SettingsModal, {
              settings: this.state.settings,
              initialTab: this.settingsInitialTab,
              analysisContext: this.state.analysisContext,
              workspaceContext,
              readOnly: this.isAnalysisIdentityLocked(),
              onClose: () => this.closeSettings(),
              onSave: (newSettings: AISettings) =>
                this.saveSettings(newSettings),
              onWorkspaceChange: (workspaceId: string) =>
                this.onWorkspaceSelectionChange(workspaceId),
              onCheckStatus: (url: string, key: string) =>
                this.checkServerStatus(url, key),
              onProviderSelectionChange: () => this.onProviderSelectionChange(),
              onAnalysisContextChange: (selection: AnalysisContextSelection) =>
                this.onAnalysisContextChange(selection),
              onAnalysisAuthorizationChange: () =>
                this.onAnalysisAuthorizationChange(),
              initialStatus: this.serverStatus.connected
                ? this.serverStatus
                : undefined,
              applicationUpdateStatus: this.applicationUpdateStatus,
              applicationUpdateChecking: this.applicationUpdateChecking,
              onCheckApplicationUpdate: () =>
                this.refreshApplicationUpdateStatus(true),
            })
          : null,

        // Header - compact
        m('div.ai-header', [
          m('div.ai-header-left', [
            m('i.pf-icon.ai-header-icon', 'auto_awesome'),
            m('span.ai-header-title', uiText('AI 助手', 'AI Assistant')),
            this.serverStatus.version
              ? m(
                  'span.ai-version-chip',
                  {
                    class:
                      this.applicationUpdateStatus?.state ===
                      'update_available'
                        ? 'update-available'
                        : '',
                    title: uiText(
                      this.applicationUpdateStatus?.state === 'update_available'
                        ? `SmartPerfetto ${this.serverStatus.version}，新版本 ${this.applicationUpdateStatus.latest?.version} 可用`
                        : `SmartPerfetto 后端版本：${this.serverStatus.version}`,
                      this.applicationUpdateStatus?.state === 'update_available'
                        ? `SmartPerfetto ${this.serverStatus.version}; version ${this.applicationUpdateStatus.latest?.version} is available`
                        : `SmartPerfetto backend version: ${this.serverStatus.version}`,
                    ),
                  },
                  [
                    `v${this.serverStatus.version}`,
                    this.applicationUpdateStatus?.state === 'update_available'
                      ? m('i.pf-icon', 'arrow_upward')
                      : null,
                  ],
                )
              : null,
            m('span.ai-status-dot', {
              class: isConnected ? 'connected' : 'disconnected',
              title: providerLabel,
            }),
            m('span.ai-status-text', providerLabel),
            aiDisabled
              ? m(
                  'span.ai-status-text.ai-disabled',
                  {title: this.aiDisabledReason()},
                  [m('i.pf-icon', 'block'), uiText('AI 已关闭', 'AI off')],
                )
              : null,
            m(
              'button.ai-workspace-chip',
              {
                title: uiText(
                  `工作区：${workspaceContext.workspaceId}\n租户：${workspaceContext.tenantId}\n用户：${workspaceContext.userId}\n窗口：${workspaceContext.windowId}`,
                  `Workspace: ${workspaceContext.workspaceId}\nTenant: ${workspaceContext.tenantId}\nUser: ${workspaceContext.userId}\nWindow: ${workspaceContext.windowId}`,
                ),
                onclick: this.isAnalysisIdentityLocked()
                  ? undefined
                  : () => this.openSettings(),
                disabled: this.isAnalysisIdentityLocked(),
              },
              [
                m('i.pf-icon', 'workspaces'),
                m('span', workspaceContext.workspaceId),
              ],
            ),
            // SSE streaming status (visible during analysis)
            this.state.sseConnectionState !== 'disconnected'
              ? m('span.ai-status-dot', {
                  class: `sse-${this.state.sseConnectionState}`,
                  title:
                    {
                      connecting: uiText(
                        '正在连接分析流…',
                        'Connecting to analysis stream…',
                      ),
                      connected: uiText(
                        '正在流式接收分析结果',
                        'Streaming analysis results',
                      ),
                      reconnecting: uiText(
                        `正在重连（${this.state.sseRetryCount}/${this.state.sseMaxRetries}）…`,
                        `Reconnecting (${this.state.sseRetryCount}/${this.state.sseMaxRetries})…`,
                      ),
                    }[this.state.sseConnectionState] || '',
                })
              : null,
            this.state.sseConnectionState !== 'disconnected'
              ? m(
                  'span.ai-status-text',
                  {
                    connecting: uiText('连接中…', 'Connecting…'),
                    connected: uiText('流式接收中', 'Streaming'),
                    reconnecting: uiText(
                      `重试 ${this.state.sseRetryCount}/${this.state.sseMaxRetries}`,
                      `Retry ${this.state.sseRetryCount}/${this.state.sseMaxRetries}`,
                    ),
                  }[this.state.sseConnectionState] || '',
                )
              : null,
            // Backend trace status
            isInRpcMode
              ? m('span.ai-status-dot.backend', {
                  title: this.formatBackendTraceStatusTitle(),
                })
              : null,
            isInRpcMode ? m('span.ai-status-text.backend', 'RPC') : null,
            this.state.latestAnalysisSnapshot
              ? m(
                  'span.ai-status-text.snapshot',
                  {title: this.formatLatestSnapshotTitle()},
                  [
                    m('i.pf-icon', 'fact_check'),
                    this.formatLatestSnapshotLabel(),
                  ],
                )
              : null,
          ]),
          this.renderHeaderActions(isInRpcMode, hasBackendTrace, isConnected),
        ]),

        // Comparison mode indicator bar
        this.state.referenceTraceId
          ? m('div.ai-comparison-bar', [
              m('div.ai-comparison-info', [
                m('div.ai-comparison-title', [
                  m(
                    'i.pf-icon',
                    {style: 'font-size: 14px; margin-right: 4px;'},
                    'compare_arrows',
                  ),
                  uiText('Trace 对比', 'Trace comparison'),
                ]),
                m('div.ai-comparison-panes', [
                  m('span.ai-comparison-pane.primary', {title: `${this.getTracePairPaneTitle('current')}: ${baselineName}`}, [
                    m(
                      'span.ai-comparison-pane-side',
                      this.getTracePairPaneTitle('current'),
                    ),
                    m(
                      'span.ai-comparison-pane-name',
                      baselineName,
                    ),
                  ]),
                  m('span.ai-comparison-divider', 'vs'),
                  m('span.ai-comparison-pane.reference', {title: `${this.getTracePairPaneTitle('reference')}: ${comparisonName}`}, [
                    m(
                      'span.ai-comparison-pane-side',
                      this.getTracePairPaneTitle('reference'),
                    ),
                    m(
                      'span.ai-comparison-pane-name',
                      comparisonName,
                    ),
                  ]),
                ]),
              ]),
              m('div.ai-comparison-actions', [
                m(
                  'button.ai-comparison-switch',
                  {
                    onclick: () => this.openTracePairWorkspace(),
                    title: this.state.tracePairWorkspaceOpen
                      ? uiText(
                          '双 Trace 工作区已打开',
                          'Dual-trace workspace is open',
                        )
                      : uiText(
                          '同页打开两个完整 Perfetto timeline',
                          'Open two complete Perfetto timelines on this page',
                        ),
                  },
                  [
                    m(
                      'i.pf-icon',
                      this.state.tracePairWorkspaceOpen
                        ? 'visibility'
                        : 'splitscreen',
                    ),
                    this.state.tracePairWorkspaceOpen
                      ? uiText('双窗已开', 'Dual view open')
                      : uiText('打开双窗', 'Open dual view'),
                  ],
                ),
                m(
                  'button.ai-comparison-close',
                  {
                    onclick: () => this.exitComparisonMode(),
                    disabled: this.isAnalysisIdentityLocked(),
                    title: this.isAnalysisIdentityLocked()
                      ? uiText(
                          '请先停止当前分析再退出对比',
                          'Stop the current analysis before exiting comparison mode',
                        )
                      : uiText('退出对比模式', 'Exit comparison mode'),
                  },
                  [m('i.pf-icon', 'close'), uiText('退出', 'Exit')],
                ),
              ]),
            ])
          : null,

        // Main content area with optional right-side drawers.
        m(
          'div.ai-content-wrapper',
          {
            class:
              this.state.showSessionSidebar ||
              (isInRpcMode &&
                (this.state.showTracePicker ||
                  this.state.showResultPicker ||
                  this.state.showStorySidebar))
                ? 'with-sidebar'
                : '',
          },
          [
            // Left: Main content area
            m('div.ai-main-content', [
              this.renderAiDisabledBanner(),
              this.renderProviderConfigurationBanner(),
              this.renderApplicationUpdateBanner(),

              this.state.captureConfigSuggestion.visible
                ? this.renderCaptureConfigSuggestionPanel()
                : null,

              // Scene Navigation Bar (场景导航 - 自动检测 Trace 中的操作场景)
              isInRpcMode && this.trace && this.canUsePageSelection()
                ? m(SceneNavigationBar, {
                    scenes: this.state.detectedScenes,
                    trace: this.trace,
                    isLoading: this.state.scenesLoading,
                    onSceneClick: (scene, index) => {
                      if (DEBUG_AI_PANEL) {
                        console.log(
                          `[AIPanel] Jumped to scene ${index}: ${scene.type}`,
                        );
                      }
                      this.analyzeScene(scene);
                    },
                    onRefresh: () => this.state.storyState.timeline ? this.handleStoryConfirm({forceRefresh: true}) : this.detectScenesQuick(),
                  })
                : null,

              // Navigation Bookmark Bar (显示AI识别的关键时间点)
              this.state.bookmarks.length > 0 && this.trace && this.canUsePageSelection()
                ? m(NavigationBookmarkBar, {
                    bookmarks: this.state.bookmarks,
                    trace: this.trace,
                    onBookmarkClick: (bookmark, index) => {
                      if (DEBUG_AI_PANEL) {
                        console.log(
                          `Jumped to bookmark ${index}: ${bookmark.label}`,
                        );
                      }
                    },
                  })
                : null,

              // Backend Unavailable Dialog - full overlay only when no existing messages
              // When messages exist, an inline banner is shown inside the messages area instead
              !isInRpcMode && this.state.messages.length === 0
                ? m('div.ai-rpc-dialog', [
                    this.state.isRetryingBackend
                      ? m(
                          'div.ai-rpc-dialog-icon.uploading',
                          m('i.pf-icon', 'cloud_upload'),
                        )
                      : m(
                          'div.ai-rpc-dialog-icon',
                          m('i.pf-icon', 'cloud_off'),
                        ),
                    m(
                      'h3.ai-rpc-dialog-title',
                      this.state.isRetryingBackend
                        ? uiText('正在连接后端…', 'Connecting to backend…')
                        : uiText('AI 后端未连接', 'AI backend not connected'),
                    ),
                    m('p.ai-rpc-dialog-desc', [
                      uiText(
                        'Trace 已加载到 WASM 引擎，但无法连接到 AI 后端。',
                        'The trace is loaded in the WASM engine, but the AI backend is unavailable.',
                      ),
                      m('br'),
                      uiText(
                        'AI 分析功能需要后端服务支持。',
                        'AI analysis requires the backend service.',
                      ),
                    ]),
                    this.state.retryError
                      ? m(
                          'p.ai-rpc-dialog-desc',
                          {style: 'color: var(--chat-error);'},
                          [
                            m('i.pf-icon', 'error'),
                            ' ' + this.state.retryError,
                          ],
                        )
                      : null,
                    m('p.ai-rpc-dialog-hint', [
                      uiText(
                        '请确保后端服务正在运行：',
                        'Make sure the backend service is running:',
                      ),
                      m('br'),
                      m('code', 'cd backend && npm run dev'),
                      m('br'),
                      m('br'),
                      uiText(
                        '然后点击下方按钮重试连接。',
                        'Then use the button below to retry the connection.',
                      ),
                    ]),
                    this.state.isRetryingBackend
                      ? m('div.ai-upload-progress')
                      : m('div.ai-rpc-dialog-actions', [
                          m(
                            'button.ai-rpc-dialog-btn.primary',
                            {
                              onclick: () => this.retryBackendConnection(),
                            },
                            [
                              m('i.pf-icon', 'refresh'),
                              uiText('重试连接', 'Retry connection'),
                            ],
                          ),
                        ]),
                  ])
                : null,

              // Messages with auto-scroll - show when connected OR when messages exist
              isInRpcMode || this.state.messages.length > 0
                ? m(
                    'div.ai-messages',
                    {
                      'role': 'log',
                      'aria-live': 'polite',
                      'oncreate': (vnode) => {
                        this.messagesContainer = vnode.dom as HTMLElement;
                        this.scrollToBottom(true);
                      },
                      'onupdate': () => {
                        if (
                          this.state.messages.length !== this.lastMessageCount
                        ) {
                          this.lastMessageCount = this.state.messages.length;
                          this.scrollToBottom();
                        } else if (this.state.isLoading) {
                          // During streaming, content updates within existing messages
                          // (answer_token appending) don't change message count.
                          // Throttle to avoid forced reflow on every m.redraw().
                          this.throttledScrollToBottom();
                        }
                      },
                    },
                    (() => {
                      let reportLinkSequence = 0;
                      const sortedMessages = orderMessagesForDisplay(
                        this.state.messages,
                      );
                      // Build a map of msg.id → previous user message's model for change-badge
                      const prevUserModelMap = new Map<
                        string,
                        string | undefined
                      >();
                      let lastUserModel: string | undefined;
                      for (const msg of sortedMessages) {
                        if (msg.role === 'user') {
                          prevUserModelMap.set(msg.id, lastUserModel);
                          lastUserModel = msg.model;
                        }
                      }

                      return sortedMessages.map((msg) => {
                        // Round separator — visual divider between conversation rounds
                        if (msg.flowTag === 'round_separator') {
                          return m('div.ai-round-separator', {key: msg.id}, [
                            m('div.ai-round-separator-line'),
                            m('span.ai-round-separator-label', msg.content),
                            m('div.ai-round-separator-line'),
                          ]);
                        }

                        const reportSequence = msg.reportUrl
                          ? ++reportLinkSequence
                          : 0;
                        const reportLinkLabel = msg.reportUrl
                          ? uiText(
                              `查看详细分析报告 #${reportSequence} (${new Date(msg.timestamp).toLocaleTimeString('zh-CN', {hour12: false})})`,
                              `View detailed analysis report #${reportSequence} (${new Date(msg.timestamp).toLocaleTimeString('en-US', {hour12: false})})`,
                            )
                          : '';
                        const isProgressMessage =
                          msg.flowTag === 'streaming_flow' ||
                          msg.flowTag === 'progress_note';
                        const messageClass = [
                          msg.role === 'user'
                            ? 'ai-message-user'
                            : 'ai-message-assistant',
                          msg.flowTag ? `ai-message-${msg.flowTag}` : '',
                          isProgressMessage ? 'ai-message-progress' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');
                        const bubbleClass = [
                          msg.role === 'user'
                            ? 'ai-bubble-user'
                            : 'ai-bubble-assistant',
                          isProgressMessage ? 'ai-bubble-progress' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');
                        const contentClass = isProgressMessage
                          ? 'ai-message-content-progress'
                          : '';

                        return m(
                          'div.ai-message',
                          {
                            'key': msg.id,
                            'class': messageClass,
                            'data-ai-message-id': msg.id,
                          },
                          [
                            // Avatar
                            m(
                              'div.ai-avatar',
                              {
                                class:
                                  msg.role === 'user'
                                    ? 'ai-avatar-user'
                                    : 'ai-avatar-assistant',
                              },
                              msg.role === 'user'
                                ? 'U' // User initial
                                : m('i.pf-icon', 'auto_awesome'),
                            ),

                            // Message Content (wrapper so badge sits below bubble)
                            m('div.ai-bubble-wrapper', {}, [
                              m(
                                'div.ai-bubble',
                                {
                                  class: bubbleClass,
                                },
                                [
                                  msg.answerVerification
                                    ? m('div.ai-answer-verification-cue.ai-answer-verification-unfinished', {
                                        role: 'status',
                                      }, answerVerificationCueText())
                                    : null,
                                  msg.serverVerificationNotice
                                    ? m('div.ai-message-content.ai-server-verification-notice', {
                                        oncreate: ({dom}) => {
                                          (dom as HTMLElement).innerHTML = formatMessage(
                                            msg.serverVerificationNotice || '',
                                          );
                                        },
                                        onupdate: ({dom}) => {
                                          (dom as HTMLElement).innerHTML = formatMessage(
                                            msg.serverVerificationNotice || '',
                                          );
                                        },
                                      })
                                    : null,
                                  msg.teachingPipeline
                                    ? this.renderTeachingPipelineView(
                                        msg.teachingPipeline,
                                        msg.teachingPinExecution,
                                      )
                                    : // Use oncreate/onupdate to directly set innerHTML, bypassing Mithril's
                                      // reconciliation for m.trust() content. This avoids removeChild errors
                                      // that occur when multiple SSE events trigger rapid redraws.
                                      m('div.ai-message-content', {
                                        class: contentClass,
                                        onclick: (e: MouseEvent) => {
                                          const selection =
                                            window.getSelection();
                                          if (
                                            selection &&
                                            !selection.isCollapsed
                                          ) {
                                            // Don't trigger click actions while user is selecting text to copy.
                                            return;
                                          }
                                          const target =
                                            e.target as HTMLElement;
                                          const copyBtn = target.closest?.(
                                            '.ai-mermaid-copy',
                                          ) as HTMLElement | null;
                                          if (copyBtn) {
                                            const b64 =
                                              copyBtn.getAttribute(
                                                'data-mermaid-b64',
                                              );
                                            if (b64) {
                                              try {
                                                const code =
                                                  decodeBase64Unicode(b64);
                                                void this.copyTextToClipboard(
                                                  code,
                                                );
                                              } catch (err) {
                                                console.warn(
                                                  '[AIPanel] Failed to copy mermaid code:',
                                                  err,
                                                );
                                              }
                                            }
                                            return;
                                          }
                                          if (
                                            target.classList.contains(
                                              'ai-clickable-timestamp',
                                            )
                                          ) {
                                            const tsNs =
                                              target.getAttribute('data-ts');
                                            if (tsNs) {
                                              const timestampNs = BigInt(tsNs);
                                              const navigation =
                                                this.jumpToTimestamp(
                                                  timestampNs,
                                                );
                                              if (!navigation.ok) {
                                                this.addMessage({
                                                  id: this.generateId(),
                                                  role: 'assistant',
                                                  content: uiText(
                                                    `无法跳转到时间戳 ${timestampNs.toString()}ns：${navigation.error}`,
                                                    `Failed to navigate to timestamp ${timestampNs.toString()}ns: ${navigation.error}`,
                                                  ),
                                                  timestamp: Date.now(),
                                                });
                                              }
                                            }
                                          }
                                        },
                                        oncreate: (vnode: m.VnodeDOM) => {
                                          const dom = vnode.dom as HTMLElement;
                                          this.renderMessageContent(
                                            dom,
                                            msg,
                                          );
                                        },
                                        onupdate: (vnode: m.VnodeDOM) => {
                                          const dom = vnode.dom as HTMLElement;
                                          this.renderMessageContent(
                                            dom,
                                            msg,
                                          );
                                        },
                                      }),

                                  msg.serverVerificationDetails
                                    ? m('details.ai-server-verification-details', [
                                      m('summary', uiText('服务器核验详情', 'Server verification details')),
                                      m('div.ai-message-content', {
                                        oncreate: ({dom}) => {
                                          (dom as HTMLElement).innerHTML = formatMessage(
                                            msg.serverVerificationDetails || '',
                                          );
                                        },
                                        onupdate: ({dom}) => {
                                          (dom as HTMLElement).innerHTML = formatMessage(
                                            msg.serverVerificationDetails || '',
                                          );
                                        },
                                      }),
                                    ])
                                    : null,

                                  this.renderTableSourceContext(
                                    msg.sourceContext,
                                  ),
                                  msg.conversationEvidence?.length
                                    ? m('details.ai-conversation-sources', [
                                        m('summary', uiText(
                                          `来源 ${msg.conversationEvidence.length}`,
                                          `${msg.conversationEvidence.length} source(s)`,
                                        )),
                                        m('ul', msg.conversationEvidence.map(
                                          (item) => m('li', [
                                            item.label,
                                            item.source ? ` · ${item.source}` : '',
                                          ]),
                                        )),
                                      ])
                                    : null,
                                  // Detailed HTML report link and authenticated download action.
                                  msg.reportUrl
                                    ? m('div.ai-report-link', [
                                        m('i.pf-icon', 'description'),
                                        m(
                                          'a',
                                          {
                                            href: msg.reportUrl,
                                            target: '_blank',
                                            rel: 'noopener noreferrer',
                                          },
                                          reportLinkLabel,
                                        ),
                                        m(
                                          'button.ai-report-save-btn',
                                          {
                                            'type': 'button',
                                            'title': uiText(
                                              '选择路径并保存 HTML 报告',
                                              'Choose a location and save the HTML report',
                                            ),
                                            'aria-label': uiText(
                                              `保存详细分析报告 #${reportSequence}`,
                                              `Save detailed analysis report #${reportSequence}`,
                                            ),
                                            'onclick': (e: MouseEvent) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              void this.saveReport(
                                                msg.reportUrl!,
                                              );
                                            },
                                          },
                                          uiText('保存 HTML', 'Save HTML'),
                                        ),
                                      ])
                                    : null,

                                  this.renderSmartScenePreviewCard(msg),
                                  this.renderSmartSelectionInlineActions(msg),
                                  this.renderQuickRunReceipt(msg.quickRun),
                                  this.renderAnalysisReceipt(
                                    msg.analysisReceipt,
                                    msg.knowledgeUseReceipt !== undefined,
                                  ),
                                  this.renderSourceUseReceipt(
                                    msg.sourceUseReceipt,
                                  ),
                                  this.renderKnowledgeUseReceipt(
                                    msg.knowledgeUseReceipt,
                                  ),
                                  this.renderExternalIssueReporting(msg),
                                  this.renderUiActionProposals(
                                    msg.uiActionProposals,
                                  ),

                                  // SQL Result
                                  (() => {
                                    const sqlResult = msg.sqlResult;
                                    if (!sqlResult) return null;
                                    const rawQuery =
                                      sqlResult.query || msg.query || '';
                                    const query = sqlResult.hideQuery
                                      ? ''
                                      : rawQuery;
                                    const formattedSql = query
                                      ? this.sqlFormatForMessage(msg.id, query)
                                      : null;

                                    // For skill_section messages with sectionTitle, render compact table only
                                    if (sqlResult.sectionTitle && !query) {
                                      // Auto-collapse tables marked as defaultCollapsed on first render
                                      if (
                                        sqlResult.defaultCollapsed &&
                                        !this.state.collapsedTables.has(
                                          msg.id,
                                        ) &&
                                        !this.state.collapsedTables.has(
                                          `_init_${msg.id}`,
                                        )
                                      ) {
                                        this.state.collapsedTables.add(msg.id);
                                        this.state.collapsedTables.add(
                                          `_init_${msg.id}`,
                                        ); // Mark as initialized
                                      }

                                      const isCollapsed =
                                        sqlResult.collapsible &&
                                        this.state.collapsedTables.has(msg.id);

                                      if (isCollapsed) {
                                        // Render collapsed: just a clickable title bar
                                        return m('div', [
                                          this.renderTableSourceContext(
                                            sqlResult.sourceContext,
                                          ),
                                          this.renderQueryReview(
                                            sqlResult.queryReview,
                                          ),
                                          m(
                                            'div.ai-collapsed-table',
                                            {
                                              style: {
                                                padding: '8px 12px',
                                                background:
                                                  'var(--chat-bg-secondary)',
                                                border:
                                                  '1px solid var(--chat-border)',
                                                borderRadius: '6px',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '8px',
                                                opacity: '0.7',
                                              },
                                              onclick: () => {
                                                this.state.collapsedTables.delete(
                                                  msg.id,
                                                );
                                                m.redraw();
                                              },
                                            },
                                            [
                                              m(
                                                'i.pf-icon',
                                                {style: {fontSize: '14px'}},
                                                'chevron_right',
                                              ),
                                              m(
                                                'span',
                                                {
                                                  style: {
                                                    fontSize: '13px',
                                                    fontWeight: '500',
                                                  },
                                                },
                                                uiText(
                                                  `${sqlResult.sectionTitle}（${sqlResult.rowCount} 条）${sqlResult.preview ? ' · 预览' : ''}`,
                                                  `${sqlResult.sectionTitle} (${sqlResult.rowCount} rows)${sqlResult.preview ? ' · Preview' : ''}`,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ]);
                                      }

                                      // Render expanded table with optional collapse toggle
                                      return m('div', [
                                        this.renderTableSourceContext(
                                          sqlResult.sourceContext,
                                        ),
                                        this.renderQueryReview(
                                          sqlResult.queryReview,
                                        ),
                                        sqlResult.collapsible
                                          ? m(
                                              'div.ai-table-collapse-toggle',
                                              {
                                                style: {
                                                  padding: '4px 8px',
                                                  cursor: 'pointer',
                                                  display: 'flex',
                                                  alignItems: 'center',
                                                  gap: '4px',
                                                  fontSize: '12px',
                                                  color:
                                                    'var(--chat-text-secondary)',
                                                },
                                                onclick: () => {
                                                  this.state.collapsedTables.add(
                                                    msg.id,
                                                  );
                                                  m.redraw();
                                                },
                                              },
                                              [
                                                m(
                                                  'i.pf-icon',
                                                  {style: {fontSize: '12px'}},
                                                  'expand_less',
                                                ),
                                                m(
                                                  'span',
                                                  uiText('收起', 'Collapse'),
                                                ),
                                              ],
                                            )
                                          : null,
                                        m(SqlResultTable, {
                                          columns: sqlResult.columns,
                                          preview: sqlResult.preview,
                                          rows: sqlResult.maxVisibleRows
                                            ? sqlResult.rows.slice(
                                                0,
                                                sqlResult.maxVisibleRows,
                                              )
                                            : sqlResult.rows,
                                          rowCount: sqlResult.maxVisibleRows && !sqlResult.preview
                                            ? Math.min(
                                                sqlResult.rowCount,
                                                sqlResult.maxVisibleRows,
                                              )
                                            : sqlResult.rowCount,
                                          query: '', // No SQL display
                                          title: sqlResult.sectionTitle, // Pass title to table
                                          trace: vnode.attrs.trace,
                                          onPin: (data) => this.handlePin(data),
                                          onInteraction: (interaction) =>
                                            this.handleInteraction(interaction), // v2.0 Focus Tracking
                                          expandableData:
                                            sqlResult.expandableData,
                                          summary: sqlResult.summary,
                                          metadata: sqlResult.metadata, // Pass metadata for header display
                                        }),
                                      ]);
                                    }

                                    // Regular SQL result with outer header
                                    return m('div', [
                                      this.renderTableSourceContext(
                                        sqlResult.sourceContext,
                                      ),
                                      this.renderQueryReview(
                                        sqlResult.queryReview,
                                      ),
                                      m('div.ai-sql-card', [
                                        m('div.ai-sql-header', [
                                          m('div.ai-sql-title', [
                                            m('i.pf-icon', 'table_chart'),
                                            m(
                                              'span',
                                              uiText(
                                                `${sqlResult.rowCount.toLocaleString()} 行`,
                                                `${sqlResult.rowCount.toLocaleString()} rows`,
                                              ),
                                            ),
                                          ]),
                                          m('div.ai-sql-actions', [
                                            m(
                                              'button.ai-sql-action-btn',
                                              {
                                                onclick: () =>
                                                  this.copyToClipboard(
                                                    formattedSql?.text || query,
                                                  ),
                                                title:
                                                  formattedSql?.status ===
                                                  'failed'
                                                    ? uiText(
                                                        '复制 SQL（格式化器不可用）',
                                                        'Copy SQL (formatter unavailable)',
                                                      )
                                                    : uiText(
                                                        '复制格式化后的 SQL',
                                                        'Copy formatted SQL',
                                                      ),
                                              },
                                              [
                                                m('i.pf-icon', 'content_copy'),
                                                m(
                                                  'span',
                                                  uiText('复制', 'Copy'),
                                                ),
                                              ],
                                            ),
                                            query
                                              ? m(
                                                  'button.ai-sql-action-btn',
                                                  {
                                                    onclick: () =>
                                                      this.handlePin({
                                                        query:
                                                          formattedSql?.text ||
                                                          query,
                                                        columns:
                                                          sqlResult.columns,
                                                        rows: sqlResult.rows.slice(
                                                          0,
                                                          100,
                                                        ),
                                                        timestamp: Date.now(),
                                                      }),
                                                    title: uiText(
                                                      '收藏结果',
                                                      'Save result',
                                                    ),
                                                  },
                                                  [
                                                    m(
                                                      'i.pf-icon',
                                                      'bookmark_add',
                                                    ),
                                                    m(
                                                      'span',
                                                      uiText('收藏', 'Save'),
                                                    ),
                                                  ],
                                                )
                                              : null,
                                          ]),
                                        ]),
                                        query
                                          ? m(
                                              'div.ai-sql-query',
                                              formattedSql?.text ||
                                                query.trim(),
                                            )
                                          : null,
                                        m(SqlResultTable, {
                                          columns: sqlResult.columns,
                                          rows: sqlResult.rows,
                                          preview: sqlResult.preview,
                                          rowCount: sqlResult.rowCount,
                                          query: formattedSql?.text || query,
                                          trace: vnode.attrs.trace, // 传入 trace 对象以支持时间戳跳转
                                          onPin: (data) => this.handlePin(data),
                                          onExport: (format) =>
                                            this.exportResult(
                                              sqlResult,
                                              format,
                                            ),
                                          onInteraction: (interaction) =>
                                            this.handleInteraction(interaction), // v2.0 Focus Tracking
                                          expandableData:
                                            sqlResult.expandableData,
                                          summary: sqlResult.summary,
                                          metadata: sqlResult.metadata, // Pass metadata for header display
                                        }),
                                      ]),
                                    ]);
                                  })(),

                                  // Chart Data Visualization
                                  msg.chartData
                                    ? m(
                                        'div.ai-chart-card',
                                        {
                                          style: {
                                            marginTop: '12px',
                                            borderRadius: '8px',
                                            border:
                                              '1px solid var(--chat-border)',
                                            overflow: 'hidden',
                                          },
                                        },
                                        [
                                          m(ChartVisualizer, {
                                            chartData: msg.chartData,
                                            width: 400,
                                            height: 280,
                                          }),
                                        ],
                                      )
                                    : null,

                                  // Metric Card Visualization
                                  msg.metricData
                                    ? m(
                                        'div.ai-metric-card',
                                        {
                                          style: {
                                            marginTop: '12px',
                                            padding: '16px 20px',
                                            borderRadius: '8px',
                                            border:
                                              '1px solid var(--chat-border)',
                                            background: 'var(--chat-bg)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '16px',
                                          },
                                        },
                                        (() => {
                                          const metricStyle = metricStatusStyle(
                                            msg.metricData.status,
                                          );
                                          return [
                                            m(
                                              'div',
                                              {
                                                style: {
                                                  width: '48px',
                                                  height: '48px',
                                                  borderRadius: '50%',
                                                  background: metricStyle.bg,
                                                  display: 'flex',
                                                  alignItems: 'center',
                                                  justifyContent: 'center',
                                                },
                                              },
                                              [
                                                m(
                                                  'i.pf-icon',
                                                  {
                                                    style: {
                                                      fontSize: '24px',
                                                      color: metricStyle.fg,
                                                    },
                                                  },
                                                  metricStyle.icon,
                                                ),
                                              ],
                                            ),
                                            m('div', {style: {flex: 1}}, [
                                              m(
                                                'div',
                                                {
                                                  style: {
                                                    fontSize: '12px',
                                                    color:
                                                      'var(--chat-text-secondary)',
                                                    marginBottom: '4px',
                                                  },
                                                },
                                                msg.metricData.title,
                                              ),
                                              m(
                                                'div',
                                                {
                                                  style: {
                                                    fontSize: '28px',
                                                    fontWeight: '600',
                                                    color: 'var(--chat-text)',
                                                    lineHeight: '1.2',
                                                  },
                                                },
                                                [
                                                  String(msg.metricData.value),
                                                  msg.metricData.unit
                                                    ? m(
                                                        'span',
                                                        {
                                                          style: {
                                                            fontSize: '14px',
                                                            fontWeight: '400',
                                                            color:
                                                              'var(--chat-text-secondary)',
                                                            marginLeft: '4px',
                                                          },
                                                        },
                                                        msg.metricData.unit,
                                                      )
                                                    : null,
                                                ],
                                              ),
                                              msg.metricData.delta
                                                ? m(
                                                    'div',
                                                    {
                                                      style: {
                                                        fontSize: '12px',
                                                        color:
                                                          msg.metricData.delta.startsWith(
                                                            '+',
                                                          )
                                                            ? 'var(--chat-success)'
                                                            : msg.metricData.delta.startsWith(
                                                                  '-',
                                                                )
                                                              ? 'var(--chat-error)'
                                                              : 'var(--chat-text-secondary)',
                                                        marginTop: '4px',
                                                      },
                                                    },
                                                    msg.metricData.delta,
                                                  )
                                                : null,
                                            ]),
                                          ];
                                        })(),
                                      )
                                    : null,
                                ],
                              ),

                              // Model-change badge — below bubble, inside wrapper so it stacks vertically
                              msg.role === 'user' &&
                              msg.model &&
                              msg.model !== prevUserModelMap.get(msg.id)
                                ? m(
                                    'div.ai-model-badge',
                                    {
                                      title: uiText(
                                        `已切换到：${msg.model}`,
                                        `Switched to: ${msg.model}`,
                                      ),
                                    },
                                    [
                                      m(
                                        'i.pf-icon',
                                        {
                                          style: {
                                            fontSize: '11px',
                                            verticalAlign: 'middle',
                                          },
                                        },
                                        'swap_horiz',
                                      ),
                                      m('span', ` ${msg.model}`),
                                    ],
                                  )
                                : null,
                              // The analysis context this question was actually sent with.
                              msg.role === 'user' && msg.submittedAnalysisContext
                                ? m('div.ai-model-badge.ai-submitted-context', {
                                    title: uiText('这个问题发送时使用的源码与知识库', 'Source and knowledge this question was sent with'),
                                  }, [
                                    m('i.pf-icon', {style: {fontSize: '11px', verticalAlign: 'middle'}}, 'source'),
                                    m('span', ` ${analysisContextSummary(msg.submittedAnalysisContext)}`),
                                  ])
                                : null,
                              msg.runSupplement
                                ? renderRunSupplementStatus(
                                    msg.runSupplement,
                                    {
                                      windowOpen: runSupplementOpen,
                                      textAvailable: !isPrivateQueryStoragePlaceholder(msg.content),
                                      runActive: this.state.isLoading,
                                      // Stopping an unrelated later run is not what this button offers.
                                      supersededByActiveRun: this.state.isLoading &&
                                        !this.runSupplementLedger.entries.some((entry) => entry.key === msg.id),
                                    },
                                    {
                                      onRetry: () => void this.submitRunSupplement({query: msg.content, privateContent: msg.privateContent === true}),
                                      onEdit: () => this.restoreRunSupplementToInput(msg.content, msg.privateContent === true),
                                      onRestart: () => this.restartWithRunSupplement(msg),
                                    },
                                  )
                                : null,
                            ]), // end ai-bubble-wrapper

                            // Message actions — available during normal input,
                            // answer streaming, and report generation.
                            !isProgressMessage && msg.content.trim().length > 0
                              ? m('div.ai-feedback-bar', [
                                  m(
                                    'button.ai-feedback-btn',
                                    {
                                      class: this.copiedMessageIds.has(msg.id)
                                        ? 'active'
                                        : '',
                                      title: this.copiedMessageIds.has(msg.id)
                                        ? uiText('已复制', 'Copied')
                                        : uiText('复制回复', 'Copy response'),
                                      onclick: () => {
                                        void this.copyMessageContent(msg);
                                      },
                                    },
                                    m(
                                      'i.pf-icon',
                                      this.copiedMessageIds.has(msg.id)
                                        ? 'check'
                                        : 'content_copy',
                                    ),
                                  ),
                                  msg.role === 'assistant' &&
                                  msg.content.length > 50
                                    ? m(
                                        'button.ai-feedback-btn',
                                        {
                                          class:
                                            (this.state as any)[
                                              `feedback_${msg.id}`
                                            ] === 'positive'
                                              ? 'active'
                                              : '',
                                          title: uiText('有用', 'Helpful'),
                                          onclick: () => {
                                            (this.state as any)[
                                              `feedback_${msg.id}`
                                            ] = 'positive';
                                            this.submitFeedback(
                                              msg.id,
                                              'positive',
                                            );
                                          },
                                        },
                                        m('i.pf-icon', 'thumb_up'),
                                      )
                                    : null,
                                  msg.role === 'assistant' &&
                                  msg.content.length > 50
                                    ? m(
                                        'button.ai-feedback-btn',
                                        {
                                          class:
                                            (this.state as any)[
                                              `feedback_${msg.id}`
                                            ] === 'negative'
                                              ? 'active'
                                              : '',
                                          title: uiText('不准确', 'Inaccurate'),
                                          onclick: () => {
                                            (this.state as any)[
                                              `feedback_${msg.id}`
                                            ] = 'negative';
                                            this.submitFeedback(
                                              msg.id,
                                              'negative',
                                            );
                                          },
                                        },
                                        m('i.pf-icon', 'thumb_down'),
                                      )
                                    : null,
                                ])
                              : null,

                            msg.flowTag === 'welcome' && sortedMessages.length === 1 &&
                              hasBackendTrace && !composerDisabled && !this.state.isLoading &&
                              !aiDisabled && !this.state.input &&
                              this.renderQuestionSuggestions(),
                          ],
                        );
                      });
                    })(),
                    // Loading Indicator with phase context
                    this.state.isLoading
                      ? m('div.ai-message.ai-message-assistant', [
                          m('div.ai-avatar.ai-avatar-assistant', [
                            m('i.pf-icon', 'auto_awesome'),
                          ]),
                          m('div.ai-bubble.ai-bubble-assistant', [
                            m('div.ai-typing-indicator', [
                              m('span.ai-typing-dot'),
                              m('span.ai-typing-dot'),
                              m('span.ai-typing-dot'),
                              this.state.loadingPhase
                                ? m(
                                    'span.ai-typing-phase',
                                    this.state.loadingPhase,
                                  )
                                : null,
                            ]),
                          ]),
                        ])
                      : null,

                    // Backend connecting indicator — animated progress during background upload
                    hasUploadInProgress &&
                      !hasBackendTrace &&
                      !this.state.isLoading
                      ? m('div.ai-connecting-indicator', [
                          m('i.pf-icon', 'cloud_upload'),
                          m(
                            'span',
                            uiText(
                              '正在连接 AI 后端...',
                              'Connecting to AI backend...',
                            ),
                          ),
                          m('div.ai-upload-progress'),
                        ])
                      : null,

                    // Inline disconnection banner — shown when backend drops mid-conversation
                    !isInRpcMode &&
                      this.state.analysisMode !== 'conversation' &&
                      this.state.messages.length > 0
                      ? m('div.ai-disconnect-banner', [
                          m('i.pf-icon', 'cloud_off'),
                          m(
                            'span',
                            uiText(
                              'AI 后端连接已断开',
                              'AI backend connection lost',
                            ),
                          ),
                          this.state.isRetryingBackend
                            ? m(
                                'span.ai-disconnect-retrying',
                                uiText('重试中...', 'Retrying...'),
                              )
                            : m(
                                'button.ai-disconnect-retry-btn',
                                {
                                  onclick: () => this.retryBackendConnection(),
                                },
                                uiText('重试连接', 'Retry connection'),
                              ),
                        ])
                      : null,
                  )
                : null,

              // Input Area - always show (disabled when disconnected)
              isInRpcMode ||
              this.state.analysisMode === 'conversation' ||
              this.state.messages.length > 0
                ? m('div.ai-input-area', [
                    this.state.analysisMode === 'conversation'
                      ? m('div.ai-context-indicator', [
                          m('i.pf-icon', this.state.backendTraceId ? 'attachment' : 'chat'),
                          this.state.referenceTraceId
                            ? uiText('已附加基线与对比 Trace', 'Baseline and comparison traces attached')
                            : this.state.backendTraceId
                            ? uiText('已附加当前 Trace 上下文', 'Current trace context attached')
                            : uiText('未附加 Trace', 'No trace attached'),
                        ])
                      : null,
                    this.pendingFullAnalysisHandoff && !this.state.isLoading
                      ? m('div.ai-context-indicator', [
                          m('span', uiText('这个问题建议使用完整分析。', 'Full analysis is recommended for this question.')),
                          m('button', {
                            onclick: () => this.startRecommendedFullAnalysis(),
                          }, uiText('开始完整分析', 'Start full analysis')),
                        ])
                      : null,
                    // Conversation context indicator
                    this.state.messages.length > 0 && this.state.agentSessionId
                      ? m(
                          'div.ai-context-indicator',
                          uiText(
                            `第 ${this.state.messages.filter(startsConversationRound).length} 轮对话 | 会话 ${this.state.agentSessionId.substring(0, 8)}...`,
                            `Turn ${this.state.messages.filter(startsConversationRound).length} | Session ${this.state.agentSessionId.substring(0, 8)}...`,
                          ),
                        )
                      : null,
                    runSupplementOpen || !this.canUsePageSelection() ? null : this.renderSliceCard(),
                    runSupplementOpen || !this.canUsePageSelection() ? null : this.renderAreaCard(),
                    runSupplementOpen ? null : this.sourceFolder.render(this.state.input),
                    m('div.ai-input-wrapper', [
                      m('textarea#ai-input.ai-input', {
                        'class': composerDisabled ? 'disabled' : '',
                        'aria-label': uiText(
                          '输入分析问题',
                          'Enter an analysis question',
                        ),
                        'placeholder': runSupplementOpen
                          ? runSupplementComposerPlaceholder()
                          : this.tracePairWorkspaceController.isUploading()
                          ? uiText('正在上传 Trace…', 'Uploading trace…')
                          : paneConnectionHint
                          ? paneConnectionHint
                          : this.state.tracePairWorkspaceOpen && !this.state.referenceTraceId
                          ? uiText('请先选择对比 Trace', 'Select a comparison trace first')
                          : this.state.referenceTraceId && !aiDisabled
                          ? uiText('比较两份 Trace，或指定只看其中一侧…', 'Compare both traces or ask about one side…')
                          : this.state.analysisMode === 'conversation'
                          ? hasBackendTrace
                            ? uiText(
                                '围绕当前 Trace 对话；需要时我会查询证据...',
                                'Discuss the current trace; I will query evidence when needed...',
                              )
                            : uiText(
                                '输入问题；当前不会使用 Trace 证据...',
                                'Ask a question; no trace evidence is attached...',
                              )
                          : !isInRpcMode
                          ? uiText(
                              'AI 后端未连接...',
                              'AI backend is not connected...',
                            )
                          : aiDisabled
                            ? uiText(
                                'AI 已禁用；仍可使用 /sql、/goto 等本地确定性命令',
                                'AI is disabled; local deterministic commands such as /sql and /goto remain available.',
                              )
                            : uiText(
                                '询问任何关于当前 Trace 的问题...',
                                'Ask anything about your trace...',
                              ),
                        'value': this.state.input,
                        'oninput': (e: Event) => {
                          this.state.input = (
                            e.target as HTMLTextAreaElement
                          ).value;
                          this.state.historyIndex = -1;
                        },
                        'onkeydown': (e: KeyboardEvent) =>
                          this.handleKeyDown(e),
                        'oncompositionstart': () => {
                          this.isInputComposing = true;
                        },
                        'oncompositionend': () => {
                          this.isInputComposing = false;
                        },
                        'disabled': composerDisabled,
                      }),
                      this.renderPresetQuestionButtons(isInRpcMode),
                      m('div.ai-input-controls', [
                        m('div.ai-input-control-spacer'),
                        this.renderAnalysisModeSelector(),
                        m(AnalysisContextControl, {
                          ...this.analysisCatalogIdentity(),
                          selection: this.state.analysisContext,
                          disabled: this.isAnalysisIdentityLocked(),
                          providerName: this.serverStatus.activeProvider?.name,
                          onChange: (selection: AnalysisContextSelection) =>
                            this.onAnalysisContextChange(selection),
                          onManage: () => this.openSettings('codebases'),
                          ...this.sourceFolder.contextControlAttrs(),
                        }),
                        m(ProviderQuickSwitcher, {
                          backendUrl: this.state.settings.backendUrl,
                          apiKey:
                            this.state.settings.backendApiKey || undefined,
                          compact: true,
                          disabled: this.isAnalysisIdentityLocked(),
                          onActivate: () => this.onProviderSelectionChange(),
                        }),
                        m('div.ai-input-divider'),
                        analysisInputLocked && this.isAnalysisIdentityLocked()
                          ? [
                              runSupplementOpen
                                ? m(
                                    'button.ai-send-btn',
                                    {
                                      onclick: () => void this.submitRunSupplement(),
                                      disabled: !isRunSupplementText(this.state.input),
                                      title: uiText(
                                        '发送补充说明（Enter）',
                                        'Send supplement (Enter)',
                                      ),
                                      'aria-label': uiText('发送补充说明', 'Send supplement'),
                                    },
                                    m('i.pf-icon', 'send'),
                                  )
                                : null,
                              this.renderSummaryButton(),
                              m(
                                'button.ai-send-btn.ai-redirect-btn',
                                {
                                  onclick: () => void this.stopAndRedirectAnalysis(),
                                  title: uiText(
                                    '停止并改方向：看到分析跑偏时，停下来直接说该往哪走',
                                    'Stop and redirect: halt the analysis and say where it should go instead',
                                  ),
                                },
                                m('i.pf-icon', 'edit_note'),
                              ),
                              m(
                                'button.ai-send-btn.ai-stop-btn',
                                {
                                  onclick: () => this.cancelAnalysis(),
                                  title: uiText('停止分析', 'Stop analysis'),
                                },
                                m('i.pf-icon', 'stop_circle'),
                              ),
                            ]
                          : [
                              // The input stays open during a conversation run (a new
                              // message redirects it), so its stop lives here.
                              conversationRunning
                                ? m(
                                    'button.ai-send-btn.ai-stop-btn',
                                    {
                                      onclick: () => this.cancelAnalysis(),
                                      title: uiText('停止分析', 'Stop analysis'),
                                      disabled: this.conversationStopPending(),
                                    },
                                    m('i.pf-icon', 'stop_circle'),
                                  )
                                : null,
                              m(
                                'button.ai-send-btn',
                                {
                                  'class': composerDisabled ? 'disabled' : '',
                                  'onclick': () => this.sendMessage(),
                                  'disabled': composerDisabled || !this.state.input.trim(),
                                  'title': uiText(
                                    '发送（Enter）',
                                    'Send (Enter)',
                                  ),
                                  'aria-label': uiText('发送', 'Send'),
                                },
                                m('i.pf-icon', 'send'),
                              ),
                            ],
                      ]),
                    ]),
                    m(
                      'div.ai-input-hint',
                      {class: !runSupplementOpen && !aiDisabled ? 'ai-input-hint--keys' : ''},
                      runSupplementOpen
                        ? runSupplementComposerHint(this.state.input)
                        : aiDisabled
                        ? uiText(
                            'AI 已被后端策略禁用；确定性命令仍可在本地或非 AI 后端 API 中运行。',
                            'AI is disabled by backend policy. Deterministic commands still run locally or through non-AI backend APIs.',
                          )
                        : uiText(
                            '按 Enter 发送，Shift+Enter 换行',
                            'Press Enter to send, Shift+Enter for a new line',
                          ),
                    ),
                  ])
                : null,
            ]), // End of ai-main-content

            // Local history stays readable while the analysis backend is offline.
            this.state.showSessionSidebar
              ? this.renderSessionSidebar(this.getCurrentTraceSessions())
              : null,
            isInRpcMode && this.state.showStorySidebar
              ? this.renderStorySidebar()
              : null,
            isInRpcMode && this.state.showTracePicker
              ? this.renderTracePicker()
              : null,
            isInRpcMode && this.state.showResultPicker
              ? this.renderResultPicker()
              : null,
          ],
        ), // End of ai-content-wrapper
      ],
    );
  }

  /** Only fill the draft. Slash commands remain in the explicit quick menu. */
  private renderQuestionSuggestions(): m.Children {
    const presets = this.state.referenceTraceId
      ? COMPARISON_PRESET_QUESTIONS
      : PRESET_QUESTIONS;
    return m('.ai-question-suggestions', presets
      .filter((preset) => !preset.question.startsWith('/'))
      .map((preset) => {
        const question = uiText(preset.question, preset.questionEn);
        return m('button[type=button]', {
          title: question,
          onclick: () => {
            if (this.state.input || this.state.isLoading) return;
            this.state.input = question;
            this.state.historyIndex = -1;
            document.getElementById('ai-input')?.focus();
          },
        }, [
          m('i.pf-icon', {'aria-hidden': 'true'}, preset.icon),
          uiText(preset.label, preset.labelEn),
        ]);
      }));
  }

  /** Render the preset question buttons inside the input bar controls. */
  private renderPresetQuestionButtons(isInRpcMode: boolean): m.Children {
    if (!isInRpcMode || this.state.isLoading || this.isAnalysisInputLocked()) {
      return null;
    }

    const aiDisabled = this.isAiDisabled();
    return [
      m('.ai-composer-shortcuts', m(PopupMenu, {
        position: PopupPosition.TopEnd,
        trigger: m('button.ai-quick-actions-trigger', {
          'type': 'button',
          'aria-label': uiText('快捷分析', 'Quick analysis'),
          'title': uiText('快捷分析', 'Quick analysis'),
        }, m('i.pf-icon', 'bolt')),
      }, [
      ...(this.state.referenceTraceId
        ? COMPARISON_PRESET_QUESTIONS
        : PRESET_QUESTIONS
      ).map((preset) => {
        const localizedQuestion = uiText(preset.question, preset.questionEn);
        const blocked = this.shouldBlockModelBackedRequest(localizedQuestion);
        return m(
          MenuItem,
          {
            icon: preset.icon,
            label: uiText(preset.label, preset.labelEn),
            onclick: blocked ? undefined : () => this.sendPresetQuestion(localizedQuestion),
            title: blocked
              ? this.aiDisabledReason()
              : preset.isTeaching
                ? uiText(
                    '检测当前 Trace 的渲染管线类型，自动固定关键泳道',
                    'Detect the rendering pipeline and pin key lanes automatically',
                  )
                : preset.isSmart
                  ? uiText(
                      '自动识别混合 Trace 中的启动、滑动、点击、导航、ANR 和设备状态',
                      'Detect startup, scroll, input, navigation, ANR, and device-state scenes in a mixed trace',
                    )
                  : localizedQuestion,
            disabled: this.state.isLoading || blocked,
          },
        );
      }),
      ])),
      this.hasActiveSelection() || this.hasSmartSceneSelectionReady()
        ? m('div.ai-preset-questions', [
      this.renderSmartSelectionButtons('preset'),
      this.hasActiveSelection()
        ? m(
            'button.ai-preset-btn.ai-selection-btn',
            {
              onclick: () => this.analyzeCurrentSelection(),
              title: this.getSelectionButtonTitle(),
              disabled: this.state.isLoading || aiDisabled,
            },
            [
              m('i.pf-icon', 'my_location'),
              uiText('选区分析', 'Analyze selection'),
            ],
          )
        : null,
        ]) : null,
    ];
  }

  private renderSmartSelectionButtons(
    surface: 'preset' | 'story' | 'inline',
  ): m.Children {
    if (
      !this.hasSmartSceneSelectionReady() ||
      this.state.isLoading ||
      this.isAiDisabled()
    ) {
      return null;
    }

    const payload = this.getSmartPreviewPayload();
    const scenes = this.getSmartPreviewScenes().filter((scene) =>
      this.isSmartSceneAnalysisEligible(scene),
    );
    const sceneTypeCounts = this.countSceneTypes(scenes);
    const buttonClass =
      surface === 'story'
        ? 'button.ai-story-btn-secondary'
        : surface === 'inline'
          ? 'button.ai-smart-inline-btn'
          : 'button.ai-preset-btn.ai-smart-btn';

    const buttons: m.Children[] = [
      m(
        buttonClass,
        {
          onclick: () =>
            this.handleSmartAnalysisCommand({
              scope: 'all',
              label: uiText('全部场景', 'All scenes'),
              ...(payload?.reportId ? {reportId: payload.reportId} : {}),
            }),
          title: uiText(
            `深钻全部 ${scenes.length} 个可分析场景`,
            `Analyze all ${scenes.length} eligible scenes`,
          ),
        },
        [
          m('i.pf-icon', 'select_all'),
          surface === 'preset'
            ? uiText('全部', 'All')
            : `${uiText('全部', 'All')} (${scenes.length})`,
        ],
      ),
    ];

    for (const group of SMART_SCENE_SELECTION_GROUPS) {
      const groupLabel = uiText(group.labelZh, group.labelEn);
      const count = group.sceneTypes.reduce(
        (sum, type) => sum + (sceneTypeCounts[type] || 0),
        0,
      );
      if (count === 0) continue;
      buttons.push(
        m(
          buttonClass,
          {
            onclick: () =>
              this.handleSmartAnalysisCommand({
                scope: 'scene_types',
                sceneTypes: group.sceneTypes,
                label: groupLabel,
                ...(payload?.reportId ? {reportId: payload.reportId} : {}),
              }),
            title: uiText(
              `只深钻 ${groupLabel} 相关的 ${count} 个场景`,
              `Analyze ${count} ${groupLabel.toLowerCase()} scenes`,
            ),
          },
          [
            m('i.pf-icon', group.icon),
            surface === 'preset' ? groupLabel : `${groupLabel} (${count})`,
          ],
        ),
      );
    }

    if (buttons.length <= 1) return buttons;
    return surface === 'story'
      ? m('div.ai-story-cold-preview-actions', buttons)
      : surface === 'inline'
        ? m('div.ai-smart-inline-button-row', buttons)
        : buttons;
  }

  private renderSmartSelectionInlineActions(msg: Message): m.Children {
    if (!this.isSmartSelectionMessage(msg)) return null;
    const actions = this.renderSmartSelectionButtons('inline');
    if (!actions) return null;
    return m('div.ai-smart-inline-actions', [
      m('div.ai-smart-inline-actions-title', [
        m('i.pf-icon', 'account_tree'),
        m('span', uiText('选择深钻范围', 'Choose analysis scope')),
      ]),
      actions,
    ]);
  }

  private renderSmartScenePreviewCard(msg: Message): m.Children {
    if (!this.isSmartSelectionMessage(msg)) return null;
    const payload = msg.smartScenePreview || this.getSmartPreviewPayload();
    const scenes = payload?.scenes || [];
    if (scenes.length === 0) return null;

    const eligibleCount =
      payload?.eligibleSceneCount ??
      scenes.filter((scene) => this.isSmartSceneAnalysisEligible(scene)).length;
    const verification = payload?.sceneVerification;
    const previewRows = scenes.slice(0, 18);

    return m('div.ai-smart-scene-preview', [
      m('div.ai-smart-scene-preview-header', [
        m('div.ai-smart-scene-preview-title', [
          m('i.pf-icon', 'account_tree'),
          m('span', uiText('场景时间线', 'Scene timeline')),
        ]),
        m('div.ai-smart-scene-preview-counts', [
          m(
            'span',
            uiText(`${scenes.length} 个场景`, `${scenes.length} scenes`),
          ),
          m(
            'span',
            uiText(`${eligibleCount} 个可深钻`, `${eligibleCount} eligible`),
          ),
          verification?.status
            ? m(
                `span.ai-smart-scene-preview-status.ai-smart-scene-preview-status--${verification.status}`,
                this.formatSmartVerificationStatus(verification),
              )
            : null,
        ]),
      ]),
      verification?.summary
        ? m('div.ai-smart-scene-preview-summary', verification.summary)
        : null,
      m('div.ai-smart-scene-preview-table', [
        m('table', [
          m(
            'thead',
            m(
              'tr',
              [
                '#',
                uiText('类型', 'Type'),
                uiText('时间', 'Time'),
                uiText('时长', 'Duration'),
                uiText('进程', 'Process'),
                uiText('角色', 'Role'),
                uiText('置信度', 'Confidence'),
              ].map((title) => m('th', title)),
            ),
          ),
          m(
            'tbody',
            previewRows.map((scene, index) =>
              m(
                'tr',
                {
                  key: scene.id || `${scene.sceneType}-${index}`,
                  class: this.isSmartSceneAnalysisEligible(scene)
                    ? 'ai-smart-scene-row--eligible'
                    : 'ai-smart-scene-row--context',
                },
                [
                  m('td.col-index', `${index + 1}`),
                  m('td.col-type', [
                    m('span.ai-smart-scene-dot', {
                      class: `ai-smart-scene-dot--${scene.severity || 'unknown'}`,
                    }),
                    getSceneDisplayName(scene.sceneType, scene.label),
                  ]),
                  m('td.col-range', this.formatSmartSceneRange(scene)),
                  m(
                    'td.col-duration',
                    this.formatSmartSceneDuration(scene.durationMs),
                  ),
                  m('td.col-process', scene.processName || '-'),
                  m('td.col-role', this.smartSceneRoleLabel(scene)),
                  m(
                    'td.col-confidence',
                    this.formatSmartSceneConfidence(scene),
                  ),
                ],
              ),
            ),
          ),
        ]),
      ]),
      scenes.length > previewRows.length
        ? m(
            'div.ai-smart-scene-preview-more',
            uiText(
              `另有 ${scenes.length - previewRows.length} 个场景在 Story 面板中展示。`,
              `${scenes.length - previewRows.length} more scenes are available in the Story panel.`,
            ),
          )
        : null,
    ]);
  }

  private isSmartSelectionMessage(msg: Message): boolean {
    return (
      msg.role === 'assistant' &&
      (!!msg.smartScenePreview ||
        (msg.content.includes('# 智能分析报告：场景盘点') &&
          msg.content.includes('## 下一步')) ||
        (msg.content.includes('# Smart Analysis Report: Scene Inventory') &&
          msg.content.includes('## Next Step')))
    );
  }

  private hasSmartSceneSelectionReady(): boolean {
    return (
      this.state.storyState.status === 'selection_ready' &&
      this.getSmartPreviewScenes().some((scene) =>
        this.isSmartSceneAnalysisEligible(scene),
      )
    );
  }

  private getSmartPreviewPayload(): SmartScenePreviewPayload | undefined {
    for (let i = this.state.messages.length - 1; i >= 0; i--) {
      const payload = this.state.messages[i]?.smartScenePreview;
      if (payload && Array.isArray(payload.scenes)) return payload;
    }
    const report = this.state.storyState.cachedReport;
    const scenes = Array.isArray(report?.displayedScenes)
      ? report.displayedScenes
      : [];
    if (scenes.length === 0) return undefined;
    return {
      reportId:
        typeof report?.reportId === 'string' ? report.reportId : undefined,
      scenes,
      sceneVerification: report?.sceneVerification,
      eligibleSceneCount: scenes.filter((scene: any) =>
        this.isSmartSceneAnalysisEligible(scene),
      ).length,
      sceneTypeCounts: this.countSceneTypes(scenes),
    };
  }

  private getSmartPreviewScenes(): SmartDisplayedScene[] {
    return this.getSmartPreviewPayload()?.scenes || [];
  }

  private isSmartSceneAnalysisEligible(
    scene: SmartDisplayedScene | any,
  ): boolean {
    return (
      scene?.analysisEligible !== false &&
      scene?.sceneRole !== 'marker' &&
      scene?.sceneRole !== 'context'
    );
  }

  private formatSmartVerificationStatus(
    verification: SmartSceneVerificationPayload,
  ): string {
    switch (verification.status) {
      case 'passed':
        return uiText('复核通过', 'Verified');
      case 'needs_review':
        return uiText('需复核', 'Needs review');
      case 'failed':
        return uiText('复核失败', 'Verification failed');
      case 'skipped':
        return uiText('已跳过复核', 'Verification skipped');
      default:
        return verification.status || uiText('未复核', 'Not verified');
    }
  }

  private formatSmartSceneRange(scene: SmartDisplayedScene): string {
    return `${this.formatSmartSceneNs(scene.startTs)} - ${this.formatSmartSceneNs(scene.endTs)}`;
  }

  private formatSmartSceneNs(value: string | undefined): string {
    if (!value) return '-';
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return value;
    return `${(parsed / 1_000_000_000).toFixed(3)}s`;
  }

  private formatSmartSceneDuration(value: number | undefined): string {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
    if (value >= 1000) return `${(value / 1000).toFixed(2)}s`;
    return `${Math.round(value)}ms`;
  }

  private formatSmartSceneConfidence(scene: SmartDisplayedScene): string {
    if (
      typeof scene.confidenceScore === 'number' &&
      Number.isFinite(scene.confidenceScore)
    ) {
      return `${Math.round(scene.confidenceScore * 100)}%`;
    }
    return scene.confidenceLevel || '-';
  }

  private smartSceneRoleLabel(scene: SmartDisplayedScene): string {
    if (scene.sceneRole === 'marker') return uiText('标记', 'Marker');
    if (scene.sceneRole === 'context') return uiText('上下文', 'Context');
    return scene.analysisEligible === false
      ? uiText('上下文', 'Context')
      : uiText('动作', 'Action');
  }

  private countSceneTypes(scenes: any[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const scene of scenes) {
      const type = typeof scene?.sceneType === 'string' ? scene.sceneType : '';
      if (!type) continue;
      counts[type] = (counts[type] || 0) + 1;
    }
    return counts;
  }

  private renderQuickRunReceipt(quickRun?: Message['quickRun']): m.Children {
    if (!quickRun) return null;
    const modeLabel =
      quickRun.requestedMode === 'auto'
        ? uiText(
            `智能→${quickRun.resolvedMode === 'quick' ? '快速' : '完整'}`,
            `Auto→${quickRun.resolvedMode === 'quick' ? 'Fast' : 'Full'}`,
          )
        : quickRun.resolvedMode === 'quick'
          ? uiText('快速', 'Fast')
          : uiText('完整', 'Full');
    const profileLabel =
      quickRun.profile === 'extended'
        ? uiText('延展', 'Extended')
        : quickRun.profile === 'triage'
          ? 'Triage'
          : '';
    const contextCounts = quickRun.contextInjected;
    const injectedContextTotal =
      contextCounts.conversationTurns +
      contextCounts.recentSqlResults +
      contextCounts.sqlPitfallPairs +
      contextCounts.patternHints +
      contextCounts.negativePatternHints +
      contextCounts.caseBackgroundCases;
    const verifierLabel = {
      passed: uiText('已核对', 'Verified'),
      issues: uiText('核对有问题', 'Verification issues'),
      failed: uiText('核对失败', 'Verification failed'),
      not_checked: uiText('未核对', 'Not verified'),
    }[quickRun.verifierStatus];
    const verifierClass = {
      passed: 'ok',
      issues: 'warn',
      failed: 'bad',
      not_checked: 'muted',
    }[quickRun.verifierStatus];
    const contextTitle = [
      uiText(
        `对话 ${contextCounts.conversationTurns}`,
        `Conversation ${contextCounts.conversationTurns}`,
      ),
      uiText(
        `最近 SQL ${contextCounts.recentSqlResults}`,
        `Recent SQL ${contextCounts.recentSqlResults}`,
      ),
      uiText(
        `SQL 踩坑 ${contextCounts.sqlPitfallPairs}`,
        `SQL pitfalls ${contextCounts.sqlPitfallPairs}`,
      ),
      uiText(
        `历史模式 ${contextCounts.patternHints}`,
        `Historical patterns ${contextCounts.patternHints}`,
      ),
      uiText(
        `反例模式 ${contextCounts.negativePatternHints}`,
        `Negative patterns ${contextCounts.negativePatternHints}`,
      ),
      uiText(
        `案例背景 ${contextCounts.caseBackgroundCases}`,
        `Case context ${contextCounts.caseBackgroundCases}`,
      ),
    ].join(' · ');
    const chips: m.Children[] = [
      m('span.ai-quick-run-chip', modeLabel),
      profileLabel ? m('span.ai-quick-run-chip', profileLabel) : null,
      m(
        'span.ai-quick-run-chip',
        uiText(
          `${quickRun.actualTurns}/${quickRun.hardCapTurns} 轮`,
          `${quickRun.actualTurns}/${quickRun.hardCapTurns} turns`,
        ),
      ),
      m(
        'span.ai-quick-run-chip',
        uiText(
          `目标 ${quickRun.targetTurns}`,
          `Target ${quickRun.targetTurns}`,
        ),
      ),
    ];
    if (quickRun.evidence.frontendPrequeryInjected > 0) {
      chips.push(
        m(
          'span.ai-quick-run-chip',
          uiText(
            `已注入选区预查询 ${quickRun.evidence.frontendPrequeryInjected}`,
            `Selection prequeries injected ${quickRun.evidence.frontendPrequeryInjected}`,
          ),
        ),
      );
    }
    if (quickRun.evidence.frontendPrequeryCited > 0) {
      chips.push(
        m(
          'span.ai-quick-run-chip.ok',
          uiText(
            `已引用选区预查询 ${quickRun.evidence.frontendPrequeryCited}`,
            `Selection prequeries cited ${quickRun.evidence.frontendPrequeryCited}`,
          ),
        ),
      );
    }
    if (quickRun.evidence.citedEvidenceRefs > 0) {
      chips.push(
        m(
          'span.ai-quick-run-chip',
          uiText(
            `已引用证据 ${quickRun.evidence.citedEvidenceRefs}`,
            `Evidence cited ${quickRun.evidence.citedEvidenceRefs}`,
          ),
        ),
      );
    }
    if (injectedContextTotal > 0) {
      chips.push(
        m(
          'span.ai-quick-run-chip',
          {title: contextTitle},
          uiText(
            `已注入上下文 ${injectedContextTotal}`,
            `Context injected ${injectedContextTotal}`,
          ),
        ),
      );
    }
    chips.push(m(`span.ai-quick-run-chip.${verifierClass}`, verifierLabel));
    if (quickRun.enforcement !== 'turn_cap') {
      chips.push(
        m(
          'span.ai-quick-run-chip.muted',
          quickRun.enforcement === 'timeout_only'
            ? uiText('超时保护', 'Timeout guard')
            : uiText('保护不可用', 'Guard unavailable'),
        ),
      );
    }

    return m('div.ai-quick-run-receipt', chips);
  }

  private renderAnalysisReceipt(
    receipt?: Message['analysisReceipt'],
    knowledgeRecorded = false,
  ): m.Children {
    if (!receipt) return null;
    const gateLabel = {
      passed: uiText('已通过', 'Passed'),
      partial: uiText('部分通过', 'Partial'),
      not_applicable: uiText('不适用', 'Not applicable'),
    } as const;
    const gateClass = {
      passed: 'ok',
      partial: 'warn',
      not_applicable: 'muted',
    } as const;
    const traceEvidenceTotal =
      receipt.traceEvidence.sqlCount +
      receipt.traceEvidence.skillCount +
      receipt.traceEvidence.dataEnvelopeCount;
    const contextTotal =
      receipt.nonEvidenceContext.frontendPrequeryCount +
      receipt.nonEvidenceContext.memoryHintCount +
      receipt.nonEvidenceContext.conversationContextCount +
      receipt.nonEvidenceContext.strategyHintCount;
    const title = [
      `run=${receipt.runId}`,
      `trace=${receipt.traceId}`,
      `evidence_refs=${receipt.traceEvidence.evidenceRefCount}`,
      `unsupported_claims=${receipt.claimAudit.unsupportedClaims}`,
    ].join(' · ');
    return m('div.ai-quick-run-receipt', {title}, [
      m(
        'span.ai-quick-run-chip',
        uiText(
          `回执 v${receipt.schemaVersion}`,
          `Receipt v${receipt.schemaVersion}`,
        ),
      ),
      m('span.ai-quick-run-chip', `${receipt.mode}→${receipt.resolvedMode}`),
      m(
        'span.ai-quick-run-chip',
        uiText(`证据 ${traceEvidenceTotal}`, `Evidence ${traceEvidenceTotal}`),
      ),
      contextTotal > 0
        ? m(
            'span.ai-quick-run-chip',
            uiText(
              `非证据上下文 ${contextTotal}`,
              `Non-evidence context ${contextTotal}`,
            ),
          )
        : null,
      this.renderKnowledgeReferenceChip(
        receipt.nonEvidenceContext.knowledgeReferenceCount,
        knowledgeRecorded,
      ),
      m(
        `span.ai-quick-run-chip.${gateClass[receipt.qualityGates.claimVerification]}`,
        uiText(
          `声明核验 ${gateLabel[receipt.qualityGates.claimVerification]}`,
          `Claim verification ${gateLabel[receipt.qualityGates.claimVerification]}`,
        ),
      ),
      m(
        `span.ai-quick-run-chip.${gateClass[receipt.qualityGates.finalReportContract]}`,
        uiText(
          `报告 ${gateLabel[receipt.qualityGates.finalReportContract]}`,
          `Report ${gateLabel[receipt.qualityGates.finalReportContract]}`,
        ),
      ),
    ]);
  }

  /**
   * Knowledge references the run delivered (background, never evidence). An
   * absent count is "not recorded", never zero; it is shown only when the run
   * recorded knowledge use at all.
   */
  private renderKnowledgeReferenceChip(
    count: number | undefined,
    knowledgeRecorded: boolean,
  ): m.Children {
    if (Number.isSafeInteger(count) && Number(count) >= 0) {
      return m('span.ai-quick-run-chip', uiText(`知识库引用 ${count}`, `Knowledge references ${count}`));
    }
    return knowledgeRecorded
      ? m('span.ai-quick-run-chip.muted', uiText('知识库引用 未记录', 'Knowledge references not recorded'))
      : null;
  }

  private renderReceiptDetails(label: string, presentation: ReceiptPresentation | undefined): m.Children {
    if (!presentation) return null;
    return m('details.ai-source-use-receipt', [
      m('summary', {style: {
        minHeight: '40px',
        display: 'flex',
        alignItems: 'center',
        cursor: 'pointer',
      }}, `${label} · ${presentation.summary}`),
      m('div.ai-quick-run-receipt', presentation.details.map(detail =>
        m('span.ai-quick-run-chip', detail))),
    ]);
  }

  private renderSourceUseReceipt(
    receipt?: Message['sourceUseReceipt'],
  ): m.Children {
    if (!receipt || receipt.schemaVersion !== 'source_use_receipt@1') return null;
    return this.renderReceiptDetails(uiText('源码使用', 'Source use'),
      memoizedReceiptPresentation(receipt, sourceUseReceiptPresentation));
  }

  private renderKnowledgeUseReceipt(
    receipt?: Message['knowledgeUseReceipt'],
  ): m.Children {
    if (!receipt) return null;
    return this.renderReceiptDetails(uiText('知识库使用', 'Knowledge use'),
      memoizedReceiptPresentation(receipt, knowledgeUseReceiptPresentation));
  }

  private renderExternalIssueReporting(message: Message): m.Children {
    const refs = externalIssueSourceRefs(message.analysisReceipt);
    if (!refs || message.role !== 'assistant') return null;
    let state = this.externalIssueStates.get(message.id);
    if (!state) {
      state = createExternalIssueUiState();
      this.externalIssueStates.set(message.id, state);
      void this.loadExternalIssueOpportunity(message.id, refs);
    }
    if (
      state.phase === 'ready' &&
      state.opportunity?.status === 'not_needed'
    ) {
      return null;
    }
    if (state.phase === 'loading_opportunity') {
      return m('div.ai-external-issue-card.muted', [
        m('i.pf-icon', 'travel_explore'),
        m(
          'span',
          uiText(
            '正在检查是否有值得反馈或贡献的信号…',
            'Checking for signals worth reporting or contributing…',
          ),
        ),
      ]);
    }
    if (state.opportunity?.status === 'disabled') {
      return m('div.ai-external-issue-card.muted', [
        m('i.pf-icon', 'lock'),
        m(
          'span',
          uiText(
            '此分析包含私有来源，不生成公开 GitHub 反馈。',
            'This analysis uses private sources, so public GitHub feedback is disabled.',
          ),
        ),
      ]);
    }
    if (state.phase === 'error') {
      return m('div.ai-external-issue-card.error', [
        m('div.ai-external-issue-heading', [
          m('i.pf-icon', 'error_outline'),
          m(
            'span',
            state.error ??
              uiText('反馈分析暂时不可用', 'Feedback triage is unavailable'),
          ),
        ]),
        m(
          'button.ai-external-issue-secondary',
          {
            type: 'button',
            onclick: () => {
              state!.phase = 'loading_opportunity';
              state!.error = undefined;
              void this.loadExternalIssueOpportunity(message.id, refs);
            },
          },
          uiText('重试', 'Retry'),
        ),
      ]);
    }

    const opportunity = state.opportunity;
    if (!opportunity || opportunity.status !== 'available') return null;
    const followsNegativeFeedback =
      (this.state as any)[`feedback_${message.id}`] === 'negative';
    const review = state.review;
    const selected = review?.candidates.find(
      (candidate) => candidate.candidateId === state!.selectedCandidateId,
    );
    return m('div.ai-external-issue-card', [
      m('div.ai-external-issue-heading', [
        m('i.pf-icon', 'campaign'),
        m(
          'strong',
          uiText(
            `发现 ${opportunity.signals.length} 个可能值得反馈或贡献的信号`,
            `${opportunity.signals.length} signal(s) may be worth reporting or contributing`,
          ),
        ),
      ]),
      m(
        'div.ai-external-issue-description',
        uiText(
          followsNegativeFeedback
            ? '你已标记此回答不准确。让 Agent 先判断问题属于产品、Skill/策略还是 Trace 数据，并告诉你真正值得反馈或贡献什么。'
            : 'Agent 会区分产品问题、Skill/策略改进、Trace 数据不足与不可反馈项，并告诉你需要补充什么。',
          followsNegativeFeedback
            ? 'You marked this answer inaccurate. Ask the Agent to identify whether the issue belongs to the product, a Skill or strategy, or the trace data, and what is actually worth reporting or contributing.'
            : 'The Agent separates product bugs, Skill or strategy improvements, trace-data gaps, and non-reportable items, then tells you what to add.',
        ),
      ),
      !review
        ? m(
            'button.ai-external-issue-primary',
            {
              type: 'button',
              disabled: state.phase === 'reviewing',
              onclick: () =>
                void this.requestExternalIssueReview(message.id, refs),
            },
            [
              m(
                'i.pf-icon',
                state.phase === 'reviewing' ? 'hourglass_top' : 'smart_toy',
              ),
              m(
                'span',
                state.phase === 'reviewing'
                  ? uiText('Agent 正在判断…', 'Agent is reviewing…')
                  : opportunity.agentReviewAvailable
                    ? uiText(
                        followsNegativeFeedback
                          ? '让 Agent 分析我该反馈或贡献什么'
                          : '让 Agent 帮我判断是否应反馈',
                        followsNegativeFeedback
                          ? 'Ask the Agent what I should report or contribute'
                          : 'Ask the Agent whether to report this',
                      )
                    : uiText(
                        '查看需要补充的内容',
                        'See what information is missing',
                      ),
              ),
            ],
          )
        : [
            m('div.ai-external-issue-review-source', [
              m(
                'span.ai-external-issue-badge',
                review.source === 'agent'
                  ? uiText('Agent 判断', 'Agent review')
                  : uiText('安全降级建议', 'Safe fallback guidance'),
              ),
              review.model
                ? m('span.ai-external-issue-model', review.model)
                : null,
              review.fallbackReason
                ? m(
                    'span.ai-external-issue-fallback',
                    this.externalIssueUnavailableLabel(review.fallbackReason),
                  )
                : null,
            ]),
            m(
              'div.ai-external-issue-candidates',
              review.candidates.map((candidate) =>
                this.renderExternalIssueCandidate(
                  message.id,
                  candidate,
                  state!,
                ),
              ),
            ),
            selected
              ? this.renderExternalIssueConfirmation(
                  message.id,
                  refs,
                  selected,
                  state,
                )
              : null,
          ],
      state.draft
        ? m('div.ai-external-issue-draft', [
            m(
              'div.ai-external-issue-draft-notice',
              uiText(
                '这里只生成草稿，尚未提交。请再次检查 Trace 名称、包名、路径、账号和公司信息。',
                'This is only a draft and has not been submitted. Recheck trace names, package names, paths, accounts, and company information.',
              ),
            ),
            m('strong', state.draft.title),
            m('pre', state.draft.body),
            state.draft.redactions.length > 0
              ? m(
                  'div.ai-external-issue-redactions',
                  uiText(
                    `已自动处理 ${state.draft.redactions.length} 处潜在敏感内容`,
                    `${state.draft.redactions.length} potential sensitive value(s) were automatically handled`,
                  ),
                )
              : null,
            m(
              'button.ai-external-issue-primary',
              {
                type: 'button',
                onclick: () =>
                  this.openExternalIssueDraft(message.id, state!.draft!),
              },
              [
                m('i.pf-icon', 'open_in_new'),
                m(
                  'span',
                  uiText(
                    '在 GitHub 中打开（仍需你提交）',
                    'Open in GitHub (you still submit)',
                  ),
                ),
              ],
            ),
          ])
        : null,
    ]);
  }

  private renderExternalIssueCandidate(
    messageId: string,
    candidate: ExternalIssueReviewCandidateV1,
    state: ExternalIssueUiState,
  ): m.Children {
    const selected = state.selectedCandidateId === candidate.candidateId;
    return m(
      `div.ai-external-issue-candidate${selected ? '.selected' : ''}`,
      {
        key: candidate.candidateId,
      },
      [
        m(
          'button.ai-external-issue-candidate-select',
          {
            type: 'button',
            onclick: () => {
              state.selectedCandidateId = candidate.candidateId;
              state.draft = undefined;
              state.phase = 'reviewed';
              this.externalIssueStates.set(messageId, state);
              m.redraw();
            },
          },
          [
            m('i.pf-icon', selected ? 'radio_button_checked' : 'radio_button_unchecked'),
            m('strong', candidate.title),
          ],
        ),
        m('div.ai-external-issue-badges', [
          m(
            `span.ai-external-issue-badge.${candidate.decision}`,
            this.externalIssueDecisionLabel(candidate.decision),
          ),
          m(
            'span.ai-external-issue-badge',
            this.externalIssueContributionLabel(candidate.contributionKind),
          ),
          m('span.ai-external-issue-badge', candidate.confidence),
        ]),
        m('div.ai-external-issue-assessment', candidate.agentAssessment),
        m(
          'div.ai-external-issue-contribution',
          [
            m(
              'strong',
              uiText('你可以贡献：', 'What you can contribute: '),
            ),
            candidate.draftSeed.suggestedContribution,
          ],
        ),
        candidate.missingEvidence.length > 0
          ? m('ul.ai-external-issue-missing', [
              m(
                'li',
                {class: 'label'},
                uiText('仍缺少：', 'Still missing:'),
              ),
              ...candidate.missingEvidence.map((item) => m('li', item)),
            ])
          : null,
      ],
    );
  }

  private renderExternalIssueConfirmation(
    messageId: string,
    refs: NonNullable<ReturnType<typeof externalIssueSourceRefs>>,
    candidate: ExternalIssueReviewCandidateV1,
    state: ExternalIssueUiState,
  ): m.Children {
    if (candidate.decision === 'not_reportable') {
      return m(
        'div.ai-external-issue-blocked',
        uiText(
          'Agent 判断该项不适合公开反馈。',
          'The Agent determined that this item should not be reported publicly.',
        ),
      );
    }
    if (candidate.decision === 'needs_verification') {
      return m(
        'div.ai-external-issue-blocked',
        uiText(
          '需要先补齐验证证据；当前不会生成 GitHub 草稿。',
          'Verification evidence is required before a GitHub draft can be created.',
        ),
      );
    }
    return m('div.ai-external-issue-confirmation', [
      ...candidate.userQuestions.map((question) =>
        m('label.ai-external-issue-question', [
          m('span', [
            question.prompt,
            question.required ? m('em', ' *') : null,
          ]),
          m('textarea', {
            value: state.answers[question.questionId] ?? '',
            rows: 2,
            maxlength: 2000,
            oninput: (event: InputEvent) => {
              state.answers[question.questionId] = (
                event.target as HTMLTextAreaElement
              ).value;
              state.draft = undefined;
              this.externalIssueStates.set(messageId, state);
            },
          }),
        ]),
      ),
      m('label.ai-external-issue-check', [
        m('input', {
          type: 'checkbox',
          checked: state.securitySensitive,
          onchange: (event: Event) => {
            state.securitySensitive = (
              event.target as HTMLInputElement
            ).checked;
            state.draft = undefined;
            this.externalIssueStates.set(messageId, state);
          },
        }),
        m(
          'span',
          uiText(
            '这可能涉及安全漏洞',
            'This may involve a security vulnerability',
          ),
        ),
      ]),
      state.securitySensitive
        ? m('div.ai-external-issue-security', [
            uiText(
              '不要创建公开 Issue。请使用仓库的私有安全报告：',
              'Do not create a public Issue. Use the repository private security report: ',
            ),
            m(
              'a',
              {
                href: 'https://github.com/Gracker/SmartPerfetto/security/advisories/new',
                target: '_blank',
                rel: 'noopener noreferrer',
              },
              uiText('私密报告安全漏洞', 'Report a vulnerability privately'),
            ),
          ])
        : [
            m('label.ai-external-issue-check', [
              m('input', {
                type: 'checkbox',
                checked: state.sensitiveDataReviewed,
                onchange: (event: Event) => {
                  state.sensitiveDataReviewed = (
                    event.target as HTMLInputElement
                  ).checked;
                  state.draft = undefined;
                  this.externalIssueStates.set(messageId, state);
                },
              }),
              m(
                'span',
                uiText(
                  '我已检查将公开的内容，不包含 Trace 原文、私有代码、账号、路径或密钥',
                  'I reviewed the public content and it contains no raw trace data, private code, accounts, paths, or secrets',
                ),
              ),
            ]),
            m(
              'button.ai-external-issue-primary',
              {
                type: 'button',
                disabled:
                  state.phase === 'drafting' ||
                  !externalIssueCandidateCanDraft(candidate, state),
                onclick: () =>
                  void this.requestExternalIssueDraft(
                    messageId,
                    refs,
                    candidate,
                    state,
                  ),
              },
              state.phase === 'drafting'
                ? uiText('正在生成安全草稿…', 'Building a safe draft…')
                : uiText('生成 GitHub 草稿', 'Create GitHub draft'),
            ),
          ],
    ]);
  }

  private async loadExternalIssueOpportunity(
    messageId: string,
    refs: NonNullable<ReturnType<typeof externalIssueSourceRefs>>,
  ): Promise<void> {
    const state =
      this.externalIssueStates.get(messageId) ?? createExternalIssueUiState();
    this.externalIssueStates.set(messageId, state);
    try {
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(
          this.state.settings.backendUrl,
          `/${encodeURIComponent(refs.sessionId)}/external-issue/opportunity`,
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(this.externalIssueRequestRefs(refs)),
        },
      );
      const payload = await response.json();
      const opportunity = response.ok
        ? parseExternalIssueOpportunityResponse(payload)
        : undefined;
      if (!opportunity) {
        throw new Error(
          externalIssueResponseError(
            payload,
            uiText(
              '无法检查反馈机会',
              'Unable to check feedback opportunities',
            ),
          ),
        );
      }
      state.opportunity = opportunity;
      state.phase = 'ready';
      state.error = undefined;
    } catch (error) {
      state.phase = 'error';
      state.error =
        error instanceof Error ? error.message : String(error);
    }
    this.externalIssueStates.set(messageId, state);
    m.redraw();
  }

  private async requestExternalIssueReview(
    messageId: string,
    refs: NonNullable<ReturnType<typeof externalIssueSourceRefs>>,
  ): Promise<void> {
    const state = this.externalIssueStates.get(messageId);
    if (!state?.opportunity) return;
    state.phase = 'reviewing';
    state.error = undefined;
    m.redraw();
    try {
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(
          this.state.settings.backendUrl,
          `/${encodeURIComponent(refs.sessionId)}/external-issue/review`,
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(this.externalIssueRequestRefs(refs)),
        },
      );
      const payload = await response.json();
      const review = response.ok
        ? parseExternalIssueReviewResponse(payload)
        : undefined;
      if (!review) {
        throw new Error(
          externalIssueResponseError(
            payload,
            uiText('Agent 判断失败', 'Agent review failed'),
          ),
        );
      }
      state.review = review;
      state.selectedCandidateId = review.candidates.find(
        (candidate) => candidate.decision !== 'not_reportable',
      )?.candidateId ?? review.candidates[0]?.candidateId;
      state.phase = 'reviewed';
    } catch (error) {
      state.phase = 'error';
      state.error =
        error instanceof Error ? error.message : String(error);
    }
    this.externalIssueStates.set(messageId, state);
    m.redraw();
  }

  private async requestExternalIssueDraft(
    messageId: string,
    refs: NonNullable<ReturnType<typeof externalIssueSourceRefs>>,
    candidate: ExternalIssueReviewCandidateV1,
    state: ExternalIssueUiState,
  ): Promise<void> {
    if (
      !state.review ||
      !externalIssueCandidateCanDraft(candidate, state)
    ) {
      return;
    }
    state.phase = 'drafting';
    state.error = undefined;
    m.redraw();
    try {
      const answers = candidate.userQuestions
        .map((question) => ({
          questionId: question.questionId,
          answer: state.answers[question.questionId]?.trim() ?? '',
        }))
        .filter((answer) => answer.answer);
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(
          this.state.settings.backendUrl,
          `/${encodeURIComponent(refs.sessionId)}/external-issue/draft`,
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            ...this.externalIssueRequestRefs(refs),
            review: state.review,
            candidateId: candidate.candidateId,
            answers,
            sensitiveDataReviewed: state.sensitiveDataReviewed,
            securitySensitive: state.securitySensitive,
          }),
        },
      );
      const payload = await response.json();
      const draft = response.ok
        ? parseExternalIssueDraftResponse(payload)
        : undefined;
      if (!draft) {
        throw new Error(
          externalIssueResponseError(
            payload,
            uiText('GitHub 草稿生成失败', 'GitHub draft creation failed'),
          ),
        );
      }
      state.draft = draft;
      state.phase = 'draft_ready';
    } catch (error) {
      state.phase = 'error';
      state.error =
        error instanceof Error ? error.message : String(error);
    }
    this.externalIssueStates.set(messageId, state);
    m.redraw();
  }

  private openExternalIssueDraft(
    messageId: string,
    draft: NonNullable<ExternalIssueUiState['draft']>,
  ): void {
    if (
      !isSafeExternalIssueUrl(
        draft.githubUrl,
        getSmartPerfettoExternalIssueUrl(),
      )
    ) {
      const state = this.externalIssueStates.get(messageId);
      if (state) {
        state.phase = 'error';
        state.error = uiText(
          '后端返回了不安全的外部链接',
          'The backend returned an unsafe external URL',
        );
      }
      m.redraw();
      return;
    }
    window.open(draft.githubUrl, '_blank', 'noopener,noreferrer');
  }

  private externalIssueRequestRefs(
    refs: NonNullable<ReturnType<typeof externalIssueSourceRefs>>,
  ): {
    runId: string;
    runManifestId: string;
    resultSnapshotId?: string;
  } {
    return {
      runId: refs.runId,
      runManifestId: refs.runManifestId,
      ...(refs.resultSnapshotId
        ? {resultSnapshotId: refs.resultSnapshotId}
        : {}),
    };
  }

  private externalIssueDecisionLabel(
    decision: ExternalIssueDecision,
  ): string {
    const labels: Record<ExternalIssueDecision, [string, string]> = {
      report: ['建议反馈', 'Ready to report'],
      needs_user_input: ['需要你补充', 'Needs your input'],
      needs_verification: ['需要先验证', 'Needs verification'],
      not_reportable: ['不建议反馈', 'Not reportable'],
    };
    return uiText(...labels[decision]);
  }

  private externalIssueContributionLabel(
    contribution: ExternalIssueContributionKind,
  ): string {
    const labels: Record<ExternalIssueContributionKind, [string, string]> = {
      bug_report: ['Bug 反馈', 'Bug report'],
      skill_improvement: ['Skill 改进', 'Skill improvement'],
      strategy_improvement: ['策略改进', 'Strategy improvement'],
      runtime_compatibility: ['Runtime 兼容', 'Runtime compatibility'],
      documentation: ['文档', 'Documentation'],
      ui_feedback: ['界面反馈', 'UI feedback'],
      trace_fixture: ['Trace 测试样本', 'Trace fixture'],
      none: ['无需贡献', 'No contribution'],
    };
    return uiText(...labels[contribution]);
  }

  private externalIssueUnavailableLabel(
    reason: ExternalIssueReviewUnavailableReason | 'agent_invalid',
  ): string {
    const labels: Record<
      ExternalIssueReviewUnavailableReason | 'agent_invalid',
      [string, string]
    > = {
      private_analysis: ['私有分析', 'Private analysis'],
      legacy_provider_pin_missing: [
        '旧运行缺少 Provider 锁定',
        'Legacy run lacks a provider pin',
      ],
      provider_snapshot_changed: [
        'Provider 配置已变化',
        'Provider configuration changed',
      ],
      provider_not_found: ['Provider 已不存在', 'Provider no longer exists'],
      provider_credentials_unavailable: [
        'Provider 凭据不可用',
        'Provider credentials unavailable',
      ],
      runtime_not_supported: [
        '该 Runtime 暂不支持独立判断',
        'This runtime does not yet support independent review',
      ],
      source_artifacts_unavailable: [
        '源分析工件不可用',
        'Source analysis artifacts unavailable',
      ],
      agent_invalid: ['Agent 输出未通过校验', 'Agent output failed validation'],
    };
    return uiText(...labels[reason]);
  }

  private renderQueryReview(
    review?: SqlQueryResult['queryReview'],
  ): m.Children {
    if (!review) return null;
    const observed = review.observedExecution ?? {};
    const producer = review.producer ?? {};
    const source = review.source ?? {};
    const reads = (review.reads ?? []).map((read) => {
      const columns =
        read.columns && read.columns.length > 0
          ? ` (${read.columns.slice(0, 6).join(', ')}${read.columns.length > 6 ? ', ...' : ''})`
          : '';
      return `${read.table}${columns} · ${read.confidence}`;
    });
    const filters = (review.filters ?? []).map(
      (filter) =>
        `${this.truncateQueryReviewText(filter.expression, 180)} · ${filter.confidence}`,
    );
    const outputs = (review.outputShape ?? []).map(
      (output) =>
        `${output.name}${output.type ? `:${output.type}` : ''}${
          output.required ? uiText(' 必填', ' required') : ''
        }`,
    );
    const guardrails = (review.guardrails ?? []).map(
      (guardrail) =>
        `${guardrail.severity}: ${this.truncateQueryReviewText(guardrail.message || guardrail.ruleId, 180)}`,
    );
    const chips = [
      producer.kind || 'unknown_producer',
      source.skillId ? `skill=${source.skillId}` : '',
      source.stepId ? `step=${source.stepId}` : '',
      source.evidenceRefId
        ? `evidence=${this.compactQueryReviewId(source.evidenceRefId)}`
        : '',
      typeof observed.rowCount === 'number' ? `rows=${observed.rowCount}` : '',
      typeof observed.durationMs === 'number' ? `${observed.durationMs}ms` : '',
      observed.truncated ? uiText('已截断', 'truncated') : '',
    ].filter(Boolean);

    return m('details.ai-query-review', [
      m('summary.ai-query-review-summary', [
        m('i.pf-icon', 'fact_check'),
        m('span.ai-query-review-title', uiText('查询审查', 'Query review')),
        m('span.ai-query-review-badge', review.allowedUse),
      ]),
      m('div.ai-query-review-body', [
        m('div.ai-query-review-purpose', review.purpose),
        chips.length > 0
          ? m(
              'div.ai-query-review-chips',
              chips.map((chip) => m('span.ai-query-review-chip', chip)),
            )
          : null,
        this.renderQueryReviewList(uiText('读取范围', 'Reads'), reads),
        this.renderQueryReviewList(uiText('过滤条件', 'Filters'), filters),
        this.renderQueryReviewList(uiText('输出字段', 'Output fields'), outputs),
        this.renderQueryReviewList(uiText('防护规则', 'Guardrails'), guardrails),
        this.renderQueryReviewList(
          uiText('局限性', 'Limitations'),
          review.limitations ?? [],
        ),
        observed.executableSql
          ? m('details.ai-query-review-sql', [
              m('summary', uiText('可执行 SQL', 'Executable SQL')),
              m('pre', observed.executableSql),
            ])
          : null,
      ]),
    ]);
  }

  private renderQueryReviewList(label: string, items: string[]): m.Children {
    if (items.length === 0) return null;
    return m('div.ai-query-review-section', [
      m('div.ai-query-review-section-title', label),
      m(
        'ul',
        items
          .slice(0, 8)
          .map((item) => m('li', this.truncateQueryReviewText(item, 220))),
      ),
      items.length > 8
        ? m(
            'div.ai-query-review-more',
            uiText(`另有 ${items.length - 8} 项`, `+${items.length - 8} more`),
          )
        : null,
    ]);
  }

  private truncateQueryReviewText(text: string, maxLength: number): string {
    return text.length <= maxLength
      ? text
      : `${text.slice(0, maxLength - 3)}...`;
  }

  private compactQueryReviewId(value: string): string {
    return value.length <= 28 ? value : `${value.slice(0, 25)}...`;
  }

  private renderUiActionProposals(
    proposals?: Message['uiActionProposals'],
  ): m.Children {
    if (!proposals || proposals.length === 0) return null;
    return m(
      'div.ai-ui-action-proposals',
      proposals.map((proposal) => {
        const collected = isUiActionProposalCollected(
          proposal,
          this.state.pinnedResults,
        );
        const displayTitle = uiActionProposalDisplayTitle(
          proposal,
          collected
            ? uiText('已收藏', 'Saved')
            : uiText('收藏证据', 'Save evidence'),
        );
        return m(
          'button.ai-ui-action-btn',
          {
            key: proposal.id,
            title: collected
              ? uiText(
                  '已收藏到当前会话；输入 /pins 查看。',
                  'Saved in this conversation; use /pins to view it.',
                )
              : proposal.reason,
            disabled: collected,
            onclick: collected
              ? undefined
              : () => this.handleUiActionProposal(proposal),
          },
          [
            m(
              'i.pf-icon',
              collected ? 'bookmark_added' : uiActionProposalIcon(proposal.kind),
            ),
            m('span', displayTitle),
          ],
        );
      }),
    );
  }

  private handleUiActionProposal(proposal: UiActionProposalV1): void {
    if (
      proposal.kind === 'navigate_timeline' ||
      proposal.kind === 'navigate_range'
    ) {
      const navigation = executeUiNavigationProposal(
        proposal,
        this.trace,
        this.state.backendTraceId ?? undefined,
      );
      if (!navigation.ok) this.showUiActionError(proposal, navigation.error);
      return;
    }

    if (isUiActionProposalCollected(proposal, this.state.pinnedResults)) {
      return;
    }

    const target = findUiActionEvidenceMessage(proposal, this.state.messages);
    if (!target) {
      this.showUiActionError(
        proposal,
        'matching evidence or result is not available in this conversation',
      );
      return;
    }

    if (proposal.kind === 'open_evidence_table') {
      this.state.collapsedTables.delete(target.id);
      this.scrollToUiActionMessage(target.id);
      m.redraw();
      return;
    }

    this.storePinnedResult(
      buildPinnedResultForUiAction(proposal, target, proposal.id),
    );
  }

  private scrollToUiActionMessage(messageId: string): void {
    setTimeout(() => {
      const selector = `[data-ai-message-id="${messageId.replace(/"/g, '\\"')}"]`;
      const target = document.querySelector(selector);
      target?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }, 0);
  }

  private showUiActionError(proposal: UiActionProposalV1, error: string): void {
    const localizedError =
      error ===
      'matching evidence or result is not available in this conversation'
        ? uiText('此对话中没有匹配的证据或结果', error)
        : error;
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        `UI 操作失败：${proposal.title}（${localizedError}）`,
        `UI action failed: ${proposal.title} (${localizedError})`,
      ),
      timestamp: Date.now(),
    });
  }

  /** Render the analysis mode selector inside the input bar. */
  private renderAnalysisModeSelector(): m.Vnode {
    const current = this.state.analysisMode;
    const disabled = this.isAnalysisIdentityLocked();
    const modes = [
      {
        id: 'conversation',
        icon: 'chat_bubble',
        label: uiText('对话', 'Chat'),
        title: uiText(
          '先讲现象或问概念，需要线索时再追问。',
          'Describe a symptom or ask about a concept. Clarify as you go.',
        ),
      },
      {
        id: 'fast',
        icon: 'bolt',
        label: uiText('快速', 'Fast'),
        title: uiText(
          '用较少步骤查一个事实，例如进程名。',
          'Check a fact, such as a process name, in fewer steps.',
        ),
      },
      {
        id: 'full',
        icon: 'manage_search',
        label: uiText('完整', 'Full'),
        title: uiText(
          '有明确现象时，深入追查启动慢或卡顿的原因。',
          'Investigate a known symptom, such as a slow launch or jank.',
        ),
      },
      {
        id: 'auto',
        icon: 'auto_awesome',
        label: uiText('智能', 'Auto'),
        title: uiText(
          '拿不准要查多深时，由系统按问题选择分析预算。',
          'Let the system choose how much analysis your question needs.',
        ),
      },
    ] as const;
    const currentMode = modes.find((mode) => mode.id === current) ?? modes[0];
    return m('div.ai-mode-selector.ai-analysis-mode-selector', [
      m(
        'button.ai-mode-trigger',
        {
          title: uiText('选择分析模式', 'Select analysis mode'),
          'aria-expanded': String(this.state.showAnalysisModeMenu),
          onclick: (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            this.state.showAnalysisModeMenu = !this.state.showAnalysisModeMenu;
          },
        },
        [
          m('i.pf-icon.ai-mode-trigger-icon', {'aria-hidden': 'true'}, currentMode.icon),
          m('span', currentMode.label),
          m('i.pf-icon', 'keyboard_arrow_down'),
        ],
      ),
      this.state.showAnalysisModeMenu
        ? m(
            'div.ai-mode-menu.ai-analysis-mode-menu',
            modes.map((mode) => {
              const active = current === mode.id;
              return m(
                'button.ai-mode-menu-item',
                {
                  class: [active ? 'active' : '', disabled ? 'disabled' : '']
                    .filter(Boolean)
                    .join(' '),
                  'aria-pressed': String(active),
                  disabled,
                  onclick: (e: MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!disabled) {
                      this.focusAnalysisModeTrigger(e.currentTarget);
                      this.state.showAnalysisModeMenu = false;
                      this.onAnalysisModeChange(mode.id);
                    }
                  },
                },
                [
                  m('i.pf-icon.ai-mode-menu-icon', {'aria-hidden': 'true'}, mode.icon),
                  m('span.ai-mode-menu-copy', [
                    m('span.ai-mode-menu-label', mode.label),
                    m('small', mode.title),
                  ]),
                  active ? m('i.pf-icon', {'aria-hidden': 'true'}, 'check') : null,
                ],
              );
            }),
          )
        : null,
    ]);
  }

  /** Budget preferences apply per turn; Chat uses a separate session path. */
  private onAnalysisModeChange(
    newMode: 'conversation' | 'fast' | 'full' | 'auto',
  ): void {
    if (this.isAnalysisIdentityLocked()) return;
    if (newMode === this.state.analysisMode) return;
    const previousMode = this.state.analysisMode;
    this.state.analysisMode = newMode;
    sessionManager.saveAnalysisMode(newMode);
    if (previousMode === 'conversation' || newMode === 'conversation') {
      const hadAgentSession = !!this.state.agentSessionId;
      const hadSession = hadAgentSession || Boolean(
        loadConversationStore(this.state.settings.backendUrl).sessionId,
      );
      if (hadAgentSession) this.retireBackendAgentSession();
      if (hadSession) {
        const label = {
          conversation: uiText('对话', 'Chat'),
          fast: uiText('快速', 'Fast'),
          full: uiText('完整', 'Full'),
          auto: uiText('智能', 'Auto'),
        }[newMode];
        this.addMessage({
          id: this.generateId(),
          role: 'system',
          content: uiText(
            `已切换到「${label}」模式，将开始新会话。`,
            `Switched to “${label}” mode. A new session will start.`,
          ),
          timestamp: Date.now(),
        });
      }
      this.resetConversationSession(true);
    }
    m.redraw();
  }

  private onProviderSelectionChange(): void {
    // Provider surfaces call this only after the backend mutation commits. The
    // analysis lock may have started while that request was in flight, so the
    // committed identity must still retire every session that captured the old
    // Provider/runtime. Mutation entry points enforce the pre-request lock.
    this.analysisRequestCoordinator.requestCancel();
    const hadAgentSession = !!this.state.agentSessionId;
    const hadSession = hadAgentSession || Boolean(
      loadConversationStore(this.state.settings.backendUrl).sessionId,
    );
    if (hadAgentSession) {
      this.retireBackendAgentSession();
    }
    if (hadSession) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '已切换 AI Provider / SDK Runtime，将开始新会话。',
          'The AI provider or SDK runtime changed. A new session will start.',
        ),
        timestamp: Date.now(),
      });
    }
    this.resetConversationSession();
    this.refreshServerStatus();
    m.redraw();
  }

  private onWorkspaceSelectionChange(workspaceId: string): void {
    if (this.isAnalysisIdentityLocked()) return;
    const previousContext = getSmartPerfettoRequestContext();
    if (workspaceId === previousContext.workspaceId) return;
    this.flushSessionSave();
    this.saveCurrentSession();
    this.cancelSSEConnection();
    this.deleteBackendSessionBestEffort(
      this.state.agentSessionId,
      this.state.settings.backendUrl,
    );
    const nextWorkspaceId = setSmartPerfettoWorkspaceId(
      workspaceId,
      previousContext.tenantId,
      previousContext.userId,
    );
    if (nextWorkspaceId === previousContext.workspaceId) return;
    const sourceKey = this.getBackendUploadSourceKey();
    const nextBackendIdentityKey = getBackendUploadIdentityKey(
      this.state.settings.backendUrl,
      sourceKey,
    );
    invalidateBackendUploadState(nextBackendIdentityKey, sourceKey);

    this.tracePairWorkspaceController.resetScope();
    resetTransientState();
    this.availableTraces = [];
    this.state.showTracePicker = false;
    this.clearTracePairSessionState();
    this.state.analysisMode = sessionManager.loadAnalysisMode();
    this.loadAnalysisContextSelection();

    this.resetStateForNewTrace();
    this.addMessage({
      id: this.generateId(),
      role: 'system',
      content: uiText(
        `已切换到 Workspace: ${nextWorkspaceId}。当前窗口的 Trace、AI 会话和临时运行状态已按新 Workspace 隔离。`,
        `Switched to workspace ${nextWorkspaceId}. This window's trace, AI session, and transient run state are isolated in the new workspace.`,
      ),
      timestamp: Date.now(),
    });
    this.saveCurrentSession();
    this.refreshServerStatus();
    if (this.trace && this.engine?.mode !== 'HTTP_RPC') {
      void this.retryBackendConnection();
    }
    m.redraw();
  }

  private submitFeedback(
    messageId: string,
    rating: 'positive' | 'negative',
  ): void {
    const message = this.state.messages.find(
      (candidate) => candidate.id === messageId,
    );
    const refs = externalIssueSourceRefs(message?.analysisReceipt);
    const feedbackSessionId = refs?.sessionId ?? this.state.agentSessionId;
    if (!feedbackSessionId || !this.state.settings.backendUrl) return;
    const url = buildAssistantApiV1Url(
      this.state.settings.backendUrl,
      `/${encodeURIComponent(feedbackSessionId)}/feedback`,
    );
    const turnIndex = this.state.messages.filter(startsConversationRound).length;
    this.fetchBackend(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(
        externalIssueFeedbackRequest(
          message?.analysisReceipt,
          rating,
          turnIndex,
        ),
      ),
    })
      .then((response) => {
        if (!response.ok || rating !== 'negative') return;
        if (!refs) return;
        this.externalIssueStates.set(
          messageId,
          createExternalIssueUiState(),
        );
        void this.loadExternalIssueOpportunity(messageId, refs);
      })
      .catch(() => {
        /* non-blocking */
      });
    m.redraw();
  }

  private async copyToClipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore
    }
  }

  private sqlFormatForMessage(
    messageId: string,
    rawSql: string,
  ): CachedSqlFormat {
    const raw = rawSql.trim();
    if (!raw) {
      return {raw, text: '', status: 'formatted'};
    }

    const cached = this.formattedSqlCache.get(messageId);
    if (cached && cached.raw === raw) return cached;

    const pending: CachedSqlFormat = {raw, text: raw, status: 'pending'};
    this.formattedSqlCache.set(messageId, pending);
    formatPerfettoSql(raw).then((result) => {
      const current = this.formattedSqlCache.get(messageId);
      if (!current || current.raw !== raw) return;
      this.formattedSqlCache.set(messageId, {
        raw,
        text: result.text || raw,
        status: result.ok ? 'formatted' : 'failed',
        error: result.error,
      });
      m.redraw();
    });
    return pending;
  }

  private saveSettings(newSettings: AISettings) {
    if (this.isAnalysisIdentityLocked()) return;
    if (isSmartPerfettoOidcMode()) {
      newSettings = {
        ...newSettings,
        backendUrl: getDefaultSmartPerfettoBackendUrl(),
        backendApiKey: '',
      };
    }
    const uiLanguageChanged =
      newSettings.uiLanguage !== this.state.settings.uiLanguage;
    const backendUrlChanged =
      newSettings.backendUrl.replace(/\/+$/, '') !==
      this.state.settings.backendUrl.replace(/\/+$/, '');
    const backendCredentialChanged =
      newSettings.backendApiKey !== this.state.settings.backendApiKey;
    const backendIdentityChanged =
      backendUrlChanged || backendCredentialChanged;
    if (
      backendIdentityChanged &&
      this.engine?.mode === 'HTTP_RPC' &&
      (this.trace?.traceInfo as unknown as {source?: TraceSource})?.source
        ?.type === 'HTTP_RPC'
    ) {
      this.state.retryError = uiText(
        '当前 Trace 仅保留了 HTTP RPC 连接，无法安全迁移到另一个后端。请用原始 Trace 文件或 URL 重新打开后再切换后端。',
        'This trace only retains an HTTP RPC connection and cannot be migrated safely. Reopen the original trace file or URL before switching backend identity.',
      );
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: this.state.retryError,
        timestamp: Date.now(),
      });
      m.redraw();
      return;
    }
    if (backendIdentityChanged) {
      ++this.conversationRequestOrdinal;
      ++this.conversationRestoreOrdinal;
      invalidateConversationRestore(this.state.settings.backendUrl);
      this.conversationRestorePromise = undefined;
      this.conversationHistoryHydrated = false;
      this.conversationStartQueue?.reset({persist: false});
      this.conversationStartQueue = undefined;
      this.pendingFullAnalysisHandoff = undefined;
      this.state.messages = this.state.messages.filter(message => !this.conversationMessageIds.has(message.id));
      this.conversationMessageIds.clear();
      // Retain the logical locator; the new credential must GET-authorize it.
      const savedConversation = loadConversationStore(this.state.settings.backendUrl);
      saveConversationStore({...savedConversation, sessionId: undefined, traceId: undefined});
      this.applicationUpdateStatus = undefined;
      this.applicationUpdatePollAttempts = 0;
      if (this.applicationUpdatePollTimer) {
        clearTimeout(this.applicationUpdatePollTimer);
        this.applicationUpdatePollTimer = null;
      }
      this.flushSessionSave();
      this.retireBackendAgentSession(this.state.settings.backendUrl);
      this.tracePairWorkspaceController.resetScope();
      this.state.backendTraceId = null;
      this.clearTracePairSessionState();
      if (backendUrlChanged) setDefaultBackendUrl(newSettings.backendUrl);
      setDefaultBackendCredential(newSettings.backendApiKey);
      invalidateBackendUploadState(
        getBackendUploadIdentityKey(
          newSettings.backendUrl,
          this.getBackendUploadSourceKey(),
        ),
        this.getBackendUploadSourceKey(),
      );
      this.state.isRetryingBackend = false;
    }
    if (uiLanguageChanged) {
      this.flushSessionSave();
      this.retireBackendAgentSession();
      setUiLanguagePreference(newSettings.uiLanguage);
    }
    this.state.settings = newSettings;
    sessionManager.saveSettings(newSettings);
    if (uiLanguageChanged) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '语言设置已更新；下一次分析将使用简体中文。',
          'Language setting updated; the next analysis will use English.',
        ),
        timestamp: Date.now(),
      });
    }
    if (backendCredentialChanged) {
      this.state.analysisContext = normalizeAnalysisContext(
        EMPTY_ANALYSIS_CONTEXT,
      );
      saveAnalysisContext(
        this.state.settings.backendUrl,
        getSmartPerfettoRequestContext(),
        this.state.analysisContext,
      );
      clearScopeSessionAnalysisContexts(
        this.state.settings.backendUrl,
        getSmartPerfettoRequestContext(),
      );
    } else if (backendUrlChanged) {
      this.loadAnalysisContextSelection();
    }
    this.initBackendStatus();
    this.refreshApplicationUpdateStatus();
    if (backendIdentityChanged && this.trace) {
      void this.retryBackendConnection();
    }
    m.redraw();
  }

  private loadSettings() {
    this.state.settings = sessionManager.loadSettings();
    if (isSmartPerfettoOidcMode()) {
      this.state.settings = {
        ...this.state.settings,
        backendUrl: getDefaultSmartPerfettoBackendUrl(),
        backendApiKey: '',
      };
    }
    setUiLanguagePreference(this.state.settings.uiLanguage);
    setDefaultBackendUrl(this.state.settings.backendUrl);
    setDefaultBackendCredential(this.state.settings.backendApiKey);
  }

  private loadAnalysisContextSelection(): void {
    this.state.analysisContext = loadAnalysisContext(
      this.state.settings.backendUrl,
      getSmartPerfettoRequestContext(),
    );
    this.ensureAnalysisContextCodebaseLabels();
  }

  /** Backend, credential and full scope of the shared codebase/knowledge catalog. */
  private analysisCatalogIdentity(): CatalogIdentity {
    return {
      backendUrl: this.state.settings.backendUrl,
      apiKey: this.state.settings.backendApiKey || undefined,
      scopeKey: analysisContextScopeKey(this.state.settings.backendUrl, getSmartPerfettoRequestContext()),
    };
  }

  /** Names for the chip and the labels questions record: load the catalog once a codebase is selected. */
  /**
   * A new conversation starts from the most recent selection, not from
   * whichever older conversation happens to be open.
   */
  private startSessionFromDefaultAnalysisContext(sessionId: string): void {
    const backendUrl = this.state.settings.backendUrl;
    const context = getSmartPerfettoRequestContext();
    const selection = loadAnalysisContext(backendUrl, context);
    if (!sameAnalysisContext(selection, this.state.analysisContext)) {
      const authorizationChanged = !sameAnalysisAuthorization(selection, this.state.analysisContext);
      this.state.analysisContext = selection;
      if (authorizationChanged) this.resetConversationSession(false);
      this.ensureAnalysisContextCodebaseLabels();
    }
    saveSessionAnalysisContext(backendUrl, context, sessionId, selection);
  }

  private ensureAnalysisContextCodebaseLabels(): void {
    const selection = normalizeAnalysisContext(this.state.analysisContext);
    if (selection.codeAwareMode === 'off' || selection.codebaseIds.length === 0) return;
    analysisCatalog.ensure(this.analysisCatalogIdentity());
  }

  private onAnalysisContextChange(selection: AnalysisContextSelection): void {
    if (this.isAnalysisIdentityLocked()) return;
    const normalized = normalizeAnalysisContext(selection);
    if (sameAnalysisContext(normalized, this.state.analysisContext)) return;
    if (sameAnalysisAuthorization(normalized, this.state.analysisContext)) {
      // Source depth is a per-run budget: keep the session, save the preference.
      this.state.analysisContext = normalized;
      this.persistAnalysisContext(normalized);
      m.redraw();
      return;
    }
    this.applyAnalysisContextSelection(normalized);
  }

  /** The conversation's own selection, and the default the next new conversation starts from. */
  private persistAnalysisContext(selection: AnalysisContextSelection): void {
    const backendUrl = this.state.settings.backendUrl;
    const context = getSmartPerfettoRequestContext();
    saveAnalysisContext(backendUrl, context, selection);
    if (this.state.currentSessionId) {
      saveSessionAnalysisContext(backendUrl, context, this.state.currentSessionId, selection);
    }
  }

  /**
   * Back to a saved conversation: use the selection it last had. Nothing is
   * announced and the default is untouched, because the user changed nothing;
   * the backend still checks the restored selection's authorization. A
   * conversation saved before selections were per-conversation has no entry.
   */
  private rebindAnalysisContextToSession(sessionId: string): void {
    const stored = loadSessionAnalysisContext(
      this.state.settings.backendUrl,
      getSmartPerfettoRequestContext(),
      sessionId,
    );
    if (!stored || sameAnalysisContext(stored, this.state.analysisContext)) return;
    const authorizationChanged = !sameAnalysisAuthorization(stored, this.state.analysisContext);
    this.state.analysisContext = stored;
    if (authorizationChanged) this.resetConversationSession(false);
    this.ensureAnalysisContextCodebaseLabels();
  }

  private applyAnalysisContextSelection(normalized: AnalysisContextSelection): void {
    const hadAgentSession = !!this.state.agentSessionId;
    const hadSession = hadAgentSession || Boolean(
      loadConversationStore(this.state.settings.backendUrl).sessionId,
    );
    this.state.analysisContext = normalized;
    this.persistAnalysisContext(normalized);
    this.resetConversationSession(false);
    this.ensureAnalysisContextCodebaseLabels();
    if (hadSession) {
      if (hadAgentSession) this.retireBackendAgentSession();
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '分析上下文已变更；为避免混用旧的源码或知识权限，下一次分析将开始新会话。',
          'The analysis context changed. The next analysis will start a new session so source and knowledge permissions are not mixed.',
        ),
        timestamp: Date.now(),
      });
    }
    this.saveCurrentSession();
    m.redraw();
  }

  private onAnalysisAuthorizationChange(): void {
    if (this.isAnalysisIdentityLocked()) return;
    this.onAnalysisContextChange(
      bumpAnalysisContextAuthorizationEpoch(this.state.analysisContext),
    );
  }

  /** The context label a model-backed question records. */
  private submittedContext(): Pick<Message, 'submittedAnalysisContext'> {
    const submitted = submittedAnalysisContext(
      this.state.analysisContext,
      analysisCatalog.read(this.analysisCatalogIdentity()).codebases,
    );
    return submitted ? {submittedAnalysisContext: submitted} : {};
  }

  private analysisContextRequestOptions(): Record<string, unknown> {
    return {
      outputLanguage: uiOutputLanguage(),
      ...analysisContextRequestFields(this.state.analysisContext),
    };
  }

  /**
   * Wait out a settling session instead of reporting its conflict as a failure.
   *
   * Bounded: if the session is still busy at the deadline the original
   * response is returned unchanged, so a genuinely stuck run still surfaces.
   */
  private async retryWhileSessionIsSettling(
    initial: Response,
    dispatch: () => Promise<Response>,
    isCurrent: () => boolean,
  ): Promise<Response> {
    let response = initial;
    const deadline = Date.now() + RUN_CONFLICT_WAIT_MS;
    while (Date.now() < deadline) {
      const payload = await response.clone().json().catch(() => null);
      if (!isTransientRunConflict(response.status, payload) || !isCurrent()) {
        return response;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, RUN_CONFLICT_RETRY_INTERVAL_MS),
      );
      if (!isCurrent()) return response;
      response = await dispatch();
    }
    return response;
  }

  private async postAnalysisRequestWithContextFallback(
    apiUrl: string,
    requestBody: Record<string, any>,
    analysisRequest: AnalysisRequestToken,
  ): Promise<Response> {
    const originalContext = normalizeAnalysisContext(this.state.analysisContext);
    const originalScope = catalogIdentityKey(this.analysisCatalogIdentity());
    const originalAuthority = this.currentOidcAuthorityKey();
    const originalCredential = this.state.settings.backendApiKey;
    const isCurrent = () =>
      this.analysisRequestCoordinator.disposition(analysisRequest) === 'active' &&
      catalogIdentityKey(this.analysisCatalogIdentity()) === originalScope &&
      this.currentOidcAuthorityKey() === originalAuthority &&
      this.state.settings.backendApiKey === originalCredential &&
      sameAnalysisContext(this.state.analysisContext, originalContext);
    const dispatch = () =>
      this.fetchBackend(apiUrl, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(requestBody),
      });
    let response = await dispatch();
    response = await this.retryWhileSessionIsSettling(response, dispatch, isCurrent);
    if (response.status !== 409) return response;

    const errorData = await response
      .clone()
      .json()
      .catch(() => ({}));
    const fallback = analysisContextAfterBackendError(
      originalContext,
      errorData?.code,
    );
    if (!fallback || !isCurrent()) return response;

    this.applyAnalysisContextSelection(fallback);
    delete requestBody.sessionId;
    requestBody.options = {
      ...(requestBody.options || {}),
      codeAwareMode: 'off',
    };
    delete requestBody.options.codebaseIds;
    this.addMessage({
      id: this.generateId(),
      role: 'system',
      content: uiText(
        '此后端已禁用注册源码分析；已清除源码选择并保留外部知识库，正在重试。',
        'Registered source analysis is disabled on this backend. Source selection was cleared, external knowledge was preserved, and the request is being retried.',
      ),
      timestamp: Date.now(),
    });
    return dispatch();
  }

  private buildBackendHeaders(headers?: HeadersInit): Record<string, string> {
    const normalized = buildSmartPerfettoContextHeaders(headers);
    const apiKey = (this.state.settings.backendApiKey || '').trim();
    if (!apiKey) return normalized;
    const authorization = Object.entries(normalized).find(
      ([key]) => key.toLowerCase() === 'authorization',
    )?.[1];
    const apiKeyHeader = Object.entries(normalized).find(
      ([key]) => key.toLowerCase() === 'x-api-key',
    )?.[1];

    return {
      ...normalized,
      'x-api-key': apiKeyHeader || apiKey,
      'Authorization': authorization || `Bearer ${apiKey}`,
    };
  }

  private clearAgentObservability(): void {
    this.state.agentRunId = null;
    this.state.agentRequestId = null;
    this.state.agentRunSequence = 0;
  }

  private applyAgentObservability(payload: any): boolean {
    const candidates: any[] = [];
    if (payload && typeof payload === 'object') {
      candidates.push(payload);
      if (payload.observability && typeof payload.observability === 'object') {
        candidates.push(payload.observability);
      }
      if (payload.data && typeof payload.data === 'object') {
        candidates.push(payload.data);
        if (
          payload.data.observability &&
          typeof payload.data.observability === 'object'
        ) {
          candidates.push(payload.data.observability);
        }
      }
    }

    let changed = false;
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') continue;

      const runId =
        typeof candidate.runId === 'string' ? candidate.runId.trim() : '';
      if (runId && runId !== this.state.agentRunId) {
        this.state.agentRunId = runId;
        changed = true;
      }

      const requestId =
        typeof candidate.requestId === 'string'
          ? candidate.requestId.trim()
          : '';
      if (requestId && requestId !== this.state.agentRequestId) {
        this.state.agentRequestId = requestId;
        changed = true;
      }

      if (
        typeof candidate.runSequence === 'number' &&
        Number.isFinite(candidate.runSequence)
      ) {
        const runSequence = Math.max(0, Math.floor(candidate.runSequence));
        if (runSequence !== this.state.agentRunSequence) {
          this.state.agentRunSequence = runSequence;
          changed = true;
        }
      }
    }

    return changed;
  }

  private fetchBackend(url: string, init: RequestInit = {}): Promise<Response> {
    return smartPerfettoFetch(url, {
      ...init,
      headers: this.buildBackendHeaders(init.headers),
    });
  }

  private deleteBackendSessionBestEffort(
    sessionId: string | null,
    backendUrl: string,
  ): void {
    if (!sessionId || !backendUrl) return;
    const url = buildAssistantApiV1Url(
      backendUrl,
      `/${encodeURIComponent(sessionId)}`,
    );
    void this.fetchBackend(url, {method: 'DELETE'}).catch(() => {
      // Context revocation is already enforced locally and by the backend
      // fingerprint. Deletion is best-effort for immediate runtime cleanup.
    });
  }

  /** Retire both frontend transport state and the backend runtime session. */
  private retireBackendAgentSession(
    backendUrl = this.state.settings.backendUrl,
  ): boolean {
    const sessionId = this.state.agentSessionId;
    this.detachAgentSession();
    this.deleteBackendSessionBestEffort(sessionId, backendUrl);
    return !!sessionId;
  }

  private detachAgentSession(): void {
    this.cancelSSEConnection();
    this.state.agentSessionId = null;
    this.state.sseLastEventId = null;
    this.clearAgentObservability();
  }

  private isSseStatusMessage(message: Message | undefined): boolean {
    if (!message || message.role !== 'assistant') return false;
    return (
      message.content.startsWith('🔄') ||
      message.content.startsWith('连接中断') ||
      message.content.startsWith('正在恢复会话') ||
      message.content.startsWith('后端已重启') ||
      message.content.startsWith('后端连接') ||
      message.content.startsWith('Connection interrupted') ||
      message.content.startsWith('Restoring session') ||
      message.content.startsWith('The backend restarted') ||
      message.content.startsWith('Backend connection') ||
      message.content.startsWith('**Connection Error:**')
    );
  }

  private upsertSseStatusMessage(content: string): void {
    const lastMsg = this.state.messages[this.state.messages.length - 1];
    if (this.isSseStatusMessage(lastMsg)) {
      lastMsg!.content = content;
      this.saveHistory();
      this.saveCurrentSession();
      this.scrollToBottom(true);
      return;
    }

    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content,
      timestamp: Date.now(),
    });
  }

  /**
   * 从旧的 HISTORY_KEY 迁移数据到新的 Session 格式
   * 仅在首次加载时调用，用于向后兼容
   * Delegates to sessionManager for the actual migration
   */
  private migrateOldHistoryToSession(): boolean {
    const fingerprint = this.state.currentTraceFingerprint || 'unknown';
    const traceName = getCanonicalTraceName(
      this.trace?.traceInfo,
      'Migrated Trace',
    );
    return sessionManager.migrateOldHistoryToSession(fingerprint, traceName);
  }

  private addWelcomeMessage() {
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      flowTag: 'welcome',
      content: this.getWelcomeMessage(),
      timestamp: Date.now(),
    });
  }

  private async verifyBackendTrace() {
    if (!this.state.backendTraceId) return;

    try {
      const response = await this.fetchBackend(
        buildSmartPerfettoWorkspaceApiUrl(
          this.state.settings.backendUrl,
          'traces',
          `/${this.state.backendTraceId}`,
        ),
      );
      if (!response.ok) {
        if (DEBUG_AI_PANEL) {
          console.log(
            `[AIPanel] Backend trace ${this.state.backendTraceId} no longer valid, clearing`,
          );
        }
        this.state.backendTraceId = null;
        this.saveHistory();
        m.redraw();
      }
    } catch (error) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Failed to verify backend trace, clearing:',
          error,
        );
      }
      this.state.backendTraceId = null;
      this.saveHistory();
      m.redraw();
    }
  }

  private saveHistory() {
    sessionManager.saveHistory(
      this.state.messages,
      this.state.backendTraceId,
      this.state.currentTraceFingerprint,
    );
  }

  // loadPinnedResults 已移至 Session 中管理

  private savePinnedResults() {
    this.saveCurrentSession();
  }

  // ============ Session 管理方法 ============
  // Storage operations delegated to sessionManager module

  /**
   * 获取指定 Trace 的所有 Sessions
   */
  getSessionsForTrace(fingerprint: string): AISession[] {
    return sessionManager.getSessionsForTrace(fingerprint);
  }

  /**
   * 获取当前 Trace 的所有 Sessions
   */
  getCurrentTraceSessions(): AISession[] {
    if (!this.state.currentTraceFingerprint) return [];
    return this.getSessionsForTrace(this.state.currentTraceFingerprint);
  }

  /**
   * 创建新 Session
   */
  private createNewSession(): AISession {
    const fingerprint = this.state.currentTraceFingerprint || 'unknown';
    const traceName = getCanonicalTraceName(
      this.trace?.traceInfo,
      'Untitled Trace',
    );

    const session = sessionManager.createSession(fingerprint, traceName);

    // 更新当前 session ID
    this.state.currentSessionId = session.sessionId;
    this.startSessionFromDefaultAnalysisContext(session.sessionId);
    // A draft handed over for the previous session does not carry over.
    clearPendingComposerDraft();

    return session;
  }

  /**
   * Take a question another surface prepared (the critical-path drawer): it is
   * placed in the composer for the user to read and send, never sent here, and
   * only for the backend trace it was built from. Text already in the composer
   * is kept above it.
   */
  private acceptComposerDraft(draft: ComposerDraft): boolean {
    if (!draft.traceId || draft.traceId !== this.state.backendTraceId) return false;
    const current = this.state.input.trim();
    this.state.input = current ? `${current}\n\n${draft.text}` : draft.text;
    m.redraw();
    this.focusChatInput();
    return true;
  }

  /**
   * 保存当前 Session
   */
  saveCurrentSession(): void {
    if (!this.state.currentSessionId || !this.state.currentTraceFingerprint) {
      return;
    }

    sessionManager.updateSession(
      this.state.currentTraceFingerprint,
      this.state.currentSessionId,
      {
        messages: this.state.messages,
        pinnedResults: this.state.pinnedResults,
        bookmarks: this.state.bookmarks,
        backendTraceId: this.state.backendTraceId || undefined,
        agentSessionId: this.state.agentSessionId || undefined,
        agentRunId: this.state.agentRunId || undefined,
        agentRequestId: this.state.agentRequestId || undefined,
        agentRunSequence: this.state.agentRunSequence || undefined,
        latestAnalysisSnapshot: this.state.latestAnalysisSnapshot || undefined,
        ...this.buildTracePairSessionFields(),
      },
    );
  }

  /**
   * Schedule a debounced session save (500ms trailing).
   * Coalesces rapid addMessage() calls during streaming.
   */
  private debouncedSaveSession(): void {
    if (this.saveSessionTimer) {
      clearTimeout(this.saveSessionTimer);
    }
    this.saveSessionTimer = setTimeout(() => {
      this.saveSessionTimer = null;
      this.saveCurrentSession();
    }, 500);
  }

  /**
   * Immediately flush any pending debounced session save.
   */
  private flushSessionSave(force = false): void {
    if (this.saveSessionTimer) {
      clearTimeout(this.saveSessionTimer);
      this.saveSessionTimer = null;
    } else if (!force) {
      return;
    }
    this.saveCurrentSession();
  }

  /**
   * 加载指定 Session
   */
  loadSession(
    sessionId: string,
    options: {preserveLiveTracePair?: boolean; fromHistory?: boolean} = {},
  ): boolean {
    if (this.isAnalysisIdentityLocked()) return false;
    const session = sessionManager.loadSession(sessionId);
    if (!session) return false;

    if (options.fromHistory) {
      if (session.traceFingerprint !== this.state.currentTraceFingerprint) return false;
      this.flushSessionSave();
    }
    this.detachAgentSession();
    clearPendingComposerDraft();

    this.state.currentSessionId = session.sessionId;
    this.state.currentTraceFingerprint = session.traceFingerprint;
    this.state.messages = session.messages;
    this.rebuildDataSourceRefsFromMessages();
    this.state.pinnedResults = session.pinnedResults || [];
    this.state.bookmarks = session.bookmarks || [];
    this.state.agentSessionId = session.agentSessionId || null;
    this.state.agentRunId = session.agentRunId || null;
    this.state.agentRequestId = session.agentRequestId || null;
    this.state.agentRunSequence = Number.isFinite(session.agentRunSequence)
      ? Math.max(0, Math.floor(session.agentRunSequence as number))
      : 0;
    this.state.latestAnalysisSnapshot = session.latestAnalysisSnapshot || null;

    // A live upload or page lease owns the trace, including in the WASM viewer.
    const engineInRpcMode = this.engine?.mode === 'HTTP_RPC';
    if (
      !options.fromHistory &&
      !this.state.backendTraceId &&
      engineInRpcMode &&
      session.backendTraceId
    ) {
      this.state.backendTraceId = session.backendTraceId;
      void this.verifyBackendTrace();
    }

    // If the session's backendTraceId differs from current, agentSessionId belongs to a
    // different trace — clear it to prevent traceId mismatch errors on the next request.
    if (
      session.backendTraceId &&
      this.state.backendTraceId !== session.backendTraceId
    ) {
      this.detachAgentSession();
    }

    const tracePairRestored = this.restoreTracePairStateFromSession(
      session,
      options.preserveLiveTracePair === true,
    );
    if (session.type === 'comparison' && !tracePairRestored) {
      this.detachAgentSession();
    }

    this.rebindAnalysisContextToSession(session.sessionId);
    if (options.fromHistory) {
      // A local transcript cannot authorize continuation of the outgoing chat.
      // Automatic recovery, in contrast, must still reauthorize its locator.
      this.clearConversationBinding();
      // Touch lastActiveAt without replacing saved comparison or trace bindings
      // with an offline viewer's empty state.
      sessionManager.updateSession(session.traceFingerprint, sessionId, {});
    }

    // 恢复命令历史
    this.state.commandHistory = this.state.messages
      .filter(startsConversationRound)
      .map((m) => m.content);
    this.state.historyIndex = -1;

    if (DEBUG_AI_PANEL) {
      console.log('[AIPanel] Loaded session:', sessionId, {
        engineInRpcMode,
        backendTraceId: this.state.backendTraceId,
      });
    }
    m.redraw();
    return true;
  }

  /**
   * 获取当前 Session
   */
  getCurrentSession(): AISession | null {
    if (!this.state.currentSessionId || !this.state.currentTraceFingerprint) {
      return null;
    }

    const sessions = this.getSessionsForTrace(
      this.state.currentTraceFingerprint,
    );
    return (
      sessions.find((s) => s.sessionId === this.state.currentSessionId) || null
    );
  }

  /**
   * 删除指定 Session
   */
  deleteSession(sessionId: string): boolean {
    const session = sessionManager.loadSession(sessionId);
    if (session?.agentSessionId) {
      this.deleteBackendSessionBestEffort(
        session.agentSessionId,
        this.state.settings.backendUrl,
      );
    }
    const deleted = sessionManager.deleteSession(sessionId);
    if (deleted) {
      clearSessionAnalysisContext(
        this.state.settings.backendUrl,
        getSmartPerfettoRequestContext(),
        sessionId,
      );
      // 如果删除的是当前 session，重置状态
      if (sessionId === this.state.currentSessionId) {
        this.state.currentSessionId = null;
        this.resetStateForNewTrace();
      }
      // IMPORTANT: Trigger UI update after session deletion
      // This is needed because confirm() dialog breaks Mithril's auto-redraw
      m.redraw();
    }
    return deleted;
  }

  // ============ Session 管理方法结束 ============

  private handlePin(data: {
    query: string;
    columns: string[];
    rows: any[][];
    timestamp: number;
  }) {
    this.storePinnedResult({
      id: this.generateId(),
      query: data.query,
      columns: data.columns,
      rows: data.rows,
      timestamp: data.timestamp,
    });
  }

  private storePinnedResult(pinnedResult: PinnedResult): void {
    if (
      this.state.pinnedResults.some((result) => result.id === pinnedResult.id)
    ) {
      return;
    }
    this.state.pinnedResults = [
      pinnedResult,
      ...this.state.pinnedResults,
    ].slice(0, 20);
    this.savePinnedResults();

    // Show notification
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        '🔖 **结果已收藏到当前会话**\n\n使用 `/pins` 查看收藏结果。这不会固定时间线泳道，也不会自动加入后续 AI 上下文。',
        '🔖 **Result saved in this conversation**\n\nUse `/pins` to view saved results. This does not pin a timeline track or automatically add the result to later AI context.',
      ),
      timestamp: Date.now(),
    });
  }

  /**
   * Handle user interaction from SqlResultTable (Agent-Driven Architecture v2.0).
   *
   * This sends the interaction to the backend FocusStore for tracking user focus
   * across conversation turns, enabling incremental analysis.
   */
  private handleInteraction(interaction: UserInteraction): void {
    const sessionId = this.state.agentSessionId;
    const backendUrl = this.state.settings.backendUrl;

    // Only send if we have an active session
    if (!sessionId) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] No active session, skipping interaction capture',
        );
      }
      return;
    }

    // This session's runtime already said it cannot record interactions;
    // posting again on every click would be traffic for nothing.
    if (this.focusTrackingUnsupportedSessions.has(sessionId)) return;

    // Fire and forget - don't block UI for interaction tracking
    this.fetchBackend(
      buildAssistantApiV1Url(backendUrl, `/${sessionId}/interaction`),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: interaction.type,
          target: interaction.target,
          source: interaction.source,
          timestamp: interaction.timestamp,
          context: interaction.context,
        }),
      },
    )
      .then(async (response) => {
        if (!response.ok) {
          console.warn(
            '[AIPanel] Failed to send interaction:',
            response.status,
          );
          return;
        }
        const payload = await response.json().catch(() => null);
        if (payload && payload.supported === false) {
          // Record against the session this reply belongs to, not the one that
          // happens to be active now.
          this.focusTrackingUnsupportedSessions.add(sessionId);
          if (this.focusTrackingUnsupportedSessions.size > 32) {
            const oldest = this.focusTrackingUnsupportedSessions.values().next().value;
            if (typeof oldest === 'string') {
              this.focusTrackingUnsupportedSessions.delete(oldest);
            }
          }
          if (DEBUG_AI_PANEL) {
            console.log(
              `[AIPanel] Focus tracking unsupported for session ${sessionId}; stopping interaction capture for it.`,
            );
          }
          return;
        }
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Interaction captured:',
            interaction.type,
            interaction.target,
          );
        }
      })
      .catch((error) => {
        console.warn('[AIPanel] Error sending interaction:', error);
      });
  }

  private initBackendStatus() {
    // Refresh server status on init (non-blocking)
    this.refreshServerStatus();
  }

  /** Server status cache — shared by header, settings modal, and welcome message. */
  private serverStatus: ServerStatus = {connected: false};
  private settingsInitialTab: SettingsTab = 'connection';

  private isAiDisabled(): boolean {
    return this.serverStatus.connected && this.serverStatus.aiEnabled === false;
  }

  private aiDisabledReason(): string {
    return (
      this.serverStatus.disabledReason ||
      this.serverStatus.aiPolicy?.disabledReason ||
      uiText(
        '后端策略已禁用由 AI 模型驱动的功能。',
        'AI model-backed features are disabled by backend policy.',
      )
    );
  }

  private isModelBackedCommand(input: string): boolean {
    const command = input.split(/\s+/)[0]?.toLowerCase();
    return command !== undefined && MODEL_BACKED_COMMANDS.has(command);
  }

  private shouldBlockModelBackedRequest(input: string): boolean {
    if (!this.isAiDisabled()) return false;
    if (!input.startsWith('/')) return true;
    return this.isModelBackedCommand(input);
  }

  private addAiDisabledMessage(surface = 'analysis'): void {
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: [
        uiText('**AI 已禁用**', '**AI is disabled**'),
        '',
        uiText(
          `${surface} 当前被后端 policy 阻断：${this.aiDisabledReason()}`,
          `${surface} is blocked by backend policy: ${this.aiDisabledReason()}`,
        ),
        '',
        uiText(
          '仍可继续使用 SQL 查询、时间跳转、结果收藏、Provider 配置/切换，以及已有报告读取。ANR/Jank 分析需要启用 AI 后端。',
          'SQL queries, timeline navigation, saved results, provider configuration/switching, and existing reports remain available. ANR/Jank analysis requires the AI backend.',
        ),
      ].join('\n'),
      timestamp: Date.now(),
    });
  }

  private renderAiDisabledBanner(): m.Children {
    if (!this.isAiDisabled()) return null;
    return m('div.ai-disabled-banner', [
      m('i.pf-icon', 'block'),
      m('span', this.aiDisabledReason()),
    ]);
  }

  private renderProviderConfigurationAction(): m.Children {
    return m('button.ai-provider-configuration-action', {
      type: 'button',
      disabled: this.isAnalysisIdentityLocked(),
      onclick: () => this.openSettings('providers'),
    }, uiText('配置 AI Provider', 'Configure AI Provider'));
  }

  private renderProviderConfigurationBanner(): m.Children {
    if (this.isAiDisabled()) return null;
    const unconfigured = this.serverStatus.connected &&
      this.serverStatus.configured === false;
    if (!unconfigured) return null;
    return m('div.ai-provider-configuration-banner', {role: 'status'}, [
      m('i.pf-icon', 'settings'),
      m('span', uiText('AI Provider 尚未配置', 'AI Provider setup is incomplete')),
      this.renderProviderConfigurationAction(),
    ]);
  }

  private renderApplicationUpdateBanner(): m.Children {
    const status = this.applicationUpdateStatus;
    if (status?.state !== 'update_available' || !status.latest) return null;
    const dismissKey = applicationUpdateDismissKey(
      this.state.settings.backendUrl,
      status,
    );
    if (dismissKey && localStorage.getItem(dismissKey) === '1') return null;
    return m(
      'section.ai-application-update-banner',
      {
        'role': 'status',
        'aria-live': 'polite',
        'aria-label': uiText('SmartPerfetto 更新', 'SmartPerfetto update'),
      },
      [
        m('i.pf-icon', 'system_update_alt'),
        m('div.ai-application-update-copy', [
          m(
            'strong',
            uiText(
              `SmartPerfetto ${status.latest.version} 可用`,
              `SmartPerfetto ${status.latest.version} is available`,
            ),
          ),
          m(
            'span',
            uiText(
              `当前 ${status.current.version} · ${status.current.distribution}`,
              `Current ${status.current.version} · ${status.current.distribution}`,
            ),
          ),
        ]),
        m(
          'button.ai-application-update-action',
          {
            type: 'button',
            onclick: () => this.openSettings(),
          },
          uiText('查看升级步骤', 'View upgrade steps'),
        ),
        m(
          'button.ai-application-update-dismiss',
          {
            type: 'button',
            title: uiText('暂不提示此版本', 'Dismiss this version'),
            'aria-label': uiText('暂不提示此版本', 'Dismiss this version'),
            onclick: () => {
              if (dismissKey) localStorage.setItem(dismissKey, '1');
            },
          },
          m('i.pf-icon', 'close'),
        ),
      ],
    );
  }

  /**
   * Check backend runtime status through the authenticated diagnostics endpoint.
   * Used by SettingsModal to test with potentially unsaved URL/key values.
   */
  private async checkServerStatus(
    backendUrl: string,
    apiKey: string,
  ): Promise<ServerStatus> {
    try {
      if (isSmartPerfettoOidcMode()) {
        const response = await smartPerfettoFetch(
          `${backendUrl.replace(/\/+$/, '')}/api/auth/session`,
          {cache: 'no-store'},
        );
        if (!response.ok) return {connected: false};
        const session = await response.json();
        const ready =
          session?.authenticated === true && session?.status === 'ready';
        return {
          connected: ready,
          authRequired: !ready,
          environment: 'oidc',
        };
      }
      const headers: Record<string, string> = {};
      const trimmedKey = (apiKey || '').trim();
      if (trimmedKey) {
        headers['x-api-key'] = trimmedKey;
        headers['Authorization'] = `Bearer ${trimmedKey}`;
      }
      const response = await smartPerfettoFetch(
        `${backendUrl.replace(/\/+$/, '')}/api/runtime-health`,
        {
          headers: buildSmartPerfettoContextHeaders(headers),
          credentials: 'include',
        },
      );
      if (!response.ok) return {connected: false};
      const data = await response.json();
      const aiEngine = data.aiEngine || {};
      const aiPolicy = parseAiCapabilityPolicy(data.aiPolicy);
      const aiEnabled =
        typeof aiEngine.aiEnabled === 'boolean'
          ? aiEngine.aiEnabled
          : aiPolicy?.aiEnabled;
      const disabledReason =
        typeof aiEngine.disabledReason === 'string'
          ? aiEngine.disabledReason
          : aiPolicy?.disabledReason;
      return {
        connected: true,
        version: typeof data.version === 'string' ? data.version : undefined,
        runtime: aiEngine.runtime,
        model: aiEngine.model,
        providerMode: aiEngine.providerMode,
        configured: aiEngine.configured,
        environment: data.environment,
        source: aiEngine.source,
        credentialSource: aiEngine.credentialSource,
        envCredentialSources: Array.isArray(aiEngine.envCredentialSources)
          ? aiEngine.envCredentialSources
          : [],
        providerOverridesEnv: aiEngine.providerOverridesEnv,
        activeProvider: aiEngine.activeProvider,
        authRequired: aiEngine.authRequired,
        aiEnabled,
        disabledReason,
        aiPolicy,
        diagnostics: aiEngine.diagnostics,
      };
    } catch {
      return {connected: false};
    }
  }

  /**
   * Refresh the cached server status using current saved settings.
   * Non-blocking — called on init and after settings save.
   */
  private refreshServerStatus(): void {
    const {backendUrl, backendApiKey} = this.state.settings;
    this.checkServerStatus(backendUrl, backendApiKey || '').then((status) => {
      this.serverStatus = status;
      m.redraw();
    });
  }

  private refreshApplicationUpdateStatus(force = false): Promise<void> {
    if (this.applicationUpdateChecking) return Promise.resolve();
    this.applicationUpdateChecking = true;
    if (force) this.applicationUpdatePollAttempts = 0;
    const backendUrl = this.state.settings.backendUrl.replace(/\/+$/, '');
    const request = smartPerfettoFetch(`${backendUrl}/api/application-update/${force ? 'check' : 'status'}`, {
      method: force ? 'POST' : 'GET',
      headers: this.buildBackendHeaders(),
      credentials: 'include',
    })
      .then(async response => {
        if (!response.ok) return;
        const parsed = parseApplicationUpdateStatus(
          await response.json().catch(() => undefined),
        );
        if (!parsed) return;
        this.applicationUpdateStatus = parsed;
        if (
          parsed.state === 'checking' &&
          this.applicationUpdatePollAttempts < 4
        ) {
          this.applicationUpdatePollAttempts++;
          if (this.applicationUpdatePollTimer) {
            clearTimeout(this.applicationUpdatePollTimer);
          }
          this.applicationUpdatePollTimer = setTimeout(() => {
            this.applicationUpdatePollTimer = null;
            void this.refreshApplicationUpdateStatus();
          }, 1_500);
        }
      })
      .catch(() => {
        // Advisory status must not change backend connectivity or show errors.
      })
      .finally(() => {
        this.applicationUpdateChecking = false;
        m.redraw();
      });
    return request;
  }

  private getWelcomeMessage(): string {
    return uiText(
      `**欢迎使用 AI 助手！** 🤖

我可以帮助你分析 Perfetto Trace，例如：

* “这个 Trace 的主线程发生了什么？”
* “查找所有 ANR”
* “定位卡顿帧”
* “为什么应用变慢？”

**命令：**
* \`/sql <查询>\` - 执行 SQL
* \`/goto <时间戳>\` - 跳转到时间点
* \`/analyze\` - 分析当前选区
* \`/anr\` - 分析 ANR（后端证据管线）
* \`/jank\` - 分析卡顿帧（后端证据管线）
* \`/slow\` - 分析慢操作（后端）
* \`/memory\` - 分析内存（后端）
* \`/pins\` - 查看当前会话收藏的结果
* \`/clear\` - 清空对话
* \`/help\` - 显示帮助

**后端：** ${this.state.settings.backendUrl}

点击 ⚙️ 配置后端连接。`,
      `**Welcome to AI Assistant!** 🤖

I can help you analyze Perfetto traces. Here are some things you can ask:

* "What are the main threads in this trace?"
* "Find all ANRs (Application Not Responding)"
* "Show me the janky frames"
* "Why is my app slow?"

**Commands:**
* \`/sql <query>\` - Execute a SQL query
* \`/goto <timestamp>\` - Jump to a timestamp
* \`/analyze\` - Analyze current selection
* \`/anr\` - Analyze ANRs (backend evidence pipeline)
* \`/jank\` - Analyze janky frames (backend evidence pipeline)
* \`/slow\` - Analyze slow operations (backend)
* \`/memory\` - Analyze memory usage (backend)
* \`/pins\` - View results saved in this conversation
* \`/clear\` - Clear chat history
* \`/help\` - Show this help

**Backend:** ${this.state.settings.backendUrl}

Click ⚙️ to configure backend connection.`,
    );
  }

  private handleKeyDown(e: KeyboardEvent) {
    const action = resolveChatInputKeyAction(e, this.isInputComposing);
    switch (action) {
      case 'submit':
        e.preventDefault();
        if (this.isRunSupplementComposerOpen()) {
          void this.submitRunSupplement();
        } else {
          this.sendMessage();
        }
        break;
      case 'history_previous':
        e.preventDefault();
        this.navigateHistory(-1);
        break;
      case 'history_next':
        e.preventDefault();
        this.navigateHistory(1);
        break;
      case 'newline':
      case 'ignore':
        break;
    }
  }

  private navigateHistory(direction: number) {
    const history = this.state.commandHistory;
    if (history.length === 0) return;

    if (this.state.historyIndex === -1 && direction === -1) {
      this.state.historyIndex = history.length - 1;
    } else {
      this.state.historyIndex = Math.max(
        -1,
        Math.min(history.length, this.state.historyIndex + direction),
      );
    }

    this.state.input = history[this.state.historyIndex] ?? '';
  }

  /**
   * `submission` sends text other than the composer's, leaving the draft in
   * place. Resolves false when the message was refused before being added.
   */
  private async sendMessage(submission?: RunSupplementRestartSubmission): Promise<boolean> {
    const input = (submission?.query ?? this.state.input).trim();
    if (DEBUG_AI_PANEL) {
      console.log(
        '[AIPanel] sendMessage called, input:',
        input,
        'isLoading:',
        this.state.isLoading,
      );
    }

    if (
      !input ||
      this.isAnalysisInputLocked()
    ) return false;
    if (this.shouldBlockModelBackedRequest(input)) {
      this.addAiDisabledMessage(
        input.startsWith('/') ? input.split(/\s+/)[0] : 'analysis',
      );
      m.redraw();
      return false;
    }

    // Clear skill progress tracking and errors for new analysis session
    this.state.displayedSkillProgress.clear();
    this.state.collectedErrors = [];

    // Add round separator when this is a follow-up round (prior analysis results exist).
    // P2-1: Exclude welcome/system-generated assistant messages — only count as
    // prior results when there has been at least one user message (i.e., an analysis
    // round actually ran, not just a welcome message).
    const hasUserMessages = this.state.messages.some(startsConversationRound);
    const hasPriorResults =
      hasUserMessages &&
      this.state.messages.some(
        (msg) => msg.role === 'assistant' && msg.flowTag !== 'round_separator',
      );
    if (hasPriorResults) {
      const roundNumber =
        this.state.messages.filter(startsConversationRound).length + 1;
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(`第 ${roundNumber} 轮`, `Round #${roundNumber}`),
        timestamp: Date.now(),
        flowTag: 'round_separator',
      });
    }

    // Add user message — stamp current model for change-detection badge
    this.addMessage({
      id: this.generateId(),
      role: 'user',
      content: input,
      timestamp: Date.now(),
      model: this.serverStatus.model,
      ...(this.submissionIsPrivate(submission) ? {privateContent: true} : {}),
      // Local commands use no analysis context.
      ...(input.startsWith('/') ? {} : this.submittedContext()),
    });

    if (submission === undefined) this.clearComposer();
    this.state.commandHistory.push(input);
    this.state.historyIndex = -1;

    // Check if it's a command
    if (input.startsWith('/')) {
      await this.handleCommand(input);
    } else {
      if (await this.tryStartNaturalLanguageResultComparison(input)) {
        return true;
      }
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Calling handleChatMessage with:', input);
      }
      await this.handleChatMessage(input);
      if (DEBUG_AI_PANEL) console.log('[AIPanel] handleChatMessage completed');
    }
    return true;
  }

  private resetStreamingFlow() {
    this.state.streamingFlow = createStreamingFlowState();
  }

  private dataSourceKindOrdinalsFromRefs(
    refs: DataSourceContext[],
  ): Record<string, number> {
    const ordinals: Record<string, number> = {};
    for (const ref of refs) {
      const kind = ref.kind || 'table';
      const ordinal = Number(ref.ref.match(/(\d+)$/)?.[1]);
      if (Number.isFinite(ordinal)) {
        ordinals[kind] = Math.max(ordinals[kind] || 0, ordinal);
      }
    }
    return ordinals;
  }

  private rebuildDataSourceRefsFromMessages() {
    const refs: DataSourceContext[] = [];
    const seen = new Set<string>();
    let maxOrdinal = 0;

    for (const msg of this.state.messages) {
      const context = msg.sqlResult?.sourceContext || msg.sourceContext;
      if (!context?.ref) continue;
      const key = [
        context.ref,
        context.evidenceRefId || '',
        context.sourceToolCallId || '',
        context.title,
      ].join('\0');
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push({...context});
      const ordinal = Number(context.ref.match(/(\d+)$/)?.[1]);
      if (Number.isFinite(ordinal)) {
        maxOrdinal = Math.max(maxOrdinal, ordinal);
      }
    }

    this.state.streamingFlow = {
      ...createStreamingFlowState(),
      dataSourceRefs: refs,
      dataSourceOrdinal: Math.max(maxOrdinal, refs.length),
      dataSourceKindOrdinals: this.dataSourceKindOrdinalsFromRefs(refs),
    };
  }

  private resetStreamingAnswer() {
    this.state.streamingAnswer = createStreamingAnswerState();
  }

  /**
   * Send a preset question - triggered by quick action buttons
   */
  private sendPresetQuestion(question: string) {
    if (this.state.isLoading) return;
    this.state.input = question;
    this.sendMessage();
  }

  private async tryStartNaturalLanguageResultComparison(
    message: string,
  ): Promise<boolean> {
    if (this.state.referenceTraceId) return false;
    if (!isAnalysisResultComparisonRequest(message)) return false;

    await this.postWindowHeartbeat();
    await this.fetchAnalysisResults({silent: true});

    if (this.state.resultPickerError) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          `加载分析结果失败，无法创建结果对比：${this.state.resultPickerError}`,
          `Failed to load analysis results, so the comparison could not be created: ${this.state.resultPickerError}`,
        ),
        timestamp: Date.now(),
      });
      return true;
    }

    const context = getSmartPerfettoRequestContext();
    const currentSnapshotId = this.resolveCurrentAnalysisResultSnapshotId();
    const resolved = resolveAnalysisResultComparisonRequest({
      query: message,
      results: this.availableAnalysisResults,
      currentSnapshotId,
      activeWindowStates: this.activeResultWindowStates,
      currentWindowId: context.windowId,
    });
    if (resolved.kind === 'not_comparison') {
      return false;
    }

    if (resolved.kind === 'resolved') {
      const baseline = this.availableAnalysisResults.find(
        (item) => item.id === resolved.resolution.baselineId,
      );
      const candidates = this.availableAnalysisResults.filter((item) =>
        resolved.resolution.candidateIds.includes(item.id),
      );
      if (baseline && candidates.length > 0) {
        await this.createAnalysisResultComparison({
          baseline,
          candidates,
          query: message,
          closePicker: true,
        });
        return true;
      }
    }

    const selection =
      resolved.kind === 'needs_selection'
        ? resolved.selection
        : {
            baselineId: currentSnapshotId,
            candidateIds: [] as string[],
            reason: 'no_candidate' as const,
          };
    this.state.selectedResultBaselineId =
      selection.baselineId ?? currentSnapshotId ?? null;
    this.state.selectedResultCandidateIds = new Set(selection.candidateIds);
    this.state.showResultPicker = true;
    this.state.resultComparisonError = null;
    this.syncResultPickerSelection();
    this.addMessage({
      id: this.generateId(),
      role: 'system',
      content: uiText(
        [
          '这条请求需要选择要对比的分析结果。',
          '我已经打开“分析结果对比”面板，并优先选中当前窗口结果。',
          '每份结果标题旁都有 Result ID（如 AR-1234abcd），之后可以直接说“对比 AR-1234abcd”。',
        ].join('\n'),
        [
          'Choose the analysis results to compare.',
          'The analysis-result comparison panel is open, with the current window result selected first.',
          'Each result title includes a Result ID (for example, AR-1234abcd), so you can later say “compare AR-1234abcd”.',
        ].join('\n'),
      ),
      timestamp: Date.now(),
    });
    m.redraw();
    return true;
  }

  /** Check if the user has an active Perfetto selection (area or slice). */
  private hasActiveSelection(): boolean {
    if (!this.trace || !this.canUsePageSelection()) return false;
    const kind = this.trace.selection.selection.kind;
    return kind === 'area' || kind === 'track_event';
  }

  /** Build a descriptive tooltip for the selection analysis button. */
  private getSelectionButtonTitle(): string {
    if (!this.trace) {
      return uiText('分析当前选区', 'Analyze current selection');
    }
    const sel = this.trace.selection.selection;
    if (sel.kind === 'area') {
      const timeSpan = this.trace.selection.getTimeSpanOfSelection();
      if (timeSpan) {
        const durMs = (Number(timeSpan.duration) / 1e6).toFixed(1);
        return uiText(
          `分析选中区间（${durMs}ms，${sel.trackUris.length} 条轨道）`,
          `Analyze selected range (${durMs}ms, ${sel.trackUris.length} tracks)`,
        );
      }
      return uiText(
        `分析选中区间（${sel.trackUris.length} 条轨道）`,
        `Analyze selected range (${sel.trackUris.length} tracks)`,
      );
    }
    if (sel.kind === 'track_event') {
      return this.selectedEventIsNativeSlice()
        ? uiText('分析选中的 Slice', 'Analyze selected slice')
        : uiText('分析选中的轨道事件', 'Analyze selected track event');
    }
    return uiText('分析当前选区', 'Analyze current selection');
  }

  /**
   * One-click analysis of the current Perfetto selection.
   * Builds a smart query and sends it through the normal agent flow.
   * The selectionContext is auto-injected by handleChatMessage().
   */
  private buildCurrentSelectionAnalysisQuery(): string | null {
    if (!this.trace || !this.canUsePageSelection()) return null;
    const sel = this.trace.selection.selection;

    if (sel.kind === 'area') {
      const timeSpan = this.trace.selection.getTimeSpanOfSelection();
      const durMs = timeSpan
        ? (Number(timeSpan.duration) / 1e6).toFixed(1)
        : '?';
      return uiText(
        `分析当前时间/轨道选区的性能（${durMs}ms），包括关键线程的 CPU 调度、大小核分布和频率、主要耗时 Slice 诊断`,
        `Analyze the current time/track selection (${durMs}ms), including CPU scheduling, core type and frequency for key threads, plus the longest slices`,
      );
    }
    if (sel.kind === 'track_event') {
      if (!this.selectedEventIsNativeSlice()) {
        return uiText(
          '分析当前选中的轨道事件：它是什么、关键时间，以及相关性能表现',
          'Analyze the selected track event: what it is, its key timestamps, and relevant performance behavior',
        );
      }
      return uiText(
        '快速分析用户选中的这个 Slice：它是什么、关键时间、子调用耗时概况，以及是否明显异常',
        'Quickly analyze the selected slice: what it is, its key timestamps and child-call costs, and whether it is clearly abnormal',
      );
    }
    return null;
  }

  private async analyzeCurrentSelection() {
    if (this.state.isLoading || !this.trace) return;
    const query = this.buildCurrentSelectionAnalysisQuery();
    if (!query) return;

    this.state.input = query;
    this.sendMessage();
  }

  /**
   * Analyze a detected scene - triggered by clicking a scene chip in the navigation bar.
   * Builds a context-rich query from the scene metadata and sends it for analysis.
   */
  private analyzeScene(scene: import('./scene_navigation_bar').DetectedScene) {
    if (this.state.isLoading) return;
    const typeNames: Record<string, [string, string]> = {
      cold_start: ['冷启动', 'cold start'],
      warm_start: ['温启动', 'warm start'],
      hot_start: ['热启动', 'hot start'],
      scroll: ['滑动', 'scroll'],
      inertial_scroll: ['惯性滑动', 'inertial scroll'],
      scroll_start: ['滑动', 'scroll'],
      app_switch: ['应用切换', 'app switch'],
      home_screen: ['桌面', 'home screen'],
      app_foreground: ['应用内', 'app foreground'],
      navigation: ['页面跳转', 'navigation'],
      tap: ['点击响应', 'tap response'],
      long_press: ['长按响应', 'long-press response'],
      screen_on: ['亮屏', 'screen-on'],
      screen_unlock: ['解锁', 'screen unlock'],
      back_key: ['返回键', 'Back key'],
      home_key: ['Home 键', 'Home key'],
      recents_key: ['最近任务键', 'Recents key'],
      anr: ['ANR', 'ANR'],
      ime_show: ['键盘弹出', 'IME show'],
      ime_hide: ['键盘收起', 'IME hide'],
      window_transition: ['窗口转场', 'window transition'],
    };
    const localizedType = typeNames[scene.type];
    const typeName = localizedType ? uiText(...localizedType) : scene.type;
    const appHint = scene.appPackage ? ` (${scene.appPackage})` : '';
    const durHint =
      scene.durationMs > 0
        ? uiText(
            `，耗时 ${scene.durationMs.toFixed(0)}ms`,
            `, duration ${scene.durationMs.toFixed(0)}ms`,
          )
        : '';
    const query = uiText(
      `分析${typeName}性能${appHint}${durHint}`,
      `Analyze ${typeName} performance${appHint}${durHint}`,
    );
    this.state.input = query;
    this.sendMessage();
  }

  private addMessage(msg: Message) {
    this.state.messages.push(msg);
    this.saveHistory();
    // Debounced session save — coalesces rapid streaming messages
    this.debouncedSaveSession();
    this.scrollToBottom(true);
  }

  /**
   * Create the context object for SSE event handlers.
   * This encapsulates the AIPanel state and methods needed by the handlers.
   */
  private createSSEHandlerContext(): SSEHandlerContext {
    return {
      addMessage: (msg: Message) => this.addMessage(msg),
      updateMessage: (
        messageId: string,
        updates: Partial<Message>,
        options?: {persist?: boolean},
      ) => this.updateMessage(messageId, updates, options),
      generateId: () => this.generateId(),
      getMessages: () => this.state.messages,
      removeLastMessageIf: (predicate: (msg: Message) => boolean) => {
        const lastMsg = this.state.messages[this.state.messages.length - 1];
        if (lastMsg && predicate(lastMsg)) {
          this.state.messages.pop();
          this.saveHistory();
          this.saveCurrentSession();
          return true;
        }
        return false;
      },
      removeMessage: (messageId: string) => this.removeAnswerDraft(messageId),
      setLoading: (loading: boolean) => {
        this.setLoadingState(loading);
      },
      displayedSkillProgress: this.state.displayedSkillProgress,
      collectedErrors: this.state.collectedErrors,
      completionHandled: this.state.completionHandled,
      setCompletionHandled: (handled: boolean) => {
        this.state.completionHandled = handled;
      },
      backendUrl: this.state.settings.backendUrl,
      streamingFlow: this.state.streamingFlow,
      streamingAnswer: this.state.streamingAnswer,
      onRunSupplementReceipt: (receipt) => this.dispatchRunSupplement({type: 'sse_receipt', receipt}),
      onSceneTimelineReceived: (timeline, terminal) => this.applyCanonicalSceneTimeline(timeline, terminal),
      // Canonical Story lanes are projected only from the accepted revision.
      onOverlayDataReceived: (overlayId, columns, rows) => {
        if (this.state.storyState.traceId && (overlayId === 'scene_timeline' || overlayId.startsWith('state_'))) return;
        const traceId = this.state.backendTraceId;
        const runId = this.state.agentRunId;
        if (this.trace) {
          createOverlayTrack(this.trace, overlayId, columns, rows,
            () => traceId === this.state.backendTraceId && runId === this.state.agentRunId).catch((e) =>
            console.error(`[AIPanel] Overlay ${overlayId} failed:`, e),
          );
        }
      },
    };
  }

  /**
   * Handle SSE events from backend - delegates to sse_event_handlers module.
   *
   * Note: State synchronization strategy:
   * - displayedSkillProgress, collectedErrors: Passed by reference, changes reflect automatically
   * - completionHandled: Updated via setCompletionHandled() which directly modifies this.state
   * - No manual sync needed as all state changes go directly to this.state
   */
  private handleSSEEvent(eventType: string, data?: any): void {
    if (eventType === 'snapshot_created') {
      this.applySnapshotCreatedEvent(data);
    } else if (eventType === 'analysis_completed') {
      this.applyAnalysisCompletedSnapshotFallback(data);
    } else if (
      eventType === 'track_data' ||
      eventType.startsWith('scene_story_')
    ) {
      this.applySmartStoryEvent(eventType, data);
    }

    this.settleRunSupplementsForTerminalEvent(eventType, data);

    const ctx = this.createSSEHandlerContext();
    const result = handleSSEEventExternal(eventType, data, ctx);

    // Update loading phase from handler result
    if (result.loadingPhase !== undefined) {
      this.state.loadingPhase = result.loadingPhase;
    }

    // Handle terminal events
    if (result.stopLoading) {
      this.setLoadingState(false);
    }
    // A review-only stop hands the composer back once the verdict (or any
    // other terminal state) has arrived.
    if (result.isTerminal) this.consumeRedirectIntent();

    // Note: completionHandled is updated via setCompletionHandled() directly on this.state
    // Do NOT sync ctx.completionHandled back - it's the original value before handler ran

    const story = this.state.storyState;
    if (story.traceId === this.state.backendTraceId && story.runId === this.state.agentRunId &&
        story.sessionId === this.state.agentSessionId &&
        ['analysis_completed', 'analysis_cancelled', 'error'].includes(eventType)) {
      const payload = data?.data ?? data ?? {};
      const cancelled = eventType === 'analysis_cancelled' || payload.terminalRunStatus === 'cancelled' ||
        payload.terminationReason === 'cancelled';
      story.status = cancelled ? 'cancelled' : eventType === 'error' || payload.success === false ? 'failed' : 'partial';
      if (eventType === 'error') story.lastError = payload.message || payload.error || uiText('分析失败', 'Analysis failed');
      // A failed scene run explains itself: no accepted revision, or which retained revision survives.
      else if (!cancelled && payload.success === false && typeof payload.terminationMessage === 'string' &&
          payload.terminationMessage.trim()) story.lastError = payload.terminationMessage;
      if (typeof payload.reportUrl === 'string') story.reportUrl = payload.reportUrl;
      const reference = payload.sceneReport;
      if (reference?.schemaVersion === 'scene_report_ref@1' && reference.traceId === story.traceId &&
          reference.sessionId === story.sessionId && reference.runId === story.runId &&
          reference.revision === story.timeline?.revision && typeof reference.reportId === 'string' &&
          typeof reference.manifestSha256 === 'string' && /^[a-f0-9]{64}$/.test(reference.manifestSha256)) {
        story.reportReference = reference;
      }
      if (story.runId) this.storyController?.markTerminal(story.runId);
      this.consumeRedirectIntent();
    }
    // Trigger redraw after handling each event
    m.redraw();
  }

  private applyCanonicalSceneTimeline(value: unknown, terminal: boolean): void {
    let story = this.state.storyState;
    if (!terminal && ['completed', 'partial', 'cancelled', 'failed'].includes(story.status)) return;
    const {agentRunId: runId, agentSessionId: sessionId, backendTraceId: traceId} = this.state;
    if (!runId || !sessionId || !traceId) return;
    if (!story.traceId) {
      const restored = projectSceneTimeline(null, value, {runId, sessionId, traceId}, terminal);
      if (!restored) return;
      story = {...createStoryPanelState(), traceId, sessionId, runId, analysisId: sessionId, status: 'running'};
      this.state.storyState = story;
      this.state.showStorySidebar = true;
    }
    if (story.traceId !== traceId || story.runId !== runId || story.sessionId !== sessionId) return;
    const current = story.timeline ? {timeline: story.timeline, terminal: story.timelineTerminal} : null;
    const projected = projectSceneTimeline(current, value,
      {runId, sessionId, traceId}, terminal);
    if (!projected || projected === current) return;
    story.timeline = projected.timeline;
    story.timelineTerminal = projected.terminal;
    this.state.detectedScenes = sceneTimelineNavigation(projected.timeline);
    const generation = this.storyGeneration;
    const isCurrent = () => generation === this.storyGeneration && story === this.state.storyState &&
      story.timeline === projected.timeline && story.traceId === this.state.backendTraceId;
    if (this.trace) {
      void createOverlayTrack(this.trace, 'scene_canonical', SCENE_TIMELINE_COLUMNS,
        sceneTimelineOverlayRows(projected.timeline, {userAction: uiText('用户操作', 'User action'),
          deviceState: uiText('设备状态', 'Device state'), appResponse: uiText('应用响应', 'App response')}), isCurrent).catch(error => console.warn('Scene overlay failed', error));
    }
  }

  private applySmartStoryEvent(eventType: string, data?: any): void {
    if (this.state.storyState.traceId || this.state.storyState.timeline) return;
    const legacyGeneration = this.storyGeneration;
    const legacyTraceId = this.state.backendTraceId;
    const legacySessionId = this.state.agentSessionId;
    const legacyRunId = this.state.agentRunId;
    const legacyIsCurrent = () => legacyGeneration === this.storyGeneration && legacyRunId === this.state.agentRunId &&
      legacyTraceId === this.state.backendTraceId && legacySessionId === this.state.agentSessionId &&
      !this.state.storyState.traceId;
    const payload =
      data &&
      typeof data === 'object' &&
      data.data &&
      typeof data.data === 'object'
        ? data.data
        : data;
    if (!payload || typeof payload !== 'object') return;

    if (eventType === 'scene_story_smart_eta_refined') {
      const expectedDeepDives =
        typeof payload.expectedDeepDives === 'number'
          ? payload.expectedDeepDives
          : 0;
      const etaSec = typeof payload.etaSec === 'number' ? payload.etaSec : 0;
      this.state.loadingPhase =
        payload.selectionMode === 'selection_required'
          ? uiText(
              `智能分析已识别 ${expectedDeepDives} 个可深钻场景`,
              `Smart Analysis found ${expectedDeepDives} scenes eligible for deep analysis`,
            )
          : expectedDeepDives > 0
            ? uiText(
                `智能分析预计深钻 ${expectedDeepDives} 个场景，约 ${etaSec}s`,
                `Smart Analysis will inspect ${expectedDeepDives} scenes in about ${etaSec}s`,
              )
            : uiText(
                '智能分析正在生成报告',
                'Smart Analysis is generating the report',
              );
      this.state.storyState = {
        ...this.state.storyState,
        preview: {
          traceDurationSec:
            this.state.storyState.preview?.traceDurationSec ?? 0,
          cached: null,
          estimate: {
            expectedScenes: expectedDeepDives,
            etaSec,
            estimatedUsd:
              this.state.storyState.preview?.estimate.estimatedUsd ?? 0,
            confidence: payload.etaConfidence === 'high' ? 'high' : 'medium',
          },
        },
      };
      return;
    }

    if (eventType === 'scene_story_detected') {
      const scenes = Array.isArray(payload.scenes) ? payload.scenes : [];
      if (payload.previewOnly !== true) {
        this.state.showStorySidebar = true;
      }
      this.state.storyState = {
        ...this.state.storyState,
        status: 'running',
        analysisId: this.state.agentSessionId,
        cachedReport: {
          ...(this.state.storyState.cachedReport || {}),
          displayedScenes: scenes,
          sceneVerification: payload.sceneVerification,
          jobs: [],
          summary: null,
        },
      };
      return;
    }

    if (eventType === 'scene_story_selection_ready') {
      const sceneCount =
        typeof payload.sceneCount === 'number'
          ? payload.sceneCount
          : this.getSmartPreviewScenes().length;
      this.state.loadingPhase = uiText(
        `智能分析已识别 ${sceneCount} 个场景，等待选择范围`,
        `Smart Analysis found ${sceneCount} scenes; choose an analysis scope`,
      );
      this.state.storyState = {
        ...this.state.storyState,
        status: 'selection_ready',
        analysisId: this.state.agentSessionId,
        cachedReport: {
          ...(this.state.storyState.cachedReport || {}),
          reportId:
            typeof payload.reportId === 'string' ? payload.reportId : undefined,
          sceneVerification: payload.sceneVerification,
          sceneTypeCounts: payload.sceneTypeCounts,
        },
      };
      return;
    }

    if (eventType === 'scene_story_report_ready') {
      const reportId =
        typeof payload.reportId === 'string' ? payload.reportId : '';
      this.state.showStorySidebar = true;
      this.state.storyState = {
        ...this.state.storyState,
        status: 'completed',
        analysisId: this.state.agentSessionId,
      };
      if (reportId) {
        void this.getOrCreateStoryController()
          .loadReport(reportId)
          .then((report) => {
            if (!legacyIsCurrent()) return;
            this.state.storyState = {
              ...this.state.storyState,
              status: 'completed',
              cachedReport: report,
            };
            m.redraw();
          })
          .catch(() => {
            if (!legacyIsCurrent()) return;
            this.state.storyState = {
              ...this.state.storyState,
              status: 'completed',
              cachedReport: {
                ...(this.state.storyState.cachedReport || {}),
                reportId,
                summary:
                  typeof payload.summary === 'string' ? payload.summary : null,
              },
            };
            m.redraw();
          });
      }
      return;
    }

    if (
      eventType === 'scene_story_failed' ||
      eventType === 'scene_story_dropped'
    ) {
      this.state.storyState = {
        ...this.state.storyState,
        status: 'running',
      };
      return;
    }

    if (eventType === 'scene_story_cancelled') {
      this.state.storyState = {
        ...this.state.storyState,
        status:
          payload.scope === 'session' ? 'failed' : this.state.storyState.status,
        lastError:
          payload.scope === 'session'
            ? uiText('智能分析已取消', 'Smart Analysis was cancelled')
            : this.state.storyState.lastError,
      };
    }
  }

  private applySnapshotCreatedEvent(data?: any): void {
    const payload = data && typeof data === 'object' ? data.data : null;
    if (!payload || typeof payload !== 'object') return;
    const snapshotId =
      typeof payload.snapshotId === 'string' ? payload.snapshotId : '';
    if (!snapshotId) return;

    this.state.latestAnalysisSnapshot = {
      snapshotId,
      status: typeof payload.status === 'string' ? payload.status : 'partial',
      sceneType:
        typeof payload.sceneType === 'string' ? payload.sceneType : 'general',
      metricCount:
        typeof payload.metricCount === 'number' ? payload.metricCount : 0,
      evidenceRefCount:
        typeof payload.evidenceRefCount === 'number'
          ? payload.evidenceRefCount
          : 0,
      traceId:
        typeof payload.traceId === 'string' ? payload.traceId : undefined,
      sessionId:
        typeof payload.sessionId === 'string' ? payload.sessionId : undefined,
      runId: typeof payload.runId === 'string' ? payload.runId : undefined,
      reportId:
        typeof payload.reportId === 'string' ? payload.reportId : undefined,
      visibility:
        typeof payload.visibility === 'string' ? payload.visibility : 'private',
      createdAt:
        typeof payload.createdAt === 'number' ? payload.createdAt : Date.now(),
    };
    if (this.state.showResultPicker) {
      void this.fetchAnalysisResults();
    }
    void this.postWindowHeartbeat();
  }

  private applyAnalysisCompletedSnapshotFallback(data?: any): void {
    const snapshot = latestSnapshotFromAnalysisCompletedEvent({
      eventData: data,
      current: this.state.latestAnalysisSnapshot,
      traceId: this.state.backendTraceId || undefined,
      sessionId: this.state.agentSessionId || undefined,
      runId: this.state.agentRunId || undefined,
    });
    if (!snapshot) return;
    this.state.latestAnalysisSnapshot = snapshot;
    void this.postWindowHeartbeat();
  }

  private formatLatestSnapshotLabel(): string {
    const snapshot = this.state.latestAnalysisSnapshot;
    if (!snapshot) return '';
    const status = snapshot.status === 'ready' ? 'Ready' : 'Partial';
    return `${status} result ${this.formatKnownAnalysisResultRef(snapshot.snapshotId)}`;
  }

  private formatLatestSnapshotTitle(): string {
    const snapshot = this.state.latestAnalysisSnapshot;
    if (!snapshot) return '';
    const ref = this.formatKnownAnalysisResultRef(snapshot.snapshotId);
    return [
      `Result ID: ${ref}`,
      `Snapshot: ${snapshot.snapshotId}`,
      `Scene: ${snapshot.sceneType}`,
      `Metrics: ${snapshot.metricCount}`,
      `Visibility: ${snapshot.visibility || 'private'}`,
      uiText(`对话用法：对比 ${ref}`, `Chat usage: compare ${ref}`),
    ].join('\n');
  }

  private knownAnalysisResultIds(): string[] {
    const ids = [
      ...this.availableAnalysisResults.map((item) => item.id),
      this.state.latestAnalysisSnapshot?.snapshotId,
    ].filter((id): id is string => typeof id === 'string' && id.length > 0);
    return [...new Set(ids)];
  }

  private formatKnownAnalysisResultRef(snapshotId: string | undefined): string {
    return formatAnalysisResultRef(snapshotId, this.knownAnalysisResultIds());
  }

  private async handleCommand(input: string) {
    const [command = '', ...args] = input.split(/\s+/);
    const cmd = command.toLowerCase();

    switch (cmd) {
      case '/sql':
        await this.handleSqlCommand(args.join(' '));
        break;
      case '/goto':
        await this.handleGotoCommand(args[0]);
        break;
      case '/analyze':
        await this.handleAnalyzeCommand();
        break;
      case '/anr':
        await this.handleAnrCommand();
        break;
      case '/jank':
        await this.handleJankCommand();
        break;
      case '/export':
        await this.handleExportCommand(args[0]);
        break;
      case '/clear':
        this.startFreshChat('clear');
        break;
      case '/pins':
        this.handlePinsCommand();
        break;
      case '/help':
        this.addMessage({
          id: this.generateId(),
          role: 'assistant',
          content: this.getHelpMessage(),
          timestamp: Date.now(),
        });
        break;
      case '/slow':
        await this.handleSlowCommand();
        break;
      case '/memory':
        await this.handleMemoryCommand();
        break;
      case '/settings':
        this.openSettings();
        break;
      case '/teaching-pipeline':
        await this.handleTeachingPipelineCommand();
        break;
      case '/scene':
        await this.handleSceneReconstructCommand();
        break;
      case '/smart':
        await this.handleSmartAnalysisCommand();
        break;
      default:
        this.addMessage({
          id: this.generateId(),
          role: 'assistant',
          content: uiText(
            `未知命令：${cmd}。输入 \`/help\` 查看可用命令。`,
            `Unknown command: ${cmd}. Type \`/help\` for available commands.`,
          ),
          timestamp: Date.now(),
        });
    }
  }

  private handlePinsCommand() {
    if (this.state.pinnedResults.length === 0) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '**当前会话还没有收藏结果。**\n\n使用分析证据、证据表或 SQL 结果上的 🔖 收藏证据按钮将其保存到这里。',
          '**No results have been saved in this conversation.**\n\nUse the 🔖 Save evidence button on an analysis insight, evidence table, or SQL result.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const pinsList = this.state.pinnedResults
      .map((pin, index) => {
        const date = new Date(pin.timestamp).toLocaleString();
        const snapshotLabel = pin.evidence
          ? uiText(
              `证据快照${pin.evidence.truncated ? '（摘要）' : ''}`,
              `evidence snapshot${pin.evidence.truncated ? ' (summary)' : ''}`,
            )
          : uiText(`${pin.rows.length} 行`, `${pin.rows.length} rows`);
        return uiText(
          `**${index + 1}.** ${pin.query.substring(0, 60)}${pin.query.length > 60 ? '...' : ''}\n   - ${snapshotLabel} • ${date}`,
          `**${index + 1}.** ${pin.query.substring(0, 60)}${pin.query.length > 60 ? '...' : ''}\n   - ${snapshotLabel} • ${date}`,
        );
      })
      .join('\n\n');

    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        `**🔖 当前会话收藏结果（${this.state.pinnedResults.length}）**\n\n${pinsList}\n\n收藏只保存结果快照，不会固定时间线泳道，也不会自动加入后续 AI 上下文。`,
        `**🔖 Results saved in this conversation (${this.state.pinnedResults.length})**\n\n${pinsList}\n\nSaving keeps a result snapshot; it does not pin a timeline track or automatically add the result to later AI context.`,
      ),
      timestamp: Date.now(),
    });
  }

  private async handleSqlCommand(query: string) {
    if (!query) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '请提供 SQL 查询。例如：`/sql SELECT * FROM slice LIMIT 10`',
          'Please provide a SQL query. Example: `/sql SELECT * FROM slice LIMIT 10`',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    // Store the query for pinning
    this.state.lastQuery = query;

    this.setLoadingState(true);
    m.redraw();

    try {
      const result = await this.engine?.query(query);
      if (result) {
        // Get column names - columns() returns an array of column names (strings)
        const columns = result.columns();
        const rows: any[][] = [];

        // Use empty spec for dynamic queries, iterate through all rows
        const it = result.iter({});
        while (it.valid()) {
          const row: any[] = [];
          for (const col of columns) {
            // Use it.get() to retrieve values by column name
            row.push(it.get(col));
          }
          rows.push(row);
          it.next();
        }

        this.addMessage({
          id: this.generateId(),
          role: 'assistant',
          content: uiText(
            `查询返回 **${rows.length}** 行。`,
            `Query returned **${rows.length}** rows.`,
          ),
          timestamp: Date.now(),
          sqlResult: {columns, rows, rowCount: rows.length, query},
        });

        // 尝试从查询结果中提取导航书签
        this.extractBookmarksFromQueryResult(query, columns, rows);
      }
    } catch (e: any) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `**执行查询出错：** ${e.message || e}`,
          `**Error executing query:** ${e.message || e}`,
        ),
        timestamp: Date.now(),
      });
    }

    this.setLoadingState(false);
    m.redraw();
  }

  private async handleGotoCommand(ts: string | undefined) {
    if (!ts) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '请提供时间戳。例如：`/goto 1234567890`',
          'Please provide a timestamp. Example: `/goto 1234567890`',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const normalized = ts.trim().replace(/ns$/i, '').trim();
    if (!/^\d+$/.test(normalized)) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(`无效时间戳：${ts}`, `Invalid timestamp: ${ts}`),
        timestamp: Date.now(),
      });
      return;
    }

    const timestampNs = BigInt(normalized);
    const navigation = this.jumpToTimestamp(timestampNs);
    if (!navigation.ok) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `无法跳转到时间戳 ${timestampNs.toString()}ns：${navigation.error}`,
          `Failed to navigate to timestamp ${timestampNs.toString()}ns: ${navigation.error}`,
        ),
        timestamp: Date.now(),
      });
      return;
    }

    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        `已跳转到时间戳 ${timestampNs.toString()}ns。`,
        `Navigated to timestamp ${timestampNs.toString()}ns.`,
      ),
      timestamp: Date.now(),
    });
  }

  private async handleAnalyzeCommand() {
    // Check if we have a trace and selection
    if (!this.trace) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '**错误：** Trace 上下文不可用。',
          '**Error:** Trace context not available.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const selection = this.trace.selection.selection;

    // Check if there's a selection
    if (selection.kind === 'empty') {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '**未找到选区。** 请先在时间线上点击一个 Slice，再使用 `/analyze`。',
          '**No selection found.** Please click on a slice in the timeline to select it, then use `/analyze`.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const query = this.buildCurrentSelectionAnalysisQuery();
    if (query) {
      const last = this.state.messages[this.state.messages.length - 1];
      if (last?.role === 'user' && last.content.trim() === '/analyze') {
        last.content = query;
      }
      await this.handleChatMessage(query);
      return;
    }

    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        `**选区类型：** ${selection.kind}\n\n尚未实现此选区类型的分析，请尝试选择一个具体 Slice。`,
        `**Selection type:** ${selection.kind}\n\nAnalysis for this selection type is not yet implemented. Please try selecting a specific slice.`,
      ),
      timestamp: Date.now(),
    });
  }

  /**
   * Query slice metadata for the Slice Selected card.
   * Called only for a track_event whose renderer identifies the native slice table.
   */
  private async querySliceCardInfo(
    eventId: number,
    engine = this.engine,
  ): Promise<SliceCardInfo | null> {
    if (!engine) return null;
    try {
      const result = await engine.query(`
        SELECT s.id, s.name, s.ts, s.dur,
          CAST(s.dur / 1e6 AS REAL) as dur_ms,
          COALESCE(t.name, '') as thread_name,
          COALESCE(p.name, '') as process_name,
          s.depth,
          (SELECT COUNT(*) FROM slice c WHERE c.parent_id = s.id) as child_count
        FROM slice s
        LEFT JOIN thread_track tt ON s.track_id = tt.id
        LEFT JOIN thread t ON tt.utid = t.utid
        LEFT JOIN process p ON t.upid = p.upid
        WHERE s.id = ${eventId}
      `);
      const it = result.iter({
        id: NUM_NULL,
        name: STR_NULL,
        ts: LONG,
        dur: LONG,
        dur_ms: NUM_NULL,
        thread_name: STR_NULL,
        process_name: STR_NULL,
        depth: NUM_NULL,
        child_count: NUM_NULL,
      });
      if (!it.valid()) return null;
      return {
        id: Number(it.id ?? 0),
        name: String(it.name ?? ''),
        ts: Number(it.ts),
        dur: Number(it.dur),
        durMs: Number(it.dur_ms ?? 0),
        threadName: String(it.thread_name ?? ''),
        processName: String(it.process_name ?? ''),
        depth: Number(it.depth ?? 0),
        childCount: Number(it.child_count ?? 0),
      };
    } catch {
      return null;
    }
  }

  /**
   * Query area metadata for the Area Selected card.
   */
  private async queryAreaCardInfo(
    startNs: number,
    endNs: number,
    engine = this.engine,
    signal?: CancellationSignal,
  ): Promise<AreaCardInfo | typeof TASK_CANCELLED> {
    const durationMs = (endNs - startNs) / 1e6;
    let sliceCount = 0;
    let trackCount = 0;
    let jankCount = 0;
    let sliceStatsStatus: AreaCardInfo['sliceStatsStatus'] = 'unavailable';
    let topSlicesStatus: AreaCardInfo['topSlicesStatus'] = 'unavailable';
    let jankStatus: AreaCardInfo['jankStatus'] = 'unavailable';
    const topSlices: Array<{name: string; durMs: number; count: number}> = [];

    if (signal?.isCancelled) return TASK_CANCELLED;
    if (!engine) {
      return {
        startNs,
        endNs,
        durationMs,
        sliceCount,
        trackCount,
        topSlices,
        sliceStatsStatus,
        topSlicesStatus,
        jankStatus,
        hasJank: false,
        jankCount,
      };
    }

    try {
      const r = await engine.query(`
        SELECT COUNT(*) as cnt, COUNT(DISTINCT s.track_id) as tracks
        FROM slice s
        WHERE s.ts >= ${startNs} AND s.ts + s.dur <= ${endNs} AND s.dur > 0
      `);
      const it = r.iter({cnt: NUM_NULL, tracks: NUM_NULL});
      if (it.valid()) {
        sliceCount = Number(it.cnt ?? 0);
        trackCount = Number(it.tracks ?? 0);
        sliceStatsStatus = 'observed';
      }
    } catch {
      /* unavailable */
    }

    if (signal?.isCancelled) return TASK_CANCELLED;
    try {
      const r = await engine.query(`
        SELECT s.name, COUNT(*) as cnt, CAST(SUM(s.dur)/1e6 AS REAL) as total_ms
        FROM slice s
        WHERE s.ts >= ${startNs} AND s.ts + s.dur <= ${endNs} AND s.dur > 0
        GROUP BY s.name ORDER BY total_ms DESC LIMIT 5
      `);
      for (
        const it = r.iter({name: STR_NULL, cnt: NUM_NULL, total_ms: NUM_NULL});
        it.valid();
        it.next()
      ) {
        topSlices.push({
          name: String(it.name ?? ''),
          durMs: Number(it.total_ms ?? 0),
          count: Number(it.cnt ?? 0),
        });
      }
      topSlicesStatus = 'observed';
    } catch {
      topSlices.length = 0;
    }

    if (signal?.isCancelled) return TASK_CANCELLED;
    try {
      const r = await engine.query(`
        SELECT COUNT(*) as cnt FROM actual_frame_timeline_slice
        WHERE ts >= ${startNs} AND ts + dur <= ${endNs}
          AND jank_type IS NOT NULL AND jank_type != 'None'
      `);
      const it = r.iter({cnt: NUM_NULL});
      if (it.valid()) {
        jankCount = Number(it.cnt ?? 0);
        jankStatus = 'observed';
      }
    } catch {
      /* ignore */
    }

    if (signal?.isCancelled) return TASK_CANCELLED;
    return {
      startNs,
      endNs,
      durationMs,
      sliceCount,
      trackCount,
      topSlices,
      sliceStatsStatus,
      topSlicesStatus,
      jankStatus,
      hasJank: jankCount > 0,
      jankCount,
    };
  }

  private selectedEventIsNativeSlice(): boolean {
    const sel = this.trace?.selection.selection;
    return sel?.kind === 'track_event' &&
      this.trace?.tracks.getTrack(sel.trackUri)?.renderer.rootTableName === 'slice';
  }

  private selectionCardKey(): string {
    const sel = this.trace?.selection.selection;
    if (sel?.kind === 'track_event') {
      return JSON.stringify([
        sel.kind, sel.trackUri, sel.eventId, String(sel.ts),
        sel.dur === undefined ? null : String(sel.dur),
        this.trace?.tracks.getTrack(sel.trackUri)?.renderer.rootTableName,
      ]);
    }
    if (sel?.kind === 'area') {
      return JSON.stringify([sel.kind, String(sel.start), String(sel.end), sel.trackUris]);
    }
    return 'none';
  }

  private ownsSelectionCardContext(context = this.selectionCardContext): boolean {
    return !this.selectionCardRemoved && context !== undefined &&
      context === this.selectionCardContext &&
      context.trace === this.trace && context.engine === this.engine &&
      context.key === this.selectionCardKey();
  }

  private currentSliceCardInfo(): SliceCardInfo | null {
    const sel = this.trace?.selection.selection;
    return sel?.kind === 'track_event' && this.selectedEventIsNativeSlice() &&
      this.ownsSelectionCardContext() && this.state.sliceCardInfo?.id === sel.eventId
      ? this.state.sliceCardInfo : null;
  }

  /** Detect selection changes and query only within the current trace/table. */
  private updateSliceCard(): void {
    if (this.selectionCardRemoved) return;
    if (!this.ownsSelectionCardContext()) {
      this.selectionCardContext = {
        trace: this.trace,
        engine: this.engine,
        key: this.selectionCardKey(),
        // Distinguish A→B→A tasks even when an older A is still settling.
        generation: ++this.selectionCardGeneration,
      };
      this.state.sliceCardPrevSelId = this.selectionCardContext.key;
      this.state.sliceCardDismissed = false;
    }
    const context = this.selectionCardContext;
    if (!context) return;
    const sel = context.trace?.selection.selection;
    // Capture primitive query inputs; a queued task must not read a later selection.
    const query =
      sel?.kind === 'track_event' && this.selectedEventIsNativeSlice()
        ? {kind: 'slice' as const, eventId: sel.eventId}
        : sel?.kind === 'area'
          ? {kind: 'area' as const, start: Number(sel.start), end: Number(sel.end)}
          : {kind: 'empty' as const};
    const panel = this;
    const {data} = this.selectionCardMemo.use({
      key: {generation: context.generation, selection: context.key},
      compute: async (memoSignal) => {
        const signal: CancellationSignal = {
          get isCancelled() {
            return memoSignal.isCancelled ||
              !panel.ownsSelectionCardContext(context);
          },
        };
        // AsyncMemo can start compute inline. Defer SQL until the render can
        // finish and an immediate replacement or removal can revoke ownership.
        await Promise.resolve();
        if (signal.isCancelled) return TASK_CANCELLED;
        if (query.kind === 'slice') {
          const info = await this.querySliceCardInfo(query.eventId, context.engine);
          return signal.isCancelled ? TASK_CANCELLED : {kind: 'slice', info};
        }
        if (query.kind === 'area') {
          const info = await this.queryAreaCardInfo(
            query.start, query.end, context.engine, signal,
          );
          return signal.isCancelled || info === TASK_CANCELLED
            ? TASK_CANCELLED : {kind: 'area', info};
        }
        return {kind: 'empty'};
      },
    });
    this.state.sliceCardInfo = data?.kind === 'slice' ? data.info : null;
    this.state.areaCardInfo = data?.kind === 'area' ? data.info : null;
  }

  private fmtDurMs(ms: number): string {
    if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
    if (ms >= 1) return `${ms.toFixed(2)}ms`;
    return `${(ms * 1000).toFixed(0)}μs`;
  }

  /**
   * Render native slice details or neutral track-event facts above the input box.
   */
  private renderSliceCard(): m.Vnode | null {
    if (!this.trace) return null;
    const sel = this.trace.selection.selection;
    if (sel.kind !== 'track_event') return null;
    if (this.state.sliceCardDismissed) return null;
    if (!this.selectedEventIsNativeSlice()) {
      return m('div.sp-sel-card', [
        m('div.sp-sel-card-header', [
          m('span.sp-sel-card-title', uiText('已选轨道事件', 'Track event selected')),
          m('button.sp-sel-card-dismiss', {
            onclick: () => {
              this.state.sliceCardDismissed = true;
              m.redraw();
            },
            title: uiText('关闭', 'Dismiss'),
          }, '✕'),
        ]),
        m('div.sp-sel-card-meta', [
          m('span.sp-meta-pill', `ID ${sel.eventId}`),
          m('span.sp-meta-pill', [
            '⏱ ', sel.dur !== undefined && sel.dur >= 0n
              ? this.fmtDurMs(Number(sel.dur) / 1e6)
              : uiText('持续时间未知', 'Duration unavailable'),
          ]),
          m('span.sp-meta-pill', `📍 ${(Number(sel.ts) / 1e6).toFixed(1)}ms`),
        ]),
        m('div.sp-sel-card-actions', [
          m('button.sp-action-btn.sp-action-btn--primary', {
            onclick: () => this.analyzeCurrentSelection(),
            disabled: this.state.isLoading,
          }, uiText('分析当前选区', 'Analyze current selection')),
        ]),
      ]);
    }
    const info = this.currentSliceCardInfo();
    if (!info) return null;

    const dur = this.fmtDurMs(info.durMs);

    const onAction = (query: string) => {
      if (this.currentSliceCardInfo() !== info) return;
      this.state.sliceCardDismissed = true;
      this.state.input = query;
      this.sendMessage();
    };

    return m('div.sp-sel-card', [
      m('div.sp-sel-card-header', [
        m(
          'span.sp-sel-card-title',
          uiText('⬛ 已选 Slice', '⬛ Slice selected'),
        ),
        m(
          'button.sp-sel-card-dismiss',
          {
            onclick: () => {
              this.state.sliceCardDismissed = true;
              m.redraw();
            },
            title: uiText('关闭', 'Dismiss'),
          },
          '✕',
        ),
      ]),
      m('div.sp-sel-card-meta', [
        m('span.sp-meta-pill', [m('strong', info.name)]),
        m('span.sp-meta-pill', ['⏱ ', m('strong', dur)]),
        info.threadName
          ? m('span.sp-meta-pill', ['🧵 ', info.threadName])
          : null,
        info.processName
          ? m('span.sp-meta-pill', ['📦 ', info.processName])
          : null,
        info.childCount > 0
          ? m('span.sp-meta-pill', [
              '🌿 ',
              uiText(
                `${info.childCount} 个子项`,
                `${info.childCount} children`,
              ),
            ])
          : null,
        m(
          'span.sp-meta-pill',
          {
            style: 'cursor:pointer',
            title: uiText('跳转到时间戳', 'Jump to timestamp'),
            onclick: () =>
              this.trace!.timeline.panIntoView(Time.fromRaw(BigInt(info.ts))),
          },
          [`📍 `, `${(info.ts / 1e6).toFixed(1)}ms`],
        ),
      ]),
      m('div.sp-sel-card-actions', [
        m(
          'button.sp-action-btn.sp-action-btn--primary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `快速分析当前选中的 Slice：${info.name}（${dur}），先给出它是什么、关键时间和是否异常`,
                  `Quickly analyze the selected slice ${info.name} (${dur}): explain what it is, its key timestamps, and whether it is abnormal`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('🔍 分析此 Slice', '🔍 Analyze this slice'),
        ),
        m(
          'button.sp-action-btn.sp-action-btn--secondary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `找出“${info.name}”耗时 ${dur} 的根本原因，分析调用链和子调用`,
                  `Find the root cause of ${info.name} taking ${dur}; analyze its call chain and child calls`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('🔎 找根因', '🔎 Find root cause'),
        ),
        m(
          'button.sp-action-btn.sp-action-btn--secondary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `展示“${info.name}”的完整调用链，包括父调用和子调用，并找出最耗时的部分`,
                  `Show the full call chain for ${info.name}, including parents and children, and identify the longest operation`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('📊 调用链', '📊 Call chain'),
        ),
      ]),
    ]);
  }

  /**
   * Render the Area Selected card above the input box.
   */
  private renderAreaCard(): m.Vnode | null {
    if (!this.trace) return null;
    const sel = this.trace.selection.selection;
    if (sel.kind !== 'area') return null;
    if (this.state.sliceCardDismissed) return null;
    const info = this.ownsSelectionCardContext() ? this.state.areaCardInfo : null;
    if (!info) return null;

    const startMs = (info.startNs / 1e6).toFixed(1);
    const endMs = (info.endNs / 1e6).toFixed(1);
    const dur = this.fmtDurMs(info.durationMs);

    const onAction = (query: string) => {
      this.state.sliceCardDismissed = true;
      this.state.input = query;
      this.sendMessage();
    };

    return m('div.sp-sel-card', [
      m('div.sp-sel-card-header', [
        m(
          'span.sp-sel-card-title',
          uiText(
            `⬜ 已选时间范围${info.hasJank ? ' ⚠️ Jank' : ''}`,
            `⬜ Time range selected${info.hasJank ? ' ⚠️ Jank' : ''}`,
          ),
        ),
        m(
          'button.sp-sel-card-dismiss',
          {
            onclick: () => {
              this.state.sliceCardDismissed = true;
              m.redraw();
            },
            title: uiText('关闭', 'Dismiss'),
          },
          '✕',
        ),
      ]),
      m('div.sp-sel-card-meta', [
        m('span.sp-meta-pill', ['⏱ ', m('strong', dur)]),
        m('span.sp-meta-pill', ['📍 ', `${startMs}ms – ${endMs}ms`]),
        sel.trackUris.length > AREA_SELECTION_TRACK_LIMITS.count
          ? m('span.sp-meta-pill', uiText(
              `已选 ${sel.trackUris.length} 条轨道 · 最多附带 ${AREA_SELECTION_TRACK_LIMITS.count} 条轨道详情`,
              `${sel.trackUris.length} tracks selected · up to ${AREA_SELECTION_TRACK_LIMITS.count} track details included`,
            ))
          : null,
        info.sliceStatsStatus === 'observed'
          ? m('span.sp-meta-pill', [
              '📋 ',
              uiText(
                `${info.sliceCount} 个 Slice · ${info.trackCount} 个轨道`,
                `${info.sliceCount} slices · ${info.trackCount} tracks`,
              ),
            ])
          : m('span.sp-meta-pill', [
              '📋 ',
              uiText('Slice 统计不可用', 'Slice statistics unavailable'),
            ]),
        info.topSlicesStatus === 'unavailable'
          ? m('span.sp-meta-pill', [
              '⏳ ',
              uiText('耗时 Slice 数据不可用', 'Top-slice data unavailable'),
            ])
          : null,
        info.jankStatus === 'unavailable'
          ? m('span.sp-meta-pill', [
              '◌ ',
              uiText('卡顿数据不可用', 'Jank data unavailable'),
            ])
          : info.hasJank
          ? m(
              'span.sp-meta-pill',
              {
                style: 'background:#fef2f2;border-color:#fca5a5;color:#b91c1c',
              },
              [
                '⚠️ ',
                uiText(
                  `${info.jankCount} 个卡顿帧`,
                  `${info.jankCount} jank frames`,
                ),
              ],
            )
          : m('span.sp-meta-pill', [
              '✓ ',
              uiText('未发现卡顿帧', 'No janky frames observed'),
            ]),
      ]),
      info.topSlices.length > 0
        ? m(
            'div',
            {style: 'padding: 0 10px 5px; font-size:11px; color:#6b7280'},
            [
              uiText('最耗时：', 'Top: '),
              info.topSlices
                .slice(0, 3)
                .map((s, i) =>
                  m('span', {style: 'margin-right:6px'}, [
                    i > 0 ? '· ' : '',
                    m(
                      'strong',
                      s.name.length > 30 ? s.name.slice(0, 30) + '…' : s.name,
                    ),
                    ` (${this.fmtDurMs(s.durMs)})`,
                  ]),
                ),
            ],
          )
        : null,
      m('div.sp-sel-card-actions', [
        m(
          'button.sp-action-btn.sp-action-btn--primary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `分析 ${startMs}ms–${endMs}ms 这段时间范围（${dur}），找出性能瓶颈`,
                  `Analyze the ${startMs}ms–${endMs}ms range (${dur}) and identify performance bottlenecks`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('🔍 分析此时间段', '🔍 Analyze this range'),
        ),
        info.hasJank
          ? m(
              'button.sp-action-btn.sp-action-btn--secondary',
              {
                onclick: () =>
                  onAction(
                    uiText(
                      `分析 ${startMs}ms–${endMs}ms 范围内的 ${info.jankCount} 个 Jank 帧，找出卡顿根因`,
                      `Analyze ${info.jankCount} janky frames in the ${startMs}ms–${endMs}ms range and find their root causes`,
                    ),
                  ),
                disabled: this.state.isLoading,
              },
              uiText('🚨 找卡顿原因', '🚨 Find jank causes'),
            )
          : null,
        m(
          'button.sp-action-btn.sp-action-btn--secondary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `找出 ${startMs}ms–${endMs}ms 时间段内主线程的耗时操作`,
                  `Find expensive main-thread operations between ${startMs}ms and ${endMs}ms`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('🧵 主线程分析', '🧵 Main-thread analysis'),
        ),
        m(
          'button.sp-action-btn.sp-action-btn--secondary',
          {
            onclick: () =>
              onAction(
                uiText(
                  `分析 ${startMs}ms–${endMs}ms 内的 Binder 调用和锁竞争`,
                  `Analyze Binder calls and lock contention between ${startMs}ms and ${endMs}ms`,
                ),
              ),
            disabled: this.state.isLoading,
          },
          uiText('🔗 Binder/锁', '🔗 Binder/locks'),
        ),
      ]),
    ]);
  }

  /**
   * Called on every handleChatMessage() so the backend always gets the latest selection.
   */
  private messageReferencesCurrentRange(message?: string): boolean {
    if (!message) return false;
    return RANGE_REFERENCE_PATTERNS.some((pattern) => pattern.test(message));
  }

  private captureVisibleWindowContext(
    message?: string,
  ): SelectionContext | null {
    if (!this.trace || !this.messageReferencesCurrentRange(message)) {
      return null;
    }
    const visibleSpan = this.trace.timeline.visibleWindow.toTimeSpan();
    const startNs = Number(visibleSpan.start);
    const endNs = Number(visibleSpan.end);
    if (
      !Number.isFinite(startNs) ||
      !Number.isFinite(endNs) ||
      endNs <= startNs
    ) {
      return null;
    }
    return {
      kind: 'area',
      source: 'visible_window',
      startNs,
      endNs,
      durationNs: endNs - startNs,
      tracks: [],
      trackCount: 0,
    };
  }

  private canUsePageSelection(): boolean {
    return !this.state.tracePairWorkspaceOpen &&
      (!this.state.referenceTraceId || this.analysisTraces().traceId === this.state.backendTraceId);
  }

  private async captureSelectionContext(
    message?: string,
  ): Promise<SelectionContext | null> {
    if (!this.trace || !this.canUsePageSelection()) return null;
    const sel = this.trace.selection.selection;

    if (sel.kind === 'area') {
      const timeSpan = this.trace.selection.getTimeSpanOfSelection();
      const startNs = Number(sel.start);
      const endNs = Number(sel.end);
      const durationNs = timeSpan ? Number(timeSpan.duration) : endNs - startNs;

      const tracks: SelectionTrackInfo[] = [];
      for (const {uri, tags} of sel.tracks) {
        if (tracks.length === AREA_SELECTION_TRACK_LIMITS.count) break;
        // Unrepresentable URIs cannot identify a track. Never shorten one into another identity.
        const identity = typeof uri === 'string' ? uri.trim() : '';
        if (!identity || identity.length > AREA_SELECTION_TRACK_LIMITS.uriLength) continue;
        const hint: SelectionTrackInfo = {uri: identity};
        for (const key of ['utid', 'upid', 'cpu'] as const) {
          const value = tags?.[key];
          if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) hint[key] = value;
        }
        const kind = typeof tags?.type === 'string' ? tags.type.trim() : undefined;
        if (kind && kind.length <= AREA_SELECTION_TRACK_LIMITS.kindLength) hint.kind = kind;
        tracks.push(hint);
      }

      return {
        kind: 'area',
        source: 'area_selection',
        startNs,
        endNs,
        durationNs,
        tracks,
        trackCount: sel.trackUris.length,
      };
    }

    if (sel.kind === 'track_event') {
      const duration = sel.dur === undefined ? undefined : Number(sel.dur);
      const nativeTable =
        this.trace.tracks.getTrack(sel.trackUri)?.renderer.rootTableName;
      const ctx: SelectionContext = {
        kind: 'track_event',
        source: 'track_event_selection',
        trackUri: sel.trackUri,
        eventId: sel.eventId,
        ts: Number(sel.ts),
        ...(duration !== undefined && duration >= 0 ? {dur: duration} : {}),
        ...(nativeTable === 'slice' ? {nativeTable} : {}),
      };
      console.log(
        '[AIPanel] captureSelectionContext: track_event captured',
        ctx,
      );
      return ctx;
    }

    const visibleWindowContext = this.captureVisibleWindowContext(message);
    if (visibleWindowContext) {
      console.log(
        '[AIPanel] captureSelectionContext: using visible window as range scope',
        visibleWindowContext,
      );
      return visibleWindowContext;
    }

    console.log(
      '[AIPanel] captureSelectionContext: no selection (kind=' +
        sel.kind +
        '), returning null',
    );
    return null;
  }

  private async handleAnrCommand() {
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角“重试连接”按钮。`/anr` 命令需要后端证据管线。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner. The `/anr` command requires the backend evidence pipeline.',
        ),
        timestamp: Date.now(),
      });
      return;
    }
    await this.handleChatMessage(
      uiText(
        '分析当前 Trace 中的 ANR：先用确定性证据确认 ANR 事件和触发链，再定位主线程阻塞、Binder、锁或调度根因',
        'Analyze ANRs in the current trace: first verify the ANR events and trigger chain with deterministic evidence, then identify main-thread, Binder, lock, or scheduling root causes',
      ),
    );
  }

  private async handleJankCommand() {
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角“重试连接”按钮。`/jank` 命令需要后端证据管线。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner. The `/jank` command requires the backend evidence pipeline.',
        ),
        timestamp: Date.now(),
      });
      return;
    }
    await this.handleChatMessage(
      uiText(
        '分析当前 Trace 的卡顿：用 FrameTimeline 和调度证据确认异常帧、责任归属与根因，不使用固定 16ms 阈值猜测',
        'Analyze jank in the current trace: use FrameTimeline and scheduling evidence to verify abnormal frames, ownership, and root cause without guessing from a fixed 16 ms threshold',
      ),
    );
  }

  private async handleSlowCommand() {
    // Check if trace is uploaded to backend
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角“重试连接”按钮。`/slow` 命令需要后端支持。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner. The `/slow` command requires the backend.',
        ),
        timestamp: Date.now(),
      });
      return;
    }
    await this.handleChatMessage(
      uiText(
        '分析慢操作（I/O、数据库、输入事件）',
        'Analyze slow operations involving I/O, databases, and input events',
      ),
    );
  }

  private async handleMemoryCommand() {
    // Check if trace is uploaded to backend
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角“重试连接”按钮。`/memory` 命令需要后端支持。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner. The `/memory` command requires the backend.',
        ),
        timestamp: Date.now(),
      });
      return;
    }
    await this.handleChatMessage(
      uiText('分析内存与 GC/LMK 情况', 'Analyze memory, GC, and LMK behavior'),
    );
  }

  /**
   * Ensure backend has an active Agent session for multi-turn continuity.
   * Attempts to restore from backend persistence after reload/restart.
   */
  private async ensureAgentSessionReady(): Promise<void> {
    if (!this.state.agentSessionId || !this.state.backendTraceId) {
      return;
    }

    const sessionId = this.state.agentSessionId;
    try {
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(this.state.settings.backendUrl, '/resume'),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            sessionId,
            traceId: this.state.backendTraceId,
          }),
        },
      );

      if (response.ok) {
        const resumeData = await response.json().catch(() => ({}) as any);
        const requestIdFromHeader = response.headers.get('x-request-id') || '';
        if (
          this.applyAgentObservability({
            ...resumeData,
            requestId: resumeData.requestId || requestIdFromHeader,
          })
        ) {
          this.saveCurrentSession();
          if (DEBUG_AI_PANEL) {
            console.log(
              '[AIPanel] Agent observability updated from resume response:',
              {
                runId: this.state.agentRunId,
                requestId: this.state.agentRequestId,
                runSequence: this.state.agentRunSequence,
              },
            );
          }
        }
        return;
      }

      const errorData = await response.json().catch(() => ({}) as any);
      const code = String(errorData?.code || '');
      const errorText = String(errorData?.error || '');

      // Non-recoverable continuity failures: clear stale session and continue with a new chain.
      if (
        response.status === 404 ||
        code === 'TRACE_ID_MISMATCH' ||
        errorText.includes('Session not found')
      ) {
        console.warn(
          '[AIPanel] Agent session continuity unavailable, falling back to new session:',
          {
            sessionId,
            code,
            errorText,
          },
        );
        this.state.agentSessionId = null;
        this.clearAgentObservability();
        this.saveCurrentSession();
        // P1-F1: Notify user that context continuity was lost
        this.addMessage({
          id: this.generateId(),
          role: 'assistant',
          content: uiText(
            '⚠️ **上下文已重置** — 之前的分析会话已过期或后端已重启，本次将以新会话开始分析。之前的对话上下文不会被继承。',
            '⚠️ **Context reset** — The previous analysis session expired or the backend restarted. This analysis will begin in a new session without the earlier conversation context.',
          ),
          timestamp: Date.now(),
        });
        m.redraw();
        return;
      }

      throw new Error(
        `resume failed: ${response.status} ${errorText || response.statusText}`,
      );
    } catch (error) {
      console.warn(
        '[AIPanel] Failed to ensure Agent session continuity:',
        error,
      );
      // Keep current sessionId in state for potential transient backend failures.
    }
  }

  private async tryRecoverMissingSseSession(
    sessionId: string,
    isCurrent: () => boolean = () => true,
  ): Promise<'restored' | 'notRecoverable' | 'transientError'> {
    if (!isCurrent() || !this.state.backendTraceId) {
      return 'notRecoverable';
    }

    try {
      this.upsertSseStatusMessage(
        uiText(
          '正在恢复会话：后端可能刚刚重启，正在重新绑定分析上下文。',
          'Restoring session: the backend may have restarted, so the analysis context is being rebound.',
        ),
      );
      m.redraw();

      const response = await this.fetchBackend(
        buildAssistantApiV1Url(this.state.settings.backendUrl, '/resume'),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            sessionId,
            traceId: this.state.backendTraceId,
          }),
        },
      );

      if (response.ok) {
        const resumeData = await response.json().catch(() => ({}) as any);
        if (!isCurrent()) return 'notRecoverable';
        if (!agentStreamEventMatchesScope(resumeData, {sessionId,
          runId: this.state.agentRunId ?? '', traceId: this.state.backendTraceId ?? ''})) return 'notRecoverable';
        const requestIdFromHeader = response.headers.get('x-request-id') || '';
        this.state.agentSessionId = sessionId;
        this.state.sseLastEventId = null;
        if (
          this.applyAgentObservability({
            ...resumeData,
            requestId: resumeData.requestId || requestIdFromHeader,
          })
        ) {
          if (DEBUG_AI_PANEL) {
            console.log(
              '[AIPanel] Agent observability updated from SSE resume:',
              {
                runId: this.state.agentRunId,
                requestId: this.state.agentRequestId,
                runSequence: this.state.agentRunSequence,
              },
            );
          }
        }
        this.upsertSseStatusMessage(
          uiText(
            '后端已重启，已恢复会话，正在重新连接结果流。',
            'The backend restarted. The session was restored and the result stream is reconnecting.',
          ),
        );
        this.saveCurrentSession();
        m.redraw();
        return 'restored';
      }

      const errorData = await response.json().catch(() => ({}) as any);
      if (!isCurrent()) return 'notRecoverable';
      const code = String(errorData?.code || '');
      const errorText = String(errorData?.error || '');
      if (
        response.status === 404 ||
        code === 'TRACE_ID_MISMATCH' ||
        code === 'TRACE_NOT_UPLOADED' ||
        errorText.includes('Session not found')
      ) {
        this.state.agentSessionId = null;
        this.state.sseLastEventId = null;
        this.state.sseConnectionState = 'disconnected';
        this.clearAgentObservability();
        this.setLoadingState(false);
        const content =
          code === 'TRACE_NOT_UPLOADED'
            ? uiText(
                '后端已重启，当前 Trace 需要重新连接。请点击右上角“重试连接”重新上传 Trace 后再分析。',
                'The backend restarted and this trace must reconnect. Use Retry connection in the upper-right corner to upload it again before analyzing.',
              )
            : uiText(
                '后端已重启，当前分析会话无法恢复。本次流式分析已停止，请重新发起分析。',
                'The backend restarted and this analysis session could not be restored. Streaming stopped; start the analysis again.',
              );
        this.upsertSseStatusMessage(content);
        if (this.state.storyState.sessionId === sessionId) {
          const story = this.state.storyState;
          story.status = story.timeline ? 'partial' : 'failed';
          story.timelineTerminal = true;
          story.lastError = content;
          if (story.runId) this.storyController?.markTerminal(story.runId);
          this.storyStartFlight = null;
        }
        this.saveCurrentSession();
        m.redraw();
        return 'notRecoverable';
      }

      console.warn('[AIPanel] SSE session recovery returned retryable error:', {
        status: response.status,
        code,
        errorText,
      });
      return 'transientError';
    } catch (error) {
      console.warn('[AIPanel] SSE session recovery failed:', error);
      return 'transientError';
    }
  }

  private hydrateConversationHistory(): Promise<void> {
    const config = {
      backendUrl: this.state.settings.backendUrl,
      apiKey: this.state.settings.backendApiKey,
    };
    let authority: string;
    try {
      authority = conversationAuthorityKey(config.backendUrl);
    } catch {
      return Promise.reject(new ConversationRestoreInvalidatedError());
    }
    const traceKey = this.conversationTraceKey();
    const contextKey = analysisAuthorizationKey(this.state.analysisContext);
    if (authority !== this.conversationRestoreAuthority ||
        config.apiKey !== this.conversationRestoreCredential ||
        traceKey !== this.conversationRestoreTraceKey ||
        contextKey !== this.conversationRestoreContextKey) {
      invalidateConversationRestore(config.backendUrl);
      ++this.conversationRestoreOrdinal;
      const hadConversationStream = Boolean(this.conversationAbortController || this.activeConversationRun);
      this.conversationAbortController?.abort();
      this.conversationAbortController = undefined;
      this.activeConversationRun = undefined;
      if (hadConversationStream) this.setLoadingState(false);
      this.conversationRestoreAuthority = authority;
      this.conversationRestoreCredential = config.apiKey;
      this.conversationRestoreTraceKey = traceKey;
      this.conversationRestoreContextKey = contextKey;
      this.conversationRestorePromise = undefined;
      this.conversationHistoryHydrated = false;
      this.state.messages = this.state.messages.filter(message => !this.conversationMessageIds.has(message.id));
      this.conversationMessageIds.clear();
    }
    if (this.conversationRestorePromise) return this.conversationRestorePromise;
    if (this.conversationHistoryHydrated) return Promise.resolve();
    const cached = loadConversationStore(config.backendUrl);
    if (cached.conversationId) {
      const cachedIds = new Set(cached.messages.map(message => message.id));
      this.state.messages = this.state.messages.filter(message => !cachedIds.has(message.id));
    }
    const ordinal = this.conversationRestoreOrdinal;
    const isCurrent = () => ordinal === this.conversationRestoreOrdinal &&
      conversationAuthorityKey(this.state.settings.backendUrl) === authority &&
      this.state.settings.backendApiKey === config.apiKey &&
      this.conversationTraceKey() === traceKey &&
      analysisAuthorizationKey(this.state.analysisContext) === contextKey;
    const promise = restoreConversationStore(config, isCurrent).then(store => {
      if (!isCurrent()) throw new ConversationRestoreInvalidatedError();
      this.conversationHistoryHydrated = true;
      if (store.sessionId && (store.referenceTraceId || this.analysisTraces().referenceTraceId) &&
          JSON.stringify([store.traceId, store.referenceTraceId]) !== traceKey) {
        // A different pair's stream, handoff and transcript belong to its own run.
        this.pendingFullAnalysisHandoff = undefined;
        return;
      }
      const knownIds = new Set(this.state.messages.map(message => message.id));
      for (const message of store.messages) {
        if (knownIds.has(message.id)) continue;
        this.state.messages.push({
          id: message.id, role: message.role,
          content: conversationMessageContent(message),
          timestamp: message.timestamp, privateContent: message.privateContent,
          conversationEvidence: message.evidence,
        });
        knownIds.add(message.id);
        this.conversationMessageIds.add(message.id);
      }
      this.pendingFullAnalysisHandoff = [...store.messages].reverse().find(
        message => message.fullHandoff,
      )?.fullHandoff;
      const notice = conversationRecoveryNotice(store.recoveryStatus, store.historyUnavailableMessages);
      if (store.activeRunId) void this.resumeConversationRun(store, config, isCurrent);
      if (notice) this.addMessage({id: this.generateId(), role: 'system', content: notice, timestamp: Date.now()});
      m.redraw();
    }).catch((error: unknown) => {
      if (ordinal === this.conversationRestoreOrdinal && error instanceof ConversationRestoreInvalidatedError &&
          this.conversationRestorePromise === promise) {
        this.conversationRestorePromise = undefined;
        this.conversationHistoryHydrated = false;
        m.redraw();
      }
      if (ordinal === this.conversationRestoreOrdinal && !(error instanceof ConversationRestoreInvalidatedError)) {
        this.addMessage({
          id: this.generateId(), role: 'system',
          content: conversationRestoreErrorMessage(error), timestamp: Date.now(),
        });
        m.redraw();
      }
      throw error;
    });
    this.conversationRestorePromise = promise;
    return promise;
  }

  private getConversationStartQueue(): ConversationStartQueue {
    const backendUrl = this.state.settings.backendUrl;
    const authority = conversationAuthorityKey(backendUrl);
    if (
      this.conversationStartQueue &&
      this.conversationStartQueueBackendUrl === authority
    ) {
      return this.conversationStartQueue;
    }
    this.conversationStartQueue?.reset({persist: false});
    this.conversationStartQueueBackendUrl = authority;
    this.conversationStartQueue = new ConversationStartQueue(
      () => loadConversationStoreForUpdate(backendUrl).sessionId,
      (sessionId) => {
        const store = loadConversationStoreForUpdate(backendUrl);
        if (conversationAuthorityKey(this.state.settings.backendUrl) !== authority) return;
        saveConversationStore({...store, sessionId, conversationId: sessionId});
      },
      undefined,
      () => this.hydrateConversationHistory(),
    );
    return this.conversationStartQueue;
  }

  private resetConversationSession(
    clearLoading = this.state.analysisMode === 'conversation',
  ): void {
    ++this.conversationRequestOrdinal;
    ++this.conversationRestoreOrdinal;
    invalidateConversationRestore(this.state.settings.backendUrl);
    this.conversationRestorePromise = undefined;
    this.conversationHistoryHydrated = true;
    this.conversationRestoreAuthority = conversationAuthorityKey(this.state.settings.backendUrl);
    this.conversationRestoreCredential = this.state.settings.backendApiKey;
    this.conversationRestoreTraceKey = this.conversationTraceKey();
    this.conversationRestoreContextKey = analysisAuthorizationKey(this.state.analysisContext);
    this.conversationAbortController?.abort();
    this.conversationAbortController = undefined;
    this.getConversationStartQueue().reset();
    const store = loadConversationStoreForUpdate(this.state.settings.backendUrl);
    saveConversationStore({...store, sessionId: undefined, conversationId: undefined, traceId: undefined, referenceTraceId: undefined});
    this.pendingFullAnalysisHandoff = undefined;
    const active = this.activeConversationRun;
    this.activeConversationRun = undefined;
    if (active) {
      void cancelConversationRun(
        {
          backendUrl: this.state.settings.backendUrl,
          apiKey: this.state.settings.backendApiKey,
        },
        active.sessionId,
        active.runId,
      ).catch(() => undefined);
    }
    if (clearLoading) {
      this.setLoadingState(false);
    }
  }

  private async handleConversationMessage(
    message: string,
    selectionContext?: SelectionContext | null,
  ): Promise<void> {
    const config = {
      backendUrl: this.state.settings.backendUrl,
      apiKey: this.state.settings.backendApiKey,
    };
    const requestAuthority = conversationAuthorityKey(config.backendUrl);
    const traceKey = this.conversationTraceKey();
    const contextKey = analysisAuthorizationKey(this.state.analysisContext);
    const requestIsCurrent = () => {
      try {
        return this.conversationTraceKey() === traceKey &&
          conversationAuthorityKey(this.state.settings.backendUrl) === requestAuthority &&
          this.state.settings.backendApiKey === config.apiKey &&
          analysisAuthorizationKey(this.state.analysisContext) === contextKey;
      } catch {
        return false;
      }
    };
    const restoreOrdinal = this.conversationRequestOrdinal;
    try {
      await this.hydrateConversationHistory();
    } catch {
      return; // Recovery is fail-closed; the hydration path shows the notice.
    }
    if (restoreOrdinal !== this.conversationRequestOrdinal || !requestIsCurrent()) return;
    let store = loadConversationStoreForUpdate(config.backendUrl);
    const traces = this.analysisTraces();
    if (store.sessionId && (
      conversationTraceContextChanged(store.traceId, traces.traceId) ||
      conversationTraceContextChanged(store.referenceTraceId, traces.referenceTraceId)
    )) {
      this.resetConversationSession();
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: conversationTraceContextResetNotice(),
        timestamp: Date.now(),
      });
      store = loadConversationStoreForUpdate(config.backendUrl);
    }
    // A new primary conversation owns Stop.
    this.activeAgentRequest = undefined;
    const ordinal = ++this.conversationRequestOrdinal;
    const controller = new AbortController();
    this.conversationAbortController?.abort();
    this.conversationAbortController = controller;
    // This request owns the execution slot now: a stop pressed before its receipt
    // is recorded for it, never sent to the run it supersedes (the backend start
    // path stops that one).
    this.activeConversationRun = undefined;
    this.conversationStopRequestedFor = undefined;
    this.conversationStopInFlight = undefined;
    const userMessage = [...this.state.messages].reverse().find(
      (candidate) => candidate.role === 'user' && candidate.content === message,
    );
    store = appendConversationMessage(config.backendUrl, {
      id: userMessage?.id ?? this.generateId(),
      role: 'user',
      content: message,
      timestamp: userMessage?.timestamp ?? Date.now(),
      privateContent: userMessage?.privateContent ??
        hasPrivateAnalysisContext(this.state.analysisContext),
    }, store.sessionId);
    this.setLoadingState(true);
    this.state.loadingPhase = uiText('正在理解问题…', 'Understanding the question…');
    m.redraw();

    try {
      const receipt = await this.getConversationStartQueue().enqueue(config, {
        query: message,
        ...traces,
        analysisContext: this.state.analysisContext,
        ...(selectionContext ? {selectionContext} : {}),
      });
      if (ordinal !== this.conversationRequestOrdinal || !requestIsCurrent()) {
        await cancelConversationRun(config, receipt.sessionId, receipt.runId)
          .catch(() => undefined);
        return;
      }
      this.activeConversationRun = receipt;
      if (receipt.restartedAfterContextChange) {
        this.addMessage({
          id: this.generateId(),
          role: 'system',
          content: conversationContextRestartNotice(),
          timestamp: Date.now(),
        });
      }
      store = loadConversationStoreForUpdate(config.backendUrl);
      saveConversationStore({
        ...store,
        sessionId: receipt.sessionId,
        traceId: traces.traceId,
        referenceTraceId: traces.referenceTraceId,
      });
      if (this.conversationStopRequestedFor === controller) {
        // Stop was pressed while the run was starting: send it now, as the stream is consumed.
        this.conversationStopRequestedFor = undefined;
        void this.cancelConversationAnalysis();
      }
      await this.consumeConversationRun(config, receipt, controller, ordinal, requestIsCurrent);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (ordinal !== this.conversationRequestOrdinal || !requestIsCurrent()) return;
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `对话失败：${error instanceof Error ? error.message : String(error)}`,
          `Conversation failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
        timestamp: Date.now(),
      });
    } finally {
      if (this.conversationStopRequestedFor === controller) this.conversationStopRequestedFor = undefined;
      if (ordinal === this.conversationRequestOrdinal && this.conversationAbortController === controller) {
        this.activeConversationRun = undefined;
        this.conversationAbortController = undefined;
        this.setLoadingState(false);
      }
      m.redraw();
    }
  }

  private async consumeConversationRun(
    config: ConversationClientConfig,
    receipt: ConversationRunReceipt,
    controller: AbortController,
    ordinal: number,
    requestIsCurrent: () => boolean,
    restored = false,
  ): Promise<void> {
    const restoreOrdinal = this.conversationRestoreOrdinal;
    const isCurrentStream = () => !controller.signal.aborted &&
      this.conversationAbortController === controller && this.activeConversationRun === receipt &&
      ordinal === this.conversationRequestOrdinal && restoreOrdinal === this.conversationRestoreOrdinal &&
      requestIsCurrent();
    // One deterministic id per run: the answer draft and the final outcome are
    // the same message, and the restored history uses it too.
    const messageId = conversationMessageId(receipt.sessionId, receipt.runId, 'assistant');
    let draft: AnswerDraftTracking = {runId: receipt.runId, attempt: 0, owned: false};
    const applyDraft = (event: AnswerDraftEvent) => {
      const shown = this.state.messages.find(message => message.id === messageId);
      // A final answer owns the message; a draft never replaces it.
      const step = reduceAnswerDraft({...draft, owned: Boolean(shown && !shown.answerDraft)}, event);
      draft = step.tracking;
      if (step.op === 'ignore') return;
      if (step.op !== 'append') this.removeAnswerDraft(messageId);
      if (event.kind === 'reset') return;
      const current = this.state.messages.find(message => message.id === messageId);
      if (current) {
        this.updateMessage(messageId, {content: current.content + event.text}, {persist: false});
        return;
      }
      // Screen only: a draft is never stored and never replayed.
      this.state.messages.push({id: messageId, role: 'assistant', content: event.text, timestamp: Date.now(),
        privateContent: restored || hasPrivateAnalysisContext(this.state.analysisContext), answerDraft: true});
      this.conversationMessageIds.add(messageId);
      this.scrollToBottom(true);
    };
    const outcome = await streamConversationRun(config, receipt, {
      signal: controller.signal,
      onOutcome: (turnOutcome) => {
        if (!isCurrentStream()) return;
        if (turnOutcome.kind === 'cancelled') {
          this.showConversationCancelledNotice(messageId);
          return;
        }
        const existing = this.state.messages.find(message => message.id === messageId);
        const assistantMessage: Message = {
          id: messageId,
          role: 'assistant' as const,
          content: conversationMessageContent({
            id: receipt.runId, role: 'assistant', content: turnOutcome.message,
            timestamp: Date.now(), turn: conversationOutcomeTurn(turnOutcome, receipt.runId),
            recoveryStatus: turnOutcome.recoveryStatus,
          }),
          timestamp: Date.now(),
          privateContent: restored || hasPrivateAnalysisContext(this.state.analysisContext),
          conversationEvidence: turnOutcome.evidence,
          answerDraft: undefined,
        };
        this.conversationMessageIds.add(assistantMessage.id);
        // Replacing the draft persists the local session too.
        if (existing) this.updateMessage(messageId, assistantMessage);
        else this.addMessage(assistantMessage);
        appendConversationMessage(config.backendUrl, {
          id: assistantMessage.id,
          role: 'assistant',
          content: turnOutcome.message,
          timestamp: assistantMessage.timestamp,
          privateContent: assistantMessage.privateContent,
          turn: conversationOutcomeTurn(turnOutcome, receipt.runId),
          recoveryStatus: turnOutcome.recoveryStatus,
          evidence: turnOutcome.evidence,
          outcomeKind: turnOutcome.kind,
          ...(turnOutcome.kind === 'recommend_full'
            ? {fullHandoff: turnOutcome.handoff}
            : {}),
        }, receipt.sessionId);
        this.pendingFullAnalysisHandoff = turnOutcome.kind === 'recommend_full'
          ? turnOutcome.handoff
          : undefined;
        this.setLoadingState(false);
        m.redraw();
      },
      onEvent: (event) => {
        if (!isCurrentStream()) return;
        if (event.type !== 'runtime_update' || !event.data || typeof event.data !== 'object') return;
        // Only progress updates name the loading phase; answer events are drafts.
        const action = classifyConversationRuntimeUpdate((event.data as {update?: unknown}).update);
        if (action.kind === 'ignore') return;
        if (action.kind === 'loading_phase') this.state.loadingPhase = action.phase;
        else applyDraft(action.event);
        m.redraw();
      },
    }).finally(() => {
      // A run that ended without an answer leaves no draft behind.
      if (isCurrentStream()) this.removeAnswerDraft(messageId);
    });
    if (!isCurrentStream() || outcome.kind === 'cancelled') return;
  }

  private async resumeConversationRun(
    store: StoredConversation,
    config: ConversationClientConfig,
    requestIsCurrent: () => boolean,
  ): Promise<void> {
    if (!store.sessionId || !store.activeRunId || !requestIsCurrent()) return;
    const receipt: ConversationRunReceipt = {
      sessionId: store.sessionId, runId: store.activeRunId,
      isNewSession: false, traceContextAttached: Boolean(store.traceId),
    };
    const ordinal = this.conversationRequestOrdinal;
    const controller = new AbortController();
    this.conversationAbortController?.abort();
    this.conversationAbortController = controller;
    this.activeAgentRequest = undefined;
    this.activeConversationRun = receipt;
    const ownsStream = () => ordinal === this.conversationRequestOrdinal &&
      this.conversationAbortController === controller && this.activeConversationRun === receipt;
    this.setLoadingState(true);
    try {
      await this.consumeConversationRun(config, receipt, controller, ordinal, requestIsCurrent, true);
    } catch (error) {
      if (!controller.signal.aborted && ownsStream() && requestIsCurrent()) {
        this.addMessage({id: this.generateId(), role: 'system',
          content: conversationRestoreErrorMessage(error), timestamp: Date.now()});
      }
    } finally {
      if (ownsStream()) {
        this.activeConversationRun = undefined;
        this.conversationAbortController = undefined;
        this.setLoadingState(false);
      }
      m.redraw();
    }
  }

  private startRecommendedFullAnalysis(): void {
    const handoff = this.pendingFullAnalysisHandoff;
    if (!handoff || this.state.isLoading) return;
    this.pendingFullAnalysisHandoff = undefined;
    this.onAnalysisModeChange('full');
    const assumptions = handoff.assumptions.length > 0
      ? `\nAssumptions:\n- ${handoff.assumptions.join('\n- ')}`
      : '';
    const evidence = handoff.evidence.length > 0
      ? `\nExisting evidence:\n- ${handoff.evidence.map((item) => item.label).join('\n- ')}`
      : '';
    this.state.input = `${handoff.question}\n\nScope: ${handoff.scope}${assumptions}${evidence}`;
    void this.sendMessage();
  }

  /** Remove a message only while it is still a draft (never stored, so nothing to rewrite). */
  private removeAnswerDraft(messageId: string): void {
    if (!this.state.messages.some(message => message.id === messageId && message.answerDraft)) return;
    this.state.messages = this.state.messages.filter(message => message.id !== messageId);
  }

  /**
   * A stop before the answer is a full cancel: the run's message becomes the
   * cancelled notice, replacing its draft or standing in for an answer never
   * drafted. A final answer is kept.
   */
  private showConversationCancelledNotice(messageId: string): void {
    const shown = this.state.messages.find(message => message.id === messageId);
    if (shown && !shown.answerDraft) return;
    const notice = {content: uiText('分析已取消。', 'Analysis cancelled.'), answerDraft: undefined,
      privateContent: undefined, timestamp: Date.now()};
    if (shown) {
      this.updateMessage(messageId, notice);
      return;
    }
    this.addMessage({id: messageId, role: 'assistant', ...notice});
    this.conversationMessageIds.add(messageId);
  }

  /** A conversation run is executing (or starting) and has not delivered its verdict. */
  private conversationRunning(): boolean {
    return this.state.isLoading && this.isConversationExecutionActive();
  }

  /** A stop for the current conversation run is already on its way; another press would be a second stop. */
  private conversationStopPending(): boolean {
    const active = this.activeConversationRun;
    if (active) return this.conversationStopInFlight?.runId === active.runId;
    return Boolean(this.conversationAbortController) &&
      this.conversationStopRequestedFor === this.conversationAbortController;
  }

  /**
   * Send one bounded stop request for `active`. Returns the backend status, or
   * undefined when the outcome is unknown (failed, timed out or unreadable).
   */
  private async requestConversationStop(active: ConversationRunReceipt): Promise<string | undefined> {
    const request = {runId: active.runId};
    this.conversationStopInFlight = request;
    m.redraw();
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), CONVERSATION_STOP_REQUEST_TIMEOUT_MS);
    try {
      return await cancelConversationRun({
        backendUrl: this.state.settings.backendUrl,
        apiKey: this.state.settings.backendApiKey,
      }, active.sessionId, active.runId, timeout.signal);
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
      if (this.conversationStopInFlight === request) this.conversationStopInFlight = undefined;
    }
  }

  private async cancelConversationAnalysis(): Promise<void> {
    const active = this.activeConversationRun;
    if (!active) {
      // The run is still starting: record the stop and send it once its receipt arrives.
      const controller = this.conversationAbortController;
      if (!controller || !this.state.isLoading || this.conversationStopRequestedFor === controller) return;
      this.conversationStopRequestedFor = controller;
      this.state.loadingPhase = uiText('正在停止分析…', 'Stopping analysis…');
      m.redraw();
      return;
    }
    if (this.conversationStopPending()) return;
    const controller = this.conversationAbortController;
    this.state.loadingPhase = uiText('正在停止分析…', 'Stopping analysis…');
    const status = await this.requestConversationStop(active);
    // A verdict or another run that landed first makes this response a no-op.
    if (this.activeConversationRun !== active || !this.state.isLoading) {
      m.redraw();
      return;
    }
    if (status === 'cancelled') {
      ++this.conversationRequestOrdinal;
      this.showConversationCancelledNotice(conversationMessageId(active.sessionId, active.runId, 'assistant'));
      this.activeConversationRun = undefined;
      // Detach the stream too, so the execution is no longer active.
      if (controller && this.conversationAbortController === controller) {
        controller.abort();
        this.conversationAbortController = undefined;
      }
      this.setLoadingState(false);
    } else if (status === undefined) {
      // The backend may have applied it: keep the stream attached.
      this.state.loadingPhase = uiText('停止未确认，分析仍在进行', 'Stop not confirmed; the analysis is still running');
    }
    // Any other status: the run settled; the attached stream delivers the verdict.
    m.redraw();
  }

  private async handleChatMessage(message: string) {
    if (DEBUG_AI_PANEL) {
      console.log('[AIPanel] handleChatMessage called with:', message);
    }
    if (DEBUG_AI_PANEL) {
      console.log('[AIPanel] backendTraceId:', this.state.backendTraceId);
    }

    if (this.state.analysisMode === 'conversation') {
      const selectionContext = await this.captureSelectionContext(message);
      await this.handleConversationMessage(message, selectionContext);
      return;
    }

    // Check if trace is uploaded to backend
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角“重试连接”按钮。后端将执行 SQL 查询并提供详细分析。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner. The backend executes the SQL and provides detailed analysis.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const analysisRequest: AnalysisRequestToken =
      this.analysisRequestCoordinator.begin();
    this.activeAgentRequest = analysisRequest;
    const analysisModeForTurn = this.state.analysisMode;

    this.setLoadingState(true);
    this.state.completionHandled = false; // Reset completion flag for new analysis
    this.state.displayedSkillProgress.clear(); // Clear progress tracking for new analysis
    this.state.collectedErrors = []; // Clear error collection for new analysis
    this.resetStreamingFlow(); // Reset progressive transcript for new analysis turn
    this.resetStreamingAnswer(); // Reset incremental answer stream for new analysis turn
    // AI Everywhere: update cross-component state + clear old timeline notes
    updateAISharedState({
      status: 'analyzing',
      findings: [],
      currentPhase: '',
      issueCount: 0,
    });
    if (this.trace) clearAIFindingNotes(this.trace);
    m.redraw();

    try {
      // Ensure prior multi-turn context is restored when possible.
      await this.ensureAgentSessionReady();

      // Call Agent API (Agent-Driven Orchestrator)
      const apiUrl = buildAssistantApiV1Url(
        this.state.settings.backendUrl,
        '/analyze',
      );
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Calling Agent API:',
          apiUrl,
          'with traceId:',
          this.state.backendTraceId,
        );
      }

      // Use the same ordered trace identities as conversation mode.
      const {traceId, referenceTraceId, tracePairContext} = this.analysisTraces();
      const requestBody: Record<string, any> = {
        query: message,
        traceId,
        referenceTraceId,
        options: {
          analysisMode: analysisModeForTurn,
          ...this.analysisContextRequestOptions(),
          tracePairContext,
        },
      };

      // Include the current Perfetto area or track event selection in the request.
      const selectionContext = await this.captureSelectionContext(message);
      if (selectionContext) {
        requestBody.selectionContext = selectionContext;
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Injecting selectionContext:',
            selectionContext,
          );
        }
      }

      // Include agentSessionId if available for multi-turn dialogue
      if (this.state.agentSessionId) {
        requestBody.sessionId = this.state.agentSessionId;
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Reusing Agent session for multi-turn dialogue:',
            this.state.agentSessionId,
          );
        }
      }

      const beforeDispatch =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (beforeDispatch !== 'active') {
        if (beforeDispatch === 'cancelled') {
          this.applyConfirmedCancellation('cancelled');
        }
        return;
      }

      const response = await this.postAnalysisRequestWithContextFallback(
        apiUrl,
        requestBody,
        analysisRequest,
      );

      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Agent API response status:', response.status);
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const missingReference = errorData.code === 'REFERENCE_TRACE_NOT_UPLOADED';
        if (
          missingReference || errorData.code === 'TRACE_NOT_UPLOADED' ||
          (!errorData.code && errorData.error?.includes('not found'))
        ) {
          const missingPane = missingReference ? 'reference' : 'current';
          const missingPage = !referenceTraceId && !missingReference && traceId === this.state.backendTraceId;
          this.addMessage({
            id: this.generateId(),
            role: 'system',
            content: referenceTraceId
              ? uiText(
                  `${this.getTracePairPaneTitle(missingPane)} Trace 已不可用，请在双窗中重新选择或替换文件。`,
                  `The ${this.getTracePairPaneTitle(missingPane)} trace is unavailable. Select or replace it in split view.`,
                )
              : uiText(
                  '⚠️ **后端未找到该 Trace**\n\nTrace 可能已过期。请点击右上角“重试连接”按钮重新上传。',
                  '⚠️ **The backend could not find this trace**\n\nIt may have expired. Use Retry connection in the upper-right corner to upload it again.',
                ),
            timestamp: Date.now(),
          });
          if (missingPage) this.state.backendTraceId = null;
          this.retireBackendAgentSession();
          // Note: Don't return early - let finally block handle cleanup
          const error = new Error('TRACE_NOT_FOUND');
          (error as any).code = 'TRACE_NOT_FOUND';
          throw error; // Will be caught and cleanup will run
        }
        const error = new Error(
          `API error: ${response.status} ${errorData.error || response.statusText}`,
        );
        (error as any).code = errorData.code;
        (error as any).terminalStatus = errorData.status;
        throw error;
      }

      const data = await response.json();
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Agent API response data:', data);
      }

      if (!data.success) {
        throw new Error(data.error || 'Analysis failed');
      }

      const sessionId = data.sessionId;
      const responseRunId =
        typeof data.runId === 'string' ? data.runId.trim() : '';
      const afterDispatch =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (afterDispatch !== 'active') {
        if (sessionId && responseRunId) {
          if (afterDispatch === 'cancelled') {
            this.state.agentSessionId = sessionId;
            this.applyAgentObservability(data);
            await this.cancelAgentSessionAndUpdate(sessionId, responseRunId);
          } else {
            await this.requestBackendCancellation(sessionId, responseRunId);
          }
        } else if (afterDispatch === 'cancelled') {
          this.handleCancellationFailure(
            sessionId || '',
            new Error(
              uiText(
                '分析回执缺少可取消的 runId',
                'The analysis receipt has no cancellable runId',
              ),
            ),
          );
        }
        return;
      }

      const requestIdFromHeader = response.headers.get('x-request-id') || '';
      const observabilityUpdated = this.applyAgentObservability({
        ...data,
        requestId: data.requestId || requestIdFromHeader,
      });
      this.analysisRequestCoordinator.finish(analysisRequest);
      // Support is per run and comes only from this response.
      this.dispatchRunSupplement({
        type: 'run_started',
        runId: responseRunId,
        supported: data.runSupplement?.supported === true && Boolean(responseRunId),
      });
      if (observabilityUpdated) {
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Agent observability updated from analyze response:',
            {
              runId: this.state.agentRunId,
              requestId: this.state.agentRequestId,
              runSequence: this.state.agentRunSequence,
            },
          );
        }
      }

      // Use SSE for real-time progress updates
      if (sessionId) {
        // Save sessionId for multi-turn dialogue
        // Only save if this is a new session or reusing existing session
        const isNewSession = data.isNewSession !== false;
        if (isNewSession) {
          if (DEBUG_AI_PANEL) {
            console.log(
              '[AIPanel] Saving new Agent session for multi-turn dialogue:',
              sessionId,
            );
          }
        } else {
          if (DEBUG_AI_PANEL) {
            console.log(
              '[AIPanel] Continuing existing Agent session:',
              sessionId,
            );
          }
        }
        this.state.agentSessionId = sessionId;
        this.saveCurrentSession();

        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Starting Agent SSE listener for session:',
            sessionId,
          );
        }
        await this.listenToAgentSSE(sessionId);
      } else {
        if (DEBUG_AI_PANEL) {
          console.log('[AIPanel] No sessionId in response, data:', data);
        }
      }
    } catch (e: any) {
      const requestDisposition =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (requestDisposition === 'cancelled') {
        this.handleCancellationFailure(this.state.agentSessionId || '', e);
        return;
      }
      if (requestDisposition === 'stale') return;
      const message =
        e?.message || uiText('启动分析失败', 'Failed to start analysis');
      const quotaStopped =
        e?.terminalStatus === 'quota_exceeded' ||
        e?.code === 'QUOTA_EXCEEDED' ||
        e?.code === 'BUDGET_EXCEEDED' ||
        /quota|budget|配额|预算/i.test(message);
      updateAISharedState({
        status: quotaStopped ? 'quota_exceeded' : 'error',
        currentPhase: '',
      });
      // Don't show duplicate error message for TRACE_NOT_FOUND (already shown above)
      if (message !== 'TRACE_NOT_FOUND') {
        this.addMessage({
          id: this.generateId(),
          role: 'assistant',
          content: uiText(`**错误：** ${message}`, `**Error:** ${message}`),
          timestamp: Date.now(),
        });
      }
    } finally {
      if (this.activeAgentRequest === analysisRequest) {
        this.activeAgentRequest = undefined;
      }
      const requestDisposition =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      this.analysisRequestCoordinator.finish(analysisRequest);
      if (requestDisposition !== 'stale' && !this.analysisCancellationPending) {
        this.setLoadingState(false);
      }
      m.redraw();
    }
  }

  private async handleSmartAnalysisCommand(
    selection?: SmartSceneSelectionRequest,
  ) {
    if (this.isAnalysisIdentityLocked()) return;
    if (this.isAiDisabled()) {
      this.addAiDisabledMessage(uiText('智能分析', 'Smart Analysis'));
      m.redraw();
      return;
    }

    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          '⚠️ **Trace 未连接到 AI 后端**\n\n请确认后端服务已启动，然后点击右上角"重试连接"按钮。',
          '⚠️ **The trace is not connected to the AI backend**\n\nConfirm that the backend is running, then use Retry connection in the upper-right corner.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    if (this.state.referenceTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '智能分析暂不支持对比模式。请先退出 Trace 对比后再运行。',
          'Smart Analysis is not available in comparison mode yet. Exit trace comparison and try again.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    const analysisRequest: AnalysisRequestToken =
      this.analysisRequestCoordinator.begin();
    this.activeAgentRequest = analysisRequest;
    const analysisModeForTurn = this.state.analysisMode === 'conversation'
      ? 'full'
      : this.state.analysisMode;

    const smartAction = selection ? 'analyze' : 'preview';
    const previewPayload = selection
      ? this.getSmartPreviewPayload()
      : undefined;
    const boundSelection = selection
      ? {
          ...selection,
          ...(selection.reportId || !previewPayload?.reportId
            ? {}
            : {reportId: previewPayload.reportId}),
        }
      : undefined;
    if (selection) {
      this.addMessage({
        id: this.generateId(),
        role: 'user',
        content: uiText(
          `智能分析：${boundSelection?.label || '所选场景'}`,
          `Smart Analysis: ${boundSelection?.label || 'selected scenes'}`,
        ),
        timestamp: Date.now(),
        ...this.submittedContext(),
      });
    }

    this.setLoadingState(true);
    this.state.completionHandled = false;
    this.state.displayedSkillProgress.clear();
    this.state.collectedErrors = [];
    this.resetStreamingFlow();
    this.resetStreamingAnswer();
    const existingPreviewReport = this.state.storyState.cachedReport;
    this.state.storyState = {
      ...createStoryPanelState(),
      status: 'running',
      cachedReport: selection ? existingPreviewReport : null,
    };
    updateAISharedState({
      status: 'analyzing',
      findings: [],
      currentPhase: boundSelection
        ? uiText(
            `智能分析：${boundSelection.label || '所选场景'}`,
            `Smart Analysis: ${boundSelection.label || 'selected scenes'}`,
          )
        : uiText('智能分析场景盘点', 'Smart Analysis scene inventory'),
      issueCount: 0,
    });
    if (this.trace) clearAIFindingNotes(this.trace);
    m.redraw();

    try {
      const apiUrl = buildAssistantApiV1Url(
        this.state.settings.backendUrl,
        '/analyze',
      );
      const beforeDispatch =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (beforeDispatch !== 'active') {
        if (beforeDispatch === 'cancelled') {
          this.applyConfirmedCancellation('cancelled');
        }
        return;
      }

      const requestBody: Record<string, any> = {
        query: '/smart',
        traceId: this.state.backendTraceId,
        ...(boundSelection && this.state.agentSessionId
          ? {sessionId: this.state.agentSessionId}
          : {}),
        options: {
          analysisMode: analysisModeForTurn,
          ...this.analysisContextRequestOptions(),
          preset: 'smart',
          smartAction,
          ...(boundSelection ? {smartSelection: boundSelection} : {}),
        },
      };
      const response = await this.postAnalysisRequestWithContextFallback(
        apiUrl,
        requestBody,
        analysisRequest,
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const error = new Error(
          `API error: ${response.status} ${errorData.error || response.statusText}`,
        );
        (error as any).code = errorData.code;
        (error as any).terminalStatus = errorData.status;
        throw error;
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Smart analysis failed');
      }

      const sessionId = data.sessionId;
      const responseRunId =
        typeof data.runId === 'string' ? data.runId.trim() : '';
      const afterDispatch =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (afterDispatch !== 'active') {
        if (sessionId && responseRunId) {
          if (afterDispatch === 'cancelled') {
            this.state.agentSessionId = sessionId;
            this.state.storyState.analysisId = sessionId;
            this.applyAgentObservability(data);
            await this.cancelAgentSessionAndUpdate(sessionId, responseRunId);
          } else {
            await this.requestBackendCancellation(sessionId, responseRunId);
          }
        } else if (afterDispatch === 'cancelled') {
          this.handleCancellationFailure(
            sessionId || '',
            new Error(
              uiText(
                '分析回执缺少可取消的 runId',
                'The analysis receipt has no cancellable runId',
              ),
            ),
          );
        }
        return;
      }

      const requestIdFromHeader = response.headers.get('x-request-id') || '';
      this.applyAgentObservability({
        ...data,
        requestId: data.requestId || requestIdFromHeader,
      });
      this.analysisRequestCoordinator.finish(analysisRequest);

      if (sessionId) {
        this.state.agentSessionId = sessionId;
        this.state.storyState.analysisId = sessionId;
        this.saveCurrentSession();
        await this.listenToAgentSSE(sessionId);
      }
    } catch (e: any) {
      const requestDisposition =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      if (requestDisposition === 'cancelled') {
        this.handleCancellationFailure(this.state.agentSessionId || '', e);
        return;
      }
      if (requestDisposition === 'stale') return;
      const message = e?.message || 'Failed to start smart analysis';
      updateAISharedState({
        status:
          e?.terminalStatus === 'quota_exceeded' ||
          e?.code === 'QUOTA_EXCEEDED' ||
          e?.code === 'BUDGET_EXCEEDED'
            ? 'quota_exceeded'
            : 'error',
        currentPhase: '',
      });
      this.state.storyState = {
        ...this.state.storyState,
        status: 'failed',
        lastError: message,
      };
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(`**错误：** ${message}`, `**Error:** ${message}`),
        timestamp: Date.now(),
      });
    } finally {
      if (this.activeAgentRequest === analysisRequest) {
        this.activeAgentRequest = undefined;
      }
      const requestDisposition =
        this.analysisRequestCoordinator.disposition(analysisRequest);
      this.analysisRequestCoordinator.finish(analysisRequest);
      if (requestDisposition !== 'stale' && !this.analysisCancellationPending) {
        this.setLoadingState(false);
      }
      m.redraw();
    }
  }

  /**
   * Calculate exponential backoff delay for SSE reconnection
   * Base: 1 second, Max: 30 seconds
   */
  private calculateBackoffDelay(retryCount: number): number {
    const baseDelay = 1000; // 1 second
    const maxDelay = 30000; // 30 seconds
    const delay = Math.min(baseDelay * Math.pow(2, retryCount), maxDelay);
    // Add jitter (±20%) to prevent thundering herd
    const jitter = delay * 0.2 * (Math.random() * 2 - 1);
    return Math.round(delay + jitter);
  }

  /**
   * Cancel any ongoing SSE connection
   */
  private cancelSSEConnection(): void {
    if (this.sseAbortController) {
      this.sseAbortController.abort();
      this.sseAbortController = null;
    }
    this.state.sseConnectionState = 'disconnected';
  }

  /**
   * Read a cancel conflict that actually means "this run is already over".
   *
   * `RUN_NOT_CANCELLABLE` and `RUN_NOT_ACTIVE` both arrive as 409 and both mean
   * the run no longer needs stopping. Any other error is a real failure.
   */
  private async readTerminalCancellationConflict(
    response: Response,
    runId: string,
  ): Promise<{status: string; reason?: string} | null> {
    if (response.status !== 409) return null;
    const payload: unknown = await response.json().catch(() => null);
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    if (record.runId !== runId) return null;
    if (record.code !== 'RUN_NOT_CANCELLABLE' && record.code !== 'RUN_NOT_ACTIVE') {
      return null;
    }
    return {
      status: typeof record.status === 'string' ? record.status : 'completed',
      reason: uiText(
        '停止请求到达时该次分析已经结束。',
        'The analysis had already finished when the stop request arrived.',
      ),
    };
  }

  private async requestBackendCancellation(
    sessionId: string,
    runId: string,
  ): Promise<{status: string; reason?: string}> {
    const cancelUrl = buildAssistantApiV1Url(
      this.state.settings.backendUrl,
      `/${sessionId}/cancel`,
    );
    const response = await this.fetchBackend(cancelUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({runId}),
    });
    if (!response.ok) {
      // A run that finished just before the stop arrived is terminal, not a
      // failed stop. Reporting it as a failure told the user the stop did not
      // work and re-subscribed the SSE stream to a run that was already over.
      const terminal = await this.readTerminalCancellationConflict(response, runId);
      if (terminal) return terminal;
      throw new Error(`HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('status' in payload) ||
      typeof payload.status !== 'string' ||
      !('runId' in payload) ||
      payload.runId !== runId
    ) {
      throw new Error(
        uiText(
          '取消接口未返回匹配 runId 的终态',
          'The cancellation endpoint did not return a terminal state for the matching runId',
        ),
      );
    }
    return {
      status: payload.status,
      ...('reason' in payload && typeof payload.reason === 'string'
        ? {reason: payload.reason}
        : {}),
    };
  }

  private applyConfirmedCancellation(
    status: string,
    reason = 'Analysis cancelled by user',
  ): void {
    this.analysisCancellationPending = false;
    // The stream is already closed, so the backend's run_stopped receipts cannot arrive.
    const supplementRunId = this.runSupplementLedger.runId;
    if (status === 'cancelled' && supplementRunId) {
      this.dispatchRunSupplement({type: 'terminal', runId: supplementRunId, outcome: 'cancelled'});
    }
    this.setLoadingState(false);
    this.consumeRedirectIntent();
    if (status !== 'cancelled') {
      updateAISharedState({
        status: status === 'completed' ? 'completed' : 'error',
        currentPhase: '',
      });
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `停止请求到达时，分析状态已是 ${status}。`,
          `The analysis was already ${status} when the stop request arrived.`,
        ),
        timestamp: Date.now(),
      });
      this.saveCurrentSession();
      m.redraw();
      return;
    }

    this.handleSSEEvent('analysis_cancelled', {
      data: {
        reason,
        terminalRunStatus: 'cancelled',
      },
    });
    this.retireBackendAgentSession();
    this.saveCurrentSession();
    m.redraw();
  }

  private handleCancellationFailure(sessionId: string, error: unknown): void {
    this.analysisCancellationPending = false;
    // The stop did not take; the analysis may still be running, so do not
    // hand the composer back.
    this.abandonRedirectIntent();
    if (!this.state.agentSessionId?.trim()) {
      this.state.agentSessionId = null;
    }
    const detail = error instanceof Error ? error.message : String(error);
    this.addMessage({
      id: this.generateId(),
      role: 'assistant',
      content: uiText(
        `停止分析失败：${detail}。请重试。`,
        `Failed to stop the analysis: ${detail}. Try again.`,
      ),
      timestamp: Date.now(),
    });
    if (sessionId && this.state.agentSessionId === sessionId) {
      this.setLoadingState(true);
      updateAISharedState({
        status: 'analyzing',
        currentPhase: uiText('停止失败，请重试', 'Stop failed; try again'),
      });
      void this.listenToAgentSSE(sessionId, true);
    } else {
      this.setLoadingState(false);
      updateAISharedState({status: 'error', currentPhase: ''});
    }
    this.saveCurrentSession();
    m.redraw();
  }

  private cancelAgentSessionAndUpdate(
    sessionId: string,
    runId: string,
  ): Promise<void> {
    if (this.analysisCancellationRequest) {
      return this.analysisCancellationRequest;
    }
    const request = this.requestBackendCancellation(sessionId, runId)
      .then(({status, reason}) =>
        this.applyConfirmedCancellation(status, reason),
      )
      .catch((error: unknown) =>
        this.handleCancellationFailure(sessionId, error),
      )
      .finally(() => {
        this.analysisCancellationRequest = null;
      });
    this.analysisCancellationRequest = request;
    return request;
  }

  private focusChatInput(): void {
    setTimeout(() => {
      const textarea = document.getElementById(
        'ai-input',
      ) as HTMLTextAreaElement | null;
      textarea?.focus();
    }, 0);
  }

  /**
   * Stop the current analysis and hand the keyboard back to the user.
   *
   * This is the answer to watching the analysis go the wrong way: stop it and
   * say where it should go instead. Focus must not move until the backend
   * confirms the run is terminal, or the user would type against a live run.
   *
   * The wait cannot be a simple `await`: when the run id has not arrived yet,
   * `cancelAnalysis()` returns immediately and the cancellation completes
   * later through the request coordinator. So the intent is recorded here and
   * consumed by whichever path settles the run.
   */
  private async stopAndRedirectAnalysis(intent: RedirectIntent = {kind: 'focus'}): Promise<void> {
    this.redirectIntent ??= intent;
    await this.cancelAnalysis();
  }

  /**
   * Called from every terminal cancellation path. A run that was already
   * finished when the stop arrived is terminal too, so it also releases the
   * composer; only an outright stop failure leaves the analysis running.
   */
  private consumeRedirectIntent(): void {
    const intent = this.redirectIntent;
    if (!intent) return;
    this.redirectIntent = undefined;
    if (intent.kind === 'focus') {
      this.focusChatInput();
      return;
    }
    // Resubmit from a clean stack: the terminal path is still unwinding.
    setTimeout(() => void this.submitRestart(intent), 0);
  }

  /** The redirect will not happen, so a restart's one-shot action comes back. */
  private abandonRedirectIntent(): void {
    const intent = this.redirectIntent;
    this.redirectIntent = undefined;
    if (intent?.kind === 'restart') this.reopenRestart(intent.supplementKey);
  }

  private async submitRestart(restart: RestartRedirectIntent): Promise<void> {
    if (!(await this.sendMessage(restart))) this.reopenRestart(restart.supplementKey);
  }

  private reopenRestart(supplementKey: string): void {
    const entry = this.state.messages.find((msg) => msg.id === supplementKey)?.runSupplement;
    if (entry) this.dispatchRunSupplement({type: 'restart_marked', entry, consumed: false});
  }

  private cancelAnalysis(): Promise<void> {
    if (this.state.storyState.traceId === this.state.backendTraceId &&
        this.state.storyState.status === 'running' && this.storyController) return this.handleStoryCancel();
    if (this.isConversationExecutionActive()) {
      return this.cancelConversationAnalysis();
    }
    if (
      !this.activeAgentRequest &&
      !this.analysisCancellationPending &&
      this.state.storyState.status === 'running' &&
      this.state.storyState.analysisId &&
      this.state.storyState.analysisId !== this.state.agentSessionId
    ) {
      return this.handleStoryCancel();
    }
    if (this.analysisCancellationRequest) {
      return this.analysisCancellationRequest;
    }
    const waitingForRunIdentity =
      this.analysisRequestCoordinator.requestCancel();
    this.analysisCancellationPending = true;
    this.cancelSSEConnection();
    this.state.loadingPhase = uiText('正在停止分析…', 'Stopping analysis…');
    updateAISharedState({
      status: 'analyzing',
      currentPhase: uiText('正在停止分析', 'Stopping analysis'),
    });
    m.redraw();

    if (waitingForRunIdentity) return Promise.resolve();

    const sessionId = this.state.agentSessionId;
    const runId = this.state.agentRunId;
    return sessionId && runId
      ? this.cancelAgentSessionAndUpdate(sessionId, runId)
      : Promise.resolve();
  }

  /**
   * Listen to Agent SSE events from MasterOrchestrator
   * With automatic reconnection and exponential backoff.
   *
   * @param sessionId The agent session ID to stream from.
   * @param resumeFromLastEventId If true, preserve the current
   *   `sseLastEventId` so the backend replays events from that point.
   *   Used by transient state restore after Pop Out / Dock Back.
   */
  private async listenToAgentSSE(
    sessionId: string,
    resumeFromLastEventId: boolean = false,
  ): Promise<void> {
    if (this.state.agentSessionId !== sessionId) return;
    const runId = this.state.agentRunId;
    const traceId = this.state.backendTraceId;
    if (!runId || !traceId) return;
    const generation = this.storyGeneration;
    const apiUrl = buildAgentSseStreamUrl(
      this.state.settings.backendUrl,
      sessionId,
    );

    // Cancel any existing connection
    this.cancelSSEConnection();

    // Create new AbortController for this connection
    this.sseAbortController = new AbortController();
    const connection = this.sseAbortController;
    const signal = connection.signal;
    const isCurrent = () => this.sseAbortController === connection && !signal.aborted &&
      this.state.agentSessionId === sessionId && this.state.agentRunId === runId &&
      this.state.backendTraceId === traceId && this.storyGeneration === generation;

    // Mark as connecting
    this.state.sseConnectionState = 'connecting';
    this.state.sseRetryCount = 0;
    if (!resumeFromLastEventId) {
      this.state.sseLastEventId = null; // Reset for fresh connection; preserved across reconnects
    }
    m.redraw();

    // Main connection loop with retry logic
    let attemptedSessionRecovery = false;
    while (this.state.sseRetryCount <= this.state.sseMaxRetries) {
      try {
        // Check if aborted before attempting connection
        if (!isCurrent()) {
          if (DEBUG_AI_PANEL) console.log('[AIPanel] SSE connection aborted');
          return;
        }

        const response = await this.fetchBackend(
          apiUrl,
          buildAgentSseStreamInit(signal, this.state.sseLastEventId),
        );
        if (!isCurrent()) return;
        if (!response.ok) {
          if (response.status === 404 && !attemptedSessionRecovery) {
            attemptedSessionRecovery = true;
            const recovery = await this.tryRecoverMissingSseSession(sessionId, isCurrent);
            if (!isCurrent()) return;
            if (recovery === 'restored') {
              continue;
            }
            if (recovery === 'notRecoverable') {
              return;
            }
          }

          // P2-2: 4xx errors are not transient (bad request, not found, etc.) — don't retry
          if (response.status >= 400 && response.status < 500) {
            console.error(
              `[AIPanel] SSE got ${response.status} — not retryable, giving up`,
            );
            this.state.sseConnectionState = 'disconnected';
            if (this.state.storyState.runId === runId) {
              this.state.storyState.status = 'failed';
              this.state.storyState.lastError = `HTTP ${response.status}`;
            }
            this.setLoadingState(false);
            this.upsertSseStatusMessage(
              uiText(
                `后端连接失败：${response.status} ${response.statusText}`,
                `Backend connection failed: ${response.status} ${response.statusText}`,
              ),
            );
            m.redraw();
            return;
          }
          throw new Error(
            `Agent SSE connection failed: ${response.statusText}`,
          );
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error('No response body');
        }

        // A successful HTTP connection is not a recovered run: an immediate
        // EOF must still consume retry budget rather than reconnect forever.
        this.state.sseConnectionState = 'connected';
        this.state.sseLastEventTime = Date.now();
        if (DEBUG_AI_PANEL) console.log('[AIPanel] SSE connected successfully');
        m.redraw();

        const decoder = new TextDecoder();
        let buffer = '';
        // Persist event type across read chunks to handle large payloads
        // that may span multiple reader.read() calls
        let currentEventType = '';
        let pendingEventId: number | null = null;

        // Read loop
        while (true) {
          // Check if aborted
          if (!isCurrent()) {
            if (DEBUG_AI_PANEL) console.log('[AIPanel] SSE reader aborted');
            reader.releaseLock();
            return;
          }

          const {done, value} = await reader.read();
          if (!isCurrent()) { reader.releaseLock(); return; }
          if (done) {
            if (DEBUG_AI_PANEL) {
              console.log('[AIPanel] SSE stream ended normally');
            }
            reader.releaseLock();
            if (await this.checkSessionStatus(sessionId, signal, isCurrent)) return;
            if (!isCurrent()) return;
            throw new Error('Analysis stream ended before a confirmed terminal result');
          }

          buffer += decoder.decode(value, {stream: true});
          this.state.sseLastEventTime = Date.now();

          // Process complete SSE messages
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            if (line.startsWith(':')) continue; // Skip keep-alive comments

            if (line.startsWith('id:')) {
              // F3: Track last event sequence ID for replay on reconnect
              const id = parseInt(line.replace('id:', '').trim(), 10);
              if (!isNaN(id)) pendingEventId = id;
            } else if (line.startsWith('event:')) {
              currentEventType = line.replace('event:', '').trim();
            } else if (line.startsWith('data:')) {
              const dataStr = line.replace('data:', '').trim();
              if (dataStr) {
                try {
                  const data = JSON.parse(dataStr);
                  const eventType = currentEventType || data.type;
                  if (!isCurrent()) return;
                  if (!agentStreamEventMatchesScope({...data, type: eventType}, {sessionId, runId, traceId})) {
                    currentEventType = '';
                    pendingEventId = null;
                    continue;
                  }
                  if (pendingEventId !== null) this.state.sseLastEventId = pendingEventId;
                  pendingEventId = null;
                  if (!eventType) {
                    console.warn(
                      '[AIPanel] SSE event with no type, skipping:',
                      Object.keys(data),
                    );
                  } else {
                    if (eventType === 'end') {
                      if (await this.checkSessionStatus(sessionId, signal, isCurrent)) return;
                      if (!isCurrent()) return;
                      throw new Error('Terminal stream marker arrived without a terminal run result');
                    }
                    const observabilityUpdated =
                      this.applyAgentObservability(data);
                    if (observabilityUpdated) {
                      this.saveCurrentSession();
                      if (DEBUG_AI_PANEL) {
                        console.log(
                          '[AIPanel] Agent observability updated from SSE:',
                          {
                            eventType,
                            runId: this.state.agentRunId,
                            requestId: this.state.agentRequestId,
                            runSequence: this.state.agentRunSequence,
                          },
                        );
                      }
                    }
                    if (DEBUG_AI_PANEL) {
                      console.log('[AIPanel] Agent SSE event:', eventType);
                    }
                    this.handleSSEEvent(eventType, data);

                    if (isAgentSseTerminalEvent(eventType)) {
                      this.flushSessionSave();
                      this.cancelSSEConnection();
                      m.redraw();
                      return;
                    }
                  }
                } catch (e) {
                  if (!(e instanceof SyntaxError)) throw e;
                  console.error(
                    '[AIPanel] Failed to parse Agent SSE data:',
                    e,
                    dataStr.substring(0, 200),
                  );
                }
              }
              currentEventType = '';
            }
          }
        }
      } catch (e: any) {
        if (!isCurrent()) return;
        // Check if this was an intentional abort
        if (signal.aborted || e.name === 'AbortError') {
          if (DEBUG_AI_PANEL) {
            console.log('[AIPanel] SSE connection intentionally aborted');
          }
          this.state.sseConnectionState = 'disconnected';
          return;
        }

        console.error(
          '[AIPanel] Agent SSE error (attempt',
          this.state.sseRetryCount + 1,
          '):',
          e,
        );

        // Check if we have retries left
        if (this.state.sseRetryCount >= this.state.sseMaxRetries) {
          // Max retries exceeded - give up
          console.error('[AIPanel] SSE max retries exceeded, giving up');
          this.state.sseConnectionState = 'disconnected';
          if (this.state.storyState.runId === runId) {
            this.state.storyState.status = 'failed';
            this.state.storyState.lastError = e.message || 'Analysis stream unavailable';
          }
          this.setLoadingState(false);
          this.upsertSseStatusMessage(
            uiText(
              `后端连接失败：${e.message || 'Agent 后端连接中断'}\n\n已重试 ${this.state.sseMaxRetries} 次，请重新发起分析。`,
              `Backend connection failed: ${e.message || 'Agent backend connection interrupted'}\n\nRetried ${this.state.sseMaxRetries} times. Start the analysis again.`,
            ),
          );
          m.redraw();
          return;
        }

        // Schedule reconnection with exponential backoff
        this.state.sseRetryCount++;
        this.state.sseConnectionState = 'reconnecting';
        const delay = this.calculateBackoffDelay(this.state.sseRetryCount - 1);
        if (DEBUG_AI_PANEL) {
          console.log(
            `[AIPanel] SSE reconnecting in ${delay}ms (attempt ${this.state.sseRetryCount}/${this.state.sseMaxRetries})`,
          );
        }

        // Update UI to show reconnecting status
        this.upsertSseStatusMessage(
          uiText(
            `连接中断，正在重连…（第 ${this.state.sseRetryCount}/${this.state.sseMaxRetries} 次）`,
            `Connection interrupted; reconnecting… (${this.state.sseRetryCount}/${this.state.sseMaxRetries})`,
          ),
        );
        m.redraw();

        // Wait before retrying (unless aborted)
        await new Promise<void>((resolve) => {
          const timeoutId = setTimeout(resolve, delay);
          // If aborted during wait, clear timeout and resolve immediately
          const abortHandler = () => {
            clearTimeout(timeoutId);
            resolve();
          };
          signal.addEventListener('abort', abortHandler, {once: true});
        });

        if (!isCurrent()) {
          if (DEBUG_AI_PANEL) console.log('[AIPanel] SSE retry wait aborted');
          return;
        }

        // Check if analysis already completed while disconnected
        if (await this.checkSessionStatus(sessionId, signal, isCurrent)) {
          return;
        }
      }
    }
  }

  /**
   * Check backend session status after SSE reconnect.
   * If analysis already completed/failed during disconnect, finalize the UI.
   * Returns true if the session is terminal (no need to reconnect).
   */
  private async checkSessionStatus(
    sessionId: string,
    signal: AbortSignal,
    isCurrent: () => boolean = () => !signal.aborted,
  ): Promise<boolean> {
    const scope = {sessionId, runId: this.state.agentRunId ?? '', traceId: this.state.backendTraceId ?? ''};
    try {
      const statusUrl = buildAssistantApiV1Url(
        this.state.settings.backendUrl,
        `/${sessionId}/status`,
      );
      const res = await this.fetchBackend(statusUrl, {signal});
      if (!isCurrent()) return true;
      if (!res.ok) return false;
      const body = await res.json();
      if (!isCurrent()) return true;
      if (!agentStreamEventMatchesScope(body, scope)) return false;
      const status = body.status || body.state;
      if (
        status === 'completed' ||
        status === 'quota_exceeded' ||
        status === 'cancelled' ||
        status === 'failed'
      ) {
        if (DEBUG_AI_PANEL) {
          console.log(
            '[AIPanel] Session already',
            status,
            '— stopping SSE reconnect',
          );
        }
        this.state.sseConnectionState = 'disconnected';
        this.setLoadingState(false);
        updateAISharedState({
          status:
            status === 'failed'
              ? 'error'
              : status === 'cancelled'
                ? 'cancelled'
                : status === 'quota_exceeded'
                  ? 'quota_exceeded'
                  : body.result?.partial === true
                    ? 'partial'
                    : 'completed',
          currentPhase: '',
          ...(status === 'failed' ? {} : {lastAnalysisTime: Date.now()}),
        });
        // Remove reconnecting indicator if present
        const lastMsg = this.state.messages[this.state.messages.length - 1];
        if (
          lastMsg?.role === 'assistant' &&
          lastMsg.content.startsWith('\u{1F504}')
        ) {
          this.state.messages.pop();
        }
        const hasStoredResult = body.result && typeof body.result === 'object' &&
          !Array.isArray(body.result);
        if (!hasStoredResult && this.state.storyState.sessionId === sessionId) {
          this.state.storyState.status = status === 'cancelled' ? 'cancelled' : status === 'failed' ? 'failed' : 'partial';
          if (this.state.storyState.runId) this.storyController?.markTerminal(this.state.storyState.runId);
          this.consumeRedirectIntent();
        }
        if (status === 'failed' && !hasStoredResult) {
          this.addMessage({
            id: this.generateId(),
            role: 'assistant',
            content: uiText(
              '重连期间**分析失败**，请重试。',
              '**Analysis failed** while reconnecting. Please try again.',
            ),
            timestamp: Date.now(),
          });
        } else if (status === 'cancelled' && !hasStoredResult) {
          this.handleSSEEvent('analysis_cancelled', {
            type: 'analysis_cancelled',
            data: {
              reason:
                body.error ||
                uiText('重连期间分析已取消', 'Analysis cancelled while reconnecting'),
              terminalRunStatus: 'cancelled',
            },
            timestamp: Date.now(),
          });
        } else if (hasStoredResult) {
          this.handleSSEEvent('analysis_completed', {
            type: 'analysis_completed',
            architecture: 'agent-driven',
            data: {
              ...body.result,
              terminalRunStatus: status,
            },
            timestamp: Date.now(),
          });
        } else if (status === 'quota_exceeded') {
          this.addMessage({
            id: this.generateId(),
            role: 'assistant',
            content: uiText(
              '重连期间分析因**配额限制而停止**，可从已完成会话中查看部分结果。',
              '**Analysis stopped by quota limit** while reconnecting. The partial result is available from the completed session.',
            ),
            timestamp: Date.now(),
          });
        }
        this.flushSessionSave();
        m.redraw();
        return true;
      }
    } catch {
      // Status check failed — continue with reconnect attempt
    }
    return false;
  }

  private buildTeachingPipelineRequestContext(): {
    packageName?: string;
    visibleWindow?: {startTs: number; endTs: number};
    selectionContext?: Record<string, unknown>;
  } {
    const visibleSpan = this.trace?.timeline?.visibleWindow?.toTimeSpan?.();
    const visibleWindow = visibleSpan
      ? {
          startTs: Number(visibleSpan.start),
          endTs: Number(visibleSpan.end),
        }
      : undefined;
    const selection = this.trace?.selection?.selection;
    const sliceInfo = this.currentSliceCardInfo();
    const areaInfo = this.ownsSelectionCardContext() ? this.state.areaCardInfo : null;
    const selectionContext =
      selection?.kind === 'track_event'
        ? {
            kind: 'track_event',
            eventId: selection.eventId,
            ts: Number(selection.ts),
            dur: selection.dur !== undefined ? Number(selection.dur) : undefined,
            name: sliceInfo?.name,
            threadName: sliceInfo?.threadName,
            processName: sliceInfo?.processName,
          }
        : selection?.kind === 'area'
          ? {
              kind: 'area',
              startTs: Number(selection.start),
              endTs: Number(selection.end),
              durationMs: areaInfo?.durationMs,
            }
          : undefined;

    return {
      packageName: sliceInfo?.processName || undefined,
      visibleWindow,
      selectionContext,
    };
  }

  private buildTeachingPipelineMarkdown(
    result: TeachingPipelineResult,
    pinExecution?: TeachingPinExecutionResult,
  ): string {
    const content = teachingContent(result);
    const observedFlow = result.observedFlow;
    const detection = result.detection;
    const pipelineId = teachingPrimaryPipelineId(result);
    const renderingTypeId = teachingPrimaryRenderingTypeId(result);
    const lines: string[] = [
      uiText('## 🎓 渲染管线教学', '## 🎓 Rendering pipeline tutorial'),
      '',
      uiText('### 检测结果', '### Detection result'),
    ];
    if (!pipelineId) {
      lines.push(missingOutputPathMessage());
    } else if (renderingTypeId) {
      lines.push(
        uiText(
          `- **出图类型**：\`${renderingTypeId}\``,
          `- **Rendering type**: \`${renderingTypeId}\``,
        ),
        uiText(
          `- **检测子路径**：\`${pipelineId}\``,
          `- **Detected subpath**: \`${pipelineId}\``,
        ),
      );
    } else {
      lines.push(
        uiText(
          `- **管线类型**：\`${pipelineId}\``,
          `- **Pipeline type**: \`${pipelineId}\``,
        ),
      );
    }

    const subvariants = detection.subvariants || {};
    for (const [label, value] of [
      [uiText('Buffer 模式', 'Buffer mode'), subvariants.buffer_mode],
      [uiText('Flutter 引擎', 'Flutter engine'), subvariants.flutter_engine],
      [uiText('WebView 模式', 'WebView mode'), subvariants.webview_mode],
      [uiText('游戏引擎', 'Game engine'), subvariants.game_engine],
    ]) {
      if (value && value !== 'UNKNOWN' && value !== 'N/A') {
        lines.push(`- **${label}**: ${value}`);
      }
    }

    if (
      detection.renderingTypeCandidates &&
      detection.renderingTypeCandidates.length > 1
    ) {
      lines.push(
        uiText(
          `- **候选出图类型**：${detection.renderingTypeCandidates
            .slice(0, 5)
            .map(
              (candidate) =>
                `${candidate.id}（${formatTeachingConfidence(candidate.confidence)}）`,
            )
            .join('，')}`,
          `- **Rendering candidates**: ${detection.renderingTypeCandidates
            .slice(0, 5)
            .map(
              (candidate) =>
                `${candidate.id} (${formatTeachingConfidence(candidate.confidence)})`,
            )
            .join(', ')}`,
        ),
      );
    }
    if (detection.candidates && detection.candidates.length > 1) {
      const candidateLabel = renderingTypeId
        ? uiText('候选子路径', 'Subpath candidates')
        : uiText('候选类型', 'Type candidates');
      lines.push(
        `- **${candidateLabel}**: ${detection.candidates
          .slice(0, 5)
          .map(
            (candidate) =>
              `${candidate.id} (${formatTeachingConfidence(candidate.confidence)})`,
          )
          .join(', ')}`,
      );
    }
    if (
      detection.relatedRenderingTypes &&
      detection.relatedRenderingTypes.length > 0
    ) {
      lines.push(
        `${uiText('- **伴随出图类型**：', '- **Related rendering types**: ')}${detection.relatedRenderingTypes
          .slice(0, 5)
          .map(
            (candidate) =>
              `${candidate.id} (${formatTeachingConfidence(candidate.confidence)}; ${candidate.docPath})`,
          )
          .join(', ')}`,
      );
    }
    if (detection.features && detection.features.length > 0) {
      lines.push(
        `${uiText('- **伴随特性**：', '- **Related features**: ')}${detection.features
          .map((feature) => teachingFeatureName(feature))
          .join(', ')}`,
      );
    }

    lines.push(
      '',
      uiText('### 当前 Trace 实际链路', '### Observed trace flow'),
    );
    if (observedFlow?.context?.timeRange) {
      const {startTs, endTs, source} = observedFlow.context.timeRange;
      lines.push(
        uiText(
          `- **时间范围**：${formatTeachingNs(startTs)} ~ ${formatTeachingNs(endTs)} ns（${source}）`,
          `- **Time range**: ${formatTeachingNs(startTs)} ~ ${formatTeachingNs(endTs)} ns (${source})`,
        ),
      );
    }
    if (observedFlow?.context?.fallbackUsed) {
      lines.push(
        uiText(
          `- **上下文回退**：${observedFlow.context.fallbackUsed}`,
          `- **Context fallback**: ${observedFlow.context.fallbackUsed}`,
        ),
      );
    }
    lines.push(
      uiText(
        `- **观测泳道**：${observedFlow?.lanes?.length || 0}`,
        `- **Observed lanes**: ${observedFlow?.lanes?.length || 0}`,
      ),
    );
    lines.push(
      uiText(
        `- **实际事件**：${observedFlow?.events?.length || 0}`,
        `- **Observed events**: ${observedFlow?.events?.length || 0}`,
      ),
    );
    lines.push(
      uiText(
        `- **调度依赖**：${observedFlow?.dependencies?.length || 0}`,
        `- **Scheduling dependencies**: ${observedFlow?.dependencies?.length || 0}`,
      ),
    );
    lines.push(
      uiText(
        `- **关键任务 / 唤醒**：${observedFlow?.criticalTasks?.length || 0}`,
        `- **Critical task / Wakeup**: ${observedFlow?.criticalTasks?.length || 0}`,
      ),
    );
    if (observedFlow?.lanes?.length) {
      lines.push(
        '',
        uiText(
          '| 泳道 | 角色 | Trace 标识 | 置信度 | 证据 |',
          '| Lane | Role | Trace identifier | Confidence | Evidence |',
        ),
      );
      lines.push('|------|------|------------|--------|------|');
      for (const lane of observedFlow.lanes.slice(0, 12)) {
        const marker =
          lane.threadName || lane.processName || lane.layerName || '-';
        lines.push(
          `| ${lane.title || lane.id} | ${teachingEnumEvidenceLabel(lane.role)} | ${marker} | ${formatTeachingConfidence(lane.confidence)} | ${lane.evidenceSource || '-'} |`,
        );
      }
    }
    if (observedFlow?.dependencies?.length) {
      const lanesById = new Map(
        (observedFlow.lanes || []).map((lane) => [lane.id, lane]),
      );
      lines.push(
        '',
        uiText(
          '| 来源 | 关系 | 目标 | 证据 |',
          '| From | Relation | To | Evidence |',
        ),
      );
      lines.push('|------|----------|----|----------|');
      for (const dependency of observedFlow.dependencies.slice(0, 16)) {
        const from = lanesById.get(dependency.fromLaneId);
        const to = lanesById.get(dependency.toLaneId);
        lines.push(
          `| ${from?.title || dependency.fromLaneId} | ${teachingEnumEvidenceLabel(dependency.relation)} | ${to?.title || dependency.toLaneId} | ${dependency.evidenceSource || dependency.detail || '-'} |`,
        );
      }
    }
    if (observedFlow?.criticalTasks?.length) {
      lines.push(
        '',
        uiText(
          '| 类型 | 任务 | 唤醒方 | ts(ns) | dur | 证据 |',
          '| Kind | Task | Waker | ts(ns) | dur | Evidence |',
        ),
      );
      lines.push('|------|------|-------|--------|-----|----------|');
      for (const task of observedFlow.criticalTasks.slice(0, 16)) {
        const owner =
          [task.threadName, task.processName].filter(Boolean).join(' / ') ||
          task.name ||
          '-';
        const waker = task.waker
          ? [task.waker.threadName, task.waker.processName]
              .filter(Boolean)
              .join(' / ') ||
            task.waker.kind ||
            '-'
          : '-';
        lines.push(
          `| ${teachingEnumEvidenceLabel(task.kind)} | ${owner} | ${waker} | ${formatTeachingNs(task.ts)} | ${formatTeachingMs(task.durMs)} | ${task.evidenceSource || '-'} |`,
        );
      }
    }
    if (observedFlow?.events?.length) {
      lines.push(
        '',
        uiText(
          '| 阶段 | Slice | 线程 / 进程 | ts(ns) | dur |',
          '| Stage | Slice | Thread / Process | ts(ns) | dur |',
        ),
      );
      lines.push('|-------|-------|------------------|--------|-----|');
      for (const event of observedFlow.events.slice(0, 16)) {
        const owner =
          [event.threadName, event.processName].filter(Boolean).join(' / ') ||
          '-';
        lines.push(
          `| ${teachingEnumEvidenceLabel(event.stage)} | ${event.name} | ${owner} | ${formatTeachingNs(event.ts)} | ${formatTeachingMs(event.durMs)} |`,
        );
      }
    }
    if (observedFlow?.completeness?.missingSignals?.length) {
      lines.push(
        '',
        uiText('### 采集/观测缺口', '### Capture and observation gaps'),
      );
      for (const missing of observedFlow.completeness.missingSignals) {
        lines.push(`- ${missing}`);
      }
    }

    if (content) {
      lines.push(
        '',
        '---',
        '',
        `### ${content.title}`,
        '',
        content.summary || '',
      );
      if (content.threadRoles?.length) {
        lines.push(
          '',
          uiText('#### 关键线程角色', '#### Key thread roles'),
          '',
          uiText(
            '| 线程 | 职责 | Trace 标签 |',
            '| Thread | Responsibility | Trace label |',
          ),
        );
        lines.push('|------|------|------------|');
        for (const role of content.threadRoles) {
          lines.push(
            `| ${role.thread} | ${role.responsibility} | ${role.traceTag || '-'} |`,
          );
        }
      }
      if (content.keySlices?.length) {
        lines.push(
          '',
          uiText('#### 关键 Slice', '#### Key slices'),
          `\`${content.keySlices.join('`, `')}\``,
        );
      }
      const firstMermaid = content.mermaidBlocks?.[0];
      if (firstMermaid !== undefined) {
        lines.push(
          '',
          uiText('#### 时序图', '#### Sequence diagram'),
          '',
          '```mermaid',
        );
        lines.push(firstMermaid);
        lines.push('```');
      }
    }

    const traceWarnings =
      detection.trace_requirements_missing ||
      detection.traceRequirementsMissing ||
      [];
    if (traceWarnings.length > 0) {
      lines.push('', uiText('### 采集建议', '### Capture recommendations'));
      for (const hint of traceWarnings) lines.push(`- ${hint}`);
    }
    if (result.warnings?.length) {
      lines.push('', uiText('### 教学结果提示', '### Tutorial result notes'));
      for (const warning of result.warnings.slice(0, 20)) {
        lines.push(
          `- [${warning.severity || 'info'}] ${warning.message || warning.code || 'warning'}`,
        );
      }
    }
    if (pinExecution) {
      lines.push('', uiText('### Pin 执行结果', '### Pin execution result'));
      lines.push(
        uiText(
          `- 已固定：${pinExecution.count}`,
          `- Pinned: ${pinExecution.count}`,
        ),
      );
      lines.push(
        uiText(
          `- 未命中/跳过：${pinExecution.skipped}`,
          `- Not matched/skipped: ${pinExecution.skipped}`,
        ),
      );
      lines.push(
        uiText(
          `- 失败：${pinExecution.failed}`,
          `- Failed: ${pinExecution.failed}`,
        ),
      );
      if (pinExecution.missingPatterns?.length > 0) {
        lines.push(
          uiText(
            `- 未命中的 pattern：${pinExecution.missingPatterns.join(', ')}`,
            `- Unmatched patterns: ${pinExecution.missingPatterns.join(', ')}`,
          ),
        );
      }
      if (pinExecution.pinnedTrackNames?.length > 0) {
        lines.push(
          uiText(
            `- 已固定的轨道：${pinExecution.pinnedTrackNames.join(', ')}`,
            `- Pinned tracks: ${pinExecution.pinnedTrackNames.join(', ')}`,
          ),
        );
      }
    }

    return lines.join('\n');
  }

  private buildTeachingPinInstructions(
    result: TeachingPipelineResult,
  ): TeachingPinInstruction[] {
    const merged: TeachingPinInstruction[] = [];
    const seen = new Set<string>();
    const addInstruction = (instruction: TeachingPinInstruction | null) => {
      if (!instruction) return;
      const key = [
        instruction.matchBy,
        instruction.pattern,
        instruction.mainThreadOnly ? 'main' : '',
        instruction.activeProcessNames?.join(',') || '',
      ].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(instruction);
    };

    for (const instruction of result.pinInstructions || []) {
      addInstruction(instruction);
    }
    for (const [index, hint] of (
      result.pinPlan?.expectedTrackHints || []
    ).entries()) {
      addInstruction(this.pinInstructionFromTrackHint(hint, index));
    }

    return merged.sort((a, b) => a.priority - b.priority);
  }

  private pinInstructionFromTrackHint(
    hint: TeachingTrackHint,
    index: number,
  ): TeachingPinInstruction | null {
    const rawPattern =
      hint.pattern || hint.threadName || hint.processName || hint.layerName;
    if (!rawPattern) return null;

    const label =
      hint.threadName || hint.processName || hint.layerName || rawPattern;
    const instruction: TeachingPinInstruction = {
      pattern: rawPattern,
      matchBy: 'name',
      priority: 1000 + index,
      reason: `Observed lane: ${label}`,
    };

    if (hint.matchBy === 'uri') {
      instruction.matchBy = 'uri';
    } else if (hint.matchBy === 'process') {
      instruction.matchBy = 'path';
      instruction.pattern = escapeTeachingRegex(hint.processName || rawPattern);
    } else if (hint.matchBy === 'layer') {
      instruction.matchBy = 'path';
      instruction.pattern = escapeTeachingRegex(hint.layerName || rawPattern);
    } else if (hint.matchBy === 'thread') {
      instruction.matchBy = 'name';
      instruction.pattern = `^${escapeTeachingRegex(hint.threadName || rawPattern)}$`;
    } else if (hint.matchBy === 'slice' || hint.matchBy === 'name') {
      instruction.matchBy = 'name';
    }

    if (hint.mainThreadOnly !== undefined) {
      instruction.mainThreadOnly = hint.mainThreadOnly;
    }
    if (hint.processName) {
      instruction.smartPin = true;
      instruction.activeProcessNames = [hint.processName];
    }
    return instruction;
  }

  /**
   * Handle /teaching-pipeline command
   * Detects the rendering pipeline type and shows educational content
   */
  private async handleTeachingPipelineCommand() {
    if (!this.state.backendTraceId) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '⚠️ **无法执行管线检测**\n\n请先确保 Trace 已上传到后端。',
          '⚠️ **Pipeline detection cannot run**\n\nMake sure the trace has been uploaded to the backend.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    this.setLoadingState(true);
    m.redraw();

    if (DEBUG_AI_PANEL) {
      console.log(
        '[AIPanel] Teaching pipeline request with traceId:',
        this.state.backendTraceId,
      );
    }

    try {
      const requestContext = this.buildTeachingPipelineRequestContext();
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(
          this.state.settings.backendUrl,
          '/teaching/pipeline',
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            traceId: this.state.backendTraceId,
            outputLanguage: uiOutputLanguage(),
            ...requestContext,
          }),
        },
      );

      if (!response.ok) {
        // Try to parse error details from response body
        try {
          const errorData = await response.json();
          console.error(
            '[AIPanel] Teaching pipeline error response:',
            errorData,
          );
          throw new Error(
            errorData.error ||
              `HTTP ${response.status}: ${response.statusText}`,
          );
        } catch (parseErr) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
      }

      const data = (await response.json()) as TeachingPipelineResult & {
        error?: string;
      };
      if (!data.success) {
        throw new Error(
          data.error || uiText('管线检测失败', 'Pipeline detection failed'),
        );
      }

      const pinInstructions = this.buildTeachingPinInstructions(data);
      const activeRenderingProcesses = data.activeRenderingProcesses || [];
      let pinExecution: TeachingPinExecutionResult | undefined;
      if (pinInstructions.length > 0 && this.trace) {
        pinExecution = await this.pinTracksFromInstructions(
          pinInstructions,
          activeRenderingProcesses,
        );
      }

      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: this.buildTeachingPipelineMarkdown(data, pinExecution),
        timestamp: Date.now(),
        teachingPipeline: data,
        teachingPinExecution: pinExecution,
      });
    } catch (error: any) {
      console.error('[AIPanel] Teaching pipeline error:', error);
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `❌ **管线检测失败**\n\n${error.message || '未知错误'}`,
          `❌ **Pipeline detection failed**\n\n${error.message || 'Unknown error'}`,
        ),
        timestamp: Date.now(),
      });
    }

    this.setLoadingState(false);
    m.redraw();
  }

  // Scene reconstruction constants (SCENE_DISPLAY_NAMES / SCENE_PIN_MAPPING /
  // SCENE_THRESHOLDS and rating helpers) live in ./scene_constants.ts.
  // AIPanel consumes them only indirectly through story_controller.ts.

  // =============================================================================
  // Scene Reconstruction (delegates to StoryController)
  // =============================================================================
  // Controller logic lives in ./story_controller.ts; AIPanel keeps only the
  // thin command-dispatch wrapper below.

  private storyController: StoryController | null = null;
  private storyStartFlight: Promise<void> | null = null;
  private storyGeneration = 0;

  private getOrCreateStoryController(): StoryController {
    if (!this.storyController || this.storyController.isDisposed()) {
      const ctx: StoryControllerContext = {
        getBackendTraceId: () => this.state.backendTraceId,
        getBackendUrl: () => this.state.settings.backendUrl,
        fetchBackend: (url, opts) => this.fetchBackend(url, opts),
      };
      this.storyController = new StoryController(ctx);
    }
    return this.storyController;
  }

  /**
   * Trigger a preview check for scene reconstruction. Called when the Story
   * tab opens with a loaded trace, or when the user explicitly asks for
   * /scene. Hits POST /scene-reconstruct/preview which returns in sub-second
   * for small traces (or ~5-10s for GB-scale files while hashing).
   */
  private async handleStoryPreview() {
    const traceId = this.state.backendTraceId;
    const generation = this.storyGeneration;
    const runId = this.state.agentRunId;
    const isCurrent = () => generation === this.storyGeneration && traceId === this.state.backendTraceId &&
      runId === this.state.agentRunId && !this.state.storyState.traceId;
    if (!traceId || !isCurrent()) return;
    if (this.state.storyState.status === 'previewing') return; // dedupe

    this.state.storyState.status = 'previewing';
    this.state.storyState.lastError = null;
    this.state.storyState.preview = null;
    this.state.storyState.cachedReport = null;
    m.redraw();

    try {
      const ctrl = this.getOrCreateStoryController();
      const preview = await ctrl.preview(traceId);
      if (ctrl.isDisposed() || !isCurrent()) return;
      this.state.storyState.preview = preview;

      if (preview.cached) {
        // Cache hit — auto-load the full report for instant display.
        this.state.storyState.status = 'preview_cached';
        m.redraw();
        try {
          const report = await ctrl.loadReport(preview.cached.reportId);
          if (ctrl.isDisposed() || !isCurrent()) return;
          this.state.storyState.cachedReport = report;
          this.state.storyState.status = 'completed';

          // Rebuild track overlays from the cached envelopes so the
          // timeline looks the same as a fresh run.
          this.replayOverlaysFromReport(
            report,
            () => !ctrl.isDisposed() && isCurrent(),
          );

          // Sync detected scenes for the navigation bar.
          if (Array.isArray(report.displayedScenes)) {
            this.state.detectedScenes = report.displayedScenes.map(
              (s: any) => ({
                type: s.sceneType,
                startTs: s.startTs,
                endTs: s.endTs,
                durationMs: s.durationMs,
                appPackage: s.processName,
                metadata: s.metadata,
              }),
            );
          }
        } catch (loadErr: any) {
          if (!isCurrent()) return;
          if (loadErr instanceof StoryControllerInvalidatedError) throw loadErr;
          // Cached report failed to load (expired between preview and load?).
          // Degrade to cold path so the user can still run fresh.
          console.warn(
            '[AIPanel] Cached report load failed, falling back to cold path:',
            loadErr,
          );
          this.state.storyState.status = 'preview_cold';
        }
      } else {
        this.state.storyState.status = 'preview_cold';
      }
    } catch (err: any) {
      if (!isCurrent()) return;
      if (err instanceof StoryControllerInvalidatedError) return;
      this.state.storyState.status = 'failed';
      this.state.storyState.lastError =
        err?.message ?? uiText('预览失败', 'Preview failed');
    }
    m.redraw();
  }

  /**
   * One-click shared Agent run. Only explicit rerun replaces a completed Story.
   */
  private handleStoryConfirm(opts?: {forceRefresh?: boolean}): Promise<void> {
    if (this.storyStartFlight) return this.storyStartFlight;
    const traceId = this.state.backendTraceId;
    if (!traceId) return Promise.resolve();
    if (this.isAiDisabled()) {
      this.state.storyState.status = 'failed';
      this.state.storyState.lastError = this.aiDisabledReason();
      m.redraw();
      return Promise.resolve();
    }
    if (this.state.storyState.traceId === traceId &&
        this.state.storyState.status !== 'idle' && !opts?.forceRefresh) return Promise.resolve();
    if (this.state.isLoading) return Promise.resolve();
    const generation = ++this.storyGeneration;
    const isCurrent = () => generation === this.storyGeneration && this.state.backendTraceId === traceId;
    const request = this.analysisRequestCoordinator.begin();
    this.activeAgentRequest = request;
    const ctrl = this.getOrCreateStoryController();
    const providerId = this.serverStatus.activeProvider?.id;
    this.state.storyState = {...createStoryPanelState(), traceId, status: 'running'};
    this.state.detectedScenes = [];
    if (this.trace) cleanupOverlayTracks(this.trace, 'scene_canonical');
    this.setLoadingState(true);
    this.state.completionHandled = false;
    this.state.displayedSkillProgress.clear();
    this.resetStreamingFlow();
    this.resetStreamingAnswer();
    m.redraw();
    const flight = (async () => {
      try {
        const receipt = await ctrl.start({providerId, forceRefresh: opts?.forceRefresh});
        if (!isCurrent() || ctrl.isDisposed() || this.analysisRequestCoordinator.disposition(request) !== 'active') {
          await ctrl.cancel().catch(() => {});
          return;
        }
        this.state.storyState = {...this.state.storyState, ...receipt, status: 'running', lastError: receipt.cancellationError ?? null};
        this.state.agentSessionId = receipt.sessionId;
        this.state.agentRunId = receipt.runId;
        this.analysisRequestCoordinator.finish(request);
        this.saveCurrentSession();
        await this.listenToAgentSSE(receipt.sessionId);
      } catch (error) {
        if (!isCurrent() || ctrl.isDisposed()) return;
        if (error instanceof StoryControllerCancelledError) {
          this.state.storyState.status = 'cancelled';
          this.state.storyState.timelineTerminal = true;
          this.consumeRedirectIntent();
        } else if (!(error instanceof StoryControllerInvalidatedError)) {
          this.state.storyState.status = 'failed';
          this.state.storyState.lastError = error instanceof Error ? error.message : String(error);
        }
      } finally {
        if (this.activeAgentRequest === request) this.activeAgentRequest = undefined;
        this.analysisRequestCoordinator.finish(request);
        if (isCurrent()) {
          this.storyStartFlight = null;
          if (this.state.storyState.status !== 'running') this.setLoadingState(false);
          m.redraw();
        }
      }
    })();
    this.storyStartFlight = flight;
    return flight;
  }

  /**
   * Cancel an in-flight pipeline run.
   */
  private async handleStoryCancel(): Promise<void> {
    const controller = this.storyController;
    if (!this.state.storyState.traceId || !controller) {
      if ((this.activeAgentRequest && this.analysisRequestCoordinator.disposition(this.activeAgentRequest) !== 'stale') ||
          (this.state.storyState.analysisId === this.state.agentSessionId && this.state.agentRunId)) {
        await this.cancelAnalysis();
      } else {
        this.state.storyState.lastError = uiText('无法停止：历史场景缺少匹配的运行标识。',
          'Cannot stop: this historical scene is missing its matching run identity.');
        m.redraw();
      }
      return;
    }
    const generation = this.storyGeneration;
    const traceId = this.state.backendTraceId;
    const runId = this.state.storyState.runId;
    const sessionId = this.state.storyState.sessionId;
    const isCurrent = () => generation === this.storyGeneration && traceId === this.state.backendTraceId &&
      runId === this.state.storyState.runId && sessionId === this.state.storyState.sessionId &&
      (!runId || runId === this.state.agentRunId);
    this.state.loadingPhase = uiText('正在停止分析…', 'Stopping analysis…');
    try {
      const result = await controller.cancel();
      if (!isCurrent()) return;
      if (result?.status === 'cancelled') {
        this.state.storyState.status = 'cancelled';
        this.cancelSSEConnection();
        this.setLoadingState(false);
        this.consumeRedirectIntent();
      } else if (result && this.state.storyState.sessionId) {
        if (['completed', 'failed', 'quota_exceeded'].includes(result.status)) this.consumeRedirectIntent();
        await this.listenToAgentSSE(this.state.storyState.sessionId, true);
      }
    } catch (error) {
      if (!isCurrent()) return;
      this.state.storyState.lastError = error instanceof Error ? error.message : String(error);
    }
    m.redraw();
  }

  /**
   * Handle /scene command — delegates to StoryController and mirrors the
   * lifecycle into storyState so the Story view can show running/completed.
   *
   * The request receipt binds the same ordinary analysis stream used by Chat.
   */
  private async handleSceneReconstructCommand() {
    // Open and start once; reopening attaches to the existing run/result.
    this.state.showStorySidebar = true;
    this.state.showSessionSidebar = false;
    if (this.state.storyState.traceId !== this.state.backendTraceId) {
      this.storyController?.dispose();
      this.storyController = null;
      this.state.storyState = createStoryPanelState();
    }
    void this.handleStoryConfirm();
    m.redraw();
  }

  private renderStorySidebar(): m.Children {
    return m('aside.ai-story-sidebar', [
      m('div.ai-story-sidebar-header', [
        m('i.pf-icon', 'movie'),
        m('span', uiText('场景故事', 'Story')),
        m(
          'button.ai-story-sidebar-close',
          {
            onclick: () => {
              this.state.showStorySidebar = false;
              m.redraw();
            },
            title: uiText('隐藏 Story', 'Hide Story'),
          },
          m('i.pf-icon', 'close'),
        ),
      ]),
      m('div.ai-story-sidebar-body', this.renderStoryBody()),
    ]);
  }

  /**
   * Render the Story Panel body — a state-machine-driven view that walks
   * the user through preview → confirm → pipeline → results, all inline.
   */
  private renderStoryBody(): m.Children {
    const hasTrace = !!this.state.backendTraceId;
    const s = this.state.storyState;


    return m('div.ai-story-body', [
      m(
        'h2',
        {style: 'margin: 0 0 8px 0;'},
        uiText('🎬 场景还原', '🎬 Scene Story'),
      ),
      m(
        'p',
        {style: 'color: var(--chat-text-secondary); margin: 0 0 16px 0;'},
        uiText(
          '根据 Trace 证据还原每段用户操作、设备状态和应用响应；证据不足的部分保留为未知。',
          'Reconstruct user actions, device states, and application responses for each interval from trace evidence; keep unsupported details unknown.',
        ),
      ),

      !hasTrace
        ? m(
            'div.ai-story-card.ai-story-card--warn',
            uiText(
              '⚠ 请先把 Trace 上传到后端（打开文件后自动完成）',
              '⚠ Upload the trace to the backend first (this happens automatically after opening a file).',
            ),
          )
        : null,

      s.status === 'previewing'
        ? m(
            'div.ai-story-card.ai-story-card--info',
            uiText(
              '⏳ 正在检查缓存与估算成本...',
              '⏳ Checking cache and estimating cost...',
            ),
          )
        : null,

      s.status === 'preview_cached'
        ? m(
            'div.ai-story-card.ai-story-card--success',
            uiText(
              '✅ 发现历史缓存报告，正在加载...',
              '✅ Cached report found; loading...',
            ),
          )
        : null,

      // Preview: cold path — show estimate + confirm button.
      s.status === 'preview_cold' && s.preview
        ? m('div.ai-story-card.ai-story-card--cold-preview', [
            m(
              'div.ai-story-cold-preview-title',
              uiText('预估分析成本', 'Estimated analysis cost'),
            ),
            m('div.ai-story-cold-preview-metrics', [
              this.renderEstimateMetric(
                `${s.preview.estimate.expectedScenes}`,
                uiText('预估场景数', 'Estimated scenes'),
              ),
              this.renderEstimateMetric(
                `~${s.preview.estimate.etaSec}s`,
                uiText('预估耗时', 'Estimated time'),
              ),
              this.renderEstimateMetric(
                `$${s.preview.estimate.estimatedUsd}`,
                uiText('预估费用', 'Estimated cost'),
              ),
            ]),
            s.preview.estimate.confidence === 'low'
              ? m(
                  'div.ai-story-hint',
                  uiText(
                    '* 预估基于启发式公式，实际可能有所偏差',
                    '* This heuristic estimate may differ from actual usage.',
                  ),
                )
              : null,
            m('div.ai-story-cold-preview-actions', [
              m(
                'button.ai-story-btn-primary',
                {
                  onclick: () => this.handleStoryConfirm(),
                },
                uiText('▶ 开始分析', '▶ Start analysis'),
              ),
              m(
                'button.ai-story-btn-secondary',
                {
                  onclick: () => {
                    this.state.storyState = createStoryPanelState();
                    m.redraw();
                  },
                },
                uiText('取消', 'Cancel'),
              ),
            ]),
          ])
        : null,

      s.status === 'running'
        ? m('div.ai-story-card.ai-story-card--info', [
            s.lastError ? m('p', s.lastError) : null,
            m(
              'div',
              {style: 'margin-bottom: 8px;'},
              uiText(
                '🎬 场景还原进行中...',
                '🎬 Scene reconstruction in progress...',
              ),
            ),
            m(
              'div',
              {style: 'font-size: 13px; color: var(--chat-text-secondary);'},
              uiText(
                '进度消息同步显示在 Chat 视图中。',
                'Progress is also shown in the Chat view.',
              ),
            ),
            m(
              'button.ai-story-btn-ghost-danger',
              {
                onclick: () => this.handleStoryCancel(),
              },
              uiText('取消分析', 'Cancel analysis'),
            ),
          ])
        : null,

      s.status === 'selection_ready'
        ? m('div.ai-story-card.ai-story-card--cold-preview', [
            m(
              'div.ai-story-cold-preview-title',
              uiText('选择智能分析范围', 'Choose Smart analysis scope'),
            ),
            m(
              'div',
              {
                style:
                  'font-size: 13px; color: var(--chat-text-secondary); margin-bottom: 12px;',
              },
              uiText(
                `已识别 ${this.getSmartPreviewScenes().length} 个场景。选择后才会开始深钻分析。`,
                `${this.getSmartPreviewScenes().length} scenes detected. Deep analysis starts after you choose a scope.`,
              ),
            ),
            this.renderSmartSelectionButtons('story'),
          ])
        : null,

      s.timeline || ['completed', 'partial', 'cancelled'].includes(s.status) ? this.renderStoryCompleted() : null,

      s.status === 'failed'
        ? m('div.ai-story-card.ai-story-card--error', [
            m(
              'div',
              `❌ ${s.lastError || uiText('场景还原失败', 'Scene reconstruction failed')}`,
            ),
            m(
              'button.ai-story-btn-retry',
              {
                onclick: () => this.handleStoryPreview(),
              },
              uiText('重试', 'Retry'),
            ),
          ])
        : null,
    ]);
  }

  private renderEstimateMetric(value: string, label: string): m.Children {
    return m('div', [
      m('div.ai-story-estimate-metric-value', value),
      m('div.ai-story-estimate-metric-label', label),
    ]);
  }

  /**
   * Render the completed state — either a cached report inline or a
   * "done, check Chat" banner.
   */
  private renderCanonicalStory(): m.Children {
    const story = this.state.storyState;
    const timeline = story.timeline!;
    const title = story.status === 'cancelled' ? uiText('已取消，保留已有结果', 'Cancelled; available results retained')
      : story.status === 'failed' ? uiText('分析失败，保留已有结果', 'Analysis failed; available results retained')
      : story.status === 'running' ? uiText('正在还原场景', 'Reconstructing scenes')
      : uiText('部分场景还原', 'Partial scene reconstruction');
    return m('section.ai-story-scenes-table', [
      m('h3', title),
      m('p', uiText('叙述尚未核验；事实检查通过不代表整段解释正确。',
        'Narratives remain unverified; passing factual checks does not certify an interpretation.')),
      m('small', `Revision ${timeline.revision}`),
      m('table', [
        m('thead', m('tr', [uiText('时间', 'Time'), uiText('用户操作', 'User action'),
          uiText('设备状态', 'Device state'), uiText('应用响应', 'App response'), uiText('依据', 'Evidence')]
          .map(label => m('th', label)))),
        m('tbody', timeline.segments.map(item => {
          const segment = item.segment;
          const offsetSec = Number(BigInt(segment.startNs) - BigInt(this.trace?.traceInfo.start ?? 0n)) / 1e9;
          const durationMs = Number(BigInt(segment.endNs) - BigInt(segment.startNs)) / 1e6;
          return m('tr', {key: segment.id}, [
            m('td', m('button.ai-story-btn-ghost-accent', {onclick: () => this.trace?.scrollTo({time: {
              start: Time.fromRaw(BigInt(segment.startNs)), end: Time.fromRaw(BigInt(segment.endNs)), behavior: 'focus',
            }})}, `${offsetSec.toFixed(3)}s · ${durationMs.toFixed(2)}ms`)),
            m('td', segment.userAction), m('td', segment.deviceState), m('td', segment.appResponse),
            m('td', m('details', [m('summary', item.checks.some(check => check.status === 'contradicted')
              ? uiText('有矛盾', 'Contradiction') : uiText('未核验', 'Unverified')),
              m('div', segment.object.key),
              ...item.checks.map(check => m('div', `${check.predicate}: ${check.status}`)),
              ...segment.evidenceRefs.map(ref => m('div',
                `${ref.evidenceRefId ?? ref.artifactId ?? ref.sourceToolCallId} · row ${ref.rowIndex}${ref.column ? ` · ${ref.column}` : ''}`)),
              ...item.diagnostics.map(diagnostic => m('div', diagnostic.detail || diagnostic.code)),
            ])),
          ]);
        })),
      ]),
      ...timeline.unresolved.map(item => m('p', item)),
      m('p', uiText('采集完整性未知。', 'Capture completeness is unknown.')),
      story.reportUrl ? m('a', {href: story.reportUrl, target: '_blank', rel: 'noopener noreferrer'}, uiText('查看报告', 'Open report')) : null,
      m('button.ai-story-btn-ghost-accent', {disabled: story.status === 'running',
        onclick: () => this.handleStoryConfirm({forceRefresh: true})}, uiText('重新分析', 'Analyze again')),
    ]);
  }

  private renderStoryCompleted(): m.Children {
    // A timeline with no committed segment is not a reconstruction; do not show an empty table as a result.
    if (this.state.storyState.timeline?.segments.length) return this.renderCanonicalStory();
    if (this.state.storyState.traceId) return m('p', this.state.storyState.status === 'cancelled'
      ? uiText('已取消，尚无可显示的场景。', 'Cancelled; no scene timeline is available yet.')
      : uiText('分析已结束，未提交有效场景时间线；还原不完整。', 'Analysis ended without a valid scene timeline; reconstruction is incomplete.'));
    const report = this.state.storyState.cachedReport;
    const scenes: any[] = report?.displayedScenes ?? [];

    return m('div', [
      m('div.ai-story-card.ai-story-card--success', [
        report
          ? m('div', [
              m(
                'div',
                {style: 'font-weight: 600; margin-bottom: 4px;'},
                uiText(
                  `✅ 场景还原完成 — ${scenes.length} 个场景`,
                  `✅ Scene reconstruction complete — ${scenes.length} scenes`,
                ),
              ),
              report.summary
                ? m(
                    'div',
                    {
                      style:
                        'margin-top: 8px; font-size: 14px; line-height: 1.6;',
                    },
                    report.summary,
                  )
                : null,
              report.cachePolicy === 'disk_7d'
                ? m(
                    'div',
                    {
                      style:
                        'margin-top: 8px; font-size: 12px; color: var(--chat-text-secondary);',
                    },
                    uiText(
                      `来自缓存（${new Date(report.createdAt).toLocaleString('zh-CN')}）`,
                      `From cache (${new Date(report.createdAt).toLocaleString('en-US')})`,
                    ),
                  )
                : null,
            ])
          : uiText(
              '✅ 场景还原完成。切换到对话视图查看完整结果。',
              '✅ Scene reconstruction complete. Switch to Chat for the full result.',
            ),
      ]),

      scenes.length > 0
        ? m('div.ai-story-scenes-table', [
            m('table', [
              m(
                'thead',
                m(
                  'tr',
                  [
                    '#',
                    uiText('类型', 'Type'),
                    uiText('时长', 'Duration'),
                    uiText('应用/进程', 'App/Process'),
                    uiText('状态', 'Status'),
                  ].map((h) => m('th', h)),
                ),
              ),
              m(
                'tbody',
                scenes.map((scene: any, i: number) => {
                  const displayName = getSceneDisplayName(
                    scene.sceneType,
                    scene.label,
                  );
                  const dur =
                    scene.durationMs >= 1000
                      ? `${(scene.durationMs / 1000).toFixed(2)}s`
                      : `${Math.round(scene.durationMs)}ms`;
                  const severity =
                    scene.severity === 'bad'
                      ? '🔴'
                      : scene.severity === 'warning'
                        ? '🟡'
                        : scene.severity === 'good'
                          ? '🟢'
                          : '⚪';
                  const stateClass =
                    scene.analysisState === 'completed'
                      ? 'ai-story-scene-state--completed'
                      : scene.analysisState === 'failed'
                        ? 'ai-story-scene-state--failed'
                        : 'ai-story-scene-state--pending';
                  return m(
                    'tr',
                    {
                      key: scene.id,
                      title: uiText(
                        `点击跳转到 ${scene.startTs}`,
                        `Jump to ${scene.startTs}`,
                      ),
                    },
                    [
                      m('td.col-index', `${i + 1}`),
                      m('td.col-type', `${severity} ${displayName}`),
                      m('td.col-duration', dur),
                      m('td.col-process', scene.processName ?? '-'),
                      m(
                        'td',
                        m(
                          `span.ai-story-scene-state.${stateClass}`,
                          scene.analysisState ?? 'not_planned',
                        ),
                      ),
                    ],
                  );
                }),
              ),
            ]),
          ])
        : null,

      m(
        'button.ai-story-btn-ghost-accent',
        {
          onclick: () => {
            // Do NOT reset to idle — that re-triggers handleStoryPreview()
            // which hits the cache again and shows the same old result.
            this.state.storyState.cachedReport = null;
            this.state.storyState.preview = null;
            this.handleStoryConfirm({forceRefresh: true});
          },
        },
        uiText('重新分析', 'Analyze again'),
      ),
    ]);
  }

  /**
   * Replay track overlays from a cached SceneReport's envelopes.
   * Called on cache-hit so the timeline looks the same as a fresh run.
   */
  private replayOverlaysFromReport(
    report: any,
    isCurrent: () => boolean = () => true,
  ): void {
    if (this.state.storyState.timeline || report?.sceneTimeline) return;
    if (!Array.isArray(report?.cachedDataEnvelopes)) return;
    const trace = this.trace;
    if (!trace) return;

    for (const envelope of report.cachedDataEnvelopes) {
      if (
        !envelope?.meta?.stepId ||
        !envelope?.data?.columns ||
        !envelope?.data?.rows
      ) {
        continue;
      }
      const overlayId = STEP_TO_OVERLAY.get(envelope.meta.stepId);
      if (overlayId) {
        createOverlayTrack(
          trace,
          overlayId,
          envelope.data.columns,
          envelope.data.rows,
          isCurrent,
        ).catch((err: Error) =>
          console.warn('[AIPanel] Cached overlay creation failed:', err),
        );
      }
    }
  }

  /**
   * Update an existing message by ID
   */
  private updateMessage(
    messageId: string,
    updates: Partial<Message>,
    options: {persist?: boolean} = {},
  ) {
    const index = this.state.messages.findIndex((m) => m.id === messageId);
    const message = this.state.messages[index];
    if (message) {
      this.state.messages[index] = {
        ...message,
        ...updates,
      };
      if (options.persist !== false) {
        this.saveHistory();
        this.saveCurrentSession();
      }
    }
  }

  // =============================================================================
  // Quick Scene Detection (for navigation bar)
  // =============================================================================

  /**
   * Perform quick scene detection for the navigation bar
   * Called automatically when trace loads and manually on refresh
   */
  private async detectScenesQuick() {
    if (this.state.storyState.traceId || this.state.storyState.timeline) return;
    const generation = this.storyGeneration;
    const traceId = this.state.backendTraceId;
    const isCurrent = () => generation === this.storyGeneration && traceId === this.state.backendTraceId &&
      !this.state.storyState.traceId && !this.state.storyState.timeline;
    if (!this.state.backendTraceId) {
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] No backend trace ID, skipping quick scene detection',
        );
      }
      return;
    }

    if (this.state.scenesLoading) {
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Scene detection already in progress');
      }
      return;
    }

    this.state.scenesLoading = true;
    this.state.scenesError = null;
    m.redraw();

    if (DEBUG_AI_PANEL) {
      console.log(
        '[AIPanel] Starting quick scene detection for trace:',
        this.state.backendTraceId,
      );
    }

    try {
      const response = await this.fetchBackend(
        buildAssistantApiV1Url(
          this.state.settings.backendUrl,
          '/scene-detect-quick',
        ),
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            traceId: this.state.backendTraceId,
          }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `HTTP ${response.status}`);
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Quick scene detection failed');
      }

      if (!isCurrent()) return;
      this.state.detectedScenes = data.scenes || [];
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Quick scene detection complete:',
          this.state.detectedScenes.length,
          'scenes',
        );
      }
    } catch (error: any) {
      if (!isCurrent()) return;
      console.warn('[AIPanel] Quick scene detection failed:', error.message);
      this.state.scenesError = error.message;
      this.state.detectedScenes = [];
    }

    if (!isCurrent()) return;
    this.state.scenesLoading = false;
    m.redraw();
  }

  /**
   * Pin tracks based on pin instructions from the teaching pipeline API
   * v3 Enhancement: Uses activeRenderingProcesses to only pin RenderThreads from active processes
   * v4 Enhancement: Uses mainThreadOnly to only pin main thread tracks (checks track.chips)
   */
  private async pinTracksFromInstructions(
    instructions: TeachingPinInstruction[],
    activeRenderingProcesses: TeachingActiveRenderingProcess[] = [],
    isCurrent: () => boolean = () => true,
  ): Promise<TeachingPinExecutionResult> {
    const assertPinCurrent = (): void => {
      if (!isCurrent()) throw new StoryControllerInvalidatedError();
    };
    assertPinCurrent();
    const pinnedCount: TeachingPinExecutionResult = {
      count: 0,
      skipped: 0,
      failed: 0,
      attempted: instructions.length,
      missingPatterns: [],
      pinnedTrackNames: [],
    };

    if (!this.trace) {
      return {
        ...pinnedCount,
        reason: 'trace context is not available',
      };
    }

    const workspace = this.trace.currentWorkspace;
    if (!workspace) {
      console.warn('[AIPanel] No workspace available for track pinning');
      return {
        ...pinnedCount,
        reason: 'workspace is not available',
      };
    }

    const sortedInstructions = [...instructions].sort(
      (a, b) => a.priority - b.priority,
    );

    // Build set of active process names for smart filtering
    const activeProcessNames = new Set(
      activeRenderingProcesses.map((p) => p.processName),
    );
    const activeProcessNamesList = Array.from(activeProcessNames);

    const trackActivityCountCache = new Map<string, number>();

    const isCounterOrSliceTrack = (
      uri: string,
      kind: 'CounterTrack' | 'SliceTrack' | 'ThreadStateTrack',
    ): boolean => {
      const track = this.trace?.tracks.getTrack(uri);
      return Boolean(track?.tags?.kinds?.includes(kind));
    };

    // Check if track is suitable for main thread pinning (SliceTrack or ThreadStateTrack)
    const isMainThreadPinnableTrack = (uri: string): boolean => {
      return (
        isCounterOrSliceTrack(uri, 'SliceTrack') ||
        isCounterOrSliceTrack(uri, 'ThreadStateTrack')
      );
    };

    const getTrackActivityCount = async (trackNode: any): Promise<number> => {
      const uri = trackNode?.uri as string | undefined;
      if (!uri) return 0;
      if (trackActivityCountCache.has(uri)) {
        return trackActivityCountCache.get(uri) ?? 0;
      }

      const track = this.trace?.tracks.getTrack(uri);
      const trackIdsRaw = track?.tags?.trackIds;
      const trackIds = Array.isArray(trackIdsRaw)
        ? trackIdsRaw
            .map((v: any) => Number(v))
            .filter((v: number) => Number.isFinite(v))
        : [];
      if (trackIds.length === 0) {
        trackActivityCountCache.set(uri, 0);
        return 0;
      }

      const engine = this.engine;
      if (!engine) {
        trackActivityCountCache.set(uri, 0);
        return 0;
      }

      let table: 'counter' | 'slice' | undefined;
      if (track?.tags?.kinds?.includes('CounterTrack')) table = 'counter';
      if (track?.tags?.kinds?.includes('SliceTrack')) table = table ?? 'slice';
      if (!table) {
        trackActivityCountCache.set(uri, 0);
        return 0;
      }

      const query = `select count(*) as cnt from ${table} where track_id in (${trackIds.join(',')})`;
      try {
        const result = await engine.query(query);
        assertPinCurrent();
        const it = result.iter({});
        let count = 0;
        if (it.valid()) {
          const raw = it.get('cnt');
          count = typeof raw === 'bigint' ? Number(raw) : Number(raw);
          if (!Number.isFinite(count)) count = 0;
        }
        trackActivityCountCache.set(uri, count);
        return count;
      } catch {
        trackActivityCountCache.set(uri, 0);
        return 0;
      }
    };

    const activityHints = new Set<string>();
    const flatTracks = workspace.flatTracks;
    if (flatTracks && activeProcessNamesList.length > 0) {
      for (const trackNode of flatTracks) {
        const name = trackNode?.name || '';
        if (!/^BufferTX\b/i.test(name)) continue;
        if (!activeProcessNamesList.some((p) => name.includes(p))) continue;
        const hint = getActivityHintFromBufferTxTrackName(name);
        if (hint) activityHints.add(hint);
      }
    }

    // Debug: Log available track names and active processes
    if (flatTracks) {
      const trackNames = flatTracks.slice(0, 50).map((t) => t.name);
      if (DEBUG_AI_PANEL) {
        console.log('[AIPanel] Available track names (first 50):', trackNames);
      }
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Active rendering processes:',
          Array.from(activeProcessNames),
        );
      }
      if (DEBUG_AI_PANEL) {
        console.log(
          '[AIPanel] Active surface hints:',
          Array.from(activityHints),
        );
      }
    }

    for (const inst of sortedInstructions) {
      assertPinCurrent();
      const pinnedBeforeInstruction = pinnedCount.count;
      const skippedBeforeInstruction = pinnedCount.skipped;
      try {
        // v3.1: Skip instructions marked with skipPin (e.g., RenderThread with no active processes)
        if (inst.skipPin) {
          if (DEBUG_AI_PANEL) {
            console.log(
              `[AIPanel] Skipped by skipPin flag: ${inst.pattern} - ${inst.reason || 'no reason'}`,
            );
          }
          pinnedCount.skipped++;
          continue;
        }

        const regex = new RegExp(inst.pattern);
        const smartProcessNames =
          inst.activeProcessNames ?? Array.from(activeProcessNames);
        const shouldSmartFilterByProcess =
          Boolean(inst.smartPin) && smartProcessNames.length > 0;
        const maxPinsForInstruction = getMaxPinsForPattern(inst.pattern);
        const shouldAttemptDisambiguation = needsActiveDisambiguation(
          inst.pattern,
        );
        let pinnedForInstruction = 0;

        // Manual iteration keeps the execution result factual: we only count
        // tracks we can observe and pin in the current workspace.
        if (flatTracks) {
          const candidates: any[] = [];
          const hasActiveContext =
            smartProcessNames.length > 0 || activityHints.size > 0;
          const shouldFilterToActive =
            hasActiveContext &&
            (shouldSmartFilterByProcess || shouldAttemptDisambiguation);

          for (const trackNode of flatTracks) {
            const matchValue =
              inst.matchBy === 'uri'
                ? trackNode.uri
                : inst.matchBy === 'path'
                  ? this.trackFullPathToString(trackNode as any)
                  : trackNode.name;
            if (!matchValue || !regex.test(matchValue)) continue;
            if (this.shouldIgnoreAutoPinTrackName(trackNode.name || '')) {
              pinnedCount.skipped++;
              continue;
            }

            if (inst.mainThreadOnly) {
              const uri = trackNode.uri as string | undefined;
              if (!uri) {
                pinnedCount.skipped++;
                continue;
              }
              const hasMainThreadChip =
                trackNode.chips?.includes('main thread') ?? false;
              // Allow both SliceTrack (events) and ThreadStateTrack (CPU scheduling state)
              if (!hasMainThreadChip || !isMainThreadPinnableTrack(uri)) {
                pinnedCount.skipped++;
                continue;
              }
            }

            if (shouldFilterToActive) {
              const trackFullPathStr = this.trackFullPathToString(
                trackNode as any,
              );
              const matchesProcess = smartProcessNames.some((procName) =>
                trackFullPathStr.includes(procName),
              );
              const matchesActivityHint = matchesProcess
                ? true
                : Array.from(activityHints).some((hint) =>
                    trackFullPathStr.includes(hint),
                  );

              if (!matchesProcess && !matchesActivityHint) {
                pinnedCount.skipped++;
                continue;
              }
            }

            candidates.push(trackNode);
          }

          // Main thread fallback: thread name is often NOT literally "main" (pid == tid).
          // Pin both SliceTrack (events) and ThreadStateTrack (CPU scheduling state)
          if (candidates.length === 0 && inst.pattern.startsWith('^main')) {
            // Track by proc+kind to allow both SliceTrack and ThreadStateTrack per process
            const pinnedByProcAndKind = new Set<string>();
            for (const trackNode of flatTracks) {
              if (this.shouldIgnoreAutoPinTrackName(trackNode.name || '')) {
                continue;
              }
              const uri = trackNode.uri as string | undefined;
              if (!uri || !isMainThreadPinnableTrack(uri)) continue;

              const hasMainThreadChip =
                trackNode.chips?.includes('main thread') ?? false;
              if (!hasMainThreadChip) continue;

              // Determine track kind for dedup key
              const track = this.trace.tracks.getTrack(uri);
              const kinds = track?.tags?.kinds ?? [];
              const trackKind = kinds.includes('SliceTrack')
                ? 'slice'
                : kinds.includes('ThreadStateTrack')
                  ? 'state'
                  : 'other';

              if (smartProcessNames.length > 0) {
                const pathStr = this.trackFullPathToString(trackNode as any);
                const matchedProc = smartProcessNames.find((p) =>
                  pathStr.includes(p),
                );
                if (!matchedProc) continue;
                // Allow one SliceTrack and one ThreadStateTrack per process
                const dedupKey = `${matchedProc}:${trackKind}`;
                if (pinnedByProcAndKind.has(dedupKey)) continue;
                pinnedByProcAndKind.add(dedupKey);
              }

              if (trackNode.isPinned) {
                pinnedCount.skipped++;
                pinnedForInstruction++;
              } else {
                assertPinCurrent();
                trackNode.pin();
                if (inst.expand) trackNode.expand();
                pinnedCount.pinnedTrackNames.push(
                  this.trackFullPathToString(trackNode as any) ||
                    trackNode.name ||
                    uri,
                );
                pinnedCount.count++;
                pinnedForInstruction++;
              }
              // If we don't have per-proc filtering, pin at most 2 (slice + state).
              if (smartProcessNames.length === 0 && pinnedForInstruction >= 2) {
                break;
              }
            }
            if (
              pinnedCount.count === pinnedBeforeInstruction &&
              pinnedCount.skipped === skippedBeforeInstruction
            ) {
              pinnedCount.missingPatterns.push(inst.pattern);
            }
            continue;
          }

          if (candidates.length > 0) {
            let nodesToPin = candidates;

            if (
              maxPinsForInstruction !== undefined &&
              candidates.length > maxPinsForInstruction
            ) {
              const scored = await Promise.all(
                candidates.map(async (trackNode) => {
                  let score = await getTrackActivityCount(trackNode);
                  const name = trackNode?.name || '';

                  // Prefer tracks tied to the active app surface when possible.
                  if (
                    /^QueuedBuffer\\b/i.test(name) &&
                    activityHints.size > 0
                  ) {
                    if (
                      Array.from(activityHints).some((h) => name.includes(h))
                    ) {
                      score += 1_000_000;
                    }
                  }
                  if (
                    /^BufferTX\\b/i.test(name) &&
                    smartProcessNames.length > 0
                  ) {
                    if (smartProcessNames.some((p) => name.includes(p))) {
                      score += 1_000_000;
                    }
                  }
                  if (/BufferQueue/i.test(name) && activityHints.size > 0) {
                    if (
                      Array.from(activityHints).some((h) => name.includes(h))
                    ) {
                      score += 1_000_000;
                    }
                  }

                  return {trackNode, score};
                }),
              );
              assertPinCurrent();

              scored.sort((a, b) => b.score - a.score);
              nodesToPin = scored
                .slice(0, maxPinsForInstruction)
                .map((x) => x.trackNode);
            }

            for (const trackNode of nodesToPin) {
              if (trackNode.isPinned) {
                pinnedCount.skipped++;
                pinnedForInstruction++;
                continue;
              }
              assertPinCurrent();
              trackNode.pin();
              if (inst.expand) trackNode.expand();
              pinnedCount.pinnedTrackNames.push(
                this.trackFullPathToString(trackNode as any) ||
                  trackNode.name ||
                  trackNode.uri ||
                  inst.pattern,
              );
              pinnedCount.count++;
              pinnedForInstruction++;
              if (
                maxPinsForInstruction &&
                pinnedForInstruction >= maxPinsForInstruction
              ) {
                break;
              }
            }
          }
        }

        if (
          pinnedCount.count === pinnedBeforeInstruction &&
          pinnedCount.skipped === skippedBeforeInstruction
        ) {
          pinnedCount.missingPatterns.push(inst.pattern);
        }
      } catch (e) {
        if (e instanceof StoryControllerInvalidatedError) throw e;
        console.warn(
          `[AIPanel] Failed to pin tracks with pattern ${inst.pattern}:`,
          e,
        );
        pinnedCount.failed++;
        pinnedCount.missingPatterns.push(inst.pattern);
      }
    }

    if (pinnedCount.count > 0 || pinnedCount.skipped > 0) {
      if (DEBUG_AI_PANEL) {
        console.log(
          `[AIPanel] Pinned ${pinnedCount.count} tracks for teaching (skipped ${pinnedCount.skipped} inactive)`,
        );
      }
    }

    pinnedCount.missingPatterns = Array.from(
      new Set(pinnedCount.missingPatterns),
    );
    pinnedCount.pinnedTrackNames = Array.from(
      new Set(pinnedCount.pinnedTrackNames),
    );
    return pinnedCount;
  }

  private getHelpMessage(): string {
    return uiText(
      `**AI 助手命令：**

| 命令 | 说明 |
|------|------|
| \`/sql <查询>\` | 执行 SQL 查询 |
| \`/goto <时间戳>\` | 跳转到时间戳 |
| \`/analyze\` | 分析当前选区 |
| \`/anr\` | 分析 ANR（后端证据管线） |
| \`/jank\` | 分析卡顿帧（后端证据管线） |
| \`/slow\` | 分析慢操作（后端） |
| \`/memory\` | 分析内存使用（后端） |
| \`/teaching-pipeline\` | 检测渲染管线并展示教学信息 |
| \`/scene\` | 识别 Trace 中的操作场景 |
| \`/export [csv|json]\` | 导出会话结果 |
| \`/pins\` | 查看当前会话收藏的结果 |
| \`/clear\` | 清空对话记录 |
| \`/help\` | 显示帮助 |
| \`/settings\` | 打开设置 |

**提示：**
- 使用方向键浏览命令历史
- Shift+Enter 换行，Enter 发送
- 点击 CSV 或 JSON 按钮导出查询结果
- 点击 🔖 收藏按钮保存查询结果`,
      `**AI Assistant commands:**

| Command | Description |
|---------|-------------|
| \`/sql <query>\` | Execute SQL query |
| \`/goto <ts>\` | Jump to timestamp |
| \`/analyze\` | Analyze current selection |
| \`/anr\` | Analyze ANRs (backend evidence pipeline) |
| \`/jank\` | Analyze janky frames (backend evidence pipeline) |
| \`/slow\` | Analyze slow operations (backend) |
| \`/memory\` | Analyze memory usage (backend) |
| \`/teaching-pipeline\` | Detect the rendering pipeline and show tutorial details |
| \`/scene\` | Reconstruct user-interaction scenes in the trace |
| \`/export [csv|json]\` | Export session results |
| \`/pins\` | View results saved in this conversation |
| \`/clear\` | Clear chat history |
| \`/help\` | Show this help |
| \`/settings\` | Open settings |

**Tips:**
- Use arrow keys to navigate command history
- Shift+Enter for new line, Enter to send
- Click 📄 CSV or 📋 JSON buttons to export query results
- Click 🔖 Save to keep a query result in this conversation`,
    );
  }

  /**
   * 渲染 Session 历史侧边栏（分区显示：当前对话 + 历史对话）
   */
  private renderSessionSidebar(sessions: AISession[]): m.Children {
    // 找到当前 Session
    const currentSession = sessions.find(
      (s) => s.sessionId === this.state.currentSessionId,
    );

    // Exclude empty placeholders, never infer a welcome from localized prose.
    const historySessions = sessions.filter(
      (s) => s.sessionId !== this.state.currentSessionId && (
        s.messages.some((message) => message.flowTag !== 'welcome') ||
        s.pinnedResults?.length || s.bookmarks?.length || s.latestAnalysisSnapshot ||
        s.summary || s.agentSessionId || s.type === 'comparison'
      ),
    );

    // 渲染单个 Session 项
    const renderSessionItem = (session: AISession, isCurrent: boolean) => {
      const messageCount = session.messages.length;
      const lastActive = this.formatRelativeTime(session.lastActiveAt);

      // 获取 session 摘要（取第一条用户消息或自动生成）
      const firstUserMessage = session.messages.find((m) => m.role === 'user');
      const summary = isCurrent
        ? uiText('当前对话', 'Current chat')
        : session.summary ||
          (firstUserMessage
            ? firstUserMessage.content
            : uiText('新对话', 'New chat'));

      return m(
        'div.ai-session-sidebar-item',
        {
          class: [
            isCurrent ? 'current' : '',
            this.isAnalysisIdentityLocked() && !isCurrent ? 'disabled' : '',
          ]
            .filter(Boolean)
            .join(' '),
        },
        [
          m('button.ai-session-sidebar-item-content', {
            disabled: !isCurrent && this.isAnalysisIdentityLocked(),
            title: summary,
            onclick: () => {
              if (isCurrent || this.loadSession(session.sessionId, {fromHistory: true})) {
                this.state.showSessionSidebar = false;
              }
            },
          }, [
            m('span.ai-session-sidebar-item-summary', summary),
            m('span.ai-session-sidebar-item-meta', [
              uiText(`${messageCount} 条`, `${messageCount} messages`),
              ' · ',
              lastActive,
            ]),
          ]),
          // 删除按钮（只对历史 session 显示）
          !isCurrent
            ? m(
                'button.ai-session-sidebar-item-delete',
                {
                  disabled: this.isAnalysisIdentityLocked(),
                  onclick: (e: MouseEvent) => {
                    e.stopPropagation();
                    if (
                      confirm(uiText('确定删除这个对话？', 'Delete this chat?'))
                    ) {
                      this.deleteSession(session.sessionId);
                    }
                  },
                  title: uiText('删除对话', 'Delete chat'),
                },
                m('i.pf-icon', 'close'),
              )
            : null,
        ],
      );
    };

    return m('div.ai-session-sidebar', [
      // 标题栏
      m('div.ai-session-sidebar-header', [
        m('i.pf-icon', 'chat'),
        m('span', uiText('对话', 'Chats')),
        m('button.ai-session-sidebar-close', {
          'type': 'button',
          'aria-label': uiText('关闭历史对话', 'Close chat history'),
          'title': uiText('关闭历史对话', 'Close chat history'),
          'onclick': () => { this.state.showSessionSidebar = false; },
        }, m('i.pf-icon', 'close')),
      ]),

      // Session 列表
      m('div.ai-session-sidebar-items', [
        // 当前对话（固定在顶部）
        currentSession ? renderSessionItem(currentSession, true) : null,

        // 历史对话分隔线（只在有历史时显示）
        historySessions.length > 0
          ? m(
              'div.ai-session-sidebar-divider',
              uiText('历史对话', 'Chat history'),
            )
          : null,

        // 历史对话列表
        historySessions.map((session) => renderSessionItem(session, false)),
      ]),

      // 新建对话按钮
      m(
        'button.ai-session-sidebar-new',
        {
          disabled: this.isAnalysisIdentityLocked(),
          onclick: () => this.startFreshChat('new'),
          title: uiText('新建对话', 'New chat'),
        },
        [m('i.pf-icon', {'aria-hidden': 'true'}, 'add'), uiText('新建对话', 'New chat')],
      ),
    ]);
  }

  /**
   * 格式化相对时间
   */
  private formatRelativeTime(timestamp: number): string {
    const now = Date.now();
    const diff = now - timestamp;

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) {
      return uiText(`${days} 天前`, `${days} days ago`);
    }
    if (hours > 0) {
      return uiText(`${hours} 小时前`, `${hours} hours ago`);
    }
    if (minutes > 0) {
      return uiText(`${minutes} 分钟前`, `${minutes} minutes ago`);
    }
    return uiText('刚刚', 'Just now');
  }

  /**
   * Jump to a specific timestamp in the Perfetto timeline
   */
  private jumpToTimestamp(
    timestampNs: bigint,
  ): {ok: true} | {ok: false; error: string} {
    if (!this.trace) {
      console.error('[AIPanel] No trace available for navigation');
      return {ok: false, error: 'trace context is not available'};
    }

    const traceStart = this.trace.traceInfo.start as unknown as bigint;
    const traceEnd = this.trace.traceInfo.end as unknown as bigint;
    if (timestampNs < traceStart || timestampNs > traceEnd) {
      return {
        ok: false,
        error: `timestamp is outside trace range [${traceStart.toString()}ns, ${traceEnd.toString()}ns]`,
      };
    }

    try {
      // Create a 10ms window around the timestamp for better visibility
      const windowNs = BigInt(10_000_000); // 10ms
      const startNs = timestampNs - windowNs / BigInt(2);
      const endNs = timestampNs + windowNs / BigInt(2);

      if (DEBUG_AI_PANEL) {
        console.log(`[AIPanel] Jumping to timestamp: ${timestampNs}ns`);
      }

      this.trace.scrollTo({
        time: {
          start: Time.fromRaw(startNs > BigInt(0) ? startNs : BigInt(0)),
          end: Time.fromRaw(endNs),
        },
      });
      return {ok: true};
    } catch (error) {
      console.error('[AIPanel] Failed to jump to timestamp:', error);
      const errorText = error instanceof Error ? error.message : String(error);
      return {ok: false, error: errorText};
    }
  }

  private clearConversationBinding(): void {
    this.resetConversationSession(false);
    clearConversationStore(this.state.settings.backendUrl);
    this.conversationMessageIds.clear();
  }

  private startFreshChat(action: 'new' | 'clear'): void {
    if (this.isAnalysisIdentityLocked()) return;
    this.setLoadingState(false);
    this.state.showSessionSidebar = false;
    if (action === 'new') {
      // The welcome message schedules a save. Change the owner first so that
      // neither it nor the next turn can overwrite the archived transcript.
      this.flushSessionSave(true);
      this.detachAgentSession();
      if (this.state.currentTraceFingerprint) {
        this.createNewSession();
      } else {
        this.state.currentSessionId = null;
      }
    } else {
      this.retireBackendAgentSession();
      resetAISharedState();
      if (this.trace) clearAIFindingNotes(this.trace);
    }
    this.clearConversationBinding();

    this.state.messages = [];
    this.state.commandHistory = [];
    this.state.historyIndex = -1;
    this.state.pinnedResults = [];
    this.state.bookmarks = [];
    this.state.latestAnalysisSnapshot = null;
    this.state.completionHandled = false;
    this.state.displayedSkillProgress = new Set();
    this.state.collectedErrors = [];
    this.state.collapsedTables = new Set();
    this.resetStreamingFlow();
    this.resetStreamingAnswer();

    if (this.state.backendTraceId || this.engine?.mode === 'HTTP_RPC') {
      this.addRpcModeWelcomeMessage();
    } else {
      this.addWelcomeMessage();
    }
    this.flushSessionSave();
    m.redraw();
  }

  /**
   * Pop out the AI panel into a body-level floating window.
   *
   * The full handoff (cancel SSE, save session, snapshot state) runs
   * inside the transient saver registered in oncreate, so this method
   * is just a one-liner. Dock Back goes through the same saver via
   * switchFloatingMode('tab').
   */
  private popOutToFloatingWindow() {
    switchFloatingMode('floating');
  }

  /**
   * Snapshot per-instance state that's not saved to localStorage sessions,
   * for hand-off during Pop Out / Dock Back. Called by the registered
   * transient saver closure in ai_transient_state.ts.
   *
   * The saver already cancelled SSE before calling this, so the state
   * is stable — no event processing can mutate fields between snapshot
   * and the new instance's restore.
   *
   * For replay idempotency (Codex HIGH 3), we must carry the full
   * streamingFlow/streamingAnswer/displayedSkillProgress state so the
   * new instance's handlers can dedupe replayed events.
   */
  private handOffTransientState(): TransientState {
    this.clearSummaryRequest();
    this.cancelSSEConnection();
    // Before the save below: a redirect cannot complete from a departing instance.
    this.abandonRedirectIntent();
    this.saveCurrentSession();
    if (this.saveSessionTimer) {
      clearTimeout(this.saveSessionTimer);
      this.saveSessionTimer = null;
    }
    return this.snapshotTransientState();
  }

  private snapshotTransientState(): TransientState {
    // isLoading tracks active analysis more reliably than sseConnectionState
    // (which may be 'disconnected' briefly between connect retries).
    const isAnalysisActive =
      this.state.isLoading || !!this.state.agentSessionId;
    return {
      inputDraft: this.state.input,
      inputDraftPrivate: this.composerHoldsPrivateText,
      collapsedTables: Array.from(this.state.collapsedTables),
      historyIndex: this.state.historyIndex,
      activeAnalysis:
        isAnalysisActive && this.state.agentSessionId
          ? {
              agentSessionId: this.state.agentSessionId,
              lastEventId: this.state.sseLastEventId,
              agentRunId: this.state.agentRunId,
              agentRequestId: this.state.agentRequestId,
              agentRunSequence: this.state.agentRunSequence,
              loadingPhase: this.state.loadingPhase,
              // Dedup sets + completion flag — shallow clone (old instance
              // is frozen after saver's cancelSSEConnection, won't mutate).
              displayedSkillProgress: Array.from(
                this.state.displayedSkillProgress,
              ),
              completionHandled: this.state.completionHandled,
              collectedErrors: [...this.state.collectedErrors],
              // Streaming UI state — shallow clone of outer object, deep
              // clone of collections that would otherwise be shared refs.
              streamingFlow: this.cloneStreamingFlow(),
              streamingAnswer: {...this.state.streamingAnswer},
              runSupplementLedger: this.runSupplementLedger,
            }
          : null,
    };
  }

  /** Shallow-clone StreamingFlowState with deep copies of its collections. */
  private cloneStreamingFlow(): StreamingFlowState {
    const f = this.state.streamingFlow;
    return {
      ...f,
      phases: [...f.phases],
      thoughts: [...f.thoughts],
      tools: [...f.tools],
      outputs: [...f.outputs],
      conversationSteps: f.conversationSteps.map((step) => ({...step})),
      conversationPendingSteps: {...f.conversationPendingSteps},
      conversationSeenEventIds: new Set(f.conversationSeenEventIds),
      subAgents: f.subAgents.map((s) => ({...s})),
      dataSourceRefs: f.dataSourceRefs.map((ref) => ({...ref})),
      dataSourceKindOrdinals: {...f.dataSourceKindOrdinals},
      // Timer must NOT be carried across — it references a window-scoped
      // handle that will expire/fire on the old instance's event loop.
      // New instance will schedule its own timer if needed.
      conversationFlushTimer: undefined,
    };
  }

  /**
   * Restore per-instance state from a transient snapshot. Called on the
   * newly-mounted AIPanel instance after a mode switch. If the snapshot
   * contains an active SSE analysis, reconnect and resume streaming —
   * the backend replays events after the saved lastEventId.
   *
   * For replay idempotency (Codex HIGH 3), we restore the full dedup
   * state (displayedSkillProgress, completionHandled, collectedErrors)
   * and streaming UI state before reconnecting SSE, so replayed events
   * hit the same handler state the old instance had and don't
   * re-trigger already-handled paths.
   */
  private restoreTransientState(snapshot: TransientState | null): void {
    if (!snapshot) return;

    this.state.input = snapshot.inputDraft;
    this.composerHoldsPrivateText = snapshot.inputDraftPrivate === true;
    this.state.collapsedTables = new Set(snapshot.collapsedTables);
    this.state.historyIndex = snapshot.historyIndex;

    if (snapshot.activeAnalysis) {
      const a = snapshot.activeAnalysis;
      // Agent identity + cursor
      this.state.agentSessionId = a.agentSessionId;
      // Null cursor → use 0 so backend replays from the start of the
      // ring buffer (Codex HIGH 2: missing first id: event edge case).
      this.state.sseLastEventId = a.lastEventId ?? 0;
      this.state.agentRunId = a.agentRunId;
      this.state.agentRequestId = a.agentRequestId;
      this.state.agentRunSequence = a.agentRunSequence;
      this.state.loadingPhase = a.loadingPhase;
      // Replay-sensitive handler state (Codex HIGH 3)
      this.state.displayedSkillProgress = new Set(a.displayedSkillProgress);
      this.state.completionHandled = a.completionHandled;
      this.state.collectedErrors = [...a.collectedErrors];
      this.state.streamingFlow = {
        ...createStreamingFlowState(),
        ...a.streamingFlow,
        dataSourceRefs: a.streamingFlow.dataSourceRefs || [],
        dataSourceOrdinal:
          a.streamingFlow.dataSourceOrdinal ||
          (a.streamingFlow.dataSourceRefs || []).length,
        dataSourceKindOrdinals:
          a.streamingFlow.dataSourceKindOrdinals ||
          this.dataSourceKindOrdinalsFromRefs(
            a.streamingFlow.dataSourceRefs || [],
          ),
      };
      this.state.streamingAnswer = a.streamingAnswer;
      // A pending supplement reads back settled from storage; the run is still live.
      if (a.runSupplementLedger) {
        this.runSupplementLedger = a.runSupplementLedger;
        for (const entry of a.runSupplementLedger.entries) {
          this.updateMessage(entry.key, {runSupplement: entry}, {persist: false});
        }
      }
      // Mark loading + resume SSE. The resumeFromLastEventId flag tells
      // listenToAgentSSE to preserve sseLastEventId so the initial fetch
      // sends Last-Event-ID. The backend replays any events that arrived
      // during the unmount-remount gap.
      this.setLoadingState(true);
      void this.listenToAgentSSE(
        a.agentSessionId,
        /* resumeFromLastEventId */ true,
      );
    }
  }

  private openSettings(tab: SettingsTab = 'connection') {
    if (this.isAnalysisIdentityLocked()) return;
    this.settingsInitialTab = tab;
    this.state.showSettings = true;
    m.redraw();
  }

  private closeSettings() {
    this.state.showSettings = false;
    m.redraw();
  }

  // NOTE: uploadTraceToBackend() method removed - auto-upload now happens in load_trace.ts

  private async saveReport(reportUrl: string): Promise<void> {
    try {
      const target = resolveReportDownloadTarget(
        reportUrl,
        this.state.settings.backendUrl,
      );
      const response = await this.fetchBackend(target.exportUrl);
      if (!response.ok) {
        throw new Error(
          uiText(
            `报告导出请求失败：HTTP ${response.status}`,
            `Report export request failed: HTTP ${response.status}`,
          ),
        );
      }

      const blob = await response.blob();
      await download({
        content: blob,
        fileName: suggestedReportFilename(
          response.headers.get('Content-Disposition'),
          target.reportId,
        ),
        mimeType: 'text/html',
        filePicker: {
          throwOnError: true,
          types: [
            {
              description: uiText('HTML 网页报告', 'HTML report'),
              accept: {'text/html': ['.html', '.htm']},
            },
          ],
        },
      });
    } catch (error: unknown) {
      const detail =
        error instanceof ReportDownloadError
          ? {
              invalid_backend: uiText(
                '后端地址无效，必须是没有账号、查询参数或片段的 HTTP(S) 地址',
                'The backend URL must be an HTTP(S) address without credentials, query parameters, or fragments',
              ),
              backend_mismatch: uiText(
                '报告链接不属于当前配置的后端',
                'The report link does not belong to the configured backend',
              ),
              query_or_fragment: uiText(
                '报告链接不能包含查询参数或片段',
                'The report link must not contain a query or fragment',
              ),
              unsafe_report_id: uiText(
                '报告链接没有安全、有效的报告 ID',
                'The report link does not contain a safe report ID',
              ),
            }[error.code]
          : error instanceof Error
            ? error.message
            : String(error);
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `**保存报告失败：** ${detail}`,
          `**Failed to save report:** ${detail}`,
        ),
        timestamp: Date.now(),
      });
      m.redraw();
    }
  }

  /**
   * Export SQL result to CSV or JSON
   */
  private async exportResult(
    result: SqlQueryResult,
    format: 'csv' | 'json',
  ): Promise<void> {
    this.setLoadingState(true);
    m.redraw();

    try {
      const response = await this.fetchBackend(
        `${this.state.settings.backendUrl}/api/export/result`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            result: {
              columns: result.columns,
              rows: result.rows,
              rowCount: result.rowCount,
              query: result.query,
            },
            format,
            options:
              format === 'json' ? {prettyPrint: true} : {includeHeaders: true},
          }),
        },
      );

      if (!response.ok) {
        throw new Error(`Export failed: ${response.statusText}`);
      }

      // Get filename from Content-Disposition header or generate one
      const contentDisp = response.headers.get('Content-Disposition') || '';
      const filenameMatch = contentDisp.match(/filename="(.+)"/);
      const filename = filenameMatch?.[1] ?? `result-${Date.now()}.${format}`;

      // Download file
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          `✅ 已将 **${result.rowCount}** 行导出为 ${format.toUpperCase()}`,
          `✅ Exported **${result.rowCount}** rows as ${format.toUpperCase()}`,
        ),
        timestamp: Date.now(),
      });
    } catch (e: any) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `**导出失败：** ${e.message}`,
          `**Export failed:** ${e.message}`,
        ),
        timestamp: Date.now(),
      });
    } finally {
      this.setLoadingState(false);
      m.redraw();
    }
  }

  /**
   * Export current session
   */
  private async exportCurrentSession(
    format: 'csv' | 'json' = 'json',
  ): Promise<void> {
    // Collect all SQL results from messages
    const results = this.state.messages
      .filter((msg) => msg.sqlResult)
      .map((msg) => ({
        name: uiText(
          `${new Date(msg.timestamp).toLocaleTimeString()} 的查询`,
          `Query at ${new Date(msg.timestamp).toLocaleTimeString()}`,
        ),
        result: msg.sqlResult!,
      }));

    if (results.length === 0) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          '**没有可导出的 SQL 结果。** 请先运行一些查询。',
          '**No SQL results to export.** Run some queries first.',
        ),
        timestamp: Date.now(),
      });
      return;
    }

    this.setLoadingState(true);
    m.redraw();

    try {
      const response = await this.fetchBackend(
        `${this.state.settings.backendUrl}/api/export/session`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            results,
            format,
            options:
              format === 'json' ? {prettyPrint: true} : {includeHeaders: true},
          }),
        },
      );

      if (!response.ok) {
        throw new Error(`Export failed: ${response.statusText}`);
      }

      const contentDisp = response.headers.get('Content-Disposition') || '';
      const filenameMatch = contentDisp.match(/filename="(.+)"/);
      const filename = filenameMatch?.[1] ?? `session-${Date.now()}.${format}`;

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          `✅ 已将包含 **${results.length}** 个查询结果的会话导出为 ${format.toUpperCase()}`,
          `✅ Exported the session with **${results.length}** query results as ${format.toUpperCase()}`,
        ),
        timestamp: Date.now(),
      });
    } catch (e: any) {
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: uiText(
          `**导出失败：** ${e.message}`,
          `**Export failed:** ${e.message}`,
        ),
        timestamp: Date.now(),
      });
    } finally {
      this.setLoadingState(false);
      m.redraw();
    }
  }

  /**
   * Handle /export command
   */
  private async handleExportCommand(formatArg?: string) {
    const format = formatArg === 'csv' ? 'csv' : 'json';
    await this.exportCurrentSession(format);
  }

  private generateId(): string {
    return `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Universal value formatter for displaying any data type in tables.
   * Handles: null, undefined, numbers, bigints, objects, arrays, strings.
   *


  /**
   * Convert backend frame detail data to sections format expected by renderExpandableContent.
   *
   * Backend returns: FrameDetailData { diagnosis_summary, full_analysis: FullAnalysis }






  /**
   * 从SQL查询结果中提取关键时间点作为导航书签
   * 根据查询内容和结果自动识别掉帧、ANR、慢函数等关键点
   */
  private extractBookmarksFromQueryResult(
    query: string,
    columns: string[],
    rows: any[][],
  ): void {
    // 只处理包含时间戳的查询结果
    const tsColumnIndex = columns.findIndex((col) =>
      /^ts$|^timestamp$|^start_ts$|_ts$/i.test(col),
    );

    if (tsColumnIndex === -1 || rows.length === 0) {
      return; // 没有时间戳列，不提取书签
    }

    const bookmarks: NavigationBookmark[] = [];
    const queryLower = query.toLowerCase();

    // 根据查询类型确定书签类型
    let bookmarkType: NavigationBookmark['type'] = 'custom';
    let labelPrefix = uiText('关键点', 'Key point');

    if (
      queryLower.includes('jank') ||
      queryLower.includes('掉帧') ||
      queryLower.includes('frame')
    ) {
      bookmarkType = 'jank';
      labelPrefix = uiText('掉帧', 'Jank');
    } else if (queryLower.includes('anr')) {
      bookmarkType = 'anr';
      labelPrefix = 'ANR';
    } else if (
      queryLower.includes('slow') ||
      queryLower.includes('慢') ||
      queryLower.includes('dur')
    ) {
      bookmarkType = 'slow_function';
      labelPrefix = uiText('慢函数', 'Slow function');
    } else if (queryLower.includes('binder')) {
      bookmarkType = 'binder_slow';
      labelPrefix = 'Binder';
    }

    // 限制书签数量，避免太多
    const maxBookmarks = 20;
    const rowsToProcess = rows.slice(0, maxBookmarks);

    rowsToProcess.forEach((row, index) => {
      const timestamp = row[tsColumnIndex];
      if (typeof timestamp === 'number' && timestamp > 0) {
        // 尝试获取更多上下文信息
        const nameColumnIndex = columns.findIndex((col) =>
          /name|slice|function/i.test(col),
        );
        const durColumnIndex = columns.findIndex((col) => /^dur$/i.test(col));

        let description = `${labelPrefix} #${index + 1}`;
        if (nameColumnIndex >= 0 && row[nameColumnIndex]) {
          description += ` - ${row[nameColumnIndex]}`;
        }
        if (durColumnIndex >= 0 && row[durColumnIndex]) {
          const durMs = (row[durColumnIndex] as number) / 1000000;
          description += ` (${durMs.toFixed(2)}ms)`;
        }

        bookmarks.push({
          id: `bookmark-${Date.now()}-${index}`,
          timestamp,
          label: `${labelPrefix} #${index + 1}`,
          type: bookmarkType,
          description,
        });
      }
    });

    // 更新书签列表
    if (bookmarks.length > 0) {
      this.state.bookmarks = bookmarks;
      if (DEBUG_AI_PANEL) {
        console.log(
          `Extracted ${bookmarks.length} bookmarks from query result`,
        );
      }
      // AI Everywhere: also create timeline notes for visual annotation
      if (this.trace) {
        const findings = addBookmarkNotes(this.trace, bookmarks);
        updateAISharedState({findings, issueCount: findings.length});
      }
    }
  }

  /**
   * Centralized loading state setter. Clears loadingPhase on both start and stop
   * to prevent stale phase text from previous analyses.
   */
  private setLoadingState(loading: boolean): void {
    this.state.isLoading = loading;
    this.state.loadingPhase = '';
    this.tracePairWorkspaceController.setSelectionLocked(loading);
    if (!loading) {
      this.clearSummaryRequest();
      // Backstop for any path that ends the run without a terminal stream event.
      const runId = this.runSupplementLedger.runId;
      if (runId) this.dispatchRunSupplement({type: 'terminal', runId, outcome: 'unknown'});
    }
  }

  private isAnalysisIdentityLocked(): boolean {
    return this.state.isLoading || this.analysisCancellationPending;
  }

  private clearSummaryRequest(): void {
    this.summaryRequest?.controller.abort();
    this.summaryRequest = undefined;
  }

  private canSummarizeCurrentRun(): boolean {
    return this.state.isLoading && Boolean(this.state.agentSessionId && this.state.agentRunId)
      && !this.analysisCancellationPending && !this.redirectIntent && !this.isConversationExecutionActive()
      && this.state.storyState.status !== 'running';
  }

  private currentSummaryRequest() {
    const request = this.summaryRequest;
    return request && request.sessionId === this.state.agentSessionId && request.runId === this.state.agentRunId
      && request.backendUrl === this.state.settings.backendUrl ? request : undefined;
  }

  private renderSummaryButton(): m.Children {
    if (!this.canSummarizeCurrentRun()) return null;
    const request = this.currentSummaryRequest();
    return m('button.ai-send-btn.ai-redirect-btn', {
      onclick: () => void this.requestCurrentRunSummary(),
      disabled: Boolean(request),
      title: request?.status === 'unsupported'
        ? uiText('当前运行不支持提前总结', 'This run does not support an early summary')
        : uiText('结束分析并总结现有结果', 'Finish the analysis and summarize current results'),
      'aria-label': uiText('总结现有结果', 'Summarize current results'),
    }, m('i.pf-icon', 'summarize'));
  }

  /** The stream retains ownership until its matching terminal result arrives. */
  private async requestCurrentRunSummary(): Promise<void> {
    if (!this.canSummarizeCurrentRun() || this.currentSummaryRequest()) return;
    this.clearSummaryRequest();
    const request = {sessionId: this.state.agentSessionId!, runId: this.state.agentRunId!,
      backendUrl: this.state.settings.backendUrl, controller: new AbortController(), status: 'pending' as const};
    this.summaryRequest = request;
    const current = () => this.summaryRequest === request && this.currentSummaryRequest() === request
      && this.canSummarizeCurrentRun();
    m.redraw();
    // Bounds this control handshake, not the analysis itself. A retry is idempotent for the same run.
    const timer = setTimeout(() => request.controller.abort(), 10_000);
    try {
      const response = await this.fetchBackend(buildAssistantApiV1Url(request.backendUrl,
        `/${encodeURIComponent(request.sessionId)}/summarize`), {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({runId: request.runId}), signal: request.controller.signal,
      });
      const body: unknown = await response.json().catch(() => undefined);
      if (!current()) return;
      const result = body && typeof body === 'object' ? body as Record<string, unknown> : undefined;
      if (response.ok && result?.success === true && result.sessionId === request.sessionId
        && result.runId === request.runId && result.outcome === 'accepted') {
        this.summaryRequest!.status = 'accepted';
        this.state.loadingPhase = uiText('正在总结现有结果…', 'Summarizing current results…');
      } else if (response.status === 409 && result?.code === 'SUMMARY_UNSUPPORTED'
        && result.runId === request.runId) {
        this.summaryRequest!.status = 'unsupported';
        this.state.loadingPhase = uiText('当前运行不支持提前总结，分析仍在进行',
          'This run does not support an early summary; the analysis is still running');
      } else {
        throw new Error('Summary request was not accepted');
      }
    } catch {
      if (!current()) return;
      this.summaryRequest = undefined;
      this.state.loadingPhase = uiText('总结请求未成功，分析仍在进行，可重试',
        'The summary request was not accepted; the analysis is still running. Try again.');
      m.redraw();
    } finally {
      clearTimeout(timer);
      if (current()) m.redraw();
    }
  }

  private isConversationExecutionActive(): boolean {
    return !this.activeAgentRequest && !this.analysisCancellationPending &&
      Boolean(this.conversationAbortController || this.activeConversationRun);
  }

  private isAnalysisInputLocked(): boolean {
    const workspace = this.tracePairWorkspaceController.getState();
    return (workspace.open && (this.tracePairWorkspaceController.isUploading() ||
      !!this.tracePairWorkspaceController.connectionHint() ||
      !workspace.currentTrace || !workspace.referenceTrace)) ||
      (this.isAnalysisIdentityLocked() && !this.isConversationExecutionActive());
  }

  /** Unlocks only the textarea during a run; Stop and Redirect keep following the input lock. */
  private isRunSupplementComposerOpen(): boolean {
    return canSubmitRunSupplement({
      ledger: this.runSupplementLedger,
      agentRunId: this.state.agentRunId,
      isLoading: this.state.isLoading,
      cancellationPending: this.analysisCancellationPending || this.redirectIntent !== undefined,
    });
  }

  private dispatchRunSupplement(action: RunSupplementLedgerAction): void {
    const previous = this.runSupplementLedger;
    const next = reduceRunSupplementLedger(previous, action);
    if (next === previous) return;
    this.runSupplementLedger = next;
    for (const entry of changedRunSupplementEntries(previous, next)) {
      this.updateMessage(entry.key, {runSupplement: entry}, {persist: false});
    }
    // Coalesced: terminal stream handling, unmount and page unload all flush this.
    this.debouncedSaveSession();
    m.redraw();
  }

  private settleRunSupplementsForTerminalEvent(eventType: string, data: unknown): void {
    const outcome = runSupplementTerminalOutcome(eventType, analysisCompletedEventRunStatus(eventType, data));
    const runId = this.runSupplementLedger.runId;
    if (outcome && runId) this.dispatchRunSupplement({type: 'terminal', runId, outcome});
  }

  /** Send to the running analysis. Errors settle the message; nothing here retries by itself. */
  private async submitRunSupplement(resend?: RunSupplementRestartSubmission): Promise<void> {
    const text = (resend?.query ?? this.state.input).trim();
    const sessionId = this.state.agentSessionId;
    const runId = this.state.agentRunId;
    if (!sessionId || !runId || !isRunSupplementText(text) || !this.isRunSupplementComposerOpen()) {
      return;
    }
    const key = `supplement-${this.generateId()}`;
    this.dispatchRunSupplement({type: 'submitted', key, runId});
    this.addMessage({
      id: key,
      role: 'user',
      content: text,
      timestamp: Date.now(),
      flowTag: 'run_supplement',
      model: this.serverStatus.model,
      runSupplement: {key, state: 'classifying'},
      ...(this.submissionIsPrivate(resend) ? {privateContent: true} : {}),
    });
    if (resend === undefined) this.clearComposer();
    this.state.historyIndex = -1;
    m.redraw();

    const url = buildAssistantApiV1Url(
      this.state.settings.backendUrl,
      `/sessions/${encodeURIComponent(sessionId)}/runs/${encodeURIComponent(runId)}/supplements`,
    );
    try {
      const response = await this.fetchBackend(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idempotencyKey: key, text}),
      });
      const body: unknown = await response.json().catch(() => undefined);
      this.dispatchRunSupplement(runSupplementHttpResultAction(key, response.ok, body));
    } catch {
      this.dispatchRunSupplement(runSupplementHttpResultAction(key, false, undefined));
    }
  }

  /** A resubmission carries its own privacy; the composer carries that of any private text restored into it. */
  private submissionIsPrivate(submission?: RunSupplementRestartSubmission): boolean {
    return (submission ? submission.privateContent : this.composerHoldsPrivateText) ||
      hasPrivateAnalysisContext(this.state.analysisContext);
  }

  private clearComposer(): void {
    this.state.input = '';
    this.composerHoldsPrivateText = false;
  }

  /** Restored text keeps its privacy, whatever the analysis context is by the time it is sent. */
  private restoreRunSupplementToInput(text: string, privateContent: boolean): void {
    const draft = this.state.input.trim();
    this.state.input = draft ? `${draft}\n${text}` : text;
    this.composerHoldsPrivateText ||= privateContent;
    this.focusChatInput();
    m.redraw();
  }

  /** The button press is the user's confirmation; the stop then resubmits through the redirect path. */
  private restartWithRunSupplement(message: Message): void {
    const entry = message.runSupplement;
    if (this.redirectIntent || !entry) return;
    const intent: RestartRedirectIntent = {
      kind: 'restart',
      supplementKey: message.id,
      ...runSupplementRestartSubmission(this.state.messages, message),
    };
    this.dispatchRunSupplement({type: 'restart_marked', entry, consumed: true});
    if (this.state.isLoading) {
      void this.stopAndRedirectAnalysis(intent);
      return;
    }
    void this.submitRestart(intent);
  }

  /**
   * Auto-scroll to bottom only if the user is already near the bottom.
   * This prevents stealing scroll position during long analyses when
   * the user has scrolled up to review intermediate results.
   * @param force If true, always scroll (e.g., on user-initiated message send).
   */
  private scrollToBottom(force = false): void {
    if (!this.messagesContainer) return;
    const el = this.messagesContainer;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Only auto-scroll if within 150px of bottom or forced
    if (force || distanceFromBottom < 150) {
      el.scrollTop = el.scrollHeight;
    }
  }

  /** Throttled variant for streaming updates — avoids forced reflow on every redraw. */
  private throttledScrollToBottom(): void {
    if (this.scrollThrottleTimer) return;
    this.scrollThrottleTimer = setTimeout(() => {
      this.scrollThrottleTimer = null;
      this.scrollToBottom();
    }, 100);
  }

  // ==========================================================================
  // Comparison Mode
  // ==========================================================================

  /** Fetch available traces from backend for the trace picker. */
  private async fetchAvailableTraces(): Promise<void> {
    this.state.comparisonTraceLoading = true;
    const request = this.tracePairWorkspaceController.beginCatalogLoad();
    m.redraw();
    try {
      const url = buildSmartPerfettoWorkspaceApiUrl(
        this.state.settings.backendUrl,
        'traces',
      );
      const response = await this.fetchBackend(url);
      if (!response.ok) {
        throw new Error(
          uiText(
            `Trace 列表请求失败 (${response.status})`,
            `Trace catalog request failed (${response.status})`,
          ),
        );
      }
      const parsed = parseWorkspaceTraceCatalogResponse(await response.json());
      if (!parsed.ok) throw new Error(parsed.error);
      if (
        this.tracePairWorkspaceController.completeCatalogLoad(
          request,
          parsed.items,
        )
      ) {
        this.availableTraces = [...parsed.items];
      }
    } catch (e) {
      console.warn('[AIPanel] Failed to fetch traces:', e);
      if (
        this.tracePairWorkspaceController.failCatalogLoad(
          request,
          e instanceof Error
            ? e.message
            : uiText('无法加载 Trace 列表', 'Unable to load trace catalog'),
        )
      ) {
        this.availableTraces = [];
      }
    } finally {
      this.state.comparisonTraceLoading =
        this.tracePairWorkspaceController.getState().catalogLoading;
      m.redraw();
    }
  }

  private startWindowHeartbeat(): void {
    if (this.windowHeartbeatTimer) return;
    void this.postWindowHeartbeat();
    this.windowHeartbeatTimer = setInterval(() => {
      void this.postWindowHeartbeat();
    }, 30_000);
  }

  private async postWindowHeartbeat(): Promise<void> {
    const backendUrl = this.state.settings.backendUrl;
    if (!backendUrl) return;

    const context = getSmartPerfettoRequestContext();
    const latest = this.state.latestAnalysisSnapshot;
    const traceTitle = this.trace?.traceInfo?.traceTitle;
    const traceId =
      this.state.backendTraceId ||
      this.state.currentTraceFingerprint ||
      undefined;

    try {
      const url = buildSmartPerfettoWorkspaceApiUrl(
        backendUrl,
        'windows',
        `/${encodeURIComponent(context.windowId)}/heartbeat`,
      );
      const response = await this.fetchBackend(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          traceId,
          backendTraceId: this.state.backendTraceId || undefined,
          activeSessionId:
            this.state.agentSessionId ||
            this.state.currentSessionId ||
            undefined,
          latestSnapshotId: latest?.snapshotId,
          traceTitle: traceTitle || undefined,
          sceneType: latest?.sceneType,
          updatedAt: Date.now(),
        }),
      });
      if (!response.ok) return;

      const data = await response.json();
      this.activeResultWindowStates = Array.isArray(data.activeWindows)
        ? data.activeWindows
            .filter((item: any) => item && typeof item.windowId === 'string')
            .map((item: any) => ({
              windowId: item.windowId,
              userId: typeof item.userId === 'string' ? item.userId : undefined,
              traceId:
                typeof item.traceId === 'string' ? item.traceId : undefined,
              backendTraceId:
                typeof item.backendTraceId === 'string'
                  ? item.backendTraceId
                  : undefined,
              activeSessionId:
                typeof item.activeSessionId === 'string'
                  ? item.activeSessionId
                  : undefined,
              latestSnapshotId:
                typeof item.latestSnapshotId === 'string'
                  ? item.latestSnapshotId
                  : undefined,
              traceTitle:
                typeof item.traceTitle === 'string'
                  ? item.traceTitle
                  : undefined,
              sceneType:
                typeof item.sceneType === 'string' ? item.sceneType : undefined,
              updatedAt:
                typeof item.updatedAt === 'number'
                  ? item.updatedAt
                  : Date.now(),
              expiresAt:
                typeof item.expiresAt === 'number'
                  ? item.expiresAt
                  : Date.now(),
            }))
        : [];
      if (this.state.showResultPicker) {
        m.redraw();
      }
    } catch (error) {
      if (DEBUG_AI_PANEL) {
        console.warn('[AIPanel] Failed to post window heartbeat:', error);
      }
    }
  }

  private getSortedAnalysisResults(): AnalysisResultPickerItem[] {
    const latestId = this.state.latestAnalysisSnapshot?.snapshotId;
    const activeRank = new Map<string, number>();
    this.activeResultWindowStates.forEach((state, index) => {
      if (state.latestSnapshotId && !activeRank.has(state.latestSnapshotId)) {
        activeRank.set(state.latestSnapshotId, index);
      }
    });

    return [...this.availableAnalysisResults].sort((left, right) => {
      const leftRank =
        left.id === latestId
          ? -2
          : activeRank.get(left.id) ?? Number.MAX_SAFE_INTEGER;
      const rightRank =
        right.id === latestId
          ? -2
          : activeRank.get(right.id) ?? Number.MAX_SAFE_INTEGER;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return right.createdAt - left.createdAt;
    });
  }

  /** Fetch persisted analysis-result snapshots for the result picker. */
  private async fetchAnalysisResults(
    options: {silent?: boolean} = {},
  ): Promise<void> {
    if (!options.silent) {
      this.state.resultPickerLoading = true;
    }
    this.state.resultPickerError = null;
    this.state.resultComparisonError = null;
    if (!options.silent) {
      m.redraw();
    }

    try {
      const url = new URL(
        buildSmartPerfettoWorkspaceApiUrl(
          this.state.settings.backendUrl,
          'analysis-results',
        ),
        window.location.href,
      );
      url.searchParams.set('limit', '500');

      const response = await this.fetchBackend(url.toString());
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      this.availableAnalysisResults = (
        Array.isArray(data.results) ? data.results : []
      )
        .map((item: any) => this.normalizeAnalysisResultItem(item))
        .filter(
          (
            item: AnalysisResultPickerItem | null,
          ): item is AnalysisResultPickerItem => item !== null,
        );
      this.reconcileLatestAnalysisSnapshotFromResults();
      this.syncResultPickerSelection();
    } catch (error) {
      console.warn('[AIPanel] Failed to fetch analysis results:', error);
      this.availableAnalysisResults = [];
      this.state.resultPickerError =
        error instanceof Error
          ? error.message
          : 'Failed to load analysis results';
    } finally {
      if (!options.silent) {
        this.state.resultPickerLoading = false;
      }
      m.redraw();
    }
  }

  private latestSnapshotFromPickerItem(
    item: AnalysisResultPickerItem,
  ): LatestAnalysisSnapshot {
    return {
      snapshotId: item.id,
      status: item.status,
      sceneType: item.sceneType,
      metricCount: item.metrics?.length ?? 0,
      evidenceRefCount: item.evidenceRefs?.length ?? 0,
      traceId: item.traceId,
      sessionId: item.sessionId,
      runId: item.runId,
      reportId: item.reportId,
      visibility: item.visibility,
      createdAt: item.createdAt,
    };
  }

  private resolveCurrentAnalysisResultSnapshotId(): string | undefined {
    const latestId = this.state.latestAnalysisSnapshot?.snapshotId;
    if (
      latestId &&
      this.availableAnalysisResults.some((item) => item.id === latestId)
    ) {
      return latestId;
    }

    const sessionId = this.state.agentSessionId || this.state.currentSessionId;
    const traceId = this.state.backendTraceId;
    const candidates = this.availableAnalysisResults
      .filter(
        (item) =>
          (sessionId && item.sessionId === sessionId) ||
          (traceId && item.traceId === traceId),
      )
      .sort((left, right) => right.createdAt - left.createdAt);
    return candidates[0]?.id;
  }

  private reconcileLatestAnalysisSnapshotFromResults(): void {
    const snapshotId = this.resolveCurrentAnalysisResultSnapshotId();
    if (!snapshotId) return;
    const item = this.availableAnalysisResults.find(
      (result) => result.id === snapshotId,
    );
    if (!item) return;
    if (this.state.latestAnalysisSnapshot?.snapshotId === item.id) return;
    this.state.latestAnalysisSnapshot = this.latestSnapshotFromPickerItem(item);
  }

  private normalizeAnalysisResultItem(
    item: any,
  ): AnalysisResultPickerItem | null {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') {
      return null;
    }
    const metrics = Array.isArray(item.metrics)
      ? item.metrics
          .filter((metric: any) => metric && typeof metric === 'object')
          .map((metric: any) => ({
            key: String(metric.key || ''),
            label: String(metric.label || metric.key || ''),
            group: String(metric.group || 'general'),
            value:
              typeof metric.value === 'number' ||
              typeof metric.value === 'string' ||
              metric.value === null
                ? metric.value
                : null,
            unit: typeof metric.unit === 'string' ? metric.unit : undefined,
            confidence:
              typeof metric.confidence === 'number'
                ? metric.confidence
                : undefined,
          }))
      : [];

    return {
      id: item.id,
      traceId: typeof item.traceId === 'string' ? item.traceId : '',
      sessionId: typeof item.sessionId === 'string' ? item.sessionId : '',
      runId: typeof item.runId === 'string' ? item.runId : '',
      reportId: typeof item.reportId === 'string' ? item.reportId : undefined,
      createdBy:
        typeof item.createdBy === 'string' ? item.createdBy : undefined,
      visibility:
        typeof item.visibility === 'string' ? item.visibility : 'private',
      privateContext: parseAnalysisResultPrivateContext(item.privateContext),
      sceneType:
        typeof item.sceneType === 'string' ? item.sceneType : 'general',
      title: typeof item.title === 'string' ? item.title : item.id,
      userQuery: typeof item.userQuery === 'string' ? item.userQuery : '',
      traceLabel:
        typeof item.traceLabel === 'string'
          ? item.traceLabel
          : typeof item.traceId === 'string'
            ? item.traceId
            : '',
      status: typeof item.status === 'string' ? item.status : 'partial',
      createdAt:
        typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      expiresAt:
        typeof item.expiresAt === 'number' ? item.expiresAt : undefined,
      metrics,
      evidenceRefs: Array.isArray(item.evidenceRefs) ? item.evidenceRefs : [],
    };
  }

  private syncResultPickerSelection(): void {
    const ids = new Set(this.availableAnalysisResults.map((item) => item.id));
    const latestId = this.state.latestAnalysisSnapshot?.snapshotId;
    const currentBaseline = this.state.selectedResultBaselineId;

    if (currentBaseline && !ids.has(currentBaseline)) {
      this.state.selectedResultBaselineId = null;
    }
    if (!this.state.selectedResultBaselineId && latestId && ids.has(latestId)) {
      this.state.selectedResultBaselineId = latestId;
    }
    if (!this.state.selectedResultBaselineId) {
      this.state.selectedResultBaselineId =
        this.availableAnalysisResults[0]?.id ?? null;
    }

    const nextCandidates = new Set<string>();
    for (const id of this.state.selectedResultCandidateIds) {
      if (ids.has(id) && id !== this.state.selectedResultBaselineId) {
        nextCandidates.add(id);
      }
    }
    this.state.selectedResultCandidateIds = nextCandidates;
  }

  private selectResultBaseline(snapshotId: string): void {
    this.state.selectedResultBaselineId = snapshotId;
    if (this.state.selectedResultCandidateIds.has(snapshotId)) {
      const next = new Set(this.state.selectedResultCandidateIds);
      next.delete(snapshotId);
      this.state.selectedResultCandidateIds = next;
    }
    m.redraw();
  }

  private toggleResultCandidate(snapshotId: string): void {
    if (snapshotId === this.state.selectedResultBaselineId) return;
    const next = new Set(this.state.selectedResultCandidateIds);
    if (next.has(snapshotId)) {
      next.delete(snapshotId);
    } else {
      next.add(snapshotId);
    }
    this.state.selectedResultCandidateIds = next;
    m.redraw();
  }

  private async updateAnalysisResultVisibility(
    snapshotId: string,
    visibility: 'private' | 'workspace',
  ): Promise<void> {
    if (this.resultVisibilityUpdatingIds.has(snapshotId)) return;
    this.resultVisibilityUpdatingIds.add(snapshotId);
    m.redraw();

    try {
      const url = buildSmartPerfettoWorkspaceApiUrl(
        this.state.settings.backendUrl,
        'analysis-results',
        `/${encodeURIComponent(snapshotId)}`,
      );
      const response = await this.fetchBackend(url, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({visibility}),
      });
      let snapshot: unknown;
      try {
        snapshot = await readAnalysisResultVisibilityResponse(response);
      } catch (error) {
        if (error instanceof PrivateContextNotShareableError) {
          // The backend knows the run read private material: keep it local and hide Share.
          this.availableAnalysisResults = this.availableAnalysisResults.map(
            (item) => item.id === snapshotId ? {...item, privateContext: 'unknown'} : item,
          );
        }
        throw error;
      }
      const updated = this.normalizeAnalysisResultItem(snapshot);
      if (!updated) {
        await this.fetchAnalysisResults();
        return;
      }

      this.availableAnalysisResults = this.availableAnalysisResults.map(
        (item) => (item.id === updated.id ? updated : item),
      );
      if (this.state.latestAnalysisSnapshot?.snapshotId === updated.id) {
        this.state.latestAnalysisSnapshot = {
          ...this.state.latestAnalysisSnapshot,
          visibility: updated.visibility,
        };
      }
    } catch (error) {
      console.warn(
        '[AIPanel] Failed to update analysis result visibility:',
        error,
      );
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content:
          error instanceof Error
            ? uiText(
                `更新分析结果可见性失败：${error.message}`,
                `Failed to update analysis-result visibility: ${error.message}`,
              )
            : uiText(
                '更新分析结果可见性失败。',
                'Failed to update analysis-result visibility.',
              ),
        timestamp: Date.now(),
      });
    } finally {
      this.resultVisibilityUpdatingIds.delete(snapshotId);
      m.redraw();
    }
  }

  private formatComparisonNumber(value: number): string {
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(2).replace(/\.?0+$/, '');
  }

  private formatComparisonMetricValue(
    cell: AnalysisResultComparisonCell | undefined,
    unit?: string,
  ): string {
    if (!cell || cell.value === null || cell.value === undefined) {
      return 'missing';
    }
    const value =
      typeof cell.numericValue === 'number' ? cell.numericValue : cell.value;
    const formattedValue =
      typeof value === 'number'
        ? this.formatComparisonNumber(value)
        : String(value);
    const displayUnit = cell.unit || unit;
    return displayUnit ? `${formattedValue} ${displayUnit}` : formattedValue;
  }

  private formatComparisonDelta(
    delta: AnalysisResultComparisonDelta | undefined,
    row: AnalysisResultComparisonMatrixRow,
  ): string {
    if (!delta || delta.deltaValue === null) return 'n/a';
    const valueSign = delta.deltaValue > 0 ? '+' : '';
    const value = `${valueSign}${this.formatComparisonNumber(delta.deltaValue)}`;
    const pct =
      typeof delta.deltaPct === 'number'
        ? ` (${delta.deltaPct > 0 ? '+' : ''}${this.formatComparisonNumber(delta.deltaPct)}%)`
        : '';
    const unit = row.unit ? ` ${row.unit}` : '';
    return `${value}${unit}${pct}, ${delta.assessment}`;
  }

  private escapeMarkdownTableCell(value: string): string {
    return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  }

  private formatComparisonResultMessage(
    comparison: AnalysisResultComparisonRun,
  ): string {
    const result = comparison.result;
    if (!result) {
      return uiText(
        `**分析结果对比已创建**\n\n对比：\`${comparison.id}\`\n状态：${comparison.status}`,
        `**Analysis-result comparison created**\n\nComparison: \`${comparison.id}\`\nStatus: ${comparison.status}`,
      );
    }

    const matrix = result.matrix;
    const inputSnapshotIds = matrix.inputSnapshots.map(
      (item) => item.snapshotId,
    );
    const baseline = matrix.inputSnapshots.find(
      (item) => item.snapshotId === matrix.baselineSnapshotId,
    );
    const candidates = matrix.inputSnapshots.filter(
      (item) => item.snapshotId !== matrix.baselineSnapshotId,
    );
    const rows = matrix.rows.slice(0, 12);
    const tableRows = rows.map((row) => {
      const candidateSummary = candidates
        .map((snapshot) => {
          const cell = row.cells.find(
            (item) => item.snapshotId === snapshot.snapshotId,
          );
          const delta = row.deltas.find(
            (item) => item.snapshotId === snapshot.snapshotId,
          );
          const title =
            snapshot.title || snapshot.traceLabel || snapshot.snapshotId;
          return `${title} (${formatAnalysisResultRef(snapshot.snapshotId, inputSnapshotIds)}): ${this.formatComparisonMetricValue(cell, row.unit)}, Δ ${this.formatComparisonDelta(delta, row)}`;
        })
        .join('; ');
      return [
        this.escapeMarkdownTableCell(row.label || row.metricKey),
        this.escapeMarkdownTableCell(
          this.formatComparisonMetricValue(row.baseline, row.unit),
        ),
        this.escapeMarkdownTableCell(candidateSummary || 'n/a'),
      ];
    });
    const table =
      tableRows.length > 0
        ? [
            uiText(
              '| 指标 | 基线 | 候选值与差异 |',
              '| Metric | Baseline | Candidate values and deltas |',
            ),
            '|---|---:|---|',
            ...tableRows.map((row) => `| ${row[0]} | ${row[1]} | ${row[2]} |`),
          ].join('\n')
        : uiText('没有可展示的指标行。', 'No metric rows are available.');

    const exportUrl = buildSmartPerfettoWorkspaceApiUrl(
      this.state.settings.backendUrl,
      'comparisons',
      `/${encodeURIComponent(comparison.id)}/report/export`,
    );
    const hiddenRows = matrix.rows.length - rows.length;
    const hiddenText =
      hiddenRows > 0
        ? uiText(
            `\n\n还有 ${hiddenRows} 行未在消息中展开，完整内容见 HTML 报告。`,
            `\n\n${hiddenRows} more rows are omitted from this message. See the HTML report for the full result.`,
          )
        : '';
    const baselineTitle =
      baseline?.title ||
      baseline?.traceLabel ||
      baseline?.snapshotId ||
      'baseline';
    const candidateTitles = candidates
      .map(
        (item) =>
          `${item.title || item.traceLabel || item.snapshotId} (${formatAnalysisResultRef(item.snapshotId, inputSnapshotIds)})`,
      )
      .join(', ');
    const baselineRef = baseline?.snapshotId
      ? ` (${formatAnalysisResultRef(baseline.snapshotId, inputSnapshotIds)})`
      : '';

    return [
      uiText(
        '**分析结果对比已完成**',
        '**Analysis-result comparison complete**',
      ),
      '',
      uiText(`对比：\`${comparison.id}\``, `Comparison: \`${comparison.id}\``),
      uiText(
        `基线：${baselineTitle}${baselineRef}`,
        `Baseline: ${baselineTitle}${baselineRef}`,
      ),
      uiText(
        `候选：${candidateTitles || 'n/a'}`,
        `Candidates: ${candidateTitles || 'n/a'}`,
      ),
      uiText(
        `显著变化：${result.significantChanges.length}`,
        `Significant changes: ${result.significantChanges.length}`,
      ),
      '',
      table,
      hiddenText,
      '',
      uiText(
        `[导出 HTML 报告](${exportUrl})`,
        `[Export HTML report](${exportUrl})`,
      ),
    ].join('\n');
  }

  private isSimilarityRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object';
  }

  private normalizeSimilarityReason(
    value: unknown,
  ): SimilarityMatchReason | null {
    if (!this.isSimilarityRecord(value) || typeof value.feature !== 'string') {
      return null;
    }
    const currentValue = this.normalizeSimilarityReasonValue(
      value.currentValue,
    );
    const matchedValue = this.normalizeSimilarityReasonValue(
      value.matchedValue,
    );
    return {
      feature: value.feature,
      ...(currentValue !== undefined ? {currentValue} : {}),
      ...(matchedValue !== undefined ? {matchedValue} : {}),
      weight:
        typeof value.weight === 'number' && Number.isFinite(value.weight)
          ? value.weight
          : 0,
    };
  }

  private normalizeSimilarityReasonValue(
    value: unknown,
  ): string | number | boolean | undefined {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    return undefined;
  }

  private normalizeSimilarityHint(value: unknown): SimilarityHintV1 | null {
    if (!this.isSimilarityRecord(value)) return null;
    const source = value.source;
    if (source !== 'analysis_result_snapshot' && source !== 'case_library') {
      return null;
    }
    const band = value.band;
    if (band !== 'strong' && band !== 'partial' && band !== 'background') {
      return null;
    }
    if (
      typeof value.id !== 'string' ||
      typeof value.sourceId !== 'string' ||
      value.allowedUse !== 'navigation_hint_only'
    ) {
      return null;
    }
    return {
      schemaVersion: 1,
      id: value.id,
      source,
      sourceId: value.sourceId,
      score:
        typeof value.score === 'number' && Number.isFinite(value.score)
          ? value.score
          : 0,
      band,
      matchReasons: Array.isArray(value.matchReasons)
        ? value.matchReasons
            .map((item) => this.normalizeSimilarityReason(item))
            .filter((item): item is SimilarityMatchReason => item !== null)
        : [],
      limitations: Array.isArray(value.limitations)
        ? value.limitations.filter(
            (item): item is string => typeof item === 'string',
          )
        : [],
      allowedUse: 'navigation_hint_only',
    };
  }

  private normalizeSimilarityResponse(
    value: unknown,
  ): AnalysisResultSimilarityResponse {
    if (!this.isSimilarityRecord(value)) {
      return {success: false, error: 'Invalid similarity response'};
    }
    const hints = Array.isArray(value.hints)
      ? value.hints
          .map((item) => this.normalizeSimilarityHint(item))
          .filter((item): item is SimilarityHintV1 => item !== null)
      : [];
    const snapshotHints = Array.isArray(value.snapshotHints)
      ? value.snapshotHints
          .map((item) => this.normalizeSimilarityHint(item))
          .filter((item): item is SimilarityHintV1 => item !== null)
      : hints.filter((item) => item.source === 'analysis_result_snapshot');
    const caseHints = Array.isArray(value.caseHints)
      ? value.caseHints
          .map((item) => this.normalizeSimilarityHint(item))
          .filter((item): item is SimilarityHintV1 => item !== null)
      : hints.filter((item) => item.source === 'case_library');
    const normalizedHints =
      hints.length > 0 ? hints : [...snapshotHints, ...caseHints];
    const response: AnalysisResultSimilarityResponse = {
      success: value.success === true,
      snapshotHints,
      caseHints,
      hints: normalizedHints,
      count:
        typeof value.count === 'number' && Number.isFinite(value.count)
          ? value.count
          : normalizedHints.length,
    };
    if (value.allowedUse === 'navigation_hint_only') {
      response.allowedUse = 'navigation_hint_only';
    }
    if (value.schemaVersion === 1) {
      response.schemaVersion = 1;
    }
    if (typeof value.snapshotId === 'string') {
      response.snapshotId = value.snapshotId;
    }
    if (typeof value.error === 'string') {
      response.error = value.error;
    }
    return response;
  }

  private async fetchSimilarAnalysisResult(snapshotId: string): Promise<void> {
    if (this.state.resultSimilarity.loadingSnapshotId) return;
    this.state.resultSimilarity = {
      loadingSnapshotId: snapshotId,
      error: null,
      result: this.state.resultSimilarity.result,
    };
    m.redraw();

    try {
      const url = buildSmartPerfettoWorkspaceApiUrl(
        this.state.settings.backendUrl,
        'analysis-results',
        `/${encodeURIComponent(snapshotId)}/similarity`,
      );
      const response = await this.fetchBackend(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({limit: 5, includeCases: true}),
      });
      const data = this.normalizeSimilarityResponse(
        await response.json().catch(() => ({})),
      );
      if (!response.ok || !data.success) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }
      this.state.resultSimilarity = {
        loadingSnapshotId: null,
        error: null,
        result: data,
      };
    } catch (error) {
      this.state.resultSimilarity = {
        loadingSnapshotId: null,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to load similarity hints',
        result: null,
      };
    } finally {
      m.redraw();
    }
  }

  private formatSimilaritySource(source: SimilarityHintV1['source']): string {
    return source === 'analysis_result_snapshot' ? 'Snapshot' : 'Case';
  }

  private formatSimilarityReason(reason: SimilarityMatchReason): string {
    const current =
      reason.currentValue === undefined
        ? ''
        : `: ${String(reason.currentValue)}`;
    const matched =
      reason.matchedValue === undefined
        ? ''
        : ` -> ${String(reason.matchedValue)}`;
    return `${reason.feature}${current}${matched}`;
  }

  private renderSimilarityHint(hint: SimilarityHintV1): m.Vnode {
    return m('div.ai-result-similarity-hint', {key: hint.id}, [
      m('div.ai-result-similarity-hint-header', [
        m(
          'span.ai-result-similarity-source',
          this.formatSimilaritySource(hint.source),
        ),
        m('span.ai-result-similarity-id', hint.sourceId),
        m(`span.ai-result-similarity-band.${hint.band}`, hint.band),
        m(
          'span.ai-result-similarity-score',
          `${Math.round(hint.score * 100)}%`,
        ),
      ]),
      hint.matchReasons.length > 0
        ? m(
            'div.ai-result-similarity-reasons',
            hint.matchReasons
              .slice(0, 4)
              .map((reason) =>
                m(
                  'span.ai-result-similarity-reason',
                  this.formatSimilarityReason(reason),
                ),
              ),
          )
        : null,
      hint.limitations.length > 0
        ? m(
            'div.ai-result-similarity-limitations',
            hint.limitations.slice(0, 2).join(' '),
          )
        : null,
    ]);
  }

  private renderResultSimilaritySummary(): m.Children {
    const state = this.state.resultSimilarity;
    if (state.loadingSnapshotId) {
      return m('section.ai-result-similarity-summary.loading', [
        m('div.ai-result-similarity-header', [
          m('i.pf-icon', 'travel_explore'),
          m('span', uiText('正在查找相似结果…', 'Finding similar results…')),
        ]),
      ]);
    }
    if (state.error) {
      return m('section.ai-result-similarity-summary.error', [
        m('div.ai-result-similarity-header', [
          m('i.pf-icon', 'error'),
          m(
            'span',
            uiText(
              `相似结果加载失败：${state.error}`,
              `Failed to load similar results: ${state.error}`,
            ),
          ),
        ]),
      ]);
    }
    const result = state.result;
    if (!result) return null;
    const hints = result.hints ?? [];
    return m('section.ai-result-similarity-summary', [
      m('div.ai-result-similarity-header', [
        m('i.pf-icon', 'travel_explore'),
        m('span', uiText('相似结果提示', 'Similar-result hints')),
        m('span.ai-result-similarity-policy', 'navigation_hint_only'),
        result.snapshotId
          ? m(
              'span.ai-result-similarity-id',
              formatAnalysisResultRef(
                result.snapshotId,
                this.availableAnalysisResults.map((item) => item.id),
              ),
            )
          : null,
      ]),
      hints.length > 0
        ? m(
            'div.ai-result-similarity-list',
            hints.slice(0, 5).map((hint) => this.renderSimilarityHint(hint)),
          )
        : m(
            'div.ai-result-similarity-empty',
            uiText(
              '没有找到足够相似的历史结果或案例。',
              'No sufficiently similar historical results or cases were found.',
            ),
          ),
    ]);
  }

  private async createAnalysisResultComparison(input: {
    baseline: AnalysisResultPickerItem;
    candidates: AnalysisResultPickerItem[];
    query: string;
    closePicker?: boolean;
  }): Promise<void> {
    if (this.state.resultComparisonLoading) return;
    if (input.candidates.length === 0) return;

    this.state.resultComparisonLoading = true;
    this.state.resultComparisonError = null;
    m.redraw();

    try {
      const query =
        input.query.trim() ||
        uiText(
          `对比 ${input.baseline.title || input.baseline.id} 与 ${input.candidates
            .map((item) => item.title || item.id)
            .join('、')}`,
          `Compare ${input.baseline.title || input.baseline.id} with ${input.candidates
            .map((item) => item.title || item.id)
            .join(', ')}`,
        );
      const url = buildSmartPerfettoWorkspaceApiUrl(
        this.state.settings.backendUrl,
        'comparisons',
      );
      const response = await this.fetchBackend(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          baselineSnapshotId: input.baseline.id,
          candidateSnapshotIds: input.candidates.map((item) => item.id),
          query,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message =
          typeof data.error === 'string'
            ? data.error
            : `HTTP ${response.status}`;
        throw new Error(message);
      }

      const comparison = data.comparison as
        | AnalysisResultComparisonRun
        | undefined;
      if (!comparison?.id) {
        throw new Error(
          uiText(
            '对比响应缺少 comparison.id',
            'Comparison response is missing comparison.id',
          ),
        );
      }

      if (this.state.input.trim() === query) {
        this.state.input = '';
      }
      this.addMessage({
        id: this.generateId(),
        role: 'assistant',
        content: this.formatComparisonResultMessage(comparison),
        timestamp: Date.now(),
      });
      if (input.closePicker !== false) {
        this.state.showResultPicker = false;
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : uiText('创建对比失败', 'Failed to create comparison');
      this.state.resultComparisonError = message;
      this.addMessage({
        id: this.generateId(),
        role: 'system',
        content: uiText(
          `创建分析结果对比失败：${message}`,
          `Failed to create analysis-result comparison: ${message}`,
        ),
        timestamp: Date.now(),
      });
    } finally {
      this.state.resultComparisonLoading = false;
      m.redraw();
    }
  }

  private async startSelectedResultComparison(): Promise<void> {
    const baseline = this.availableAnalysisResults.find(
      (item) => item.id === this.state.selectedResultBaselineId,
    );
    const candidates = this.availableAnalysisResults.filter((item) =>
      this.state.selectedResultCandidateIds.has(item.id),
    );
    if (!baseline || candidates.length === 0) return;
    const query =
      this.state.input.trim() ||
      uiText(
        `对比 ${baseline.title || baseline.id} 与 ${candidates
          .map((item) => item.title || item.id)
          .join('、')}`,
        `Compare ${baseline.title || baseline.id} with ${candidates
          .map((item) => item.title || item.id)
          .join(', ')}`,
      );
    await this.createAnalysisResultComparison({
      baseline,
      candidates,
      query,
      closePicker: true,
    });
  }

  private formatAnalysisResultTime(timestamp: number): string {
    if (!Number.isFinite(timestamp)) return '';
    return new Date(timestamp).toLocaleString(
      uiOutputLanguage() === 'zh-CN' ? 'zh-CN' : 'en-US',
    );
  }

  private formatAnalysisResultStatus(status: string): string {
    if (status === 'ready') return uiText('就绪', 'Ready');
    if (status === 'failed') return uiText('失败', 'Failed');
    return uiText('部分完成', 'Partial');
  }

  private renderResultPicker(): m.Vnode {
    const selectedCount = this.state.selectedResultCandidateIds.size;
    const canPrepare =
      !!this.state.selectedResultBaselineId && selectedCount > 0;
    const comparisonLoading = this.state.resultComparisonLoading;

    return m('aside.ai-trace-picker-sidebar.ai-result-picker-sidebar', [
      m('div.ai-trace-picker-sidebar-header', [
        m('i.pf-icon', 'fact_check'),
        m('span', uiText('选择分析结果', 'Choose analysis results')),
        m(
          'button.ai-trace-picker-sidebar-close',
          {
            onclick: () => {
              this.state.showResultPicker = false;
              m.redraw();
            },
            title: uiText('关闭', 'Close'),
          },
          m('i.pf-icon', 'close'),
        ),
      ]),
      m('div.ai-trace-picker-sidebar-body', [
        m('div.ai-result-picker', [
          this.state.resultPickerLoading
            ? m(
                'div.ai-trace-picker-loading',
                uiText('正在加载分析结果…', 'Loading analysis results…'),
              )
            : this.state.resultPickerError
              ? m('div.ai-result-picker-error', [
                  m(
                    'div',
                    uiText(
                      `加载失败：${this.state.resultPickerError}`,
                      `Load failed: ${this.state.resultPickerError}`,
                    ),
                  ),
                  m(
                    'button.ai-result-picker-text-btn',
                    {
                      onclick: () => this.fetchAnalysisResults(),
                    },
                    uiText('重试', 'Retry'),
                  ),
                ])
              : m('div.ai-result-picker-list', [
                  this.availableAnalysisResults.length > 0
                    ? this.getSortedAnalysisResults().map((item) =>
                        this.renderResultPickerItem(item),
                      )
                    : m(
                        'div.ai-trace-picker-empty',
                        uiText(
                          '当前 workspace 还没有可用于对比的分析结果。',
                          'This workspace has no analysis results available for comparison.',
                        ),
                      ),
                ]),
        ]),
        this.renderResultSimilaritySummary(),
        this.availableAnalysisResults.length > 0
          ? m('div.ai-trace-picker-sidebar-actions.ai-result-picker-actions', [
              this.state.resultComparisonError
                ? m(
                    'span.ai-result-picker-action-error',
                    uiText(
                      `对比失败：${this.state.resultComparisonError}`,
                      `Comparison failed: ${this.state.resultComparisonError}`,
                    ),
                  )
                : null,
              m(
                'button.ai-result-picker-primary',
                {
                  disabled: !canPrepare || comparisonLoading,
                  onclick: () => {
                    void this.startSelectedResultComparison();
                  },
                },
                comparisonLoading
                  ? uiText('正在对比…', 'Comparing…')
                  : uiText('开始对比', 'Start comparison'),
              ),
              m(
                'button.ai-result-picker-secondary',
                {
                  disabled: comparisonLoading,
                  onclick: () => {
                    this.state.selectedResultBaselineId =
                      this.state.latestAnalysisSnapshot?.snapshotId ?? null;
                    this.state.selectedResultCandidateIds = new Set();
                    this.state.resultComparisonError = null;
                    this.syncResultPickerSelection();
                    m.redraw();
                  },
                },
                uiText('重置', 'Reset'),
              ),
              m(
                'span.ai-result-picker-selection',
                canPrepare
                  ? `1 baseline · ${selectedCount} candidate`
                  : uiText(
                      '请选择基线和候选结果',
                      'Choose a baseline and candidate',
                    ),
              ),
            ])
          : null,
      ]),
    ]);
  }

  private renderResultPickerItem(item: AnalysisResultPickerItem): m.Vnode {
    const isBaseline = item.id === this.state.selectedResultBaselineId;
    const isCandidate = this.state.selectedResultCandidateIds.has(item.id);
    const isCurrent = item.id === this.state.latestAnalysisSnapshot?.snapshotId;
    const activeWindow = this.activeResultWindowStates.find(
      (state) => state.latestSnapshotId === item.id,
    );
    const isVisibilityUpdating = this.resultVisibilityUpdatingIds.has(item.id);
    const isSimilarityLoading =
      this.state.resultSimilarity.loadingSnapshotId === item.id;
    const metricCount = item.metrics?.length ?? 0;
    const evidenceCount = item.evidenceRefs?.length ?? 0;

    return m(
      'div.ai-result-picker-item',
      {
        key: item.id,
        class: [
          isBaseline ? 'baseline' : '',
          isCandidate ? 'candidate' : '',
          isCurrent ? 'current' : '',
        ]
          .filter(Boolean)
          .join(' '),
      },
      [
        m('div.ai-result-picker-item-main', [
          m('div.ai-result-picker-title-row', [
            m('div.ai-result-picker-item-name', item.title || item.id),
            m(
              'span.ai-result-picker-pill.ref-id',
              {title: uiText(`快照：${item.id}`, `Snapshot: ${item.id}`)},
              formatAnalysisResultRef(
                item.id,
                this.availableAnalysisResults.map((result) => result.id),
              ),
            ),
            isCurrent
              ? m(
                  'span.ai-result-picker-pill.current',
                  uiText('当前', 'Current'),
                )
              : null,
            activeWindow
              ? m(
                  'span.ai-result-picker-pill.active-window',
                  uiText('已打开', 'Open'),
                )
              : null,
            m(
              `span.ai-result-picker-pill.${item.status === 'ready' ? 'ready' : item.status === 'failed' ? 'failed' : 'partial'}`,
              this.formatAnalysisResultStatus(item.status),
            ),
          ]),
          m(
            'div.ai-result-picker-query',
            item.userQuery || item.traceLabel || item.traceId,
          ),
          m(
            'div.ai-result-picker-item-meta',
            [
              item.sceneType,
              activeWindow?.traceTitle,
              item.traceLabel || item.traceId,
              this.formatAnalysisResultTime(item.createdAt),
              item.createdBy || '',
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          m('div.ai-result-picker-coverage', [
            uiText(`${metricCount} 个指标`, `${metricCount} metrics`),
            evidenceCount
              ? uiText(
                  ` · ${evidenceCount} 条证据引用`,
                  ` · ${evidenceCount} refs`,
                )
              : '',
            ` · ${item.visibility}`,
          ]),
        ]),
        m('div.ai-result-picker-item-actions', [
          m(
            'button.ai-result-picker-role-btn',
            {
              class: isBaseline ? 'active' : '',
              onclick: () => this.selectResultBaseline(item.id),
              title: uiText('设为基线', 'Set as baseline'),
            },
            uiText('基线', 'Baseline'),
          ),
          m(
            'button.ai-result-picker-role-btn',
            {
              class: isCandidate ? 'active' : '',
              disabled: isBaseline,
              onclick: () => this.toggleResultCandidate(item.id),
              title: isBaseline
                ? uiText(
                    '基线不能同时作为候选',
                    'The baseline cannot also be a candidate',
                  )
                : uiText('加入候选', 'Add as candidate'),
            },
            uiText('候选', 'Candidate'),
          ),
          m(
            'button.ai-result-picker-role-btn.ai-result-picker-icon-btn',
            {
              disabled: !!this.state.resultSimilarity.loadingSnapshotId,
              onclick: () => {
                void this.fetchSimilarAnalysisResult(item.id);
              },
              title: uiText('查找相似结果', 'Find similar results'),
            },
            m(
              'i.pf-icon',
              isSimilarityLoading ? 'hourglass_empty' : 'travel_explore',
            ),
          ),
          analysisResultShareable(item)
            ? m(
                'button.ai-result-picker-role-btn',
                {
                  disabled: isVisibilityUpdating,
                  onclick: () =>
                    this.updateAnalysisResultVisibility(item.id, 'workspace'),
                  title: uiText(
                    '设为 workspace 可见',
                    'Make visible to workspace',
                  ),
                },
                isVisibilityUpdating ? '…' : uiText('共享', 'Share'),
              )
            : item.visibility === 'private'
              ? m(
                  'span.ai-result-picker-pill',
                  {title: uiText(
                    '读取过私有源码或知识库（或无法确认）的分析只对创建者可见',
                    'An analysis that read (or may have read) private source or knowledge stays with its creator',
                  )},
                  uiText('仅自己可见', 'Only you'),
                )
              : null,
        ]),
      ],
    );
  }

  /** Render the legacy shortcut for pairing the page trace with one comparison trace. */
  private renderTracePicker(): m.Vnode {
    return m('aside.ai-trace-picker-sidebar', [
      m('div.ai-trace-picker-sidebar-header', [
        m('i.pf-icon', 'compare_arrows'),
        m('span', uiText('选择对比 Trace', 'Choose a comparison trace')),
        m(
          'button.ai-trace-picker-sidebar-close',
          {
            onclick: () => {
              this.state.showTracePicker = false;
              m.redraw();
            },
            title: uiText('关闭', 'Close'),
          },
          m('i.pf-icon', 'close'),
        ),
      ]),
      m('div.ai-trace-picker-sidebar-body', [
        m('div.ai-trace-picker', [
          this.state.comparisonTraceLoading
            ? m(
                'div.ai-trace-picker-loading',
                uiText('加载 Trace 列表中...', 'Loading trace catalog...'),
              )
            : m('div.ai-trace-picker-list', [
                // Show available traces from backend
                this.availableTraces.length > 0
                  ? this.availableTraces
                      .filter((t) => t.id !== this.state.backendTraceId)
                      .map((t) =>
                        m(
                          'div.ai-trace-picker-item',
                          {
                            key: t.id,
                            onclick: this.isAnalysisIdentityLocked()
                              ? undefined
                              : () =>
                                  this.enterComparisonMode(t.id, t.filename),
                            class: [
                              this.state.referenceTraceId === t.id
                                ? 'selected'
                                : '',
                              this.isAnalysisIdentityLocked() ? 'disabled' : '',
                            ]
                              .filter(Boolean)
                              .join(' '),
                          },
                          [
                            m('div.ai-trace-picker-item-name', t.filename),
                            m(
                              'div.ai-trace-picker-item-meta',
                              [
                                t.uploadedAt
                                  ? new Date(t.uploadedAt).toLocaleString()
                                  : '',
                                t.size
                                  ? ` · ${(t.size / 1024 / 1024).toFixed(1)}MB`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(''),
                            ),
                          ],
                        ),
                      )
                  : m(
                      'div.ai-trace-picker-empty',
                      uiText(
                        '没有可用的对比 Trace。请先上传另一个 Trace 文件到后端。',
                        'No comparison trace is available. Upload another trace to the backend first.',
                      ),
                    ),
              ]),
        ]),
        this.state.referenceTraceId
          ? m('div.ai-trace-picker-sidebar-actions', [
              m(
                'button.ai-btn-secondary',
                {
                  onclick: () => this.exitComparisonMode(),
                  disabled: this.isAnalysisIdentityLocked(),
                },
                uiText('退出对比', 'Exit comparison'),
              ),
            ])
          : null,
      ]),
    ]);
  }

  /** Enter comparison mode with the page trace as the initial baseline. */
  private async enterComparisonMode(
    refTraceId: string,
    refTraceName: string,
  ): Promise<void> {
    if (this.isAnalysisIdentityLocked()) return;
    const currentTraceId = this.state.backendTraceId;
    if (!currentTraceId) return;
    this.tracePairWorkspaceController.open({
      scope: this.getTracePairWorkspaceScope(),
      currentTrace: {
        id: currentTraceId,
        filename: this.getCurrentTraceName(),
        fingerprint:
          this.state.currentTraceFingerprint ||
          this.getTraceFingerprint() ||
          undefined,
      },
    });
    this.tracePairWorkspaceController.setCatalog(this.availableTraces);
    this.tracePairWorkspaceController.selectTrace({
      pane: 'second',
      traceId: refTraceId,
    });
    this.state.showTracePicker = false;

    this.addMessage({
      id: this.generateId(),
      role: 'system',
      content: uiText(
        `**对比模式已激活**\n\n` +
          `- ${this.getTracePairPaneTitle('current')} Trace: ${this.getCurrentTraceName()}\n` +
          `- ${this.getTracePairPaneTitle('reference')} Trace: ${refTraceName}\n\n` +
          '已在同页双 Trace 工作区中打开。',
        `**Comparison mode is active**\n\n` +
          `- ${this.getTracePairPaneTitle('current')} trace: ${this.getCurrentTraceName()}\n` +
          `- ${this.getTracePairPaneTitle('reference')} trace: ${refTraceName}\n\n` +
          'The dual-trace workspace is open on this page.',
      ),
      timestamp: Date.now(),
    });
    this.saveCurrentSession();
    m.redraw();
  }

  /** Exit comparison mode. */
  private exitComparisonMode(): void {
    if (this.isAnalysisIdentityLocked()) return;
    const hadComparisonSession = this.retireBackendAgentSession();
    this.tracePairWorkspaceController.close();
    this.tracePairWorkspaceController.clearReference();
    this.clearTracePairSessionState();

    this.addMessage({
      id: this.generateId(),
      role: 'system',
      content: hadComparisonSession
        ? uiText(
            '已退出对比模式，回到单 Trace 分析。后续问题将开始新的单 Trace 会话。',
            'Exited comparison mode and returned to single-trace analysis. The next question will start a new single-trace session.',
          )
        : uiText(
            '已退出对比模式，回到单 Trace 分析。',
            'Exited comparison mode and returned to single-trace analysis.',
          ),
      timestamp: Date.now(),
    });
    this.saveCurrentSession();
    m.redraw();
  }
}
