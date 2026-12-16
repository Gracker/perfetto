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

import type {AnswerVerificationState} from './answer_verification';
import {getDefaultSmartPerfettoBackendUrl} from '../../core/smartperfetto_backend_url';

/**
 * Shared type definitions for the AI Assistant plugin.
 *
 * This module centralizes all interface definitions to prevent circular
 * dependencies between the various AI panel modules.
 */

import type {NavigationBookmark} from './navigation_bookmark_bar';
import type {DetectedScene} from './scene_navigation_bar';
import type {
  AnalysisReceipt,
  AnalysisReceiptV1,
  AnalysisReceiptV2,
  DataEnvelopeDisplay,
  KnowledgeCitationStatus,
  QueryReviewV1,
  RequestedSourceDepth,
  SourceCitationStatus,
  SourceClaimStatus,
  SourceDepth,
  UiActionProposalV1,
  SceneTimelineView,
  SceneReportReference,
} from './generated/data_contract.types';
import type {ServerRuntimeKind} from './provider_types';
import type {AnalysisResultPrivateContext} from './analysis_result_snapshot_state';
import type {RunSupplementEntry} from './run_supplement_state';
import type {UiLanguagePreference} from './ui_language';

export type {
  AnalysisReceipt,
  AnalysisReceiptV1,
  AnalysisReceiptV2,
  QueryReviewV1,
  RequestedSourceDepth,
  UiActionProposalV1,
};

/**
 * A chat message in the AI conversation.
 */
export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  /** Raw content is memory-only; browser persistence stores a safe marker. */
  privateContent?: boolean;
  /** Page-scoped status that must never survive browser storage. */
  transient?: boolean;
  flowTag?:
    | 'welcome'
    | 'streaming_flow'
    | 'answer_stream'
    | 'progress_note'
    | 'round_separator'
    | 'run_supplement';
  /** Model active when this user message was sent — used to show model-change badge */
  model?: string;
  sqlResult?: SqlQueryResult;
  query?: string;
  reportUrl?: string; // HTML report link
  sourceContext?: DataSourceContext;
  // Chart data for visualization (display.format: 'chart')
  chartData?: {
    type: 'pie' | 'bar' | 'histogram';
    title?: string;
    data: Array<{
      label: string;
      value: number;
      percentage?: number;
      color?: string;
    }>;
  };
  // Metric card data (display.format: 'metric')
  metricData?: {
    title: string;
    value: string | number;
    unit?: string;
    status?: 'good' | 'warning' | 'critical';
    delta?: string; // e.g., "+5%" or "-10ms"
  };
  teachingPipeline?: TeachingPipelineResult;
  teachingPinExecution?: TeachingPinExecutionResult;
  smartScenePreview?: SmartScenePreviewPayload;
  quickRun?: QuickRunReceipt;
  analysisReceipt?: AnalysisReceipt;
  /** Bounded terminal-run source-use metadata; never contains source references or text. */
  sourceUseReceipt?: SourceUseReceipt;
  /** A user supplement to a running analysis: its tracked delivery state. */
  runSupplement?: RunSupplementEntry;
  /** User turns only: the analysis context this question was sent with. */
  submittedAnalysisContext?: SubmittedAnalysisContext;
  /** Counts of selected knowledge delivered and cited; never paths or citations. */
  knowledgeUseReceipt?: KnowledgeUseReceipt;
  uiActionProposals?: UiActionProposalV1[];
  /** Compact provenance shown only for dedicated conversation answers. */
  conversationEvidence?: Array<{id: string; label: string; source?: string}>;
  /** Server-owned verification text, rendered separately from the canonical answer. */
  serverVerificationDetails?: string;
  /** Product-authored measurements from the same run as the canonical answer. */
  conclusionEvidenceMarkdown?: string;
  /** Server-owned partial/failure notice shown before the canonical answer. */
  serverVerificationNotice?: string;
  /** Exact finalized candidate identity that owns serverVerificationDetails. */
  serverVerificationBinding?: ServerVerificationBinding;
  /**
   * `unfinished`: a stored answer whose run ended without a verification
   * verdict, so the text stays but must not read as verified. Old stored
   * values read the same; analysis_completed clears it.
   */
  answerVerification?: AnswerVerificationState;
  /**
   * Display-only answer draft (see answer_draft.ts): streamed before the answer
   * is finalized and revocable. Never stored; the final answer replaces it and
   * clears this flag.
   */
  answerDraft?: boolean;
}

export interface ServerVerificationBinding {
  candidateRef: string;
  runId: string;
  attemptId: string;
  conclusionFingerprint: string;
}

export type SourceUseStatus =
  | 'pending'
  | 'not_needed'
  | 'disallowed'
  | 'no_queryable_anchor'
  | 'attempted'
  | 'located'
  | 'corroborated'
  | 'ambiguous_candidates'
  | 'not_found_complete'
  | 'search_incomplete'
  | 'unverified';

export type SourceMechanismStatus =
  | 'corroborated'
  | 'compatible'
  | 'ambiguous'
  | 'unverified';

/** Privacy-safe per-run projection of the terminal source decision. */
export interface SourceUseReceipt {
  schemaVersion: 'source_use_receipt@1';
  codeAwareMode: 'metadata_only' | 'provider_send';
  selectedCodebaseIds: string[];
  queriedCodebaseIds: string[];
  usedCodebaseIds: string[];
  sourceTextAvailable?: boolean;
  bindingVerificationStatus?: 'passed' | 'partial' | 'failed' | 'not_checked';
  status: SourceUseStatus;
  reasonCode?: Exclude<
    SourceUseStatus,
    'pending' | 'attempted' | 'located' | 'corroborated'
  >;
  coverageComplete?: boolean;
  incompleteReasons?: string[];
  /** `source_claim_verifier@1` binding strengths (historical results); empty for @2. */
  mechanismStatuses: SourceMechanismStatus[];
  /** Which verifier judged the run's source claims; absent in receipts stored before @2. */
  claimVerifier?: 'source_claim_verifier@1' | 'source_claim_verifier@2';
  /** Admitted references this run returned, and how many of them it read as a body. */
  referenceCounts?: {located: number; read: number};
  /** @2: source-dependent claims per product-computed status. */
  claimStatusCounts?: Partial<Record<SourceClaimStatus, number>>;
  /** @2: source locations written in the answer, per match status. */
  citationStatusCounts?: Partial<Record<SourceCitationStatus, number>>;
  /** @2: some written citations were not read. */
  citationsTruncated?: boolean;
  /** How deep the run's source access went, and why. */
  depth?: SourceUseReceiptDepth;
}

