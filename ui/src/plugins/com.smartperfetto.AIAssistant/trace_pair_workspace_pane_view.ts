// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import m from 'mithril';

import {TRACE_PANE_STATUS, workspaceViewerDocumentUrl} from '../../core/workspace_trace_launch';
import type {TracePairLayout, TracePairTraceSide} from './types';
import type {
  TracePairPaneSlot,
  TracePairWorkspaceController,
} from './trace_pair_workspace_state';
import {formatWorkspaceTraceCatalogMeta} from './workspace_trace_catalog';
import {eventSourceForFrame} from './trace_pair_event_source';
import {uiText} from './ui_language';

function getPaneSlot(
  traceSide: TracePairTraceSide,
): TracePairPaneSlot {
  return traceSide === 'current' ? 'first' : 'second';
}

function getPaneTitle(
  layout: TracePairLayout,
  pane: TracePairPaneSlot,
  traceSide: TracePairTraceSide,
): string {
  const location =
    layout === 'vertical'
      ? pane === 'first'
        ? uiText('上', 'Top')
        : uiText('下', 'Bottom')
      : pane === 'first'
        ? uiText('左', 'Left')
        : uiText('右', 'Right');
  return `${location}/${traceSide === 'current' ? uiText('基线', 'Baseline') : uiText('对比', 'Comparison')}`;
}

function buildFrameUrl(
  traceId: string,
  traceFileName: string,
  traceSide: TracePairTraceSide,
): string {
  const params = new URLSearchParams({
    smartperfettoTraceId: traceId,
    traceFileName,
    hideSidebar: 'true',
    mode: 'embedded',
    smartperfettoDualTrace: 'true',
    smartperfettoPane: traceSide,
  });
  return `${workspaceViewerDocumentUrl(window.location.href)}#!/viewer?${params.toString()}`;
}

function renderTraceSelector(
  controller: TracePairWorkspaceController,
  pane: TracePairPaneSlot,
  selectedTraceId: string,
): m.Children {
  const state = controller.getState();
  const candidates = [
    state.pageTrace,
    ...state.catalog,
    state.currentTrace,
    state.referenceTrace,
  ].filter((trace): trace is NonNullable<typeof trace> => trace !== null);
  const history = [...new Map(candidates.map((trace) => [trace.id, trace])).values()];
  const filenameCounts = new Map<string, number>();
  for (const trace of history) {
    filenameCounts.set(
      trace.filename,
      (filenameCounts.get(trace.filename) ?? 0) + 1,
    );
  }
  const other = pane === 'first' ? state.referenceTrace : state.currentTrace;
  const selectorTitle = state.selectionLocked
    ? uiText('分析运行中，Trace 选择已锁定', 'Trace selection is locked while analysis is running')
    : state.catalogLoading
      ? uiText('正在加载 Trace 列表', 'Loading the trace list')
      : uiText('选择此窗口中显示的 Trace', 'Choose the trace shown in this pane');
  return m(
    'select.pf-select.ai-trace-pair-selector',
    {
      value: selectedTraceId,
      disabled: state.catalogLoading || state.selectionLocked || controller.isUploading(),
      'aria-label': pane === 'first' ? uiText('选择基线 Trace', 'Select baseline trace')
        : uiText('选择对比 Trace', 'Select comparison trace'),
      title: state.selectionLocked || state.catalogLoading ? selectorTitle
        : [controller.getTraceForPane(pane)?.filename, selectorTitle].filter(Boolean).join(' · '),
      // The browser can ignore a value assigned before a newly uploaded option exists.
      onupdate: ({dom}: m.VnodeDOM) => {
        if (dom instanceof HTMLSelectElement && dom.value !== selectedTraceId) {
          dom.value = selectedTraceId;
        }
      },
      onchange: (event: Event) => {
        const target = event.currentTarget;
        if (!(target instanceof HTMLSelectElement) || !target.value) return;
        controller.selectTrace({pane, traceId: target.value});
      },
    },
    [
      selectedTraceId
        ? null
        : m('option', {value: '', disabled: true}, uiText('选择 Trace', 'Select a trace')),
      ...history.map((trace) => {
        const meta =
          filenameCounts.get(trace.filename) === 1
            ? ''
            : formatWorkspaceTraceCatalogMeta(trace);
        const opposite = trace.id === other?.id;
        const hint = opposite
          ? selectedTraceId ? uiText('交换两窗', 'Swap panes') : uiText('另一窗已使用', 'In other pane')
          : trace.id === state.pageTrace?.id ? uiText('当前页面', 'Current page') : '';
        return m(
          'option',
          {value: trace.id, disabled: opposite && !selectedTraceId},
          [trace.filename, meta, hint].filter(Boolean).join(' · '),
        );
      }),
    ],
  );
}

