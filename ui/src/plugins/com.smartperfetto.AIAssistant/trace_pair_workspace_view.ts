// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import m from 'mithril';

import {getFloatingState} from './ai_floating_state';
import {
  switchFloatingMode,
  toggleSidebarCollapsedWithTransientState,
} from './ai_transient_state';
import type {TracePairLayout} from './types';
import type {TracePairWorkspaceController} from './trace_pair_workspace_state';
import {TracePairEventPanel} from './trace_pair_event_panel';
import {renderTracePairPane} from './trace_pair_workspace_pane_view';
import {uiOutputLanguage, uiText} from './ui_language';

interface LayoutButton {
  readonly layout: TracePairLayout;
  readonly icon: string;
  readonly zhLabel: string;
  readonly enLabel: string;
}

const LAYOUT_BUTTONS: ReadonlyArray<LayoutButton> = [
  {layout: 'horizontal', icon: 'view_column', zhLabel: '左右', enLabel: 'Side by side'},
  {layout: 'vertical', icon: 'view_stream', zhLabel: '上下', enLabel: 'Stacked'},
];

function renderLayoutButton(
  controller: TracePairWorkspaceController,
  button: LayoutButton,
): m.Children {
  const label = uiText(button.zhLabel, button.enLabel);
  return m(
    'button.ai-trace-pair-tool-btn',
    {
      type: 'button',
      class: controller.getState().layout === button.layout ? 'active' : '',
      onclick: () => controller.setLayout(button.layout),
      title: uiText(`${button.zhLabel}排列`, `${button.enLabel} layout`),
    },
    [m('i.pf-icon', button.icon), label],
  );
}

function renderSplitter(
  controller: TracePairWorkspaceController,
  startResize: (event: PointerEvent) => void,
): m.Children {
  const state = controller.getState();
  const disabled = state.minimizedTraceSides.size > 0 || !!state.maximizedTraceSide;
  return m(
    'div.ai-trace-pair-splitter',
    {
      role: 'separator',
      tabindex: disabled ? -1 : 0,
      'aria-disabled': disabled ? 'true' : 'false',
      'aria-orientation': state.layout === 'horizontal' ? 'vertical' : 'horizontal',
      'aria-valuemin': 18,
      'aria-valuemax': 82,
      'aria-valuenow': Math.round(state.splitPercent),
      title: disabled ? uiText('还原窗口后可调整比例', 'Restore the pane to resize') : uiText(
        '拖动或使用方向键调整窗口大小；双击均分',
        'Drag or use arrow keys to resize; double-click for equal panes',
      ),
      'aria-label': uiText('调整 Trace 窗口比例', 'Resize trace panes'),
      ondblclick: disabled ? undefined : () => controller.setSplitPercent(50),
      onpointerdown: (event: PointerEvent) => startResize(event),
      onkeydown: (event: KeyboardEvent) => {
        if (disabled) return;
        const horizontal = state.layout === 'horizontal';
        let next: number | undefined;
        if (event.key === 'Home') next = 18;
        if (event.key === 'End') next = 82;
        if ((horizontal && event.key === 'ArrowLeft') || (!horizontal && event.key === 'ArrowUp')) {
          next = state.splitPercent - 2;
        }
        if ((horizontal && event.key === 'ArrowRight') || (!horizontal && event.key === 'ArrowDown')) {
          next = state.splitPercent + 2;
        }
        if (next === undefined) return;
        event.preventDefault();
        controller.setSplitPercent(next);
      },
    },
    m('span.ai-trace-pair-splitter-handle'),
  );
}

function toggleWorkspaceAssistant(): void {
  const floatingState = getFloatingState();
  if (floatingState.mode !== 'sidebar') {
    switchFloatingMode('sidebar');
    return;
  }
  toggleSidebarCollapsedWithTransientState();
}