export interface SourceUseReceiptDepth {
  requested: RequestedSourceDepth;
  effective: SourceDepth;
  origin: 'requested' | 'intent' | 'budget';
  cap?: 'metadata_only';
}

/**
 * Counts from a run's `knowledge_use@1` record. Never the citations or paths
 * themselves; an absent receipt means "not recorded", never zero.
 */
export interface KnowledgeUseReceipt {
  schemaVersion: 'knowledge_use_receipt@1';
  /** Knowledge bases that delivered content in this run. */
  sourceCount: number;
  /** Distinct references delivered, summed over those bases. */
  deliveredReferenceCount: number;
  citationStatusCounts: Partial<Record<KnowledgeCitationStatus, number>>;
  citationsTruncated?: boolean;
}

export interface QuickRunReceipt {
  requestedMode: 'fast' | 'auto' | 'full';
  resolvedMode: 'quick' | 'full';
  profile: 'normal' | 'extended' | 'triage';
  targetTurns: number;
  hardCapTurns: number;
  actualTurns: number;
  elapsedMs: number;
  enforcement: 'turn_cap' | 'timeout_only' | 'not_available';
  stopReason:
    | 'answered'
    | 'needs_full'
    | 'extended_answered'
    | 'hard_cap'
    | 'timeout'
    | 'partial';
  evidence: {
    frontendPrequeryInjected: number;
    frontendPrequeryCited: number;
    currentRunDataEnvelopes: number;
    citedEvidenceRefs: number;
  };
  contextInjected: {
    conversationTurns: number;
    recentSqlResults: number;
    sqlPitfallPairs: number;
    patternHints: number;
    negativePatternHints: number;
    caseBackgroundCases: number;
  };
  verifierStatus: 'passed' | 'issues' | 'not_checked' | 'failed';
}

export interface SmartDisplayedScene {
  id: string;
  sceneType: string;
  startTs: string;
  endTs: string;
  durationMs: number;
  processName?: string;
  label?: string;
  severity?: 'good' | 'warning' | 'bad' | 'unknown' | string;
  analysisState?: string;
  sceneRole?: 'action' | 'marker' | 'context' | string;
  analysisEligible?: boolean;
  confidenceScore?: number;
  confidenceLevel?: 'high' | 'medium' | 'low' | string;
  confidenceReasons?: string[];
  parentSceneId?: string;
  childSceneIds?: string[];
}

export interface SmartSceneVerificationPayload {
  status?: 'passed' | 'needs_review' | 'skipped' | 'failed' | string;
  verifier?: string;
  summary?: string;
  checkedSceneCount?: number;
  lowConfidenceSceneIds?: string[];
  conflictSceneIds?: string[];
  issues?: Array<{
    severity?: 'info' | 'warning' | 'bad' | string;
    sceneId?: string;
    type?: string;
    message?: string;
  }>;
  llm?: {
    status?: string;
    summary?: string;
    error?: string;
  };
}

export interface SmartScenePreviewPayload {
  reportId?: string;
  scenes: SmartDisplayedScene[];
  sceneVerification?: SmartSceneVerificationPayload;
  eligibleSceneCount?: number;
  sceneTypeCounts?: Record<string, number>;
}

export interface TeachingPipelineResult {
  success: boolean;
  schemaVersion?: string;
  detection: TeachingDetection;
  observedFlow?: TeachingObservedFlow;
  teaching?: TeachingContent | null;
  teachingContent?: TeachingContent | null;
  pinPlan?: TeachingPinPlan;
  overlayPlan?: TeachingOverlayPlan;
  warnings?: TeachingWarning[];
  pinInstructions?: TeachingPinInstruction[];
  activeRenderingProcesses?: TeachingActiveRenderingProcess[];
}

export interface TeachingDetection {
  detected?: boolean;
  primaryPipelineId?: string;
  primaryRenderingTypeId?: string;
  primaryConfidence?: number;
  primary_pipeline?: {
    id: string;
    confidence: number;
  };
  renderingType?: {
    id: string;
    docPath: string;
  };
  candidates?: Array<{id: string; confidence: number}>;
  renderingTypeCandidates?: Array<{id: string; confidence: number}>;
  relatedRenderingTypes?: Array<{
    id: string;
    confidence: number;
    docPath: string;
  }>;
  features?: Array<{
    id?: string;
    name?: string;
    feature?: string;
    detected?: boolean;
    confidence?: number;
    value?: string | number;
  }>;
  subvariants?: {
    buffer_mode?: string;
    flutter_engine?: string;
    webview_mode?: string;
    game_engine?: string;
  };
  traceRequirementsMissing?: string[];
  trace_requirements_missing?: string[];
}

export interface TeachingContent {
  title: string;
  summary: string;
  mermaidBlocks?: string[];
  threadRoles?: Array<{
    thread: string;
    responsibility: string;
    traceTag?: string;
  }>;
  keySlices?: string[];
  docPath?: string;
}

export interface TeachingObservedFlow {
  schemaVersion: string;
  context?: {
    traceId?: string;
    packageName?: string;
    processName?: string;
    fallbackUsed?: string;
    timeRange?: {
      startTs: number;
      endTs: number;
      source: string;
    };
    sourcePriority?: string[];
  };
  lanes: TeachingObservedLane[];
  events: TeachingObservedEvent[];
  dependencies?: Array<{
    fromLaneId: string;
    toLaneId: string;
    relation: string;
    confidence?: number;
    evidenceSource?: string;
    fromEventId?: string;
    toEventId?: string;
    fromTaskId?: string;
    toTaskId?: string;
    detail?: string;
  }>;
  criticalTasks?: TeachingObservedCriticalTask[];
  completeness?: {
    level: 'high' | 'medium' | 'low';
    missingSignals?: string[];
    warnings?: string[];
  };
}

