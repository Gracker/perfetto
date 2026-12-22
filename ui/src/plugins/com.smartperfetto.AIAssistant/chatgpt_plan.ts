// SPDX-License-Identifier: AGPL-3.0-or-later

import m from 'mithril';
import {smartPerfettoFetch} from '../../core/smartperfetto_auth';
import {apiUrl, buildHeaders, type ProviderConfig} from './provider_types';
import {uiText as text} from './ui_language';
import {subscribeProviderCatalogChanged} from './provider_events';
import {isAIAnalysisIdentityLocked} from './ai_shared_state';

interface Attrs {
  backendUrl: string;
  apiKey?: string;
  provider?: ProviderConfig;
  disabled: boolean;
  onChange(message: string): void;
  onTest(id: string): void;
  onActivate(id: string): void;
}

interface Result {
  url?: string;
  attempt?: string;
  models?: string[];
  revoked?: boolean;
}

function message(code: string): string {
  switch (code) {
    case 'chatgpt_denied': return text('已取消授权。', 'Access was declined.');
    case 'chatgpt_permission': return text('请在授权页允许使用 ChatGPT 套餐额度。', 'Allow ChatGPT plan usage during sign-in.');
    case 'chatgpt_expired': return text('登录已超时，请重新登录。', 'Sign-in expired. Please try again.');
    case 'chatgpt_identity': return text('无法验证此账号，请使用原账号重新登录。', 'Could not verify the account. Sign in with the original account.');
    case 'chatgpt_busy': return text('已有登录正在进行，请完成或取消。', 'Finish or cancel the pending sign-in first.');
    case 'chatgpt_signed_out': return text('登录已失效，请重新登录。', 'Session expired. Please sign in again.');
    case 'chatgpt_storage': return text('无法打开本机安全存储，请检查系统钥匙串。', 'Unable to open secure storage. Check your system keyring.');
    case 'chatgpt_models': return text('未能获取可用模型，请检查套餐权限后重试。', 'No models available. Check plan access and try again.');
    case 'chatgpt_limit': return text('已达用量上限，请查看 ChatGPT 用量。', 'Limit reached. Check ChatGPT usage.');
    case 'chatgpt_offline': return text('无法连接 OpenAI，请检查网络后重试。', 'Cannot reach OpenAI. Check your connection.');
    default: return text('ChatGPT 连接失败，请重试。', 'Could not connect to ChatGPT. Try again.');
  }
}