function renderTraceUploadControl(
  controller: TracePairWorkspaceController,
  pane: TracePairPaneSlot,
  replacing: boolean,
): m.Children {
  const state = controller.getState();
  const upload = state.paneUploads[pane];
  const disabled =
    state.selectionLocked ||
    upload.status === 'uploading' ||
    !controller.hasUploadHandler();
  const label = upload.status === 'uploading'
    ? uiText('上传中…', 'Uploading…')
    : replacing
      ? uiText('替换文件', 'Replace file')
      : uiText('上传 Trace', 'Upload trace');
  return m(
    `label.ai-trace-pair-upload${replacing ? '.is-compact' : ''}${disabled ? '.is-disabled' : ''}`,
    {
      title: state.selectionLocked
        ? uiText('分析运行中，上传已锁定', 'Uploads are locked while analysis is running')
        : label,
    },
    [
      m('i.pf-icon', upload.status === 'uploading' ? 'hourglass_top' : 'upload_file'),
      m('span', label),
      m('input', {
        type: 'file',
        accept: '.pftrace,.perfetto-trace,.trace,application/octet-stream',
        disabled,
        'data-trace-pair-upload': pane,
        onchange: (event: Event) => {
          const input = event.currentTarget;
          if (!(input instanceof HTMLInputElement)) return;
          const file = input.files?.[0];
          input.value = '';
          if (file) void controller.uploadTrace(pane, file);
        },
      }),
    ],
  );
}

interface PaneFrameAttrs {
  controller: TracePairWorkspaceController;
  traceId: string;
  traceSide: TracePairTraceSide;
  src: string;
  title: string;
}

class PaneFrame implements m.ClassComponent<PaneFrameAttrs> {
  private status: 'loading' | 'failed' | 'ready' = 'loading';
  private attempt = 0;
  private slow = false;
  private retryTimer?: number;

  // Let a slow large trace finish. Offer recovery if the child failed before reporting.
  private offerRetry(): void {
    this.slow = false;
    this.retryTimer = window.setTimeout(() => {
      this.slow = true;
      m.redraw();
    }, 15000);
  }

  private connection?: ReturnType<TracePairWorkspaceController['trackFrame']>;
  private unsubscribe?: () => void;

  oncreate({dom, attrs}: m.VnodeDOM<PaneFrameAttrs>): void {
    const connection = attrs.controller.trackFrame(attrs.traceSide, attrs.traceId, () => {
      const frame = dom.querySelector('iframe');
      return frame ? eventSourceForFrame(frame) : undefined;
    });
    this.connection = connection;
    this.offerRetry();
    m.redraw();
    const onMessage = (event: MessageEvent) => {
      const frame = dom.querySelector('iframe');
      if (!frame || event.origin !== window.location.origin ||
          event.source !== frame.contentWindow || event.data?.type !== TRACE_PANE_STATUS ||
          event.data.traceId !== attrs.traceId) return;
      const status = event.data.status;
      if (status !== 'ready' && status !== 'failed') return;
      window.clearTimeout(this.retryTimer);
      this.status = status;
      connection.set(status);
      m.redraw();
    };
    window.addEventListener('message', onMessage);
    this.unsubscribe = () => window.removeEventListener('message', onMessage);
  }

  onremove(): void {
    window.clearTimeout(this.retryTimer);
    this.unsubscribe?.();
    this.connection?.dispose();
  }

  view({attrs}: m.Vnode<PaneFrameAttrs>): m.Children {
    const failed = this.status === 'failed';
    return m('div.ai-trace-pair-viewport', [
      m.fragment({}, [
        m('iframe.ai-trace-pair-frame', {
          key: this.attempt,
          src: attrs.src,
          title: attrs.title,
          'data-trace-side': attrs.traceSide,
        }),
      ]),
      this.status === 'ready' ? null : m('.ai-trace-pair-overlay', {role: 'status'}, [
        failed ? uiText('Trace 连接失败', 'Trace connection failed')
          : uiText('正在连接 Trace…', 'Connecting to trace…'),
        failed || this.slow ? m('button.ai-trace-pair-tool-btn', {
          type: 'button',
          onclick: () => {
            this.status = 'loading';
            this.connection?.set('loading');
            this.offerRetry();
            this.attempt++;
          },
        }, uiText('重新连接', 'Reconnect')) : null,
      ]),
    ]);
  }
}