export interface TeachingObservedLane {
  id: string;
  role: string;
  title: string;
  processName?: string;
  threadName?: string;
  layerName?: string;
  trackHint?: {
    matchBy: string;
    pattern: string;
    processName?: string;
    threadName?: string;
    layerName?: string;
    mainThreadOnly?: boolean;
  };
  pipelineIds?: string[];
  confidence?: number;
  evidenceSource?: string;
}

export interface TeachingObservedEvent {
  id: string;
  stage: string;
  name: string;
  ts: number;
  dur: number;
  durMs?: number;
  processName?: string;
  threadName?: string;
  trackId?: number;
  utid?: number;
  upid?: number;
  laneId?: string;
  evidenceSource?: string;
  confidence?: number;
  threadStateId?: number;
  criticalTaskId?: string;
}

export interface TeachingObservedWakeupRef {
  threadStateId?: number;
  utid?: number;
  processName?: string;
  threadName?: string;
  state?: string;
  irqContext?: boolean;
  kind?: string;
}

export interface TeachingObservedCriticalTask {
  id: string;
  kind: string;
  rootEventId: string;
  rootLaneId?: string;
  laneId?: string;
  name: string;
  ts: number;
  dur: number;
  durMs?: number;
  processName?: string;
  threadName?: string;
  utid?: number;
  threadStateId?: number;
  state?: string;
  waker?: TeachingObservedWakeupRef;
  evidenceSource?: string;
  confidence?: number;
}

export interface TeachingWarning {
  code?: string;
  severity?: 'info' | 'warning' | 'error';
  message: string;
  source?: string;
}

export interface TeachingPinPlan {
  status: 'planned' | 'empty' | 'partial' | 'failed';
  instructions?: TeachingPinInstruction[];
  expectedLaneIds?: string[];
  expectedTrackHints?: TeachingTrackHint[];
  summary?: string;
  warnings?: string[];
}

export interface TeachingTrackHint {
  matchBy: string;
  pattern: string;
  processName?: string;
  threadName?: string;
  layerName?: string;
  mainThreadOnly?: boolean;
}

export interface TeachingOverlayPlan {
  status: 'ready' | 'empty' | 'partial' | 'failed';
  skillId?: string;
  eventIds?: string[];
  keySliceNames?: string[];
  timeRange?: {
    startTs: number;
    endTs: number;
    source: string;
  };
  summary?: string;
  warnings?: string[];
}

export interface TeachingPinInstruction {
  pattern: string;
  matchBy: string;
  priority: number;
  reason: string;
  expand?: boolean;
  mainThreadOnly?: boolean;
  smartPin?: boolean;
  skipPin?: boolean;
  activeProcessNames?: string[];
}

export interface TeachingActiveRenderingProcess {
  upid?: number;
  processName: string;
  frameCount: number;
  renderThreadTid?: number;
}

export interface TeachingPinExecutionResult {
  count: number;
  skipped: number;
  failed: number;
  attempted: number;
  missingPatterns: string[];
  pinnedTrackNames: string[];
  reason?: string;
}

/**
 * Streaming transcript state for progressive, step-by-step output.
 */
export interface ConversationStepTimelineItem {
  ordinal: number;
  phase: 'progress' | 'thinking' | 'tool' | 'result' | 'error';
  role: 'agent' | 'system';
  text: string;
  timestamp?: number;
  /**
   * Backend event this step was derived from. The five-value `phase` cannot
   * distinguish a plan phase boundary from ordinary progress, and matching on
   * the localized wording breaks under English output.
   */
  sourceEventType?: string;
}

/** Tracked sub-agent state for UI cards. */
export interface SubAgentCard {
  agentName: string;
  description: string;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startedAt: number;
  completedAt?: number;
  toolUses?: number;
}

export interface DataSourceContext {
  ref: string;
  title: string;
  source: string;
  reason: string;
  meaning: string;
  kind?:
    | 'table'
    | 'summary'
    | 'metric'
    | 'chart'
    | 'text'
    | 'timeline'
    | 'diagnostic';
  rowCount?: number;
  phase?: string;
  evidenceRefId?: string;
  traceSide?: 'current' | 'reference';
  paneSide?: TracePaneSide;
  traceId?: string;
  queryHash?: string;
  sourceToolCallId?: string;
  paramsHash?: string;
  planPhaseId?: string;
  planPhaseTitle?: string;
  planPhaseGoal?: string;
  planPhaseAttribution?:
    | 'active'
    | 'inferred'
    | 'missing'
    | 'ambiguous'
    | 'unexpected_tool'
    | 'none';
  planPhaseWarning?: string;
  producerReason?: string;
  toolNarration?: string;
}

export interface StreamingFlowState {
  messageId: string | null;
  phaseMessageId: string | null;
  thoughtMessageId: string | null;
  toolMessageId: string | null;
  outputMessageId: string | null;
  conversationMessageId: string | null;
  conversationEnabled: boolean;
  /**
   * Rendered steps, kept structured rather than pre-formatted strings: phase
   * grouping has to survive trimming, reconnect replay, and runs where plan
   * boundaries never arrive (private-knowledge runs suppress them).
   */
  conversationSteps: ConversationStepTimelineItem[];
  conversationLastOrdinal: number;
  conversationLastRenderedAt: number | null;
  conversationPendingSteps: Record<number, ConversationStepTimelineItem>;
  conversationSeenEventIds: Set<string>;
  /** Synthetic answer-stream checkpoints rendered into the conversation timeline. */
  /** Counter for locally generated steps, kept out of the backend sequence. */
  localStepOrdinal: number;
  answerTimelineStarted: boolean;
  answerTimelineOrdinal: number;
  status: 'idle' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  /** Last accepted terminal verdict; metadata-only report backfills cannot replace it. */
  lastTerminalStatus?: 'completed' | 'partial' | 'failed' | 'cancelled' | 'quota_exceeded';
  phases: string[];
  thoughts: string[];
  tools: string[];
  outputs: string[];
  startedAt: number | null;
  lastUpdatedAt: number | null;
  error: string | null;
  /** Active/completed sub-agent cards for visual tracking. */
  subAgents: SubAgentCard[];
  /** Per-run data table references used to connect tables and conclusions. */
  dataSourceRefs: DataSourceContext[];
  dataSourceOrdinal: number;
  dataSourceKindOrdinals: Record<string, number>;
  /** Deferred retry timer for throttled conversation timeline steps. */
  conversationFlushTimer?: number;
}

