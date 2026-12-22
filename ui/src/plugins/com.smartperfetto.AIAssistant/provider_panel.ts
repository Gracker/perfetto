// SPDX-License-Identifier: AGPL-3.0-or-later

import m from 'mithril';

import {smartPerfettoFetch} from '../../core/smartperfetto_auth';
import type {
  ProviderConfig,
  ProviderModelOption,
  ProviderTemplate,
  ProviderPanelAttrs,
  HealthStatus,
} from './provider_types';
import {
  providerRuntimeLabel,
  resolveProviderRuntime,
  buildHeaders,
  apiUrl,
  ProviderRequestError,
  providerRequestFailure,
  providerStoreUnreadable,
  providerStoreUnreadableMessage,
} from './provider_types';
import {renderProviderIcon} from './provider_icons';
import {getTokens, STYLES as getStyles} from './provider_styles';
import {ChatGptPlan} from './chatgpt_plan';
import {ProviderForm} from './provider_form';
import {
  createProviderCatalogEventSource,
  notifyProviderCatalogChanged,
  subscribeProviderCatalogChanged,
  type ProviderCatalogChangeReason,
} from './provider_events';
import {LocalAiImportDialog, loadLocalAiImportCapability, type LocalAiImportCapability} from './local_ai_import';
import {uiText as text} from './ui_language';

export type {ProviderPanelAttrs};

export class ProviderPanel implements m.ClassComponent<ProviderPanelAttrs> {
  private providers: ProviderConfig[] = [];
  private templates: ProviderTemplate[] = [];
  private modelOptionsByProvider = new Map<string, ProviderModelOption[]>();
  private loading = true;
  private error: string | null = null;
  /** providers.json exists but the backend cannot read it; changes are refused. */
  private storeUnreadable = false;
  private success: string | null = null;
  private view_mode: 'list' | 'add' | 'edit' = 'list';
  private editingId: string | null = null;
  private testingId: string | null = null;
  private testResult: {
    success: boolean;
    latencyMs?: number;
    error?: string;
    modelVerified?: boolean;
  } | null = null;
  private deleting: string | null = null;
  private backendUrl = '';
  private apiKey?: string;
  private healthMap = new Map<string, HealthStatus>();
  private effectiveConfig: Record<string, string> | null = null;
  private effectiveExpanded = false;
  private effectiveRevealedKeys = new Set<string>();
  private loadingEffective = false;
  private cloneSource: ProviderConfig | null = null;
  private expandedId: string | null = null;
  private hoveredId: string | null = null;
  private aiEnabled?: boolean;
  private aiDisabledReason?: string;
  private readonly providerChangeSource =
    createProviderCatalogEventSource('provider-panel');
  private unsubscribeProviderCatalogChanged: (() => void) | null = null;
  private onProviderSelectionChange?: () => void;
  private localImport: LocalAiImportCapability | null = null;
  private localImportOpen = false;
  private chatGptAvailable = false;
  private connectionVersion = 0;

  oninit(vnode: m.Vnode<ProviderPanelAttrs>) {
    this.backendUrl = vnode.attrs.backendUrl;
    this.apiKey = vnode.attrs.apiKey;
    this.aiEnabled = vnode.attrs.aiEnabled;
    this.aiDisabledReason = vnode.attrs.aiDisabledReason;
    this.onProviderSelectionChange = vnode.attrs.onProviderSelectionChange;
    this.unsubscribeProviderCatalogChanged = subscribeProviderCatalogChanged(
      (change) => {
        if (change.source === this.providerChangeSource) return;
        void this.loadData();
      },
    );
    this.loadData();
    void this.loadLocalImportCapability();
  }

  onupdate(vnode: m.Vnode<ProviderPanelAttrs>) {
    this.onProviderSelectionChange = vnode.attrs.onProviderSelectionChange;
    this.aiEnabled = vnode.attrs.aiEnabled;
    this.aiDisabledReason = vnode.attrs.aiDisabledReason;
    if (
      vnode.attrs.backendUrl !== this.backendUrl ||
      vnode.attrs.apiKey !== this.apiKey
    ) {
      this.connectionVersion++;
      this.chatGptAvailable = false;
      this.backendUrl = vnode.attrs.backendUrl;
      this.apiKey = vnode.attrs.apiKey;
      this.loadData();
      void this.loadLocalImportCapability();
    }
  }

  private async loadLocalImportCapability(): Promise<void> {
    const backendUrl = this.backendUrl;
    const apiKey = this.apiKey;
    const capability = await loadLocalAiImportCapability(backendUrl, apiKey).catch(() => null);
    if (backendUrl !== this.backendUrl || apiKey !== this.apiKey) return;
    this.localImport = capability;
    m.redraw();
  }

