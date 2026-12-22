// SPDX-License-Identifier: AGPL-3.0-or-later

import m from 'mithril';

import {smartPerfettoFetch} from '../../core/smartperfetto_auth';
import {
  type ProviderConfig,
  type ProviderQuickSwitcherAttrs,
  type HealthStatus,
  providerRuntimeLabel,
  providerRuntimeShortLabel,
  resolveProviderRuntime,
  buildHeaders,
  apiUrl,
} from './provider_types';
import {usageLink} from './chatgpt_plan';
import {renderProviderIcon} from './provider_icons';
import {getTokens, STYLES as getStyles} from './provider_styles';
import {isAIAnalysisIdentityLocked} from './ai_shared_state';
import {
  createProviderCatalogEventSource,
  notifyProviderCatalogChanged,
  subscribeProviderCatalogChanged,
  type ProviderCatalogChangeReason,
} from './provider_events';
import {uiText} from './ui_language';

export class ProviderQuickSwitcher
  implements m.ClassComponent<ProviderQuickSwitcherAttrs>
{
  private providers: ProviderConfig[] = [];
  private open = false;
  private loading = false;
  private activating = false;
  private disabled = false;
  private backendUrl = '';
  private apiKey?: string;
  private toastMessage: string | null = null;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;
  private focusIndex = -1;
  private healthMap = new Map<string, HealthStatus>();
  private outsideClickHandler: ((e: Event) => void) | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private lastLoadedAt = 0;
  private readonly providerChangeSource =
    createProviderCatalogEventSource('provider-switcher');
  private unsubscribeProviderCatalogChanged: (() => void) | null = null;

  private isMutationLocked(): boolean {
    return this.disabled || isAIAnalysisIdentityLocked();
  }

  oninit(vnode: m.Vnode<ProviderQuickSwitcherAttrs>) {
    this.backendUrl = vnode.attrs.backendUrl;
    this.apiKey = vnode.attrs.apiKey;
    this.disabled = vnode.attrs.disabled === true;
    this.unsubscribeProviderCatalogChanged = subscribeProviderCatalogChanged(
      (change) => {
        if (change.source === this.providerChangeSource) return;
        void this.loadProviders();
      },
    );
    this.loadProviders();
  }

  oncreate(_vnode: m.VnodeDOM<ProviderQuickSwitcherAttrs>) {
    this.outsideClickHandler = (e: Event) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-switcher]')) {
        if (this.open) {
          this.open = false;
          this.focusIndex = -1;
          m.redraw();
        }
      }
    };
    document.addEventListener('click', this.outsideClickHandler, true);

    this.keydownHandler = (e: KeyboardEvent) => {
      if (this.isMutationLocked()) {
        this.open = false;
        this.focusIndex = -1;
        return;
      }
      if (!this.open) return;
      if (e.key === 'Escape') {
        this.open = false;
        this.focusIndex = -1;
        m.redraw();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.focusIndex = Math.min(
          this.focusIndex + 1,
          this.providers.length - 1,
        );
        m.redraw();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.focusIndex = Math.max(this.focusIndex - 1, -2);
        m.redraw();
      } else if (e.key === 'Enter') {
        if (this.focusIndex === -2) {
          const noActive = !this.providers.some((p) => p.isActive);
          if (!noActive) void this.deactivateAll();
          else {
            this.open = false;
            this.focusIndex = -1;
            m.redraw();
          }
        } else if (
          this.focusIndex >= 0 &&
          this.focusIndex < this.providers.length
        ) {
          const p = this.providers[this.focusIndex];
          if (p && !p.isActive) {
            void this.activate(p.id);
          } else if (p) {
            this.open = false;
            this.focusIndex = -1;
            m.redraw();
          }
        }
      }
    };
    document.addEventListener('keydown', this.keydownHandler);
  }

  onbeforeupdate(vnode: m.Vnode<ProviderQuickSwitcherAttrs>): boolean {
    this.disabled = vnode.attrs.disabled === true;
    if (this.disabled) {
      this.open = false;
      this.focusIndex = -1;
    }
    return true;
  }

  onupdate(vnode: m.Vnode<ProviderQuickSwitcherAttrs>) {
    if (
      vnode.attrs.backendUrl !== this.backendUrl ||
      vnode.attrs.apiKey !== this.apiKey
    ) {
      this.backendUrl = vnode.attrs.backendUrl;
      this.apiKey = vnode.attrs.apiKey;
      void this.loadProviders();
    }
  }

  onremove() {
    if (this.outsideClickHandler) {
      document.removeEventListener('click', this.outsideClickHandler, true);
      this.outsideClickHandler = null;
    }
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
      this.toastTimeout = null;
    }
    this.unsubscribeProviderCatalogChanged?.();
    this.unsubscribeProviderCatalogChanged = null;
    this.open = false;
  }

  private publishProviderCatalogChanged(
    reason: ProviderCatalogChangeReason,
  ): void {
    notifyProviderCatalogChanged({
      reason,
      source: this.providerChangeSource,
    });
  }

  private async loadProviders() {
    this.loading = true;
    try {
      const res = await smartPerfettoFetch(apiUrl(this.backendUrl, ''), {
        headers: buildHeaders(this.apiKey),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        this.providers = data.providers || [];
      }
    } catch {
      // Silent fail for switcher
    } finally {
      this.loading = false;
      this.lastLoadedAt = Date.now();
      m.redraw();
    }
  }

  private async activate(
    id: string,
    vnode?: m.Vnode<ProviderQuickSwitcherAttrs>,
  ) {
    if (this.isMutationLocked()) return;
    this.activating = true;
    this.open = false;
    this.focusIndex = -1;
    m.redraw();
    try {
      if (this.isMutationLocked()) return;
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, `/${id}/activate`),
        {
          method: 'POST',
          headers: buildHeaders(this.apiKey),
        },
      );
      if (res.ok) {
        const activatedName = this.providers.find((p) => p.id === id)?.name;
        this.publishProviderCatalogChanged('activated');
        vnode?.attrs.onActivate?.();
        await this.loadProviders();
        const activated = this.providers.find((p) => p.id === id);
        const providerName = activated?.name ?? activatedName;
        if (providerName) {
          this.showToast(`✶ Switched to ${providerName}`);
        }
      }
    } catch {
      // Silent fail
    } finally {
      this.activating = false;
      this.open = false;
      this.focusIndex = -1;
      m.redraw();
    }
  }

  private async deactivateAll(vnode?: m.Vnode<ProviderQuickSwitcherAttrs>) {
    if (this.isMutationLocked()) return;
    this.activating = true;
    m.redraw();
    try {
      if (this.isMutationLocked()) return;
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, '/deactivate'),
        {
          method: 'POST',
          headers: buildHeaders(this.apiKey),
        },
      );
      if (res.ok) {
        this.publishProviderCatalogChanged('deactivated');
        vnode?.attrs.onActivate?.();
        this.showToast(
          uiText('✶ 已切换到系统默认配置', '✶ Switched to System Default'),
        );
        await this.loadProviders();
      }
    } catch {
      // Silent fail
    } finally {
      this.activating = false;
      this.open = false;
      this.focusIndex = -1;
      m.redraw();
    }
  }

  private showToast(message: string) {
    this.toastMessage = message;
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = setTimeout(() => {
      this.toastMessage = null;
      this.toastTimeout = null;
      m.redraw();
    }, 2000);
  }

  setHealth(id: string, status: HealthStatus) {
    this.healthMap.set(id, status);
    m.redraw();
  }

  view(vnode: m.Vnode<ProviderQuickSwitcherAttrs>): m.Children {
    if (
      !this.loading &&
      this.lastLoadedAt > 0 &&
      Date.now() - this.lastLoadedAt > 3000
    ) {
      void this.loadProviders();
    }

    const t = getTokens();
    const s = getStyles(t);
    const active = this.providers.find((p) => p.isActive);
    const identityLocked = this.isMutationLocked();
    const mutationDisabled = identityLocked || this.activating;

    if (this.loading && this.providers.length === 0) {
      return m('div', {'data-switcher': true, 'style': s.switcherContainer}, [
        m('span', {style: {fontSize: '12px', color: t.textSecondary}}, '⏳'),
      ]);
    }

    // Even with no providers, show System Default option

    return m('div', {'data-switcher': true, 'style': s.switcherContainer}, [
      m(
        'button',
        {
          style: s.switcherBtn,
          onclick: (e: Event) => {
            e.stopPropagation();
            if (!mutationDisabled) {
              this.open = !this.open;
              if (this.open) this.focusIndex = -1;
            }
          },
          title: identityLocked
            ? uiText(
                '分析运行中，Provider 保持锁定',
                'Provider is locked while analysis is running',
              )
            : active
              ? `${active.name} · ${providerRuntimeLabel(resolveProviderRuntime(active))}`
              : uiText('系统默认 · .env', 'System Default · .env'),
          disabled: mutationDisabled,
        },
        [
          m(
            'span',
            {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '16px',
                height: '16px',
                flexShrink: 0,
                fontSize: '12px',
              },
            },
            this.activating
              ? '⏳'
              : renderProviderIcon(active ? active.type : 'custom', 16),
          ),
          m(
            'span',
            {
              style: {
                maxWidth: '120px',
                minWidth: '0',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
            },
            active?.chatGptPlan ? (active.chatGptSignedOut ? uiText('ChatGPT 已退出', 'ChatGPT signed out') : uiText('ChatGPT 套餐', 'ChatGPT plan'))
              : active?.name || uiText('系统默认', 'System Default'),
          ),
          active && !active.chatGptPlan
            ? m(
                'span',
                {
                  style: {
                    fontSize: '10px',
                    opacity: 0.65,
                    whiteSpace: 'nowrap',
                  },
                },
                providerRuntimeShortLabel(resolveProviderRuntime(active)),
              )
            : null,
          m(
            'span',
            {style: {fontSize: '10px', opacity: 0.6}},
            this.open ? '▲' : '▼',
          ),
        ],
      ),

      active?.chatGptPlan && usageLink(),
      this.open ? this.renderDropdown(vnode) : null,

      this.toastMessage ? this.renderToast() : null,
    ]);
  }

  private renderHealthDot(id: string): m.Children {
    const t = getTokens();
    const status = this.healthMap.get(id);
    const color =
      status === 'passed'
        ? t.success
        : status === 'failed'
          ? t.error
          : t.textMuted;
    const title =
      status === 'passed'
        ? 'Healthy'
        : status === 'failed'
          ? 'Unhealthy'
          : 'Not tested';
    return m('span', {
      title,
      style: {
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        backgroundColor: color,
        display: 'inline-block',
        flexShrink: 0,
      },
    });
  }

  private renderDropdown(
    vnode: m.Vnode<ProviderQuickSwitcherAttrs>,
  ): m.Children {
    const t = getTokens();
    const s = getStyles(t);
    const noActiveProvider = !this.providers.some((p) => p.isActive);
    // All items need keys since we mix env item with provider items
    const envItem = m(
      'div',
      {
        key: '__env__',
        style: {
          ...s.switcherItem,
          ...(noActiveProvider ? s.switcherItemActive : {}),
          ...(this.focusIndex === -2
            ? {
                backgroundColor: t.surfaceHover,
                outline: `1px solid ${t.accent}`,
              }
            : {}),
        },
        onclick: () => {
          if (this.isMutationLocked()) return;
          if (!noActiveProvider) void this.deactivateAll(vnode);
          else {
            this.open = false;
            this.focusIndex = -1;
          }
        },
        onmouseenter: () => {
          this.focusIndex = -2;
        },
      },
      [
        m('span', {style: {fontSize: '16px'}}, '\u{1F4BB}'),
        m('div', {style: {flex: 1, minWidth: 0}}, [
          m(
            'div',
            {style: {fontSize: '13px', fontWeight: 500}},
            uiText('系统默认', 'System Default'),
          ),
          m(
            'div',
            {style: {fontSize: '11px', color: t.textSecondary}},
            uiText(
              'backend/.env 或 Docker .env',
              'backend/.env or Docker .env',
            ),
          ),
        ]),
        noActiveProvider ? m('div', {style: s.activeDot}) : null,
      ],
    );

    return m(
      'div',
      {
        style: s.switcherDropdown,
        onclick: (e: Event) => e.stopPropagation(),
      },
      [
        envItem,
        ...this.providers.map((p, i) =>
          m(
            'div',
            {
              style: {
                ...s.switcherItem,
                ...(p.isActive ? s.switcherItemActive : {}),
                ...(i === this.focusIndex
                  ? {
                      backgroundColor: t.surfaceHover,
                      outline: `1px solid ${t.accent}`,
                    }
                  : {}),
              },
              key: p.id,
              onclick: () => {
                if (this.isMutationLocked()) return;
                if (!p.isActive) void this.activate(p.id, vnode);
                else {
                  this.open = false;
                  this.focusIndex = -1;
                }
              },
              onmouseenter: () => {
                this.focusIndex = i;
              },
            },
            [
              renderProviderIcon(p.type, 16),
              m('div', {style: {flex: 1, minWidth: 0}}, [
                m('div', {style: {fontSize: '13px', fontWeight: 500}}, p.name),
                m(
                  'div',
                  {
                    style: {
                      fontSize: '11px',
                      color: t.textSecondary,
                      fontFamily: 'monospace',
                    },
                  },
                  `${providerRuntimeLabel(resolveProviderRuntime(p))} · ${p.models.primary}`,
                ),
              ]),
              this.renderHealthDot(p.id),
              p.isActive ? m('div', {style: s.activeDot}) : null,
            ],
          ),
        ),
      ],
    );
  }

  private renderToast(): m.Children {
    const t = getTokens();
    return m(
      'div',
      {
        style: {
          position: 'absolute' as const,
          bottom: '110%',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: t.surface,
          color: t.accent,
          border: `1px solid ${t.accent}`,
          borderRadius: '6px',
          padding: '5px 10px',
          fontSize: '12px',
          whiteSpace: 'nowrap' as const,
          pointerEvents: 'none' as const,
          zIndex: 9999,
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          animation: 'fadeIn 0.15s ease',
        },
      },
      this.toastMessage,
    );
  }
}