export function createStreamingFlowState(): StreamingFlowState {
  return {
    messageId: null,
    phaseMessageId: null,
    thoughtMessageId: null,
    toolMessageId: null,
    outputMessageId: null,
    conversationMessageId: null,
    conversationEnabled: false,
    conversationSteps: [],
    conversationLastOrdinal: 0,
    conversationLastRenderedAt: null,
    conversationPendingSteps: {},
    conversationSeenEventIds: new Set<string>(),
    localStepOrdinal: 0,
    answerTimelineStarted: false,
    answerTimelineOrdinal: 0,
    status: 'idle',
    lastTerminalStatus: undefined,
    phases: [],
    thoughts: [],
    tools: [],
    outputs: [],
    startedAt: null,
    lastUpdatedAt: null,
    error: null,
    subAgents: [],
    dataSourceRefs: [],
    dataSourceOrdinal: 0,
    dataSourceKindOrdinals: {},
    conversationFlushTimer: undefined,
  };
}

/**
 * Incremental answer stream state: the display-only draft until the final
 * conclusion replaces it (status `finalized`).
 */
export interface StreamingAnswerState {
  messageId: string | null;
  content: string;
  pending: string;
  /** `finalized`: a conclusion (or the verdict) owns the message; later draft events are stale. */
  status: 'idle' | 'streaming' | 'finalized';
  startedAt: number | null;
  lastUpdatedAt: number | null;
  /** Run and segment of the draft on screen; older segments are dropped. */
  draftRunId: string | null;
  draftAttempt: number;
}

export function createStreamingAnswerState(): StreamingAnswerState {
  return {
    messageId: null,
    content: '',
    pending: '',
    status: 'idle',
    startedAt: null,
    lastUpdatedAt: null,
    draftRunId: null,
    draftAttempt: 0,
  };
}

/**
 * SQL query result data structure.
 */
export interface SqlQueryResult {
  columns: string[];
  rows: any[][];
  rowCount: number;
  query?: string;
  hideQuery?: boolean; // Keep query for audit/export, but do not render raw SQL in analysis tables.
  sectionTitle?: string; // For skill_section messages - shows title in table header
  stepId?: string; // Skill step identifier (from DataEnvelope.meta.stepId)
  layer?: string; // Display layer (overview/list/detail/deep)
  // Output structure optimization: grouping and collapse support
  group?: string; // Group identifier for interval grouping
  collapsible?: boolean; // Whether this table can be collapsed
  defaultCollapsed?: boolean; // Whether this table starts collapsed
  maxVisibleRows?: number; // Max rows to show before "show more"
  preview?: DataEnvelopeDisplay['preview'];
  queryReview?: QueryReviewV1;
  // Column definitions for schema-driven rendering (v2.0)
  columnDefinitions?: Array<{
    name: string;
    label?: string;
    type?: string;
    format?: string;
    clickAction?: string;
    durationColumn?: string;
    unit?: string;
    hidden?: boolean;
  }>;
  // Expandable row data (for iterator type results)
  expandableData?: Array<{
    item: Record<string, any>;
    result: {
      success: boolean;
      sections?: Record<string, any>;
      error?: string;
    };
  }>;
  // Summary report (legacy format)
  summary?: {
    title: string;
    content: string;
  };
  // Summary report (v2.0 DataPayload format - from SummaryContent)
  summaryReport?: {
    title: string;
    content: string;
    keyMetrics?: Array<{
      name: string;
      value: string;
      status?: 'good' | 'warning' | 'critical';
    }>;
  };
  // Metadata: fixed values extracted from the list (e.g., layer_name, process_name)
  // These values are the same across all rows, displayed in the header area
  metadata?: Record<string, any>;
  // UI-only source context that explains why the table appeared and how it
  // relates to the analysis timeline/conclusion.
  sourceContext?: DataSourceContext;
}

/**
 * Story Panel state — tracks the full Scene Story lifecycle including the
 * preview/confirmation flow introduced in PR3.
 *
 * State machine:
 *   idle → previewing → preview_cached → completed  (cache hit fast-path)
 *   idle → previewing → preview_cold   → running → completed | failed
 *   idle → running → selection_ready → running → completed | failed (smart)
 */
export type StoryPanelStatus =
  | 'idle' // Story tab opened, not yet previewed
  | 'previewing' // POST /preview in flight
  | 'preview_cached' // Preview returned a cached report
  | 'preview_cold' // Preview returned an estimate (no cache)
  | 'selection_ready' // Smart preview has listed scenes and waits for a deep-dive scope
  | 'running' // POST /scene-reconstruct in flight (user confirmed)
  | 'completed' // Report ready (fresh or cached)
  | 'partial' // Run finished with an incomplete scene assessment
  | 'cancelled'
  | 'failed'; // Pipeline or preview error

export interface StoryPreviewEstimate {
  expectedScenes: number;
  etaSec: number;
  estimatedUsd: number;
  confidence: 'low' | 'medium' | 'high';
}

export interface StoryPreviewCacheHit {
  reportId: string;
  createdAt: number;
  expiresAt: number | null;
  cachePolicy: string;
  partialReport: boolean;
  sceneCount: number;
  jobCount: number;
}

export interface StoryPreviewResult {
  traceDurationSec: number;
  estimate: StoryPreviewEstimate;
  cached: StoryPreviewCacheHit | null;
}

