// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)

import {afterEach, describe, expect, it, vi} from 'vitest';
import m from 'mithril';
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
    await conversation.attach();
    expect(conversation.traceId).toBeUndefined();
    expect(conversation.previousMessages).toEqual([]);
    expect(conversation.messages.map(m => m.text)).toEqual(['Before attachment']);
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/sessions', '/sessions']);
    conversation.draft = 'After failed attachment';
    await conversation.send();
    expect(stream.mock.calls.map(([id]) => id)).toEqual(['general', 'general']);
    await conversation.attach();
    expect(conversation.previousMessages.map(m => m.text)).toEqual(['Before attachment', 'After failed attachment']);
    expect(conversation.messages).toEqual([]);
    expect(conversation.traceId).toBe('trace-a');
    expect(request.mock.calls.at(-1)?.[0]).toBe('/sessions/general');
    conversation.dispose();
  });
});