export function renderTracePairPane(
  controller: TracePairWorkspaceController,
  traceSide: TracePairTraceSide,
): m.Children {
  const state = controller.getState();
  const pane = getPaneSlot(traceSide);
  const trace =
    traceSide === 'current' ? state.currentTrace : state.referenceTrace;
  const minimized = state.minimizedTraceSides.has(traceSide);
  const maximized = state.maximizedTraceSide === traceSide;
  const paneClass = [
    `trace-side-${traceSide}`,
    `pane-slot-${pane}`,
    minimized ? 'is-minimized' : '',
    maximized ? 'is-maximized' : '',
    state.activeTraceSide === traceSide ? 'is-active' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const title = getPaneTitle(state.layout, pane, traceSide);
  const frameUrl = trace
    ? buildFrameUrl(trace.id, trace.filename || 'trace.pftrace', traceSide)
    : null;

  return m(
    'section.ai-trace-pair-pane',
    {
      'class': paneClass,
      'data-pane-slot': pane,
      'data-trace-side': traceSide,
      'onmouseenter': () => controller.setActiveTraceSide(traceSide),
      'onfocusin': () => controller.setActiveTraceSide(traceSide),
    },
    [
      m('div.ai-trace-pair-pane-toolbar', [
        m('span.ai-trace-pair-pane-side', {title}, title),
        renderTraceSelector(controller, pane, trace?.id || ''),
        m('div.ai-trace-pair-pane-actions', [
          trace ? renderTraceUploadControl(controller, pane, true) : null,
          m(
            'button.ai-trace-pair-icon-btn',
            {
              type: 'button',
              disabled: frameUrl === null,
              onclick: () =>
                frameUrl && window.open(frameUrl, '_blank', 'noopener'),
              title: uiText('在新标签页打开此 Trace', 'Open this trace in a new tab'),
            },
            m('i.pf-icon', 'open_in_new'),
          ),
          m(
            'button.ai-trace-pair-icon-btn',
            {
              type: 'button',
              disabled: frameUrl === null,
              onclick: () => controller.toggleMinimized(traceSide),
              title: minimized
                ? uiText('还原窗口', 'Restore pane')
                : uiText('最小化窗口', 'Minimize pane'),
            },
            m('i.pf-icon', minimized ? 'open_in_full' : 'minimize'),
          ),
          m(
            'button.ai-trace-pair-icon-btn',
            {
              type: 'button',
              disabled: frameUrl === null,
              onclick: () => controller.toggleMaximized(traceSide),
              title: maximized
                ? uiText('恢复分屏', 'Restore split view')
                : uiText('最大化窗口', 'Maximize pane'),
            },
            m('i.pf-icon', maximized ? 'close_fullscreen' : 'open_in_full'),
          ),
        ]),
      ]),
      state.paneUploads[pane].error
        ? m('span.ai-trace-pair-upload-error', state.paneUploads[pane].error)
        : null,
      // A hash-only src change reuses the old RPC engine. Recreate the document
      // only for a new trace, retaining zoom and scroll during layout changes.
      frameUrl && trace
        ? m.fragment({}, [
            m(PaneFrame, {
              key: JSON.stringify([state.scope?.key, state.scope?.backendUrl, trace.id]),
              controller,
              src: frameUrl,
              title: `${title} ${trace.filename}`,
              traceId: trace.id,
              traceSide,
            }),
          ])
        : m('div.ai-trace-pair-empty', [
            m('i.pf-icon', 'add_chart'),
            m(
              'span',
              traceSide === 'current'
                ? uiText('在上方选择一份基线 Trace', 'Select a baseline trace above')
                : uiText('在上方选择一份对比 Trace', 'Select a comparison trace above'),
            ),
            renderTraceUploadControl(controller, pane, false),
          ]),
      frameUrl
        ? m(
            'button.ai-trace-pair-minimized-rail',
            {
              type: 'button',
              onclick: () => controller.toggleMinimized(traceSide),
              title: uiText('还原窗口', 'Restore pane'),
            },
            [m('i.pf-icon', 'open_in_full'), m('span', trace?.filename)],
          )
        : null,
    ],
  );
}