export interface StoryPanelState {
  traceId: string | null;
  sessionId: string | null;
  runId: string | null;
  timeline: SceneTimelineView | null;
  timelineTerminal: boolean;
  reportUrl?: string;
  reportReference?: SceneReportReference;
  status: StoryPanelStatus;
  lastError: string | null;
  /** Preview result from POST /scene-reconstruct/preview */
  preview: StoryPreviewResult | null;
  /** Full cached SceneReport loaded from GET /report/:reportId */
  cachedReport: any | null;
  /** Analysis ID from the running pipeline (for cancel) */
  analysisId: string | null;
}

export function createStoryPanelState(): StoryPanelState {
  return {traceId: null, sessionId: null, runId: null, timeline: null, timelineTerminal: false,
    status: 'idle',
    lastError: null,
    preview: null,
    cachedReport: null,
    analysisId: null,
  };
}

/** Latest persisted analysis-result snapshot for the current panel/window. */
export interface LatestAnalysisSnapshot {
  snapshotId: string;
  status: 'ready' | 'partial' | 'failed' | string;
  sceneType: string;
  metricCount: number;
  evidenceRefCount: number;
  traceId?: string;
  sessionId?: string;
  runId?: string;
  reportId?: string;
  visibility?: 'private' | 'workspace' | string;
  createdAt: number;
}

/** Persisted analysis result shown by the multi-result comparison picker. */
export interface AnalysisResultPickerItem {
  id: string;
  traceId: string;
  sessionId: string;
  runId: string;
  reportId?: string;
  createdBy?: string;
  visibility: 'private' | 'workspace' | string;
  /** Private source/knowledge the run could read; `unknown` restricts like private. */
  privateContext?: AnalysisResultPrivateContext;
  sceneType: string;
  title: string;
  userQuery: string;
  traceLabel: string;
  status: 'ready' | 'partial' | 'failed' | string;
  createdAt: number;
  expiresAt?: number;
  metrics?: Array<{
    key: string;
    label: string;
    group: string;
    value: number | string | null;
    unit?: string;
    confidence?: number;
  }>;
  evidenceRefs?: unknown[];
}

export interface AnalysisResultWindowState {
  windowId: string;
  userId?: string;
  traceId?: string;
  backendTraceId?: string;
  activeSessionId?: string;
  latestSnapshotId?: string;
  traceTitle?: string;
  sceneType?: string;
  updatedAt: number;
  expiresAt: number;
}

export interface AnalysisResultComparisonInputSnapshot {
  snapshotId: string;
  traceId: string;
  title: string;
  traceLabel: string;
  sceneType: string;
  userQuery: string;
  visibility: string;
  createdAt: number;
}

export interface AnalysisResultComparisonCell {
  snapshotId: string;
  metricKey: string;
  value: number | string | null;
  numericValue?: number;
  unit?: string;
}

export interface AnalysisResultComparisonDelta {
  snapshotId: string;
  baselineSnapshotId: string;
  metricKey: string;
  deltaValue: number | null;
  deltaPct: number | null;
  assessment: 'better' | 'worse' | 'same' | 'unknown' | string;
}

export interface AnalysisResultComparisonMatrixRow {
  metricKey: string;
  label: string;
  group: string;
  unit?: string;
  baseline?: AnalysisResultComparisonCell;
  cells: AnalysisResultComparisonCell[];
  deltas: AnalysisResultComparisonDelta[];
  missingSnapshotIds: string[];
}

export interface AnalysisResultComparisonMatrix {
  inputSnapshots: AnalysisResultComparisonInputSnapshot[];
  baselineSnapshotId: string;
  rows: AnalysisResultComparisonMatrixRow[];
}

export interface AnalysisResultComparisonResult {
  matrix: AnalysisResultComparisonMatrix;
  significantChanges: AnalysisResultComparisonDelta[];
  reportId?: string;
  reportUrl?: string;
  reportExportUrl?: string;
}

export interface AnalysisResultComparisonRun {
  id: string;
  inputSnapshotIds: string[];
  baselineSnapshotId?: string;
  query: string;
  status:
    | 'pending'
    | 'running'
    | 'completed'
    | 'failed'
    | 'needs_selection'
    | string;
  result?: AnalysisResultComparisonResult;
  error?: string;
}

export type SimilarityHintSource = 'analysis_result_snapshot' | 'case_library';
export type SimilarityHintBand = 'strong' | 'partial' | 'background';

export interface SimilarityMatchReason {
  feature: string;
  currentValue?: string | number | boolean;
  matchedValue?: string | number | boolean;
  weight: number;
}

export interface SimilarityHintV1 {
  schemaVersion: 1;
  id: string;
  source: SimilarityHintSource;
  sourceId: string;
  score: number;
  band: SimilarityHintBand;
  matchReasons: SimilarityMatchReason[];
  limitations: string[];
  allowedUse: 'navigation_hint_only';
}

export interface AnalysisResultSimilarityResponse {
  success: boolean;
  allowedUse?: 'navigation_hint_only';
  schemaVersion?: 1;
  snapshotId?: string;
  snapshotHints?: SimilarityHintV1[];
  caseHints?: SimilarityHintV1[];
  hints?: SimilarityHintV1[];
  count?: number;
  error?: string;
}

export interface AnalysisResultSimilarityState {
  loadingSnapshotId: string | null;
  error: string | null;
  result: AnalysisResultSimilarityResponse | null;
}

export type TraceConfigProposalConfidence = 'high' | 'medium' | 'low';

export interface TraceConfigProposalCommand {
  config: string[];
  capture: string[];
}

export interface TraceConfigProposalV1 {
  schemaVersion: 1;
  proposalId: string;
  createdAt: string;
  source: 'deterministic';
  target: 'android';
  request: string;
  app: string;
  preset: string;
  presetLabel: string;
  intent: string;
  confidence: TraceConfigProposalConfidence;
  rationale: string[];
  warnings: string[];
  blockedDangerousOptions: string[];
  command: TraceConfigProposalCommand;
  config: {
    textproto: string;
    dataSources: string[];
    ftraceEvents: string[];
    atraceCategories: string[];
    durationSeconds: number;
    bufferSizeKb: number;
  };
}

export interface TraceConfigProposalRequestPayload {
  request: string;
  app?: string;
  durationSeconds?: number;
  categories?: string[];
}

