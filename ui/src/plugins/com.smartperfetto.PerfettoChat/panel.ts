// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import m from 'mithril';
import markdownit from 'markdown-it';
import {copyToClipboard} from '../../base/clipboard';
import {getLocalTraceAssetSource} from '../../core/trace_asset_source';
import {captureSelection, locateReference, referenceRange, type ChatSelection, type Focus} from './selection';
import type {Conversation, Message} from './conversation';
import './panel.scss';

export const t = (zh: string, en: string) => navigator.language.toLowerCase().startsWith('zh') ? zh : en;
export const title = () => t('Perfetto 对话', 'Perfetto Chat');
const md = markdownit({html: false, linkify: false});
md.validateLink = (url) => /^https?:\/\//i.test(url);
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index]!.content);
md.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index]!.attrSet('target', '_blank');
  tokens[index]!.attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};

function failure(code = ''): string {
  switch (code) {
    case 'MODEL_NOT_CONFIGURED': return t('请在服务端配置模型地址、名称和密钥。', 'Configure the model URL, name and API key on the backend.');
    case 'MODEL_CONNECTION_FAILED': return t('本次请求未收到模型服务的响应。稍后可重新发送这个问题。', 'The model service did not respond to a request. You can send this question again later.');
    case 'MODEL_RATE_LIMITED': return t('模型服务限流或额度不足，请稍后重试。', 'The model service is rate- or quota-limited. Try again later.');
    case 'MODEL_AUTH_FAILED': return t('模型服务拒绝了当前凭据，请检查服务端配置。', 'The model service rejected the backend credentials.');
    case 'MODEL_REQUEST_LIMIT': return t('本轮模型请求次数已用完。请缩小问题范围后再问。', 'This turn reached its model request limit. Try a narrower question.');
    case 'TOOL_BUDGET_EXCEEDED': return t('本轮工具调用次数已用完。请缩小问题范围后再问。', 'This turn reached its tool call limit. Try a narrower question.');
    case 'FEATURE_UNAVAILABLE': return t('当前部署未启用此实验。', 'This experiment is disabled for the current deployment.');
    case 'SKILL_RUNTIME_UNAVAILABLE': return t('标准 Perfetto Skills 执行环境不可用。普通对话仍可使用。', 'The standard Perfetto Skills runtime is unavailable. Text chat is available.');
    case 'TRACE_UPLOAD_UNCONFIRMED':
    case 'TRACE_UNAVAILABLE': return t('无法确认这个 Trace 的后端文件。请重试附加或重新打开文件。', 'The backend file could not be confirmed. Retry attachment or reopen the trace.');
    case 'TRACE_TOO_LARGE': return t('Trace 超出实验支持的文件大小。', 'The trace exceeds the experiment’s file size limit.');
    case 'TRACE_SOURCE_UNSUPPORTED': return t('当前来源无法附加，请打开一个可分享和下载的本地单文件。', 'Open a shareable, downloadable local trace file to attach it.');
    case 'INVALID_SELECTION': return t('选区超出 Trace 范围，请重新选择。', 'The focus is outside the trace bounds. Select another range.');
    case 'CAPACITY_EXCEEDED':
    case 'TURN_ALREADY_ACTIVE': return t('当前有任务在处理，请稍后重试。', 'A task is still running. Try again when it finishes.');
    case 'SESSION_CONFIGURATION_CHANGED':
    case 'SESSION_UNAVAILABLE': return t('会话已失效，请新建对话。', 'This session expired. Start a new chat.');
    case 'CONNECTION_FAILED':
    case 'CONNECTION_INTERRUPTED': return t('连接中断，请重试。', 'The connection was interrupted. Try again.');
    case 'TURN_TIMED_OUT': return t('回答超时。', 'The reply timed out.');
    default: return t('未能完成回答，请重试。', 'The reply could not be completed. Try again.');
  }
}

function focusLabel(selection?: ChatSelection) {
  switch (selection?.kind) {
    case 'area': return t('选中区间', 'Selected range');
    case 'event': return t('选中事件', 'Selected event');
    case 'visible_window': return t('当前可视范围', 'Visible range');
    case 'whole_trace': return t('整份 Trace', 'Whole trace');
    default: return '';
  }
}