export function usageLink(): m.Children {
  return m('a.ai-plan-usage', {href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noopener noreferrer'},
    text('管理用量', 'Manage usage'));
}

class PlanError extends Error {}

async function request(attrs: Attrs, action: string, input: {attempt?: string; model?: string} = {}): Promise<Result> {
  const res = await smartPerfettoFetch(apiUrl(attrs.backendUrl, '/chatgpt/' + action), {
    method: 'POST', headers: buildHeaders(attrs.apiKey),
    body: JSON.stringify({providerId: attrs.provider?.id, ...input}),
  });
  const data = await res.json();
  if (!res.ok || !data.success) throw new PlanError(message(data.code));
  return data;
}

export class ChatGptPlan implements m.ClassComponent<Attrs> {
  private attempt?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private url?: string;
  private error?: string;
  private models?: string[];
  private selected = '';
  private busy = false;
  private generation = 0;

  onremove({attrs}: m.Vnode<Attrs>) {
    this.reset(attrs);
  }

  private reset(attrs: Attrs) {
    this.generation++;
    clearTimeout(this.timer);
    if (this.attempt) void request(attrs, 'cancel', {attempt: this.attempt}).catch(() => undefined);
    this.attempt = undefined;
    this.url = undefined;
    this.error = undefined;
    this.models = undefined;
    this.busy = false;
  }

  private async run(attrs: Attrs, action: string, popup?: Window | null): Promise<void> {
    const generation = this.generation;
    this.busy = true;
    this.error = undefined;
    try {
      const result = await request(attrs, action, {attempt: this.attempt, model: this.selected});
      if (generation !== this.generation) {
        if (result.attempt) void request(attrs, 'cancel', {attempt: result.attempt}).catch(() => undefined);
        popup?.close();
        return;
      }
      if (action === 'login' || action === 'status') {
        if (action === 'login') {
          this.attempt = result.attempt;
          const url = new URL(result.url ?? '');
          if (!this.attempt || url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') throw new Error();
          this.url = url.href;
          if (popup) popup.location.replace(this.url);
        }
        if (!result.models) {
          this.timer = setTimeout(() => void this.run(attrs, 'status'), 1000);
          return;
        }
      }
      if (result.models?.length) {
        this.url = undefined;
        this.models = result.models;
        const model = attrs.provider?.models.primary;
        this.selected = model && result.models.includes(model) ? model : (result.models[0] ?? '');
        return;
      }
      this.attempt = undefined;
      this.reset(attrs);
      attrs.onChange(action === 'logout' || action === 'forget'
        ? result.revoked === false
          ? text('本机已退出，未确认远端撤销。请在 ChatGPT 设置中断开连接。', 'Signed out locally. Remote revocation unconfirmed. Disconnect in ChatGPT settings.')
          : text('已退出 ChatGPT。', 'Signed out of ChatGPT.')
        : text('已启用 ChatGPT 套餐，新对话将使用所选模型。', 'ChatGPT plan enabled for new conversations.'));
    } catch (err) {
      popup?.close();
      if (generation !== this.generation) return;
      this.reset(attrs);
      this.error = err instanceof PlanError ? err.message : message('');
    } finally {
      if (generation === this.generation) this.busy = false;
      m.redraw();
    }
  }

  view({attrs}: m.Vnode<Attrs>) {
    const p = attrs.provider;
    const locked = this.busy || isAIAnalysisIdentityLocked();
    const action = (label: string, fn: () => void, primary = false, disabled = locked || attrs.disabled) =>
      m('button[type=button]', {class: primary ? 'ai-plan-primary' : '', disabled, onclick: fn}, label);
    const login = () => {
      const popup = window.open('about:blank', '_blank');
      if (popup) popup.opener = null;
      void this.run(attrs, 'login', popup);
    };
    const waiting = Boolean(this.url);
    return m('section.ai-plan', [
      m('.ai-plan-title', [
        m('strong', p?.isActive && !p.chatGptSignedOut ? text('正在使用 ChatGPT 套餐', 'Using ChatGPT plan') : 'ChatGPT'),
        p && !this.models && m('span', p.chatGptSignedOut ? text('已退出', 'Signed out') : p.models.primary),
        usageLink(),
      ]),
      this.error && m('div.ai-plan-error', {role: 'alert'}, this.error),
      waiting && m('div', {role: 'status'}, [
        text('请在浏览器完成授权。', 'Finish authorization in the browser. '),
        m('a.ai-plan-usage', {href: this.url, target: '_blank', rel: 'noopener noreferrer'}, text('打开授权页', 'Open sign-in page')),
      ]),
      !waiting && (!p || this.models || p.chatGptSignedOut) && m('div', text(
        '授权后，你发起的分析和连接测试会将所需内容发送给 OpenAI，使用 ChatGPT 套餐额度。授权凭据加密保存在本机。',
        'Your analyses and connection tests send required context to OpenAI and use your ChatGPT plan. Credentials are encrypted locally.')),
      m('.ai-plan-actions', [
        this.models ? [
          m('select', {
            'aria-label': text('ChatGPT 模型', 'ChatGPT model'), value: this.selected,
            onchange: (e: Event) => {this.selected = (e.target as HTMLSelectElement).value;},
          }, this.models.map(model => m('option', {value: model}, model))),
          action(text('启用此模型', 'Use this model'), () => void this.run(attrs, this.attempt ? 'connect' : 'select'), true),
        ] : waiting ? null : [
          (!p || p.chatGptSignedOut) && action(text('使用 ChatGPT 登录', 'Continue with ChatGPT'), login, true),
          p && !p.chatGptSignedOut && [
            !p.isActive && action(text('启用', 'Activate'), () => attrs.onActivate(p.id), true),
            action(text('选择模型', 'Choose model'), () => void this.run(attrs, 'models')),
            action(text('测试连接', 'Test connection'), () => attrs.onTest(p.id)),
            action(text('退出登录', 'Sign out'), () => void this.run(attrs, 'logout'), false, locked),
          ],
          p?.chatGptSignedOut && p.isActive && m('span', text('请重新登录或切换提供商。', 'Sign in again or switch providers.')),
          p?.chatGptSignedOut && !p.isActive && action(text('移除账号', 'Remove account'), () => void this.run(attrs, 'forget'), false, locked),
        ],
        (waiting || this.models) && action(text('取消', 'Cancel'), () => this.reset(attrs), false, !waiting && this.busy),
      ]),
    ]);
  }
}

/** Show the active default, without attributing recovered sessions to it. */
export class ChatGptUsage implements m.ClassComponent<Pick<Attrs, 'backendUrl' | 'apiKey'>> {
  private unsubscribe?: () => void;
  private generation = 0;
  private active?: ProviderConfig;

  oninit({attrs}: m.Vnode<Pick<Attrs, 'backendUrl' | 'apiKey'>>) {
    const update = async () => {
      const generation = ++this.generation;
      try {
        const response = await smartPerfettoFetch(apiUrl(attrs.backendUrl, ''), {
          headers: buildHeaders(attrs.apiKey), cache: 'no-store',
        });
        const data = response.ok ? await response.json() : undefined;
        if (generation !== this.generation) return;
        this.active = data?.chatGptAvailable
          ? data.providers?.find((p: ProviderConfig) => p.chatGptPlan && p.isActive)
          : undefined;
      } catch {
        if (generation === this.generation) this.active = undefined;
      }
      m.redraw();
    };
    this.unsubscribe = subscribeProviderCatalogChanged(() => void update());
    void update();
  }

  onremove() {
    this.generation++;
    this.unsubscribe?.();
  }

  view() {
    const plan = this.active;
    return plan && m('small.ai-plan-indicator', [
      plan.chatGptSignedOut
        ? text('ChatGPT 已退出，请重新登录或切换提供商。', 'ChatGPT signed out. Sign in or switch providers.')
        : text('当前默认使用 ChatGPT 套餐', 'Default provider uses your ChatGPT plan') + ' · ' + plan.models.primary,
      usageLink(),
    ]);
  }
}