export interface TraceConfigProposalApiResponse {
  success: boolean;
  proposal?: TraceConfigProposalV1;
  error?: string;
}

export interface CaptureConfigSuggestionState {
  visible: boolean;
  request: string;
  app: string;
  durationSeconds: string;
  categories: string;
  loading: boolean;
  error: string | null;
  proposal: TraceConfigProposalV1 | null;
}

export type CodeAwareAnalysisMode = 'off' | 'metadata_only' | 'provider_send';

/** Workspace-scoped private context explicitly selected for future analysis turns. */
export interface AnalysisContextSelection {
  codeAwareMode: CodeAwareAnalysisMode;
  codebaseIds: string[];
  knowledgeSourceIds: string[];
  /**
   * How deep this turn may go into source (`auto` when absent). A per-run
   * budget, never part of the authorization: changing it starts no new session.
   */
  sourceDepth?: RequestedSourceDepth;
  /** Explicit local invalidation boundary for source/RAG authorization changes. */
  authorizationEpoch?: number;
}

/**
 * What one user turn actually submitted, kept on its message for the bubble
 * label: display names and counts only, never paths or identifiers.
 */
export interface SubmittedAnalysisContext {
  codeAwareMode: CodeAwareAnalysisMode;
  codebaseLabels: string[];
  knowledgeSourceCount: number;
  sourceDepth: RequestedSourceDepth;
}

/**
 * AI panel internal state.
 */
export interface AIPanelState {
  messages: Message[];
  input: string;
  isLoading: boolean;
  loadingPhase: string; // Current analysis phase text (from SSE progress events)
  showSettings: boolean;
  settings: AISettings;
  commandHistory: string[];
  historyIndex: number;
  lastQuery: string;
  pinnedResults: PinnedResult[];
  backendTraceId: string | null;
  bookmarks: NavigationBookmark[]; // Navigation bookmarks
  currentTraceFingerprint: string | null; // Current Trace fingerprint
  currentSessionId: string | null; // Current Session ID
  isRetryingBackend: boolean; // Retrying backend connection
  retryError: string | null; // Retry connection error message
  agentSessionId: string | null; // Agent multi-turn dialogue Session ID
  agentRunId: string | null; // Current/last agent run ID for observability
  agentRequestId: string | null; // Current/last request ID for observability
  agentRunSequence: number; // Current/last run sequence for observability
  displayedSkillProgress: Set<string>; // Displayed skill progress (skillId:step) for deduplication
  completionHandled: boolean; // Whether analysis completion event was handled
  // SSE Connection State (Phase 2: Reconnection Logic)
  sseConnectionState:
    | 'disconnected'
    | 'connecting'
    | 'connected'
    | 'reconnecting';
  sseRetryCount: number; // Current retry attempt count
  sseMaxRetries: number; // Maximum retry attempts (default: 5)
  sseLastEventTime: number | null; // Last received event timestamp
  sseLastEventId: number | null; // F3: Last received SSE event sequence ID for replay on reconnect
  // Error Aggregation (Phase 3: Error Summary Display)
  collectedErrors: Array<{
    skillId: string;
    stepId?: string;
    error: string;
    timestamp: number;
  }>;
  // Output structure optimization: track collapsed table states
  collapsedTables: Set<string>; // Message IDs of currently collapsed tables
  // Scene Navigation Bar state
  detectedScenes: DetectedScene[]; // Detected scenes from quick detection
  scenesLoading: boolean; // Loading state for scene detection
  scenesError: string | null; // Error message from scene detection
  streamingFlow: StreamingFlowState;
  streamingAnswer: StreamingAnswerState;
  // Comparison mode state
  tracePairBaselineTraceId: string | null;
  tracePairBaselineTraceName: string | null;
  referenceTraceId: string | null; // Backend trace ID of the reference trace
  referenceTraceName: string | null; // Display name of the reference trace
  isReferenceActive: boolean;
  tracePairWorkspaceOpen: boolean;
  tracePairLayout: TracePairLayout;
  tracePairSplitPercent: number;
  tracePairMaximizedTraceSide: TracePairTraceSide | null;
  tracePairMinimizedTraceSides: Set<TracePairTraceSide>;
  showTracePicker: boolean; // Whether trace picker modal is visible
  comparisonTraceLoading: boolean; // Loading state for reference trace processor
  // Latest analysis-result snapshot for result comparison flow
  latestAnalysisSnapshot: LatestAnalysisSnapshot | null;
  showResultPicker: boolean; // Whether analysis result picker is visible
  resultPickerLoading: boolean; // Loading state for analysis result picker
  resultPickerError: string | null; // Error message for analysis result picker
  resultComparisonLoading: boolean; // Loading state for result comparison creation
  resultComparisonError: string | null; // Error message for result comparison creation
  resultSimilarity: AnalysisResultSimilarityState;
  selectedResultBaselineId: string | null; // Baseline snapshot selected by result picker
  selectedResultCandidateIds: Set<string>; // Candidate snapshots selected by result picker
  // Story Panel state
  storyState: StoryPanelState;
  /**
   * Analysis mode toggle: 'fast' (quick path) / 'full' (pipeline) / 'auto' (classifier-driven).
   *  Persisted in localStorage under ANALYSIS_MODE_KEY.
   */
  analysisMode: 'conversation' | 'fast' | 'full' | 'auto';
  /** Source/RAG authorization boundary; changing it always starts a new agent session. */
  analysisContext: AnalysisContextSelection;
  /** Whether the compact analysis mode menu in the input bar is open. */
  showAnalysisModeMenu: boolean;
  /** Whether the conversation history sidebar is visible. */
  showSessionSidebar: boolean;
  /** Whether the Story panel is visible as a right sidebar. */
  showStorySidebar: boolean;
  // Slice Selected card state
  sliceCardInfo: SliceCardInfo | null; // Queried slice metadata for the card
  areaCardInfo: AreaCardInfo | null; // Queried area metadata for the card
  sliceCardPrevSelId: string; // Last seen selection key for diff detection
  sliceCardDismissed: boolean; // Whether user dismissed the card
  captureConfigSuggestion: CaptureConfigSuggestionState;
}

export type TracePairLayout = 'horizontal' | 'vertical';