  private onLocalImportDone(providerId: string): void {
    this.localImportOpen = false;
    this.success = text('已导入，正在测试连接。确认可用后再启用。', 'Imported; testing the connection. Activate it once it works.');
    this.publishProviderCatalogChanged('created');
    void this.loadData();
    void this.testConnection(providerId);
  }

  onremove() {
    this.unsubscribeProviderCatalogChanged?.();
    this.unsubscribeProviderCatalogChanged = null;
  }

  private publishProviderCatalogChanged(
    reason: ProviderCatalogChangeReason,
  ): void {
    notifyProviderCatalogChanged({
      reason,
      source: this.providerChangeSource,
    });
  }

  private async loadData() {
    const version = this.connectionVersion;
    this.loading = true;
    this.error = null;
    m.redraw();

    try {
      const [providersRes, templatesRes] = await Promise.all([
        smartPerfettoFetch(apiUrl(this.backendUrl, ''), {
          headers: buildHeaders(this.apiKey),
        }),
        smartPerfettoFetch(apiUrl(this.backendUrl, '/templates'), {
          headers: buildHeaders(this.apiKey),
        }),
      ]);

      if (!providersRes.ok) {
        throw new Error(
          text(
            `加载提供商失败：${providersRes.status}`,
            `Failed to load providers: ${providersRes.status}`,
          ),
        );
      }
      if (!templatesRes.ok) {
        throw new Error(
          text(
            `加载模板失败：${templatesRes.status}`,
            `Failed to load templates: ${templatesRes.status}`,
          ),
        );
      }

      const providersData = await providersRes.json();
      const templatesData = await templatesRes.json();

      if (version !== this.connectionVersion) return;
      this.chatGptAvailable = providersData.chatGptAvailable === true;
      this.providers = providersData.providers || [];
      this.storeUnreadable = providerStoreUnreadable(providersData);
      this.templates = templatesData.templates || [];
      const providerIds = new Set(this.providers.map(provider => provider.id));
      for (const providerId of this.modelOptionsByProvider.keys()) {
        if (!providerIds.has(providerId)) {
          this.modelOptionsByProvider.delete(providerId);
        }
      }

      if (this.providers.some((p) => p.isActive)) {
        this.loadEffectiveConfig();
      }
    } catch (e: unknown) {
      this.error =
        e instanceof Error
          ? e.message
          : text('加载提供商数据失败', 'Failed to load provider data');
    } finally {
      this.loading = false;
      m.redraw();
    }
  }

