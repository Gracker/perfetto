// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import m from 'mithril';
import {DisposableStack} from '../../base/disposable_stack';
import {tryGetSmartPerfettoRequestContext} from '../../core/smartperfetto_request_context';
import type {App} from '../../public/app';
import type {PerfettoPlugin} from '../../public/plugin';
import type {Trace} from '../../public/trace';
import type {TraceInfo} from '../../public/trace_info';
import {ChatClient, getChatScope, type Capabilities} from './client';
import {Conversation} from './conversation';
import {CHAT_PAGE, openPerfettoChat} from './navigation';
import {ChatPanel, title} from './panel';

const id = 'com.smartperfetto.PerfettoChat';
const tab = id + '#Chat';

function currentScope(): string | undefined {
  return tryGetSmartPerfettoRequestContext() ? getChatScope().key : undefined;
}

class ChatEntries {
  private client?: ChatClient;
  private enabled = false;
  private needsProbe = true;
  private pending?: Promise<Capabilities | undefined>;
  private registered?: {info: TraceInfo; resources: DisposableStack};

  constructor(private readonly app: App) {
    app.sidebar.addMenuItem({
      section: 'trace_files',
      text: title,
      icon: 'chat',
      hidden: () => !this.enabled,
      action: () => openPerfettoChat(app, this.showTrace, tab),
    });
    const recover = () => {
      if (this.needsProbe || currentScope() !== this.client?.scope.key) {
        void this.refresh(app.trace);
      }
    };
    window.addEventListener('focus', recover);
    window.addEventListener('online', recover);
    window.addEventListener('smartperfetto-auth-session-changed', recover);
    void this.refresh(app.trace);
  }

  readonly showTrace = async (trace: Trace): Promise<boolean> => {
    if (trace.trash.disposed || this.app.trace?.traceInfo !== trace.traceInfo) return false;
    if (currentScope() === this.client?.scope.key && this.enabled && this.registered?.info === trace.traceInfo) {
      return true;
    }
    return this.refresh(trace);
  };

  private async refresh(trace?: Trace): Promise<boolean> {
    const scope = currentScope();
    if (scope !== this.client?.scope.key) {
      this.registered?.resources.dispose();
      this.client = scope ? new ChatClient() : undefined;
      this.enabled = false;
      this.needsProbe = true;
      this.pending = undefined;
      m.redraw();
    }
    const client = this.client;
    if (!client) return false;
    const pending = this.pending ??= client.capabilities().catch(() => undefined);
    const result = await pending;
    if (this.pending === pending) this.pending = undefined;
    if (this.client !== client || currentScope() !== scope) return false;
    this.needsProbe = !result;
    if (!result) return false;
    this.enabled = result.enabled;
    m.redraw();
    if (!result.enabled) {
      this.registered?.resources.dispose();
      return false;
    }
    if (!trace || trace.trash.disposed || this.app.trace?.traceInfo !== trace.traceInfo) return false;
    if (this.registered?.info === trace.traceInfo) return true;
    this.registered?.resources.dispose();
    const resources = trace.trash.use(new DisposableStack());
    this.registered = {info: trace.traceInfo, resources};
    resources.defer(() => { this.registered = undefined; });
    const conversation = new Conversation(trace, result);
    resources.defer(() => conversation.dispose());
    resources.use(trace.sidePanel.registerTab({
      uri: tab,
      title: title(),
      icon: 'chat',
      render: () => m(ChatPanel, {conversation}),
    }));
    resources.use(trace.commands.registerCommand({
      id: id + '#Show',
      name: title(),
      callback: () => openPerfettoChat(this.app, this.showTrace, tab),
    }));
    return true;
  }
}

let entries: ChatEntries;

class ReturnToViewer implements m.ClassComponent<{app: App}> {
  oncreate({attrs: {app}}: m.VnodeDOM<{app: App}>): void {
    void openPerfettoChat(app, entries.showTrace, tab);
  }

  view() {
    return null;
  }
}

class StandalonePage implements m.ClassComponent {
  private readonly conversation = new Conversation();
  constructor() {
    void this.conversation.loadCapabilities();
  }
  onremove(): void {
    this.conversation.dispose();
  }
  view() {
    return m('.pf-perfetto-chat-page', m(ChatPanel, {conversation: this.conversation}));
  }
}

export default class implements PerfettoPlugin {
  static readonly id = id;

  static onActivate(app: App): void {
    // Only the parent owns chat. Embedded viewers need no capability probe.
    const dual = app.initialRouteArgs?.smartperfettoDualTrace;
    if (dual === true || dual === 'true') return;
    app.pages.registerPage({
      route: CHAT_PAGE,
      render: () => app.trace ? m(ReturnToViewer, {app}) : m(StandalonePage),
    });
    entries = new ChatEntries(app);
  }

  async onTraceLoad(trace: Trace): Promise<void> {
    // Keep network availability off the timeline load path.
    void entries?.showTrace(trace);
  }
}