export type TracePairTraceSide = 'current' | 'reference';

export type TracePaneSide = 'left' | 'right' | 'top' | 'bottom';

export interface TracePairPaneContext {
  side: TracePaneSide;
  traceSide: TracePairTraceSide;
  traceId: string;
  traceName?: string;
  traceFingerprint?: string;
  active?: boolean;
  visualState?: 'live' | 'context_only';
}

export interface TracePairContext {
  schemaVersion: 1;
  layout: TracePairLayout;
  primarySide: TracePaneSide;
  referenceSide: TracePaneSide;
  activeSide?: TracePaneSide;
  workspaceOpen?: boolean;
  splitPercent?: number;
  maximizedTraceSide?: TracePairTraceSide;
  minimizedTraceSides?: TracePairTraceSide[];
  aliases?: Record<string, TracePairTraceSide>;
  panes: TracePairPaneContext[];
}

export interface SliceCardInfo {
  id: number;
  name: string;
  ts: number;
  dur: number;
  durMs: number;
  threadName: string;
  processName: string;
  depth: number;
  childCount: number;
}

export interface AreaCardInfo {
  startNs: number;
  endNs: number;
  durationMs: number;
  sliceCount: number;
  trackCount: number;
  topSlices: Array<{name: string; durMs: number; count: number}>;
  sliceStatsStatus: 'observed' | 'unavailable';
  topSlicesStatus: 'observed' | 'unavailable';
  jankStatus: 'observed' | 'unavailable';
  hasJank: boolean;
  jankCount: number;
}

/** Evidence metadata kept with a saved result when the source is not a table. */
export interface PinnedEvidenceSnapshot {
  content?: string;
  source?: string;
  evidenceRefId?: string;
  truncated?: boolean;
}

/**
 * A result snapshot saved in the current AI session.
 *
 * SQL results keep their columns and rows. Non-table evidence keeps an empty
 * table payload for backward compatibility and stores the evidence text and
 * provenance in `evidence`.
 */
export interface PinnedResult {
  id: string;
  query: string;
  columns: string[];
  rows: any[][];
  timestamp: number;
  evidence?: PinnedEvidenceSnapshot;
}

/**
 * AI service provider settings.
 * NOTE: Legacy fields (provider, ollama*, openai*, deepseek*) are kept for
 * backward compatibility with existing localStorage data. The actual agent SDK
 * runtime is configured server-side via Provider Manager or backend/.env. The
 * frontend only needs backendUrl and backendApiKey; backendApiKey is
 * SmartPerfetto backend auth (SMARTPERFETTO_API_KEY), not an LLM provider key.
 */
export interface AISettings {
  uiLanguage: UiLanguagePreference;
  provider: 'ollama' | 'openai' | 'deepseek';
  ollamaUrl: string;
  ollamaModel: string;
  openaiUrl: string;
  openaiModel: string;
  openaiApiKey: string;
  deepseekModel: string;
  deepseekApiKey: string;
  backendUrl: string;
  backendApiKey: string;
}

/**
 * Server status returned from backend /api/runtime-health endpoint.
 */
export interface ServerStatusActiveProvider {
  id: string;
  name: string;
  type: string;
}

export type AiCapabilityFeature =
  | 'trace_upload'
  | 'execute_sql'
  | 'invoke_deterministic_skill'
  | 'capture_config'
  | 'capture_android'
  | 'report_read'
  | 'provider_config_read'
  | 'provider_config_write'
  | 'provider_switch'
  | 'agent_analyze'
  | 'agent_resume'
  | 'scene_reconstruct_start'
  | 'provider_test'
  | 'cli_provider_test'
  | 'capture_analyze'
  | 'llm_skill_step'
  | 'background_review_agent'
  | 'critical_path_ai_summary'
  | 'comparison_ai_conclusion'
  | 'flamegraph_ai_summary';

export interface AiCapabilityPolicy {
  schemaVersion: 1;
  aiEnabled: boolean;
  source: 'env' | 'system_default';
  disabledReason?: string;
  env?: {
    key: 'SMARTPERFETTO_AI_ENABLED';
    rawValue?: string;
    valid: boolean;
  };
  allowedDeterministicFeatures: AiCapabilityFeature[];
  blockedFeatures: AiCapabilityFeature[];
  blockingError?: {
    code: 'AI_DISABLED';
    message: string;
    retryable: false;
  };
}

export interface ServerRuntimeDiagnostics {
  runtime?: ServerRuntimeKind;
  providerMode?: string;
  model?: string;
  lightModel?: string;
  protocol?: string;
  baseUrl?: string;
  baseUrlConfigured?: boolean;
  configured?: boolean;
  credentialSources?: string[];
  outputLanguage?: {
    value?: string;
    displayName?: string;
    env?: string;
    default?: string;
  };
  configHint?: string;
  sdkBinary?: {
    detectedPlatformKey?: string | null;
    chosenPath?: string | null;
    fallbackUsed?: boolean;
    source?: string;
    error?: string;
  };
}

export interface ServerStatus {
  connected: boolean;
  version?: string;
  runtime?: ServerRuntimeKind;
  model?: string;
  providerMode?: string;
  configured?: boolean;
  environment?: string;
  source?: 'provider' | 'snapshot' | 'env' | 'default';
  credentialSource?: string;
  envCredentialSources?: string[];
  providerOverridesEnv?: boolean;
  activeProvider?: ServerStatusActiveProvider;
  authRequired?: boolean;
  aiEnabled?: boolean;
  disabledReason?: string;
  aiPolicy?: AiCapabilityPolicy;
  diagnostics?: ServerRuntimeDiagnostics;
}

/**
 * Session data structure for multi-turn conversations.
 */