  private async loadEffectiveConfig() {
    this.loadingEffective = true;
    m.redraw();
    try {
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, '/effective'),
        {headers: buildHeaders(this.apiKey)},
      );
      if (res.ok) {
        const data = await res.json();
        this.effectiveConfig = data.env || null;
      }
    } catch {
      this.effectiveConfig = null;
    } finally {
      this.loadingEffective = false;
      m.redraw();
    }
  }

  private async activateProvider(id: string) {
    try {
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, `/${id}/activate`),
        {
          method: 'POST',
          headers: buildHeaders(this.apiKey),
        },
      );
      if (!res.ok) {
        throw await providerRequestFailure(
          res,
          text(`激活失败：${res.status}`, `Activation failed: ${res.status}`),
        );
      }
      this.success = text('提供商已激活', 'Provider activated successfully');
      this.publishProviderCatalogChanged('activated');
      this.onProviderSelectionChange?.();
      await this.loadData();
      this.clearSuccessAfterDelay();
    } catch (e: unknown) {
      this.showFailure(e, text('激活失败', 'Activation failed'));
    }
  }

  /** An unreadable store becomes the panel state; any other failure an error. */
  private showFailure(e: unknown, fallback: string): void {
    if (e instanceof ProviderRequestError && e.storeUnreadable) {
      this.storeUnreadable = true;
      this.error = null;
    } else {
      this.error = e instanceof Error ? e.message : fallback;
    }
    m.redraw();
  }

  private async deactivateAll() {
    try {
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, '/deactivate'),
        {
          method: 'POST',
          headers: buildHeaders(this.apiKey),
        },
      );
      if (!res.ok) {
        throw await providerRequestFailure(
          res,
          text(`停用失败：${res.status}`, `Deactivation failed: ${res.status}`),
        );
      }
      this.success = text(
        '已切换到系统默认配置（.env）',
        'Switched to system default (.env)',
      );
      this.publishProviderCatalogChanged('deactivated');
      this.onProviderSelectionChange?.();
      await this.loadData();
      this.clearSuccessAfterDelay();
    } catch (e: unknown) {
      this.showFailure(e, text('停用失败', 'Deactivation failed'));
    }
  }

  private async deleteProvider(id: string) {
    const deletedProviderWasActive = this.providers.some(
      provider => provider.id === id && provider.isActive,
    );
    this.deleting = id;
    m.redraw();

    try {
      const res = await smartPerfettoFetch(apiUrl(this.backendUrl, `/${id}`), {
        method: 'DELETE',
        headers: buildHeaders(this.apiKey),
      });
      if (!res.ok) {
        throw await providerRequestFailure(
          res,
          text(`删除失败：${res.status}`, `Delete failed: ${res.status}`),
        );
      }
      this.success = text('提供商已删除', 'Provider deleted');
      this.deleting = null;
      this.publishProviderCatalogChanged('deleted');
      if (deletedProviderWasActive) {
        this.onProviderSelectionChange?.();
      }
      await this.loadData();
      this.clearSuccessAfterDelay();
    } catch (e: unknown) {
      this.deleting = null;
      this.showFailure(e, text('删除失败', 'Delete failed'));
    }
  }

  private async testConnection(id: string) {
    if (this.isAiDisabled()) {
      this.testResult = {
        success: false,
        error: this.aiDisabledReasonForDisplay(),
      };
      this.healthMap.set(id, 'failed');
      m.redraw();
      return;
    }

    this.testingId = id;
    this.testResult = null;
    m.redraw();

    try {
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, `/${id}/test`),
        {
          method: 'POST',
          headers: buildHeaders(this.apiKey),
        },
      );
      const data = await res.json();
      const result = data.result || data;
      this.testResult = {
        success: result.success,
        latencyMs: result.latencyMs,
        error: result.error,
        modelVerified: result.modelVerified,
      };
      if (!result.success && this.providers.find(p => p.id === id)?.chatGptPlan) {
        void this.loadData();
      }
      this.healthMap.set(
        id,
        this.isVerifiedTestSuccess(this.testResult) ? 'passed' : 'failed',
      );
    } catch (e: unknown) {
      this.testResult = {
        success: false,
        error:
          e instanceof Error
            ? e.message
            : text('连接测试失败', 'Connection test failed'),
      };
      this.healthMap.set(id, 'failed');
    } finally {
      this.testingId = null;
      m.redraw();
    }
  }

  private startEdit(provider: ProviderConfig) {
    this.view_mode = 'edit';
    this.editingId = provider.id;
    this.error = null;
    this.success = null;
    this.testResult = null;
    void this.loadProviderModelOptions(provider.id);
    m.redraw();
  }

  private startAdd() {
    this.view_mode = 'add';
    this.editingId = null;
    this.cloneSource = null;
    this.error = null;
    this.success = null;
    this.testResult = null;
    m.redraw();
  }

  private cloneProvider(provider: ProviderConfig) {
    this.view_mode = 'add';
    this.editingId = null;
    this.cloneSource = provider;
    this.error = null;
    this.success = null;
    this.testResult = null;
    void this.loadProviderModelOptions(provider.id);
    m.redraw();
  }

  private async loadProviderModelOptions(providerId: string): Promise<void> {
    try {
      const res = await smartPerfettoFetch(
        apiUrl(this.backendUrl, `/${providerId}/models`),
        {headers: buildHeaders(this.apiKey)},
      );
      if (!res.ok) return;
      const data = await res.json() as {models?: ProviderModelOption[]};
      if (Array.isArray(data.models)) {
        this.modelOptionsByProvider.set(providerId, data.models);
      }
    } catch {
      // Static template suggestions remain available when live discovery fails.
    } finally {
      m.redraw();
    }
  }

  private clearSuccessAfterDelay() {
    setTimeout(() => {
      this.success = null;
      m.redraw();
    }, 3000);
  }

  private isVerifiedTestSuccess(result: {
    success: boolean;
    error?: string;
    modelVerified?: boolean;
  }): boolean {
    return result.success && result.modelVerified === true && !result.error;
  }

  private isAiDisabled(): boolean {
    return this.aiEnabled === false;
  }

  private aiDisabledReasonForDisplay(): string {
    return (
      this.aiDisabledReason ||
      text(
        '后端策略已禁用由 AI 模型支持的功能。',
        'AI model-backed features are disabled by backend policy.',
      )
    );
  }

  view(_vnode: m.Vnode<ProviderPanelAttrs>): m.Children {
    if (this.view_mode === 'add' || this.view_mode === 'edit') {
      const editProvider =
        this.view_mode === 'edit'
          ? this.providers.find((p) => p.id === this.editingId)
          : undefined;
      const modelSource = editProvider ?? this.cloneSource ?? undefined;
      return m(ProviderForm, {
        backendUrl: this.backendUrl,
        apiKey: this.apiKey,
        editingProvider: editProvider,
        cloneSource: this.cloneSource || undefined,
        templates: this.templates,
        availableModels: modelSource
          ? this.modelOptionsByProvider.get(modelSource.id)
          : undefined,
        onSaved: () => {
          const reason = this.view_mode === 'edit' ? 'updated' : 'created';
          const activeProviderWasEdited = editProvider?.isActive === true;
          this.success =
            this.view_mode === 'edit'
              ? text(
                  '提供商已更新；如果凭据有变化，请重新测试。',
                  'Provider updated. Test it again if credentials changed.',
                )
              : text(
                  '提供商已创建，现在可以在切换器中选择。',
                  'Provider created. You can select it from the switcher now.',
                );
          this.view_mode = 'list';
          this.editingId = null;
          this.cloneSource = null;
          this.loadData();
          this.publishProviderCatalogChanged(reason);
          if (activeProviderWasEdited) {
            this.onProviderSelectionChange?.();
          }
          this.clearSuccessAfterDelay();
        },
        onCancel: () => {
          this.view_mode = 'list';
          this.editingId = null;
          this.cloneSource = null;
          this.error = null;
          this.testResult = null;
          m.redraw();
        },
      });
    }
    return this.renderList();
  }

  private renderList(): m.Children {
    const t = getTokens();
    const s = getStyles(t);
    const hasActive = this.providers.some((p) => p.isActive && !p.chatGptPlan);
    const plan = this.providers.find(p => p.chatGptPlan);
    const addButtonAttrs = {
      style: this.storeUnreadable
        ? {...s.addBtn, opacity: 0.5, cursor: 'not-allowed'}
        : s.addBtn,
      disabled: this.storeUnreadable,
    };

    return m(
      'div',
      {
        style: {
          ...s.container,
          display: 'flex',
          flexDirection: 'column' as const,
          position: 'relative' as const,
        },
      },
      [
        this.storeUnreadable
          ? m('div', {style: s.errorBanner}, [
              m('span', '⚠️'),
              m('span', providerStoreUnreadableMessage()),
            ])
          : null,
        this.error
          ? m('div', {style: s.errorBanner}, [
              m('span', '⚠️'),
              m('span', this.error),
            ])
          : null,
        this.success
          ? m('div', {style: s.successBanner}, [
              m('span', '✅'),
              m('span', this.success),
            ])
          : null,

        m('div', {style: s.header}, [
          m('div', [
            m(
              'h3',
              {style: s.title},
              text('提供商管理', 'Provider Management'),
            ),
            m(
              'p',
              {style: s.subtitle},
              text(
                '保存后先测试连接，再激活要使用的提供商。',
                'Save the provider, test its connection, then activate it.',
              ),
            ),
          ]),
          m('div', {style: {display: 'flex', gap: '8px'}}, [
            this.localImport?.available
              ? m(
                  'button',
                  {
                    ...addButtonAttrs,
                    onclick: () => {
                      this.localImportOpen = true;
                    },
                  },
                  text('从本机 AI 工具导入', 'Import from local AI tools'),
                )
              : null,
            m(
              'button',
              {
                ...addButtonAttrs,
                onclick: () => this.startAdd(),
              },
              text('+ 添加提供商', '+ Add Provider'),
            ),
          ]),
        ]),

        this.localImportOpen && this.localImport?.sources
          ? m(LocalAiImportDialog, {
              backendUrl: this.backendUrl,
              apiKey: this.apiKey,
              sources: this.localImport.sources,
              onImported: (providerId: string) => this.onLocalImportDone(providerId),
              onClose: () => {
                this.localImportOpen = false;
              },
            })
          : null,

        this.renderProviderGuide(),
        this.isAiDisabled()
          ? m('div', {style: s.warningBanner}, [
              m('span', text('AI 已禁用：', 'AI disabled: ')),
              m('span', this.aiDisabledReasonForDisplay()),
            ])
          : null,

        m(
          'div',
          {
            style: {
              flex: 1,
              overflowY: 'auto' as const,
              paddingBottom: hasActive ? '56px' : '0',
            },
          },
          [
            this.chatGptAvailable && !this.storeUnreadable && m('div', m(ChatGptPlan, {
              key: this.connectionVersion + '-' + (plan?.id ?? 'new'),
              provider: plan, backendUrl: this.backendUrl, apiKey: this.apiKey, disabled: this.isAiDisabled(),
              onActivate: (id: string) => void this.activateProvider(id),
              onTest: (id: string) => void this.testConnection(id),
              onChange: (message: string) => {
                this.success = message;
                this.testResult = null;
                this.onProviderSelectionChange?.();
                this.publishProviderCatalogChanged('updated');
                void this.loadData();
              },
            })),
            this.loading
              ? m('div', {style: s.loadingState}, [
                  m('span', '⏳'),
                  text('正在加载提供商……', 'Loading providers...'),
                ])
              : this.storeUnreadable
                ? null
                : this.providers.length === 0
                  ? this.renderEmpty()
                  : this.renderGrid(),
            this.renderTestResult(),
          ],
        ),

        this.renderEffectiveConfig(),
      ],
    );
  }

  private renderProviderGuide(): m.Children {
    const t = getTokens();
    return m(
      'div',
      {
        style: {
          marginBottom: '14px',
          padding: '10px 12px',
          borderRadius: '8px',
          border: `1px solid ${t.border}`,
          backgroundColor: t.surface,
          color: t.textSecondary,
          fontSize: '12px',
          lineHeight: '1.5',
        },
      },
      [
        m(
          'strong',
          {style: {color: t.text}},
          text('Provider Manager 优先级：', 'Provider Manager priority: '),
        ),
        text(
          '已保存的配置只有激活后才会影响分析。激活配置会覆盖 backend/.env 或 Docker .env；系统默认配置会回到环境变量。',
          'a saved profile only affects analysis after it is active. Active profiles override backend/.env or Docker .env; System Default returns to environment variables.',
        ),
      ],
    );
  }

  private renderEmpty(): m.Children {
    const t = getTokens();
    const s = getStyles(t);
    return m('div', {style: s.emptyState}, [
      m('div', {style: s.emptyIcon}, '\u{1F50C}'),
      m(
        'h4',
        {style: {margin: '0 0 8px', color: t.text}},
        text('尚未配置提供商', 'No providers configured'),
      ),
      m(
        'p',
        {style: {margin: 0, fontSize: '14px'}},
        text(
          '添加一个 UI 提供商配置，或使用系统默认配置读取对应运行方式的配置文件（如 backend/.env 或 Docker .env）。',
          'Add a UI provider profile, or use System Default for the configuration file for your run mode (such as backend/.env or Docker .env).',
        ),
      ),
      m(
        'button',
        {
          style: {...s.btn, ...s.btnPrimary, marginTop: '16px'},
          onclick: () => this.startAdd(),
        },
        text('+ 添加第一个提供商', '+ Add Your First Provider'),
      ),
    ]);
  }

  private renderGrid(): m.Children {
    const t = getTokens();
    const noActiveProvider = !this.providers.some((p) => p.isActive);
    return m(
      'div',
      {style: {display: 'flex', flexDirection: 'column' as const, gap: '6px'}},
      [
        this.renderEnvFallbackItem(t, noActiveProvider),
        ...this.providers.filter(p => !p.chatGptPlan || !this.chatGptAvailable).map((p) => this.renderListItem(p, t)),
      ],
    );
  }

  private renderEnvFallbackItem(
    t: ReturnType<typeof getTokens>,
    isActive: boolean,
  ): m.Children {
    const isHovered = this.hoveredId === '__env__';
    return m(
      'div',
      {
        key: '__env__',
        style: {
          padding: '12px 14px',
          borderRadius: '8px',
          cursor: isActive ? 'default' : 'pointer',
          backgroundColor: isActive
            ? `color-mix(in srgb, ${t.accent} 8%, transparent)`
            : isHovered
              ? t.surfaceHover
              : t.surface,
          border: isActive
            ? `1px solid color-mix(in srgb, ${t.accent} 27%, transparent)`
            : `1px solid ${isHovered ? t.border : 'transparent'}`,
          borderLeft: isActive
            ? `3px solid ${t.accent}`
            : `3px solid ${isHovered ? t.textMuted : 'transparent'}`,
          transition: 'all 0.15s ease',
          boxShadow: isHovered ? '0 2px 8px rgba(0,0,0,0.1)' : 'none',
        },
        onclick: () => {
          if (!isActive) this.deactivateAll();
        },
        onmouseenter: () => {
          this.hoveredId = '__env__';
        },
        onmouseleave: () => {
          this.hoveredId = null;
        },
      },
      [
        m(
          'div',
          {style: {display: 'flex', alignItems: 'center', gap: '10px'}},
          [
            m(
              'div',
              {
                style: {
                  fontSize: '20px',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '6px',
                  backgroundColor: t.surface,
                  flexShrink: 0,
                },
              },
              '\u{1F4BB}',
            ),
            m(
              'div',
              {
                style: {
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column' as const,
                  justifyContent: 'center',
                },
              },
              [
                m(
                  'div',
                  {style: {display: 'flex', alignItems: 'center', gap: '6px'}},
                  [
                    m(
                      'span',
                      {
                        style: {
                          fontSize: '14px',
                          fontWeight: 500,
                          color: t.text,
                        },
                      },
                      text('系统默认', 'System Default'),
                    ),
                    isActive
                      ? m('span', {
                          style: {
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: t.accentGradient,
                            display: 'inline-block',
                            flexShrink: 0,
                            boxShadow: `0 0 4px ${t.accent}`,
                          },
                        })
                      : null,
                  ],
                ),
                m(
                  'div',
                  {
                    style: {
                      fontSize: '12px',
                      color: t.textMuted,
                      marginTop: '2px',
                    },
                  },
                  text(
                    '使用当前运行方式的环境变量或配置文件。选择此项会忽略已激活的 UI 提供商。',
                    'Uses the environment or configuration file for the current run mode. Select this to ignore active UI providers.',
                  ),
                ),
              ],
            ),
          ],
        ),
      ],
    );
  }

  private renderListItem(
    provider: ProviderConfig,
    t: ReturnType<typeof getTokens>,
  ): m.Children {
    const isActive = provider.isActive;
    const isHovered = this.hoveredId === provider.id;
    const isExpanded = this.expandedId === provider.id;
    const health = this.healthMap.get(provider.id) || 'untested';
    const hasSubtitle = true;

    return m(
      'div',
      {
        key: provider.id,
        style: {
          padding: '12px 14px',
          borderRadius: '8px',
          cursor: isActive ? 'default' : 'pointer',
          backgroundColor: isActive
            ? `color-mix(in srgb, ${t.accent} 8%, transparent)`
            : isHovered
              ? t.surfaceHover
              : t.surface,
          border: isActive
            ? `1px solid color-mix(in srgb, ${t.accent} 27%, transparent)`
            : `1px solid ${isHovered ? t.border : 'transparent'}`,
          borderLeft: isActive
            ? `3px solid ${t.accent}`
            : `3px solid ${isHovered ? t.textMuted : 'transparent'}`,
          transition: 'all 0.15s ease',
          boxShadow: isHovered ? '0 2px 8px rgba(0,0,0,0.1)' : 'none',
        },
        onclick: () => {
          if (!isActive) this.activateProvider(provider.id);
        },
        onmouseenter: () => {
          this.hoveredId = provider.id;
        },
        onmouseleave: () => {
          this.hoveredId = null;
        },
      },
      [
        m(
          'div',
          {style: {display: 'flex', alignItems: 'center', gap: '10px'}},
          [
            m(
              'div',
              {
                style: {
                  fontSize: '20px',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '6px',
                  backgroundColor: t.surface,
                  flexShrink: 0,
                },
              },
              renderProviderIcon(provider.type, 20),
            ),

            m(
              'div',
              {
                style: {
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column' as const,
                  justifyContent: 'center',
                },
              },
              [
                m(
                  'div',
                  {style: {display: 'flex', alignItems: 'center', gap: '6px'}},
                  [
                    m(
                      'span',
                      {
                        style: {
                          fontSize: '14px',
                          fontWeight: 500,
                          color: t.text,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap' as const,
                        },
                      },
                      provider.name,
                    ),
                    isActive
                      ? m('span', {
                          style: {
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: t.accentGradient,
                            display: 'inline-block',
                            flexShrink: 0,
                            boxShadow: `0 0 4px ${t.accent}`,
                          },
                        })
                      : null,
                    health !== 'untested'
                      ? m('span', {
                          style: {
                            width: '6px',
                            height: '6px',
                            borderRadius: '50%',
                            backgroundColor:
                              health === 'passed' ? t.success : t.error,
                            display: 'inline-block',
                            flexShrink: 0,
                          },
                        })
                      : null,
                  ],
                ),
                hasSubtitle
                  ? m(
                      'div',
                      {style: {display: 'flex', gap: '4px', marginTop: '2px'}},
                      [
                        provider.category === 'official'
                          ? m(
                              'span',
                              {
                                style: {
                                  fontSize: '10px',
                                  padding: '1px 5px',
                                  borderRadius: '3px',
                                  backgroundColor: `color-mix(in srgb, ${t.accent} 13%, transparent)`,
                                  color: t.accent,
                                  fontWeight: 500,
                                },
                              },
                              text('官方', 'Official'),
                            )
                          : null,
                        m(
                          'span',
                          {
                            style: {
                              fontSize: '10px',
                              padding: '1px 5px',
                              borderRadius: '3px',
                              backgroundColor: `color-mix(in srgb, ${t.textMuted} 13%, transparent)`,
                              color: t.textSecondary,
                              fontWeight: 500,
                            },
                          },
                          providerRuntimeLabel(
                            resolveProviderRuntime(provider),
                          ),
                        ),
                        isActive
                          ? m(
                              'span',
                              {
                                style: {
                                  fontSize: '10px',
                                  padding: '1px 5px',
                                  borderRadius: '3px',
                                  background: t.accentGradient,
                                  color: 'var(--pf-color-text-on-primary)',
                                  fontWeight: 600,
                                },
                              },
                              text('已激活', 'Active'),
                            )
                          : null,
                      ],
                    )
                  : null,
              ],
            ),

            m(
              'div',
              {
                style: {display: 'flex', gap: '4px', flexShrink: 0},
                onclick: (e: Event) => e.stopPropagation(),
              },
              [
                m(
                  'button',
                  {
                    'style': {
                      ...this.listActionBtnStyle(t),
                      ...(this.isAiDisabled()
                        ? {cursor: 'not-allowed', opacity: 0.55}
                        : {}),
                    },
                    'onclick': () => this.testConnection(provider.id),
                    'disabled':
                      this.testingId === provider.id || this.isAiDisabled(),
                    'title': this.isAiDisabled()
                      ? this.aiDisabledReasonForDisplay()
                      : text('测试连接', 'Test Connection'),
                    'aria-label': text('测试连接', 'Test Connection'),
                  },
                  this.testingId === provider.id ? '⏳' : '\u{1F50C}',
                ),
                m(
                  'button',
                  {
                    'style': this.listActionBtnStyle(t),
                    'onclick': () => this.startEdit(provider),
                    'title': text('编辑提供商', 'Edit Provider'),
                    'aria-label': text('编辑提供商', 'Edit Provider'),
                  },
                  '✏️',
                ),
                m(
                  'button',
                  {
                    'style': this.listActionBtnStyle(t),
                    'onclick': () => this.cloneProvider(provider),
                    'title': text('克隆提供商', 'Clone Provider'),
                    'aria-label': text('克隆提供商', 'Clone Provider'),
                  },
                  '📋',
                ),
                m(
                  'button',
                  {
                    'style': {...this.listActionBtnStyle(t), color: t.error},
                    'onclick': () => this.deleteProvider(provider.id),
                    'disabled': this.deleting === provider.id || isActive,
                    'title': isActive
                      ? text(
                          '不能删除当前激活的提供商',
                          'Cannot delete active provider',
                        )
                      : text('删除提供商', 'Delete Provider'),
                    'aria-label': text('删除提供商', 'Delete Provider'),
                  },
                  this.deleting === provider.id ? '⏳' : '\u{1F5D1}️',
                ),
              ],
            ),

            m(
              'button',
              {
                style: {
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px',
                  fontSize: '11px',
                  color: t.textMuted,
                  transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                  flexShrink: 0,
                },
                onclick: (e: Event) => {
                  e.stopPropagation();
                  this.expandedId = isExpanded ? null : provider.id;
                },
                title: text('显示模型详情', 'Show model details'),
              },
              '▶',
            ),
          ],
        ),

        isExpanded
          ? m(
              'div',
              {
                style: {
                  marginTop: '8px',
                  marginLeft: '42px',
                  padding: '8px 10px',
                  fontSize: '12px',
                  color: t.textSecondary,
                  fontFamily: 'monospace',
                  backgroundColor: t.surface,
                  borderRadius: '6px',
                  lineHeight: '1.6',
                  animation: 'fadeSlideIn 0.15s ease-out',
                },
                onclick: (e: Event) => e.stopPropagation(),
              },
              [
                m(
                  'div',
                  text(
                    `运行时：${providerRuntimeLabel(resolveProviderRuntime(provider))}`,
                    `Runtime: ${providerRuntimeLabel(resolveProviderRuntime(provider))}`,
                  ),
                ),
                m(
                  'div',
                  text(
                    `主模型：${provider.models.primary}`,
                    `Primary: ${provider.models.primary}`,
                  ),
                ),
                m(
                  'div',
                  text(
                    `轻量模型：${provider.models.light}`,
                    `Light: ${provider.models.light}`,
                  ),
                ),
                provider.models.subAgent
                  ? m(
                      'div',
                      text(
                        `子代理模型：${provider.models.subAgent}`,
                        `Sub-agent: ${provider.models.subAgent}`,
                      ),
                    )
                  : null,
                provider.connection.claudeBaseUrl
                  ? m(
                      'div',
                      text(
                        `Claude URL：${provider.connection.claudeBaseUrl}`,
                        `Claude URL: ${provider.connection.claudeBaseUrl}`,
                      ),
                    )
                  : null,
                provider.connection.openaiBaseUrl
                  ? m(
                      'div',
                      text(
                        `OpenAI URL：${provider.connection.openaiBaseUrl}`,
                        `OpenAI URL: ${provider.connection.openaiBaseUrl}`,
                      ),
                    )
                  : null,
                provider.tuning && Object.keys(provider.tuning).length > 0
                  ? m(
                      'div',
                      {
                        style: {
                          marginTop: '4px',
                          borderTop: `1px solid ${t.border}`,
                          paddingTop: '4px',
                        },
                      },
                      Object.entries(provider.tuning).map(([k, v]) =>
                        m('div', {key: k}, `${k}: ${v}`),
                      ),
                    )
                  : null,
              ],
            )
          : null,
      ],
    );
  }

  private listActionBtnStyle(t: ReturnType<typeof getTokens>) {
    return {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '26px',
      height: '26px',
      border: `1px solid ${t.border}`,
      borderRadius: '5px',
      fontSize: '12px',
      cursor: 'pointer',
      backgroundColor: t.surface,
      color: t.textSecondary,
      transition: 'all 0.15s ease',
      padding: 0,
    };
  }

  private renderTestResult(): m.Children {
    if (!this.testResult) return null;

    const t = getTokens();
    const s = getStyles(t);
    const isWarning =
      this.testResult.success && !this.isVerifiedTestSuccess(this.testResult);
    const colorKey = !this.testResult.success
      ? t.error
      : isWarning
        ? '#f59e0b'
        : t.success;
    const style = {
      ...s.testResult,
      backgroundColor: `${colorKey}15`,
      color: colorKey,
      border: `1px solid ${colorKey}`,
      marginTop: '16px',
    };

    let message: string;
    if (!this.testResult.success) {
      message = `❌ ${this.testResult.error || 'Connection failed'}`;
    } else if (isWarning) {
      message = `⚠️ Connected (${this.testResult.latencyMs}ms) — ${this.testResult.error || 'Primary model was not verified'}`;
    } else {
      const verified = this.testResult.modelVerified ? ', model verified' : '';
      message = text(
        `连接成功（${this.testResult.latencyMs} 毫秒${verified ? '，模型已验证' : ''}）`,
        `✅ Connection successful (${this.testResult.latencyMs}ms${verified})`,
      );
    }

    return m('div', {style}, m('span', message));
  }

  private renderEffectiveConfig(): m.Children {
    const t = getTokens();
    const s = getStyles(t);

    if (!this.providers.some((p) => p.isActive && !p.chatGptPlan)) return null;

    return m(
      'div',
      {
        style: {
          position: 'absolute' as const,
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: t.bg,
          borderTop: `1px solid ${t.border}`,
          borderRadius: '0 0 8px 8px',
          zIndex: 10,
        },
      },
      [
        m(
          'div',
          {
            style: {
              ...s.effectiveHeader,
              padding: '10px 20px',
              cursor: 'pointer',
            },
            onclick: () => {
              this.effectiveExpanded = !this.effectiveExpanded;
              if (this.effectiveExpanded && !this.effectiveConfig) {
                this.loadEffectiveConfig();
              }
            },
          },
          [
            m(
              'span',
              {style: {fontSize: '13px', fontWeight: 600, color: t.text}},
              text('当前提供商环境变量覆盖', 'Active Provider Env Override'),
            ),
            m(
              'span',
              {
                style: {
                  fontSize: '11px',
                  color: t.textMuted,
                  transition: 'transform 0.15s ease',
                  display: 'inline-block',
                  transform: this.effectiveExpanded
                    ? 'rotate(180deg)'
                    : 'rotate(0deg)',
                },
              },
              '▲',
            ),
          ],
        ),
        this.effectiveExpanded
          ? m(
              'div',
              {
                style: {
                  maxHeight: '200px',
                  overflowY: 'auto' as const,
                  padding: '0 20px 12px',
                  animation: 'fadeSlideIn 0.15s ease-out',
                },
              },
              [
                m(
                  'div',
                  {
                    style: {
                      fontSize: '12px',
                      color: t.textSecondary,
                      margin: '2px 0 8px',
                      lineHeight: '1.4',
                    },
                  },
                  text(
                    '这些值由当前 Provider Manager 配置发送给后端运行时；在切换到系统默认配置前，它们会覆盖 backend/.env。',
                    'These values are what the active Provider Manager profile sends to the backend runtime. They override backend/.env until you switch to System Default.',
                  ),
                ),
                this.renderEffectiveBody(),
              ],
            )
          : null,
      ],
    );
  }

  private renderEffectiveBody(): m.Children {
    const t = getTokens();
    const s = getStyles(t);

    if (this.loadingEffective) {
      return m(
        'div',
        {
          style: {
            padding: '16px',
            textAlign: 'center' as const,
            color: t.textMuted,
            fontSize: '13px',
          },
        },
        text('⏳ 加载中……', '⏳ Loading...'),
      );
    }
    if (!this.effectiveConfig) {
      return m(
        'div',
        {style: {padding: '16px', color: t.textMuted, fontSize: '13px'}},
        text('没有激活的提供商', 'No active provider'),
      );
    }

    return m(
      'div',
      Object.entries(this.effectiveConfig).map(([key, value]) => {
        const isRevealed = this.effectiveRevealedKeys.has(key);
        const isSensitive = ['KEY', 'TOKEN', 'SECRET'].some((p) =>
          key.includes(p),
        );
        const displayValue = isSensitive && !isRevealed ? '••••••••' : value;

        return m('div', {style: s.effectiveRow}, [
          m('span', {style: s.effectiveKey}, key),
          m(
            'div',
            {
              style: {
                display: 'flex' as const,
                alignItems: 'center' as const,
                gap: '6px',
              },
            },
            [
              m('span', {style: s.effectiveValue}, displayValue),
              isSensitive
                ? m(
                    'button',
                    {
                      style: s.effectiveEyeBtn,
                      onclick: () => {
                        if (isRevealed) this.effectiveRevealedKeys.delete(key);
                        else this.effectiveRevealedKeys.add(key);
                        m.redraw();
                      },
                    },
                    isRevealed ? '🙈' : '👁️',
                  )
                : null,
            ],
          ),
        ]);
      }),
    );
  }
}
