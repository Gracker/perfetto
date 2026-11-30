// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import m from 'mithril';
import {defer} from '../../base/deferred';
import {DisposableStack} from '../../base/disposable_stack';
import {setSmartPerfettoWorkspaceId} from '../../core/smartperfetto_request_context';
import type {App} from '../../public/app';
import type {SidebarMenuItem} from '../../public/sidebar';
import type {Trace} from '../../public/trace';
import PerfettoChat from './index';

function fixture() {
  const menu: SidebarMenuItem[] = [];
  const trash = new DisposableStack();
  const unregister = vi.fn();
  const registerTab = vi.fn(() => ({[Symbol.dispose]: unregister}));
  const registerCommand = vi.fn(() => ({[Symbol.dispose]: vi.fn()}));
  const trace = {trash, traceInfo: {}, sidePanel: {registerTab}, commands: {registerCommand}} as unknown as Trace;
  const app = {
    trace: undefined as Trace | undefined,
    pages: {registerPage: vi.fn()},
    sidebar: {addMenuItem: (item: SidebarMenuItem) => menu.push(item)},
  };
  PerfettoChat.onActivate(app as unknown as App);
  app.trace = trace;
  void new PerfettoChat().onTraceLoad(trace);
  const visible = () => typeof menu[0]?.hidden === 'function' && !menu[0].hidden();
  return {app, menu, trace, trash, registerTab, registerCommand, unregister, visible};
}

const enabled = () => Response.json({enabled: true, chat: true, trace: true});
const disabled = () => Response.json({enabled: false, chat: false, trace: false});

describe('Perfetto Chat entry recovery', () => {
  // Each activation lives for a whole app window. Scope the listeners to this test window's fixture.
  const listeners = new Map<string, EventListener>();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(m, 'redraw').mockImplementation(() => {});
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      if (typeof listener === 'function') listeners.set(type, listener);
    });
    setSmartPerfettoWorkspaceId('chat-entry-a');
  });
  afterEach(() => {
    listeners.clear();
    setSmartPerfettoWorkspaceId('default-workspace');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('recovers a temporary 503 and registers the open Trace and sidebar only once', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, {status: 503}))
      .mockImplementation(async () => enabled());
    const state = fixture();
    expect(state.visible()).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.visible()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state.menu).toHaveLength(1);
    expect(state.registerTab).toHaveBeenCalledTimes(1);
    expect(state.registerCommand).toHaveBeenCalledTimes(1);
    state.trash.dispose();
    expect(state.unregister).toHaveBeenCalledOnce();
  });

  it('stops after the retry budget and recovers on a later online event', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const state = fixture();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(state.registerTab).not.toHaveBeenCalled();
    fetch.mockImplementation(async () => enabled());
    listeners.get('online')?.(new Event('online'));
    listeners.get('focus')?.(new Event('focus'));
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(state.registerTab).toHaveBeenCalledOnce();
    expect(state.visible()).toBe(true);
  });

  it('keeps a confirmed sidebar through a same-scope outage when opening the next Trace', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => enabled());
    const state = fixture();
    await vi.advanceTimersByTimeAsync(1);
    state.trash.dispose();
    const next = {...state.trace, traceInfo: {...state.trace.traceInfo}, trash: new DisposableStack()};
    state.app.trace = next;
    fetch.mockRejectedValue(new TypeError('offline'));
    void new PerfettoChat().onTraceLoad(next);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.visible()).toBe(true);
    expect(state.registerTab).toHaveBeenCalledTimes(1);
    fetch.mockImplementation(async () => enabled());
    listeners.get('online')?.(new Event('online'));
    await vi.advanceTimersByTimeAsync(1);
    expect(state.registerTab).toHaveBeenCalledTimes(2);
    next.trash.dispose();
  });

  it('ignores a delayed success from a replaced scope and does not poll disabled deployments', async () => {
    const old = defer<Response>();
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(old)
      .mockImplementation(async () => disabled());
    const state = fixture();
    setSmartPerfettoWorkspaceId('chat-entry-b');
    listeners.get('smartperfetto-auth-session-changed')?.(new Event('smartperfetto-auth-session-changed'));
    await vi.advanceTimersByTimeAsync(1);
    old.resolve(enabled());
    await vi.advanceTimersByTimeAsync(1);
    listeners.get('focus')?.(new Event('focus'));
    listeners.get('online')?.(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state.visible()).toBe(false);
    expect(state.registerTab).not.toHaveBeenCalled();
  });

  it('keeps the recovered sidebar but does not register a disposed Trace', async () => {
    const old = defer<Response>();
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(old);
    const state = fixture();
    state.trash.dispose();
    old.resolve(enabled());
    await vi.advanceTimersByTimeAsync(1);
    expect(state.visible()).toBe(true);
    expect(state.registerTab).not.toHaveBeenCalled();
    expect(state.registerCommand).not.toHaveBeenCalled();
  });
});
