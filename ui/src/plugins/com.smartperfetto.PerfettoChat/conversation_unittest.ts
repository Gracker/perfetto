// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)

import {afterEach, describe, expect, it, vi} from 'vitest';
import m from 'mithril';
import {defer} from '../../base/deferred';
import type {Trace} from '../../public/trace';
import {setSmartPerfettoWorkspaceId} from '../../core/smartperfetto_request_context';
import {Conversation} from './conversation';
import {ChatClient} from './client';
import {ChatPanel} from './panel';

vi.mock('./attachment', () => ({getCurrentAsset: vi.fn(async () => 'trace-a')}));

const capabilities = {enabled: true, chat: true, trace: true,
  profile: {id: 'local', model: 'test', origin: 'https://example.test', revision: 'rev'}};

function chat() {
  const trace = {traceInfo: {traceTitle: 'fixture', start: 0n, end: 10n}} as unknown as Trace;
  const conversation = new Conversation(trace, capabilities);
  conversation.focus = 'whole_trace';
  return conversation;
}

describe('attaching a Trace after general chat', () => {
  afterEach(() => {
    setSmartPerfettoWorkspaceId('default-workspace');
    vi.restoreAllMocks();
  });

  it('keeps the pre-attachment transcript visible locally and sends only the new turn', async () => {
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    let sessions = 0;
    const request = vi.spyOn(ChatClient.prototype, 'request').mockImplementation(async (path) => {
      if (path === '/sessions') return Response.json({sessionId: 'session-' + ++sessions});
      return new Response(null, {status: 204});
    });
    const stream = vi.spyOn(ChatClient.prototype, 'stream')
      .mockImplementation(async (sessionId, clientTurnId, _body, _signal, emit) => {
        emit({version: 1, seq: 1, sessionId, clientTurnId, type: 'turn_completed', answer: 'Answer ' + sessionId});
      });
    vi.spyOn(ChatClient.prototype, 'capabilities').mockResolvedValue(capabilities);
    const conversation = chat();
    conversation.draft = 'Private earlier question';
    await conversation.send();
    conversation.consenting = true;
    await conversation.attach();
    const node = document.createElement('div');
    m.render(node, m(ChatPanel, {conversation}));
    expect(node.querySelector('details')?.textContent).toContain('Private earlier question');
    expect(node.querySelector('details')?.textContent).toContain('Answer session-1');
    expect(node.textContent).not.toContain('Ask a Perfetto question or attach');
    expect(request).toHaveBeenCalledWith('/sessions/session-1', expect.objectContaining({method: 'DELETE'}));
    const attached = JSON.parse(request.mock.calls.find(([, init]) =>
      typeof init?.body === 'string' && init.body.includes('trace-a'))![1]!.body as string);
    expect(attached).toEqual({profileId: 'local', profileRevision: 'rev', traceId: 'trace-a', consentOrigin: capabilities.profile.origin});

    conversation.draft = 'Query the trace';
    await conversation.send();
    expect(stream.mock.calls[1]![0]).toBe('session-2');
    expect(stream.mock.calls[1]![2]).toEqual({text: 'Query the trace', selection: {traceId: 'trace-a', kind: 'whole_trace'}});
    setSmartPerfettoWorkspaceId('chat-other-workspace');
    conversation.checkScope();
    m.render(node, m(ChatPanel, {conversation}));
    expect(node.querySelector('details')).toBeNull();
    expect(node.textContent).not.toContain('Private earlier question');
    expect(conversation.traceId).toBeUndefined();
    conversation.dispose();
    m.render(node, null);
  });

  it('keeps using the old session after a failed attachment and archives only on success', async () => {
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    const request = vi.spyOn(ChatClient.prototype, 'request')
      .mockResolvedValueOnce(Response.json({sessionId: 'general'}))
      .mockRejectedValueOnce(new Error('TRACE_UNAVAILABLE'))
      .mockResolvedValueOnce(Response.json({sessionId: 'attached'}))
      .mockResolvedValue(new Response(null, {status: 204}));
    const stream = vi.spyOn(ChatClient.prototype, 'stream')
      .mockImplementation(async (sessionId, clientTurnId, _body, _signal, emit) => {
        emit({version: 1, seq: 1, sessionId, clientTurnId, type: 'turn_completed', answer: 'Answered'});
      });
    const conversation = chat();
    conversation.draft = 'Before attachment';
    await conversation.send();
    conversation.consenting = true;
    await conversation.attach();
    expect(conversation.traceId).toBeUndefined();
    expect(conversation.previousMessages).toEqual([]);
    expect(conversation.messages.map(m => m.text)).toEqual(['Before attachment']);
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/sessions', '/sessions']);
    conversation.cancelAttachment();
    conversation.draft = 'After failed attachment';
    await conversation.send();
    expect(stream.mock.calls.map(([id]) => id)).toEqual(['general', 'general']);
    conversation.consenting = true;
    await conversation.attach();
    expect(conversation.previousMessages.map(m => m.text)).toEqual(['Before attachment', 'After failed attachment']);
    expect(conversation.messages).toEqual([]);
    expect(conversation.traceId).toBe('trace-a');
    expect(request.mock.calls.at(-1)?.[0]).toBe('/sessions/general');
    conversation.dispose();
  });

  it('holds a question during attachment confirmation and keeps edits made while opening a session', async () => {
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    const opening = defer<Response>();
    const request = vi.spyOn(ChatClient.prototype, 'request').mockReturnValue(opening);
    const stream = vi.spyOn(ChatClient.prototype, 'stream').mockResolvedValue(undefined);
    const conversation = chat();
    conversation.consenting = true;
    conversation.draft = 'First question';
    const held = conversation.send();
    expect(request).not.toHaveBeenCalled();
    await held;
    conversation.cancelAttachment();
    const sending = conversation.send();
    conversation.draft = 'Next question';
    conversation.cancelAttachment();
    opening.resolve(Response.json({sessionId: 'general'}));
    await sending;
    expect(stream).toHaveBeenCalledOnce();
    expect(conversation.messages.map(message => message.text)).toEqual(['First question']);
    expect(conversation.draft).toBe('Next question');
    conversation.dispose();
  });

  it('prefills editable examples and distinguishes observed intervals from the same query', () => {
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    const conversation = chat();
    const node = document.createElement('div');
    document.body.appendChild(node);
    try {
      m.render(node, m(ChatPanel, {conversation}));
      const example = node.querySelector<HTMLButtonElement>('.pf-perfetto-chat__examples button')!;
      example.click();
      expect(conversation.draft).toEqual(example.textContent);
      expect(document.activeElement).toBe(node.querySelector('textarea'));
      expect(conversation.messages).toHaveLength(0);
      conversation.traceId = 'trace-a';
      const reference = {traceId: 'trace-a', label: 'query/example', startNs: '1', endNs: '2'};
      conversation.messages = [{id: 'turn', text: 'Where?', answer: 'Observed.', status: 'complete',
        references: [{...reference, referenceId: 'ref-1'}, {...reference, referenceId: 'ref-2', endNs: '3'},
          {...reference, referenceId: 'old', traceId: 'trace-old'}]}];
      m.render(node, m(ChatPanel, {conversation}));
      const links = Array.from(node.querySelectorAll('.pf-perfetto-chat__reference'), el => el.textContent);
      expect(links).toHaveLength(2);
      expect(links[0]).toContain('+0.000000001 – +0.000000002 s');
      expect(links[1]).toContain('+0.000000001 – +0.000000003 s');
      expect(links.every(label => label?.includes(reference.label))).toBe(true);
    } finally {
      conversation.dispose();
      m.render(node, null);
      node.remove();
    }
  });

  it('separates query results, interim commentary and unfinished answers by turn and trace', async () => {
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    vi.spyOn(ChatClient.prototype, 'request').mockResolvedValue(Response.json({sessionId: 'attached'}));
    vi.spyOn(ChatClient.prototype, 'stream').mockImplementation(async (sessionId, clientTurnId, _body, _signal, emit) => {
      const turn = {version: 1, seq: 1, sessionId, clientTurnId};
      emit({...turn, type: 'answer_delta', delta: 'I will query the trace.'});
      emit({...turn, type: 'answer_reset'});
      expect(conversation.messages[0]!.answer).toBe('');
      emit({...turn, type: 'tool_status', tool: 'query_trace'});
      emit({...turn, type: 'trace_query_results', traceId: 'old', queries: [{queryId: 'other/private', rowCount: 9}]});
      emit({...turn, type: 'trace_query_results', traceId: 'trace-a',
        queries: [{queryId: 'frame/detail', rowCount: 0}, {queryId: 'frame/detail', rowCount: 1}]});
      emit({...turn, type: 'answer_delta', delta: 'Partial'});
      expect(conversation.messages[0]!.tool).toBeUndefined();
      emit({...turn, type: 'turn_failed', code: 'MODEL_CONNECTION_FAILED'});
    });
    const conversation = chat();
    conversation.traceId = 'trace-a';
    conversation.draft = 'Were there any slow frames?';
    await conversation.send();
    const node = document.createElement('div');
    m.render(node, m(ChatPanel, {conversation}));
    expect(node.querySelector('details')?.open).toBe(false);
    expect(node.querySelector('article')?.textContent).toContain('incomplete');
    expect(node.querySelector('.pf-perfetto-chat__answer')?.textContent?.trim()).toBe('Partial');
    expect(Array.from(node.querySelectorAll('details li'), li => li.textContent)).toEqual([
      'frame/detail · No matching rows', 'frame/detail · 1 row returned',
    ]);
    conversation.reset();
    m.render(node, m(ChatPanel, {conversation}));
    expect(node.querySelector('details')).toBeNull();
    m.render(node, null);
  });

  it('lets the user edit a failed question without resending it or replacing a draft', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en');
    const conversation = chat();
    conversation.messages.push({id: 'turn', text: 'Which thread ran?', status: 'failed', answer: '', references: []});
    const node = document.createElement('div');
    const edit = () => Array.from(node.querySelectorAll('button')).find(button => button.textContent === 'Edit question');
    m.render(node, m(ChatPanel, {conversation}));
    edit()!.click();
    expect(conversation.draft).toBe('Which thread ran?');
    expect(conversation.messages).toHaveLength(1);
    conversation.draft = 'New question';
    m.render(node, m(ChatPanel, {conversation}));
    expect(edit()).toBeUndefined();
    conversation.draft = '';
    conversation.previousMessages = conversation.messages;
    conversation.messages = [];
    m.render(node, m(ChatPanel, {conversation}));
    expect(edit()).toBeUndefined();
    m.render(node, null);
  });
});