export interface AISession {
  sessionId: string;
  traceFingerprint: string;
  traceName: string; // Display name (e.g., filename)
  backendTraceId?: string; // Backend session ID
  agentSessionId?: string; // Backend Agent multi-turn session ID
  agentRunId?: string; // Backend run ID
  agentRequestId?: string; // Backend request ID
  agentRunSequence?: number; // Backend run sequence
  latestAnalysisSnapshot?: LatestAnalysisSnapshot; // Latest persisted analysis result for result comparison
  createdAt: number;
  lastActiveAt: number;
  messages: Message[];
  summary?: string; // AI-generated conversation summary
  pinnedResults?: PinnedResult[]; // Pinned query results
  bookmarks?: NavigationBookmark[]; // Navigation bookmarks
  /** Session type: 'single' for normal, 'comparison' for dual-trace analysis */
  type?: 'single' | 'comparison';
  /** Reference trace fingerprint (comparison mode only) */
  referenceTraceFingerprint?: string;
  /** Baseline trace backend ID for an arbitrary raw-trace pair. */
  tracePairBaselineBackendTraceId?: string;
  /** Baseline trace display name for an arbitrary raw-trace pair. */
  tracePairBaselineTraceName?: string;
  /** Reference trace backend ID (comparison mode only) */
  referenceBackendTraceId?: string;
  /** Reference trace display name (comparison mode only) */
  referenceTraceName?: string;
  tracePairLayout?: TracePairLayout;
  tracePairSplitPercent?: number;
  tracePairActiveTraceSide?: TracePairTraceSide;
  tracePairCurrentPane?: 'first' | 'second';
}

/**
 * Sessions storage structure indexed by trace fingerprint.
 */
export interface SessionsStorage {
  byTrace: Record<string, AISession[]>;
}

/**
 * Default settings for AI service configuration.
 */
export const DEFAULT_SETTINGS: AISettings = {
  uiLanguage: 'auto',
  provider: 'deepseek',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'llama3.4',
  openaiUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o',
  openaiApiKey: '',
  deepseekModel: 'deepseek-flash',
  deepseekApiKey: '',
  backendUrl: getDefaultSmartPerfettoBackendUrl(),
  backendApiKey: '',
};

// Storage keys for localStorage
export const SETTINGS_KEY = 'smartperfetto-ai-settings';
export const HISTORY_KEY = 'smartperfetto-ai-history';
export const SESSIONS_KEY = 'smartperfetto-ai-sessions';
export const PENDING_BACKEND_TRACE_KEY = 'smartperfetto-pending-backend-trace';

/**
 * Preset questions for quick analysis buttons.
 */
export interface PresetQuestion {
  label: string;
  labelEn: string;
  question: string;
  questionEn: string;
  icon: string;
  isTeaching?: boolean;
  isScene?: boolean;
  isSmart?: boolean;
}

export const PRESET_QUESTIONS: PresetQuestion[] = [
  // Teaching mode - helps users understand rendering pipelines
  {
    label: '出图教学',
    labelEn: 'Rendering tutorial',
    question: '/teaching-pipeline',
    questionEn: '/teaching-pipeline',
    icon: 'school',
    isTeaching: true,
  },
  // Scene reconstruction - understand what happened in the trace
  {
    label: '场景还原',
    labelEn: 'Scene reconstruction',
    question: '/scene',
    questionEn: '/scene',
    icon: 'movie',
    isScene: true,
  },
  // Smart mixed-trace analysis - detect and deep-dive multiple user actions.
  {
    label: '智能',
    labelEn: 'Smart',
    question: '/smart',
    questionEn: '/smart',
    icon: 'auto_awesome',
    isSmart: true,
  },
  // Analysis mode - actual performance analysis
  {
    label: '滑动',
    labelEn: 'Scrolling',
    question: '分析滑动性能',
    questionEn: 'Analyze scrolling performance',
    icon: 'swipe',
  },
  {
    label: '启动',
    labelEn: 'Startup',
    question: '分析启动性能',
    questionEn: 'Analyze startup performance',
    icon: 'rocket_launch',
  },
  {
    label: '跳转',
    labelEn: 'Navigation',
    question: '分析跳转性能',
    questionEn: 'Analyze navigation performance',
    icon: 'open_in_new',
  },
];

/** Preset questions for comparison mode. */
export const COMPARISON_PRESET_QUESTIONS: PresetQuestion[] = [
  {
    label: '对比滑动',
    labelEn: 'Compare scrolling',
    question: '对比两个 Trace 的滑动性能',
    questionEn: 'Compare scrolling performance between the two traces',
    icon: 'compare_arrows',
  },
  {
    label: '对比启动',
    labelEn: 'Compare startup',
    question: '对比两个 Trace 的启动性能',
    questionEn: 'Compare startup performance between the two traces',
    icon: 'compare_arrows',
  },
  {
    label: '对比帧率',
    labelEn: 'Compare frame rates',
    question: '对比两个 Trace 的帧率分布和 Jank 情况',
    questionEn:
      'Compare frame-rate distributions and jank between the two traces',
    icon: 'compare_arrows',
  },
  {
    label: '对比 CPU',
    labelEn: 'Compare CPU',
    question: '对比两个 Trace 的 CPU 调度和频率',
    questionEn: 'Compare CPU scheduling and frequencies between the two traces',
    icon: 'compare_arrows',
  },
];

// =============================================================================
// User Selection Context — passed to backend /analyze for scoped analysis
// =============================================================================

/**
 * Describes the user's current Perfetto UI selection (area or single track event).
 * Sent as identity/time bounds and an optional native-table hint. The backend
 * resolves and validates trace facts before using them as evidence.
 */
export interface SelectionContext {
  kind: 'area' | 'track_event';
  /** Where this scope came from: explicit area/event selection or current viewport fallback. */
  source?: 'area_selection' | 'track_event_selection' | 'visible_window';
  // ── Area selection (M key) ──
  startNs?: number;
  endNs?: number;
  durationNs?: number;
  /** Stable Perfetto track identities for the selected area. */
  tracks?: SelectionTrackInfo[];
  trackCount?: number;
  // ── Single track event selection ──
  trackUri?: string;
  eventId?: number;
  ts?: number;
  dur?: number;
  /** Renderer table hint only; the backend must resolve the current native row. */
  nativeTable?: 'slice';
}

/** Stable Perfetto track identity supplied by the UI. */
export interface SelectionTrackInfo {
  uri: string;
  utid?: number;
  upid?: number;
  cpu?: number;
  kind?: string;
}