// Keep adjacent nanosecond intervals distinguishable even on long traces.
function offsetRange(start: bigint, end: bigint, traceStart: bigint): string {
  const seconds = (time: bigint) => {
    const offset = time - traceStart;
    const fraction = (offset % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
    return `+${offset / 1_000_000_000n}${fraction && '.' + fraction}`;
  };
  return (start === end ? seconds(start) : seconds(start) + ' – ' + seconds(end)) + ' s';
}

function focusDescription(focus: Focus, selection: ChatSelection): string {
  if (focus === 'selection' && selection.kind === 'whole_trace') {
    return t('未选中事件或区间，本轮将关注整份 Trace。', 'No event or range selected. This question will use the whole trace.');
  }
  if (focus === 'visible_window') {
    return selection.kind === 'visible_window'
      ? t('发送时使用屏幕上可见的时间段。', 'Uses the time range visible when you send.')
      : t('可视范围无效，本轮将关注整份 Trace。', 'The visible range is unavailable. This question will use the whole trace.');
  }
  if (focus === 'whole_trace') return t('在整份录制中查找证据。', 'Looks for evidence across the recording.');
  return selection.kind === 'event'
    ? t('发送时关注时间线上选中的事件。', 'Uses the timeline event selected when you send.')
    : t('发送时关注时间线上选中的区间。', 'Uses the timeline range selected when you send.');
}

function starterQuestions(selection?: ChatSelection) {
  if (!selection) return [
    t('怎么在时间线上找到卡顿的帧？', 'How do I find a slow frame on the timeline?'),
    t('怎么区分冷启动和热启动？', 'How can I tell a cold start from a warm start?'),
  ];
  if (selection.kind === 'whole_trace') return [
    t('这份 Trace 记录了哪些进程？', 'Which processes were recorded in this trace?'),
    t('这份 Trace 里有应用启动吗？耗时多久？', 'Were any app launches recorded, and how long did they take?'),
  ];
  return [
    t('这段时间里哪些线程在运行？', 'Which threads ran during this interval?'),
    t('这附近有慢帧吗？请给出时间范围。', 'Are there slow frames near here? Give their time ranges.'),
  ];
}

function toolLabel(tool?: string) {
  if (tool === 'discover_perfetto') return t('正在查找 Perfetto Skills', 'Finding Perfetto Skills');
  if (tool === 'read_perfetto_result') return t('正在读取查询结果', 'Reading query results');
  if (tool === 'read_perfetto_resource') return t('正在读取 Perfetto Skills', 'Reading Perfetto Skills');
  if (tool) return t('正在查询 Trace', 'Querying trace');
  return t('正在回复', 'Generating reply');
}

export class ChatPanel implements m.ClassComponent<{conversation: Conversation}> {
  private follow = true;
  private copied?: string;
  private copyFailed = false;
  private input?: HTMLTextAreaElement;

  private syncScroll(element: Element): void {
    if (this.follow) element.scrollTop = element.scrollHeight;
  }

  private editQuestion(conversation: Conversation, text: string): void {
    if (conversation.draft || conversation.pending || conversation.consenting) return;
    conversation.draft = text;
    this.input?.focus();
  }

  private message(conversation: Conversation, item: Message) {
    const {trace, traceId} = conversation;
    const selection = item.selection;
    const latestFailure = item.status === 'failed' && item === conversation.messages.at(-1);
    const links = item.references.flatMap(ref => {
      if (!trace || !traceId) return [];
      const range = referenceRange(trace, traceId, ref);
      if (!range) return [];
      return [m('button[type=button].pf-perfetto-chat__reference', {
        key: ref.referenceId,
        title: `${ref.label} · ${ref.startNs} – ${ref.endNs} ns`,
        onclick: () => { if (conversation.traceId) locateReference(trace, conversation.traceId, ref); },
      }, [
        m('span', t('定位', 'Show'), ' ', offsetRange(range.start, range.end, trace.traceInfo.start)),
        m('small', ref.label),
      ])];
    });
    return m('article.pf-perfetto-chat__round', {key: item.id}, [
      m('.pf-perfetto-chat__question', item.text),
      selection && m('small', focusLabel(selection),
        trace && selection.startNs !== undefined && selection.endNs !== undefined &&
          ' · ' + offsetRange(BigInt(selection.startNs), BigInt(selection.endNs), trace.traceInfo.start)),
      item.answer && m('.pf-perfetto-chat__answer', m.trust(md.render(item.answer))),
      item.status === 'running' && m('.pf-perfetto-chat__status', {role: 'status'}, toolLabel(item.tool)),
      item.status === 'stopped' && m('.pf-perfetto-chat__status',
        item.answer ? t('已停止，以上回复未完成。', 'Stopped. The reply above is incomplete.') : t('已停止', 'Stopped')),
      item.status === 'failed' && m('.pf-perfetto-chat__status', {role: latestFailure ? 'alert' : undefined}, item.answer && t('以上回复未完成。', 'The reply above is incomplete. '), failure(item.code)),
      m('.pf-perfetto-chat__actions', [
        latestFailure && !conversation.pending && !conversation.consenting && !conversation.draft && m('button[type=button]', {
            onclick: () => {
              if (item === conversation.messages.at(-1)) this.editQuestion(conversation, item.text);
            },
          }, t('编辑这条问题', 'Edit question')),
        item.answer && item.status !== 'running' && m('button[type=button]', {
          onclick: async () => {
            try {
              await copyToClipboard(item.answer);
              this.copied = item.id;
              this.copyFailed = false;
            } catch {
              this.copyFailed = true;
            }
            m.redraw();
          },
        }, this.copied === item.id ? t('已复制', 'Copied') : t('复制', 'Copy')),
      ]),
      item.queries?.length && m('details.pf-perfetto-chat__evidence', [
        m('summary', t('查看已执行的查询', 'Show recorded queries') + ` (${item.queries.length})`),
        m('ul.pf-perfetto-chat__queries', item.queries.map(({queryId, rowCount}) =>
          m('li', [m('code', queryId), ' · ', rowCount === 0
            ? t('没有匹配行', 'No matching rows')
            : t(`返回 ${rowCount} 行`, `${rowCount} ${rowCount === 1 ? 'row' : 'rows'} returned`)]))),
      ]),
      links.length > 0 && m('details.pf-perfetto-chat__evidence', {open: links.length === 1}, [
        m('summary', t('时间线证据', 'Timeline evidence') + ` (${links.length})`),
        m('.pf-perfetto-chat__links', links),
      ]),
    ]);
  }

  view({attrs: {conversation: c}}: m.Vnode<{conversation: Conversation}>) {
    c.checkScope();
    const caps = c.capabilities;
    const trace = c.trace;
    const selection = trace && c.traceId ? captureSelection(trace, c.traceId, c.focus) : undefined;
    const active = c.messages.at(-1)?.status === 'running';
    const usableSource = trace && getLocalTraceAssetSource(trace.traceInfo);
    return m('section.pf-perfetto-chat', {'aria-label': title()}, [
      m('header.pf-perfetto-chat__header', [
        m('.pf-perfetto-chat__heading', [
          m('h2', title()),
          caps?.profile && m('small', {title: caps.profile.origin},
            selection ? t('Trace 问答', 'Trace questions') : t('普通问答', 'General questions'), ' · ', caps.profile.model),
        ]),
        caps?.chat && m('button[type=button]', {onclick: () => c.reset(true)}, t('新对话', 'New chat')),
      ]),
      m('.pf-perfetto-chat__messages', {
        oncreate: (vnode: m.VnodeDOM) => this.syncScroll(vnode.dom),
        onupdate: (vnode: m.VnodeDOM) => this.syncScroll(vnode.dom),
        onscroll: (event: Event) => {
          const node = event.currentTarget as HTMLElement;
          this.follow = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
        },
      }, [
        caps?.enabled && !caps.chat && m('p', failure('MODEL_NOT_CONFIGURED')),
        caps && !caps.enabled && m('p', failure('FEATURE_UNAVAILABLE')),
        !caps && !c.error && m('p', t('正在检查对话服务', 'Checking chat availability')),
        c.previousMessages.length > 0 && m('details', {open: true}, [
          m('summary', t('附加前的对话（仅供查看）', 'Chat before attachment (read-only)')),
          c.previousMessages.map(item => this.message(c, item)),
        ]),
        caps?.chat && !c.messages.length && !c.consenting && m('.pf-perfetto-chat__start', [
          m('p', selection ? t('想在这份 Trace 里确认什么？', 'What would you like to check in this trace?')
            : t('可以直接问 Perfetto 的用法。', 'Ask how to use Perfetto.')),
          !selection && caps.trace && (!trace || usableSource) && m('p', trace ? t('附加当前 Trace 后，就能查询这次录制的数据。', 'Attach the current trace to ask about this recording.')
            : t('要分析一次录制，先打开本地 Trace 文件，再将它附加到对话。', 'To analyze a recording, open a local trace file and attach it to the chat.')),
          !c.draft && !c.pending && m('.pf-perfetto-chat__examples', starterQuestions(selection).map(question =>
            m('button[type=button]', {
              onclick: () => this.editQuestion(c, question),
            }, question))),
        ]),
        m('div', c.messages.map(item => this.message(c, item))),
      ]),
      caps?.chat && m('.pf-perfetto-chat__composer', [
        trace && !selection && !c.consenting && m('.pf-perfetto-chat__actions', [
          m('button[type=button]', {
            disabled: c.pending || !caps.trace || !usableSource,
            title: !usableSource ? failure('TRACE_SOURCE_UNSUPPORTED') :
              !caps.trace ? failure('SKILL_RUNTIME_UNAVAILABLE') : trace.traceInfo.traceTitle,
            onclick: () => { c.consenting = true; },
          }, t('附加当前 Trace', 'Attach current trace')),
          !usableSource && m('small', failure('TRACE_SOURCE_UNSUPPORTED')),
          usableSource && !caps.trace && m('small', failure('SKILL_RUNTIME_UNAVAILABLE')),
        ]),
        c.consenting && trace && caps.profile && m('.pf-perfetto-chat__consent', [
          m('strong', trace.traceInfo.traceTitle),
          c.messages.length > 0 && m('p', t('附加后将开始新对话。前面的问答只在本页保留。',
            'Attaching starts a new chat. Earlier messages stay on this page for reference.')),
          m('p', t('Trace 文件留在本机。查询结果和本轮选区可能发送给此模型服务。',
            'The trace file stays on this device. Query results and selection context may be sent to this model service.')),
          m('code', caps.profile.origin),
          m('.pf-perfetto-chat__actions', [
            m('button[type=button]', {disabled: c.pending, onclick: () => void c.attach()},
              c.pending ? t('正在准备 Trace', 'Preparing trace') : t('确认附加', 'Confirm attachment')),
            m('button[type=button]', {onclick: () => c.cancelAttachment()}, t('取消', 'Cancel')),
          ]),
        ]),
        selection && trace && m('.pf-perfetto-chat__attachment', [
          m('strong', {title: trace.traceInfo.traceTitle}, trace.traceInfo.traceTitle),
          m('button[type=button]', {onclick: () => c.reset()}, t('移除 Trace', 'Remove trace')),
          m('label', [
            t('本轮关注范围', 'Next question focus'),
            m('select', {
              value: c.focus,
              onchange: (event: Event) => { c.focus = (event.currentTarget as HTMLSelectElement).value as Focus; },
            }, [
              m('option[value=selection]', t('跟随当前选区', 'Follow selection')),
              m('option[value=whole_trace]', t('整份 Trace', 'Whole trace')),
              m('option[value=visible_window]', t('当前可视范围', 'Visible range')),
            ]),
          ]),
          m('small.pf-perfetto-chat__focus-hint', focusDescription(c.focus, selection)),
        ]),
        m('form', {onsubmit: (event: Event) => { event.preventDefault(); void c.send(); }}, [
          m('textarea', {
            'aria-label': t('问题', 'Question'),
            placeholder: selection ? t('询问这份 Trace…', 'Ask about this trace…') : t('询问 Perfetto 的用法…', 'Ask about Perfetto…'),
            oncreate: (vnode: m.VnodeDOM) => { this.input = vnode.dom as HTMLTextAreaElement; },
            value: c.draft,
            maxlength: 4000,
            rows: 2,
            oninput: (event: InputEvent) => { c.draft = (event.currentTarget as HTMLTextAreaElement).value; },
            onkeydown: (event: KeyboardEvent) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                void c.send();
              }
            },
          }),
          active ? m('button[type=button]', {
            disabled: c.stopping,
            onclick: () => void c.stop(),
          }, c.stopping ? t('正在停止', 'Stopping') : t('停止', 'Stop'))
            : m('button[type=submit]', {disabled: c.pending || c.consenting || !c.draft.trim()},
              c.pending && !c.consenting ? t('正在发送', 'Sending') : t('发送', 'Send')),
        ]),
      ]),
      (c.error || this.copyFailed) && m('.pf-perfetto-chat__status', {role: 'alert'},
        c.error ? failure(c.error) : t('复制失败。', 'Copy failed.'),
        !caps && c.error === 'CONNECTION_FAILED' && m('button[type=button]', {
          onclick: () => void c.loadCapabilities(),
        }, t('重试连接', 'Retry connection'))),
    ]);
  }
}