export function renderTracePairWorkspace(
  controller: TracePairWorkspaceController,
  resizing: boolean,
  startResize: (event: PointerEvent) => void,
  onAssistant?: () => void,
  showDiff = false,
  toggleDiff?: () => void,
): m.Children {
  const state = controller.getState();
  if (!state.open || !state.scope) return null;
  const floatingState = getFloatingState();
  const connectionHint = controller.connectionHint();
  const current = controller.eventSource('current');
  const reference = controller.eventSource('reference');
  const paired = current && reference && current.traceId !== reference.traceId;
  const expanded = Boolean(showDiff && paired);
  const diffLabel = uiText('事件差异', 'Event diff');
  const assistantExpanded =
    floatingState.mode === 'sidebar' && !floatingState.sidebar.collapsed;
  const workspaceClass = [
    resizing ? 'is-resizing' : '',
    state.maximizedTraceSide ? 'is-maximized' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const bodyClass = [
    `layout-${state.layout}`,
    state.minimizedTraceSides.has('current')
      ? 'first-minimized'
      : '',
    state.minimizedTraceSides.has('reference')
      ? 'second-minimized'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return m('div.ai-trace-pair-workspace', {
    class: workspaceClass,
    lang: uiOutputLanguage() === 'zh-CN' ? 'zh-CN' : 'en',
  }, [
    m('div.ai-trace-pair-header', [
      m('div.ai-trace-pair-title', [
        m('i.pf-icon', 'view_column'),
        m('span', uiText('双 Trace 工作区', 'Dual-Trace Workspace')),
      ]),
      m('div.ai-trace-pair-summary', [
        m('span', state.currentTrace
          ? `${uiText('基线', 'Baseline')}: ${controller.paneName('current')}`
          : uiText('请选择基线 Trace', 'Select a baseline trace')),
        m('span.ai-trace-pair-summary-separator', 'vs'),
        m('span', state.referenceTrace
          ? `${uiText('对比', 'Comparison')}: ${controller.paneName('reference')}`
          : uiText('请选择对比 Trace', 'Select a comparison trace')),
      ]),
      state.catalogLoading
        ? m('span.ai-trace-pair-catalog-status', uiText('正在加载 Trace...', 'Loading traces...'))
        : null,
      state.catalogError
        ? m('span.ai-trace-pair-catalog-status.is-error', state.catalogError)
        : null,
      m('div.ai-trace-pair-toolbar', [
        m(
          'button.ai-trace-pair-tool-btn.ai-trace-pair-tool-btn--assistant',
          {
            'type': 'button',
            'class': assistantExpanded ? 'active' : '',
            'onclick': onAssistant ?? toggleWorkspaceAssistant,
            'disabled': onAssistant
              ? !state.currentTrace || !state.referenceTrace || controller.isUploading() || !!connectionHint
              : false,
            'title': onAssistant && connectionHint ? connectionHint : assistantExpanded
              ? uiText('收起 AI 助手', 'Collapse AI assistant')
              : onAssistant && (!state.currentTrace || !state.referenceTrace)
                ? uiText('请先在两侧加载 Trace', 'Load both traces first')
                : uiText('打开 AI 助手', 'Open AI assistant'),
            'aria-label': assistantExpanded
              ? uiText('收起 AI 助手', 'Collapse AI assistant')
              : uiText('打开 AI 助手', 'Open AI assistant'),
            'aria-pressed': assistantExpanded ? 'true' : 'false',
            'data-trace-pair-assistant': '',
          },
          [m('i.pf-icon', 'smart_toy'), uiText('AI 助手', 'AI Assistant')],
        ),
        m('button.ai-trace-pair-tool-btn', {
          'type': 'button',
          'class': expanded ? 'active' : '',
          'disabled': !paired || (!expanded && controller.isUploading()),
          'aria-label': diffLabel,
          'aria-expanded': String(expanded),
          'data-trace-pair-diff': '',
          'title': paired ? diffLabel : connectionHint ?? (
            state.currentTrace && state.referenceTrace
              ? uiText('当前视图无法读取事件，请重新连接', 'Events unavailable. Reconnect the viewers.')
              : uiText('请先连接两份 Trace', 'Connect both traces first')
          ),
          'onclick': toggleDiff,
        }, [m('i.pf-icon', 'difference'), diffLabel]),
        ...LAYOUT_BUTTONS.map((button) =>
          renderLayoutButton(controller, button),
        ),
        m(
          'button.ai-trace-pair-tool-btn',
          {
            type: 'button',
            disabled: state.selectionLocked || controller.isUploading() || !state.currentTrace || !state.referenceTrace,
            onclick: () => controller.swapTraces(),
            title: state.selectionLocked
              ? uiText('分析运行中，Trace 交换已锁定', 'Trace swapping is locked while analysis is running')
              : uiText('交换基线与对比 Trace', 'Swap baseline and comparison traces'),
            'data-trace-pair-swap': '',
          },
          [m('i.pf-icon', state.layout === 'vertical' ? 'swap_vert' : 'swap_horiz'), uiText('交换两窗', 'Swap panes')],
        ),
        m(
          'button.ai-trace-pair-tool-btn',
          {
            type: 'button',
            onclick: () => controller.resetLayout(),
            title: uiText('恢复 50/50 布局', 'Restore the 50/50 layout'),
          },
          [m('i.pf-icon', 'fit_screen'), uiText('重置', 'Reset')],
        ),
        m(
          'button.ai-trace-pair-tool-btn.ai-trace-pair-tool-btn--primary',
          {
            'type': 'button',
            'disabled': state.selectionLocked,
            'onclick': () => controller.close(),
            'title': state.selectionLocked
              ? uiText('分析运行中，停止后可退出双窗', 'Stop the analysis before exiting the dual-trace workspace')
              : state.pageTrace && state.referenceTrace
                ? uiText('收起双窗，保留 AI 对比', 'Exit split view and keep comparing in the assistant')
                : uiText('退出双 Trace 工作区', 'Exit the dual-trace workspace'),
            'data-trace-pair-exit': '',
          },
          [m('i.pf-icon', 'close'), uiText('退出双窗', 'Exit')],
        ),
      ]),
    ]),
    m('.ai-trace-pair-content', {class: 'layout-' + state.layout}, [
      m(
        'div.ai-trace-pair-body',
        {
          class: bodyClass,
          style: `--ai-trace-pair-split: ${state.splitPercent}%;`,
        },
        [
          renderTracePairPane(controller, 'current'),
          renderSplitter(controller, startResize),
          renderTracePairPane(controller, 'reference'),
        ],
      ),
      m.fragment({}, showDiff && paired && current && reference ? [
        m(TracePairEventPanel, {
          key: JSON.stringify([state.scope.key, state.scope.backendUrl, current.instance, reference.instance]),
          controller, current, reference, close: toggleDiff,
        }),
      ] : []),
    ]),
  ]);
}
