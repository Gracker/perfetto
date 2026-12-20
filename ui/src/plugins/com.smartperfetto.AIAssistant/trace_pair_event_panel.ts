// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris) | SmartPerfetto

import m from 'mithril';
import {Duration} from '../../base/time';
import {
  MAX_SLICE_GROUPS,
  type SliceProcess,
} from '../../components/sql_utils/slice_groups';
import {
  eventDelta,
  metricValue,
  type EventDiffRow,
  type EventFilter,
  type EventMetric,
  type EventOrder,
} from './trace_pair_event_diff';
import {EVENT_PAGE_SIZE, TracePairEventModel} from './trace_pair_event_model';
import type {TracePairEventSource} from './trace_pair_event_source';
import type {TracePairWorkspaceController} from './trace_pair_workspace_state';
import type {TracePairTraceSide} from './types';
import {uiText as t} from './ui_language';

interface Attrs {
  readonly current: TracePairEventSource;
  readonly reference: TracePairEventSource;
  readonly controller: TracePairWorkspaceController;
  readonly close?: () => void;
}

function valueText(n: number, calls = false): string {
  if (calls) return n.toLocaleString('en-US');
  if (n !== 0 && Math.abs(n) < 0.001) return n.toPrecision(3) + ' ms';
  return Number(n.toFixed(3)) + ' ms';
}

function action(
  icon: string,
  label: string,
  onclick: () => void,
  disabled = false,
): m.Children {
  return m(
    'button.ai-trace-pair-icon-btn',
    {
      'type': 'button',
      'title': label,
      'aria-label': label,
      disabled,
      onclick,
    },
    m('i.pf-icon', icon),
  );
}

function choose<T extends string>(
  label: string,
  value: T,
  options: Record<T, string>,
  set: (value: T) => void,
): m.Children {
  return m(
    'select.pf-select',
    {
      'title': label,
      'aria-label': label,
      value,
      'onchange': (e: Event & {currentTarget: HTMLSelectElement}) => {
        const selected = Object.keys(options).find(
          (key) => key === e.currentTarget.value,
        );
        if (selected) set(selected as T);
      },
    },
    Object.entries<string>(options).map(([id, text]) =>
      m('option', {value: id}, text),
    ),
  );
}

interface ProcessAttrs {
  readonly side: TracePairTraceSide;
  readonly label: string;
  readonly options: readonly SliceProcess[];
  readonly upid?: number;
  readonly disabled: boolean;
  readonly onSelect: (upid?: number) => void;
}

// Avoid rebuilding hundreds of options on every pointer move or timeline redraw.
const ProcessPicker: m.Component<ProcessAttrs> = {
  onbeforeupdate({attrs: next}, {attrs: old}) {
    return (
      next.options !== old.options ||
      next.upid !== old.upid ||
      next.disabled !== old.disabled ||
      next.label !== old.label
    );
  },
  view({attrs: {side, label, options, upid, disabled, onSelect}}) {
    const all = t('全部进程', 'All processes');
    const process = options.find((p) => p.upid === upid);
    const title = process
      ? process.name +
        ' (' +
        process.pid +
        ')' +
        t(' · 进程及线程轨道', ' · Process and thread tracks')
      : all;
    return m(
      'select.pf-select.pf-event-diff__process',
      {
        'title': label + ' · ' + title,
        'aria-label': label + t('进程', ' process'),
        'data-process-side': side,
        'value': upid ?? '',
        disabled,
        'onchange': (e: Event & {currentTarget: HTMLSelectElement}) =>
          onSelect(
            e.currentTarget.value === ''
              ? undefined
              : Number(e.currentTarget.value),
          ),
      },
      [
        m('option', {value: ''}, label + ' · ' + all),
        ...options.map((p) =>
          m(
            'option',
            {value: p.upid},
            label + ' · ' + p.name + ' (' + p.pid + ')',
          ),
        ),
      ],
    );
  },
};

export class TracePairEventPanel implements m.ClassComponent<Attrs> {
  private readonly model: TracePairEventModel;
  private scroll?: Element;

  constructor({attrs}: m.Vnode<Attrs>) {
    this.model = new TracePairEventModel(attrs.controller, attrs, () =>
      m.redraw(),
    );
  }

  oncreate(): void {
    void this.model.open();
  }
  onremove(): void {
    this.model.dispose();
  }

  private resetScroll(): void {
    if (this.scroll) this.scroll.scrollTop = 0;
  }

  private toolbar({close}: Attrs): m.Children {
    const model = this.model;
    const counts = model.diff?.counts;
    const range = model.scope.current.window !== undefined;
    const search = m('input.pf-event-diff__search', {
      'type': 'search',
      'aria-label': t('搜索事件名', 'Search event names'),
      'placeholder': t('搜索事件名', 'Search events'),
      'maxlength': 256,
      'value': model.search,
      'oninput': (e: InputEvent & {currentTarget: HTMLInputElement}) => {
        model.search = e.currentTarget.value;
        model.updateRows();
        this.resetScroll();
      },
      'onkeydown': (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter' && model.error === 'overflow') {
          void model.narrow();
        }
      },
    });
    return m('.pf-event-diff__toolbar', [
      m('strong', t('事件差异', 'Event diff')),
      m('.pf-event-diff__scope', [
        m(
          'button',
          {
            'type': 'button',
            'aria-pressed': String(!range && !model.parent),
            'disabled': model.busy,
            'onclick': () => model.setRange(false),
          },
          t('整段', 'Full trace'),
        ),
        m(
          'button',
          {
            'type': 'button',
            'aria-pressed': String(range && !model.parent),
            'disabled': model.busy,
            'onclick': () => model.setRange(true),
            'title': t(
              '按两侧此刻可见的时间段重新统计',
              'Capture both visible windows now',
            ),
          },
          t('可见区间', 'Visible range'),
        ),
      ]),
      choose<EventMetric>(
        t('比较指标', 'Metric'),
        model.metric,
        {
          total: t('累计耗时', 'Total time'),
          calls: t('次数', 'Count'),
          mean: t('平均耗时', 'Mean time'),
          longest: t('最长耗时', 'Max time'),
        },
        (metric) => {
          model.metric = metric;
          model.updateRows();
          this.resetScroll();
        },
      ),
      choose<EventFilter>(
        t('事件范围', 'Group filter'),
        model.filter,
        {
          all: t('全部', 'All') + ' ' + (counts?.all ?? ''),
          common: t('共同', 'Matched') + ' ' + (counts?.common ?? ''),
          current: t('仅基线', 'Baseline only') + ' ' + (counts?.current ?? ''),
          reference:
            t('仅对比', 'Comparison only') + ' ' + (counts?.reference ?? ''),
        },
        (filter) => {
          model.filter = filter;
          model.updateRows();
          this.resetScroll();
        },
      ),
      choose<EventOrder>(
        t('排序', 'Sort by'),
        model.order,
        {
          absolute: t('差值绝对值', 'Absolute change'),
          increase: t('增加最多', 'Largest increase'),
          decrease: t('减少最多', 'Largest decrease'),
          current: t('基线最高', 'Highest baseline'),
          reference: t('对比最高', 'Highest comparison'),
        },
        (order) => {
          model.order = order;
          model.updateRows();
          this.resetScroll();
        },
      ),
      search,
      model.loading
        ? action('stop', t('取消本次对比', 'Cancel comparison'), () =>
            model.cancel(),
          )
        : action(
            'refresh',
            t('重新查询当前统计范围', 'Reload this scope'),
            () => void model.reload(),
            model.busy,
          ),
      action('close', t('关闭事件差异', 'Close event diff'), () => close?.()),
    ]);
  }

  private heading(side: TracePairTraceSide): m.Children {
    const model = this.model;
    return m(
      'th',
      m(ProcessPicker, {
        side,
        label:
          side === 'current' ? t('基线', 'Baseline') : t('对比', 'Comparison'),
        options: model.processes[side],
        upid: model.scope[side].upid,
        disabled: model.busy || !!model.parent,
        onSelect: (upid?: number) => void model.setProcess(side, upid),
      }),
    );
  }

  private row(row: EventDiffRow): m.Children {
    const model = this.model;
    const delta = eventDelta(row, model.metric);
    const currentOnly = !row.reference;
    const only = currentOnly
      ? t('仅基线', 'Baseline only')
      : t('仅对比', 'Comparison only');
    const cell = (side: TracePairTraceSide) => {
      const group = row[side];
      if (!group) {
        return m(
          'td',
          {title: t('未匹配，不代表零', 'Unmatched, not zero')},
          '—',
        );
      }
      const label =
        side === 'current' ? t('基线', 'baseline') : t('对比', 'comparison');
      const tip = t(`定位${label}侧最长一次`, `Locate longest ${label} event`);
      return m(
        'td',
        m(
          'button.pf-event-diff__value',
          {
            'type': 'button',
            'title': tip,
            'data-locate': side,
            'aria-label': tip + ' · ' + row.name,
            'disabled': model.busy,
            'onclick': () => model.locate(row, side),
          },
          [
            valueText(
              metricValue(group, model.metric),
              model.metric === 'calls',
            ),
            model.metric === 'calls'
              ? null
              : m('small', group.calls.toLocaleString('en-US') + t(' 次', '×')),
          ],
        ),
      );
    };
    const locate =
      delta !== undefined
        ? t('定位两侧最长一次', 'Locate longest on both sides')
        : currentOnly
          ? t('仅定位基线', 'Locate baseline only')
          : t('仅定位对比侧', 'Locate comparison only');
    return m(
      'tr',
      {
        key: row.name,
        class: model.selected === row.name ? 'is-selected' : '',
      },
      [
        m(
          'td',
          m(
            'button.pf-event-diff__name',
            {
              'type': 'button',
              'title': row.name + ' · ' + locate,
              'data-locate': 'both',
              'aria-label': row.name,
              'disabled': model.busy,
              'onclick': () => model.locate(row, 'both'),
            },
            [m('i.pf-icon', 'my_location'), m('span', row.name)],
          ),
        ),
        cell('current'),
        cell('reference'),
        m(
          'td',
          delta === undefined
            ? m('span.pf-event-diff__missing', only)
            : m(
                'span',
                {class: delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''},
                (delta > 0 ? '+' : '') +
                  valueText(delta, model.metric === 'calls'),
              ),
        ),
        m(
          'td',
          delta === undefined
            ? null
            : action(
                'account_tree',
                t(
                  '比较各自最长一次的直接子事件',
                  'Compare direct children of the longest events',
                ),
                () => void model.locate(row, 'children'),
                model.busy,
              ),
        ),
      ],
    );
  }

  view({attrs}: m.Vnode<Attrs>): m.Children {
    const model = this.model;
    const offset = model.page * EVENT_PAGE_SIZE;
    const total = model.rows.length;
    const page = model.rows.slice(offset, offset + EVENT_PAGE_SIZE);
    const navigate = (step: number) => {
      model.page += step;
      this.resetScroll();
    };
    const windowLabel = (side: TracePairTraceSide) => {
      const window = model.scope[side].window;
      return window
        ? valueText(Duration.toMilliseconds(window.end - window.start))
        : '';
    };
    const overflow = model.error === 'overflow';
    const status = model.loading
      ? t('正在对比两侧事件…', 'Comparing events…')
      : overflow
        ? t(
            `单侧超过 ${MAX_SLICE_GROUPS} 组，请缩小区间或输入事件名`,
            `Over ${MAX_SLICE_GROUPS} groups on one side. Narrow the range or enter an event name.`,
          )
        : model.error === 'cancelled'
          ? t('已取消，可重新查询', 'Comparison cancelled. Reload to retry.')
          : model.error
            ? t('读取事件失败，请重试', 'Could not read events. Retry.')
            : !total
              ? t(
                  '当前范围没有匹配的已完成事件',
                  'No matching completed events in this scope',
                )
              : undefined;
    const scope = model.scope.current;
    return m(
      'section.pf-event-diff',
      {
        'aria-label': t('事件差异', 'Event diff'),
        'aria-busy': String(model.loading),
        'onkeydown': (e: KeyboardEvent) => e.stopPropagation(),
      },
      [
        this.toolbar(attrs),
        m(
          '.pf-event-diff__table',
          {
            oncreate: ({dom}) => {
              this.scroll = dom;
            },
          },
          m('table', [
            m(
              'thead',
              m('tr', [
                m(
                  'th',
                  model.parent
                    ? m(
                        'button.pf-event-diff__back',
                        {
                          type: 'button',
                          disabled: model.busy,
                          onclick: () => model.back(),
                          title: model.parent,
                        },
                        [
                          m('i.pf-icon', 'arrow_back'),
                          t('子事件 · ', 'Children · ') + model.parent,
                        ],
                      )
                    : t('事件名称', 'Event name'),
                ),
                this.heading('current'),
                this.heading('reference'),
                m(
                  'th',
                  {title: t('对比侧减基线', 'Comparison minus baseline')},
                  t('对比 − 基线', 'Change'),
                ),
                m('th', t('子项', 'Children')),
              ]),
            ),
            m(
              'tbody',
              status
                ? m(
                    'tr',
                    m('td.pf-event-diff__empty', {colspan: 5, role: 'status'}, [
                      status,
                      overflow
                        ? m(
                            'button.ai-trace-pair-tool-btn',
                            {
                              type: 'button',
                              disabled: !model.search,
                              onclick: () => model.narrow(),
                            },
                            t('按名称查询', 'Query by name'),
                          )
                        : null,
                    ]),
                  )
                : page.map((row) => this.row(row)),
            ),
          ]),
        ),
        m('.pf-event-diff__footer', [
          scope.contains
            ? m(
                'button.ai-trace-pair-tool-btn',
                {
                  type: 'button',
                  disabled: model.busy,
                  onclick: () => model.setRange(!!scope.window),
                },
                scope.contains + ' ×',
              )
            : null,
          scope.window
            ? m(
                'span',
                {
                  title: t(
                    '可见区间快照，点击可见区间更新',
                    'Captured windows. Click Visible range to update.',
                  ),
                },
                t('快照 ', 'Snapshot ') +
                  windowLabel('current') +
                  ' / ' +
                  windowLabel('reference'),
              )
            : null,
          m(
            'span.pf-event-diff__hint',
            {role: 'status'},
            model.message ??
              (model.processError
                ? t('进程列表不可用', 'Processes unavailable')
                : t(
                    '同名事件含嵌套。点名称定位两侧最长一次，点数值仅定位该侧。',
                    'Includes nested events. Click a name for both longest samples or a value for one side.',
                  )),
          ),
          m(
            'span',
            total
              ? `${offset + 1}–${offset + page.length} / ${total.toLocaleString('en-US')}`
              : '0',
          ),
          action(
            'chevron_left',
            t('上一页', 'Previous page'),
            () => navigate(-1),
            !model.page,
          ),
          action(
            'chevron_right',
            t('下一页', 'Next page'),
            () => navigate(1),
            offset + page.length >= total,
          ),
        ]),
      ],
    );
  }
}
