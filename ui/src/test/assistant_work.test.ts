// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)

import {test, expect, type Page, type Route} from '@playwright/test';

for (const profile of ['fresh', 'returning'] as const) {
  test(`self-hosted UI keeps Google services disabled for a ${profile} profile`, async ({page, baseURL}, testInfo) => {
    if (profile === 'returning') {
      await page.addInitScript(() => {
        localStorage.setItem('isInternalUser', '1');
        localStorage.setItem('perfettoSettings', JSON.stringify({
          analyticsEnable: true,
          'dev.perfetto.ExtensionServers': ['embedder_managed', 'user_added'].map((origin) => ({
            type: 'https', url: location.origin + '/ext/' + origin, origin,
            enabled: true, enabledModules: [], auth: {type: 'none'},
          })),
        }));
      });
    }
    const reads: string[] = [];
    await page.route('**/ext/*/manifest', async (route) => {
      reads.push(new URL(route.request().url()).pathname);
      await route.fulfill({json: {name: 'Test', namespace: 'test', features: [], modules: []}});
    });
    const localOrigin = new URL(baseURL!).origin;
    const externalOrigins = new Set<string>();
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (/^https?:$/.test(url.protocol) && url.origin !== localOrigin) {
        externalOrigins.add(url.origin);
      }
    });
    const googleServices = /https:\/\/[^/]*(?:googletagmanager\.com|google-analytics\.com|googleplex\.com)\//;
    await page.route(googleServices, (route) => route.abort());
    await page.goto('/');
    await expect(page.getByRole('button', {name: 'AI Assistant', exact: true})).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(reads).toEqual(profile === 'returning' ? ['/ext/user_added/manifest'] : []);
    await expect(page.locator('.pf-sidebar__legal')).toHaveCount(0);
    await testInfo.attach('external-http-origins', {
      body: JSON.stringify([...externalOrigins].sort()), contentType: 'application/json',
    });
    expect([...externalOrigins].filter((origin) => googleServices.test(origin + '/'))).toEqual([]);
  });
}

test('quick start opens an editable AI draft without covering the search field', async ({page}) => {
  await page.setViewportSize({width: 760, height: 610});
  await page.goto('/');
  const search = await page.locator('.pf-omnibox').boundingBox();
  const entry = await page.locator('.pf-topbar__ai-entry').boundingBox();
  expect(search!.x + search!.width).toBeLessThanOrEqual(entry!.x);
  await page.getByRole('button', {name: 'AI conversation', exact: true}).press('Enter');
  const question = page.locator('.ai-conversation-page-examples button').first();
  const text = await question.textContent();
  await question.click();
  const input = page.locator('.ai-conversation-page-composer textarea');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(text!);
  await expect(page.locator('.ai-conversation-page-send')).toBeInViewport({ratio: 1});
  await expect(page.locator('.ai-conversation-page-message')).toHaveCount(0);
});

test('opens workspace Providers without a trace and preserves the conversation draft', async ({page}) => {
  await page.addInitScript(() => {
    window.__SMARTPERFETTO_CONFIG__ = {backendUrl: location.origin, oidcEnabled: false};
    localStorage.setItem('smartperfetto-ai-settings', JSON.stringify({uiLanguage: 'en'}));
  });
  const providerReads: string[] = [];
  await page.route(/\/api\/workspaces\/default-workspace\/providers(?:\/|$)/, async (route) => {
    const request = route.request();
    expect(request.method()).toBe('GET');
    const path = new URL(request.url()).pathname;
    providerReads.push(path);
    if (path.endsWith('/local-import/capability')) {
      await route.fulfill({json: {available: true, sources: [{tool: 'codex', path: 'config.toml'}]}});
      return;
    }
    await route.fulfill({json: {success: true, providers: [], templates: []}});
  });
  await page.goto('/');
  const consent = page.locator('.pf-cookie-consent');
  if (await consent.count()) await consent.getByRole('button', {name: 'OK', exact: true}).click();

  const dialog = page.getByRole('dialog', {name: 'Providers'});
  await page.getByRole('navigation').getByRole('button', {name: /\bProviders$/}).click();
  await expect(dialog.getByRole('button', {name: '+ Add Provider', exact: true})).toBeEnabled();
  await expect.poll(() => providerReads).toEqual(expect.arrayContaining([
    '/api/workspaces/default-workspace/providers',
    '/api/workspaces/default-workspace/providers/templates',
  ]));
  expect(new URL(page.url()).hash).not.toContain('/viewer');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('button', {name: 'AI Assistant', exact: true}).click();
  const draft = page.locator('.ai-conversation-page-composer textarea');
  await draft.fill('Keep this unsent question.');
  await page.getByRole('button', {name: 'Providers', exact: true}).click();
  await expect(dialog).toBeVisible();
  const localImport = dialog.getByRole('button', {name: 'Import from local AI tools'});
  await localImport.click();
  const scan = dialog.getByRole('button', {name: 'Scan', exact: true});
  await expect(scan).toBeEnabled();
  // A visible DOM node can still be white text on a transparent background.
  const fill = await localImport.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(scan).toHaveCSS('background-color', fill);
  await expect(scan).not.toHaveCSS('color', fill);
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await dialog.getByRole('button', {name: 'Close Modal'}).click();
  await expect(draft).toHaveValue('Keep this unsent question.');
});

test('connects a ChatGPT plan, selects an authorized model and signs out', async ({page, context}) => {
  await page.addInitScript(() => {
    window.__SMARTPERFETTO_CONFIG__ = {backendUrl: location.origin, oidcEnabled: false};
    localStorage.setItem('smartperfetto-ai-settings', JSON.stringify({uiLanguage: 'en'}));
  });
  let selected: string | undefined;
  let signedOut = false;
  let proof: string | undefined;
  await context.route('https://auth.openai.com/**', route => route.fulfill({body: 'Test authorization'}));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.includes('/providers/chatgpt/')) {
      const action = path.split('/').pop();
      const headers = await req.allHeaders();
      if (action === 'login') proof = headers['x-smartperfetto-plan'];
      expect(proof).toBeTruthy();
      expect(headers['x-smartperfetto-plan']).toEqual(proof);
      if (action === 'login') {
        return route.fulfill({json: {success: true, attempt: 'a', url: 'https://auth.openai.com/api/accounts/authorize'}});
      }
      if (action === 'status') {
        expect(req.postDataJSON().attempt).toBe('a');
        return route.fulfill({json: {success: true, models: ['model-a', 'model-b']}});
      }
      if (action === 'connect') {
        selected = req.postDataJSON().model;
      } else if (action === 'logout') {
        signedOut = true;
      } else {
        throw new Error('Unexpected plan request');
      }
      return route.fulfill({json: {success: true, revoked: true}});
    }
    const providers = selected ? [{id: 'plan', type: 'openai', name: 'ChatGPT', isActive: true, chatGptPlan: true,
      chatGptSignedOut: signedOut, models: {primary: selected, light: selected}, connection: {agentRuntime: 'pi-agent-core'}}] : [];
    await route.fulfill({json: {success: true, chatGptAvailable: true, providers, templates: []}});
  });
  await page.goto('/#!/assistant');
  await page.getByRole('button', {name: 'Providers', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Providers'});
  await dialog.getByRole('button', {name: 'Continue with ChatGPT'}).click();
  await dialog.getByRole('combobox', {name: 'ChatGPT model'}).selectOption('model-b');
  await dialog.getByRole('button', {name: 'Use this model'}).click();
  await expect(dialog.getByText('Using ChatGPT plan', {exact: true})).toBeVisible();
  expect(selected).toBe('model-b');
  await dialog.getByRole('button', {name: 'Sign out'}).click();
  await expect(dialog.getByText('Signed out', {exact: true})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Continue with ChatGPT'})).toBeEnabled();
});

test('trace chat history survives New Chat and reopening offline', async ({page}, testInfo) => {
  await page.addInitScript(() => {
    window.__SMARTPERFETTO_CONFIG__ = {backendUrl: location.origin, oidcEnabled: false};
    localStorage.setItem('smartperfetto-ai-settings', JSON.stringify({uiLanguage: 'zh-CN'}));
    localStorage.setItem('dismissedPanningHint', 'true');
  });
  const question = '如何分析启动耗时？';
  const answer = '先确认启动起点和首帧时间。';
  let offline = false;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!offline && path.endsWith('/conversation') && request.method() === 'POST') {
      expect(request.postDataJSON().query).toBe(question);
      await route.fulfill({status: 202, json: {
        sessionId: 'history-chat', runId: 'turn', isNewSession: true, traceContextAttached: false,
      }});
    } else if (!offline && path.endsWith('/history-chat/stream')) {
      const outcome = {kind: 'answered', message: answer};
      await route.fulfill({contentType: 'text/event-stream',
        body: `event: run_completed\ndata: ${JSON.stringify({outcome})}\n\n`});
    } else {
      await route.fulfill({status: 503, json: {error: 'Offline'}});
    }
  });
  async function openRecording() {
    await page.goto('/');
    const consent = page.locator('.pf-cookie-consent');
    if (await consent.count()) await consent.getByRole('button', {name: 'OK', exact: true}).click();
    await page.locator('input.trace_file').setInputFiles({
      name: 'history.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({traceEvents: [
        {name: 'startup', ph: 'X', pid: 1, tid: 1, ts: 1, dur: 1000},
      ]})),
    });
    await expect(page).toHaveURL(/#!\/viewer/);
    await page.getByRole('button', {name: 'AI Assistant', exact: true}).click();
  }
  await openRecording();
  const panel = page.locator('.ai-panel');
  const input = panel.locator('#ai-input');
  await input.fill(question);
  await input.press('Enter');
  await expect(panel.locator('.ai-messages')).toContainText(answer);
  await panel.getByTitle('新对话', {exact: true}).click();
  await expect(panel.locator('.ai-messages')).not.toContainText(answer);
  offline = true;
  await page.goto('about:blank');
  await openRecording();
  await panel.getByTitle('历史对话', {exact: true}).click();
  const previous = panel.locator('.ai-session-sidebar-item').filter({hasText: question});
  await expect(previous).toBeVisible();
  await panel.screenshot({path: testInfo.outputPath('trace-history.png')});
  await previous.click();
  await expect(panel.locator('.ai-session-sidebar')).toBeHidden();
  await expect(panel.locator('.ai-messages')).toContainText(question);
  await expect(panel.locator('.ai-messages')).toContainText(answer);
  await panel.screenshot({path: testInfo.outputPath('restored-chat.png'), animations: 'disabled'});
});

/** Browser interaction fixtures; backend authorization is tested by HTTP suites. */
async function openActiveConversation(
  page: Page,
  language: 'zh-CN' | 'en',
  active = true,
  history = [{role: 'user', content: 'Explain the next investigation step.'}],
) {
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) await page.setViewportSize({...viewport, width: 1440});
  const mutations: string[] = [];
  const pendingStreams: Route[] = [];
  const startInputs: Array<Record<string, unknown>> = [];
  let pendingCount = 0;
  const context = () => ({availability: 'available', queueEpoch: 'browser-epoch',
    pendingCount, durability: 'process_memory'});
  await page.addInitScript(({language}) => {
    const backendUrl = location.origin;
    window.__SMARTPERFETTO_CONFIG__ = {backendUrl, oidcEnabled: false};
    localStorage.setItem('smartperfetto-ai-settings', JSON.stringify({uiLanguage: language, backendUrl}));
    const owner = ['default-dev-tenant', 'dev-user-123', 'default-workspace'];
    localStorage.setItem(`smartperfetto-conversation:v2:${JSON.stringify([...owner, backendUrl])}`,
      JSON.stringify({owner, backendUrl, messages: [], updatedAt: 1,
        locator: {version: 1, owner, backendUrl, conversationId: 'browser-conversation'}}));
  }, {language});
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') mutations.push(path);
    if (path.endsWith('/browser-conversation/stream')) {
      pendingStreams.push(route);
      return; // Keep the restored run active while independent controls are used.
    }
    let body: unknown;
    if (path.endsWith('/conversation') && request.method() === 'POST') {
      startInputs.push(request.postDataJSON());
      await route.fulfill({status: 202, json: {sessionId: 'archived-conversation', runId: 'continued-run',
        isNewSession: false, traceContextAttached: true}});
      return;
    } else if (path.endsWith('/archived-conversation/stream')) {
      await route.fulfill({contentType: 'text/event-stream',
        body: 'event: run_completed\ndata: {"outcome":{"kind":"answered","message":"Trace remains attached."}}\n\n'});
      return;
    } else if (path.endsWith('/work')) {
      const filter = new URL(request.url()).searchParams.get('filter');
      body = {success: true, filter, items: filter === 'recent' ? [
        {surface: 'analysis', metadata: 'available', result: {kind: 'snapshot', id: 'browser-result'},
          work: {sessionId: 'analysis-exact', runId: 'analysis-run', phase: 'ready', hasResult: true}},
        {surface: 'analysis', metadata: 'unavailable', metadataReason: 'latest_run_ambiguous',
          work: {sessionId: 'analysis-ambiguous', phase: 'unknown', hasResult: false}},
      ] : [{surface: 'conversation', metadata: 'available',
        work: {sessionId: 'archived-conversation', runId: 'archived-run', phase: 'needs_input',
          inputReason: 'question', startedAt: 1000, completedAt: 2000, hasResult: true}}]};
    } else if (path.endsWith('/analysis-results/browser-result')) {
      body = {success: true, snapshot: {id: 'browser-result', sessionId: 'analysis-exact', runId: 'analysis-run',
        summary: {conclusion: 'Exact run conclusion from the saved result.'}}};
    } else if (path.endsWith('/analysis-ambiguous/turns/latest')) {
      body = {success: true, sessionId: 'analysis-ambiguous', turn: {id: 'historical-turn',
        result: {conclusion: 'Session history with an unknown run identity.', completion: {status: 'complete'}}}};
    } else if (path.endsWith('/conversation/archived-conversation')) {
      body = {success: true, sessionId: 'archived-conversation', status: 'awaiting_user',
        history: [{role: 'user', content: 'Historical question for inspection.'},
          {role: 'assistant', content: 'Which interval should I inspect?'}],
        historyOmittedMessages: 0, traceContext: {kind: 'attached', traceId: 'trace-archived'},
        sourceSelection: {codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: []}};
    } else if (path.endsWith('/browser-conversation/status')) {
      body = {success: true, work: {sessionId: 'browser-conversation', runId: 'browser-run',
        phase: 'running', startedAt: Date.now() - 20_000, hasResult: false,
        activity: {observation: 'partial', attempted: 3, returned: 2, inFlight: 1},
        captureActivity: {observation: 'observed', tables: 2, rowSlots: 9, unavailableTables: 1}},
        context: context()};
    } else if (path.endsWith('/browser-conversation/context')) {
      const input = request.postDataJSON();
      expect(input.expectedRunId).toBe('browser-run');
      expect(input.expectedQueueEpoch).toBe('browser-epoch');
      expect(input.text).toBe('Keep this note for my next question.');
      pendingCount = 1;
      body = {success: true, sessionId: 'browser-conversation', context: context(),
        receipt: {id: input.idempotencyKey, queueEpoch: 'browser-epoch', expectedRunId: 'browser-run',
          status: 'accepted', appliesTo: 'next_user_turn', durability: 'process_memory'}};
    } else if (path.endsWith('/conversation/browser-conversation')) {
      body = {success: true, sessionId: 'browser-conversation', status: active ? 'running' : 'completed',
        history,
        historyOmittedMessages: 0, traceContext: {kind: 'none'}, ...(active ? {activeRunId: 'browser-run'} : {}),
        sourceSelection: {codeAwareMode: 'off', codebaseIds: [], knowledgeSourceIds: []}};
    } else {
      await route.fulfill({status: 404, json: {error: 'No browser fixture for this endpoint'}});
      return;
    }
    await route.fulfill({json: body});
  });
  await page.goto('/#!/assistant');
  if (active) await expect(page.locator('.ai-conversation-page-running')).toBeVisible();
  else await expect(page.locator('.ai-conversation-controls')).toBeVisible();
  const cookieConsent = page.locator('.pf-cookie-consent');
  if (await cookieConsent.count()) await cookieConsent.getByRole('button', {name: 'OK', exact: true}).click();
  if (viewport && viewport.width < 768) {
    await page.getByTitle('Hide sidebar', {exact: true}).click();
    await page.setViewportSize(viewport);
  }
  return {mutations, pendingStreams, startInputs};
}

test('restored Markdown scrolls to the last turn and respects reading earlier turns', async ({page}) => {
  const history = Array.from({length: 10}, (_, i) => [
    {role: 'user', content: 'Question ' + i},
    {role: 'assistant', content: 'Answer ' + i + '\n\n| Thread | Duration |\n| --- | --- |\n| main | 12 ms |'},
  ]).flat();
  await openActiveConversation(page, 'en', false, history);
  const thread = page.locator('.ai-conversation-page-thread');
  await expect(thread.locator('table')).toHaveCount(10);
  await expect(thread.locator('table').last()).toBeInViewport({ratio: 1});
  await thread.evaluate(el => { el.scrollTop = 40; });
  await page.locator('.ai-conversation-page-composer textarea').fill('Follow up');
  await expect(page.locator('.ai-conversation-page-send')).toBeEnabled();
  expect(await thread.evaluate(el => el.scrollTop)).toBe(40);
});

test('work overview distinguishes an exact result from ambiguous session history', async ({page}) => {
  const {mutations} = await openActiveConversation(page, 'en');
  const input = page.locator('.ai-conversation-page-composer textarea');
  await input.fill('Preserve the current draft.');
  await page.locator('[data-work-overview-toggle]').click();
  await page.locator('[data-work-filter="recent"]').click();
  await page.locator('[data-work-open="analysis-exact"]').click();
  await expect(page.locator('.ai-work-drawer')).toContainText('Exact run conclusion from the saved result.');
  await expect(page.locator('.ai-work-detail-scope')).toHaveText('Result for the selected run');
  await page.locator('[data-work-close]').click();
  await page.locator('[data-work-open="analysis-ambiguous"]').click();
  await expect(page.locator('.ai-work-drawer')).toContainText('Session history with an unknown run identity.');
  await expect(page.locator('.ai-work-detail-scope')).toContainText('Session history;');
  await expect(input).toHaveValue('Preserve the current draft.');
  await expect(page.locator('.ai-conversation-page-running')).toBeVisible();
  expect(mutations).toEqual([]);
  await page.screenshot({path: test.info().outputPath('ambiguous-history.png'), fullPage: true});
});

for (const language of ['zh-CN', 'en'] as const) {
  for (const width of [1440, 390]) {
    test(`assistant controls preserve an active conversation (${language}, ${width})`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      const {mutations, pendingStreams} = await openActiveConversation(page, language);
      const zh = language === 'zh-CN';
      const input = page.locator('.ai-conversation-page-composer textarea');
      await input.fill('Keep this note for my next question.');
      await page.getByRole('button', {name: zh ? '查看进度' : 'Check progress', exact: true}).click();
      await expect(page.locator('.ai-conversation-controls')).toContainText(zh ? '正在分析' : 'Analyzing');
      await expect(input).toHaveValue('Keep this note for my next question.');
      await page.getByText(zh ? '运行记录' : 'Run activity', {exact: true}).click();
      await expect(page.locator('.ai-conversation-controls')).toContainText(zh ? '记录不完整' : 'partial');
      expect(mutations).toEqual([]);
      await page.locator('[data-work-overview-toggle]').click();
      await page.locator('.ai-work-item [data-work-open]').first().click();
      await expect(page.locator('.ai-work-drawer')).toContainText('Historical question for inspection.');
      await expect(page.locator('[data-work-continue]')).toBeDisabled();
      await expect(input).toHaveValue('Keep this note for my next question.');
      await expect(page.locator('.ai-conversation-page-running')).toBeVisible();
      expect(mutations).toEqual([]);
      await page.screenshot({path: test.info().outputPath(`drawer-${language}-${width}.png`), fullPage: true});
      await page.locator('[data-work-close]').click();
      await page.getByRole('button', {name: zh ? '补充到下一轮' : 'Add for next turn', exact: true}).click();
      await expect(input).toHaveValue('');
      await expect(page.locator('.ai-conversation-control-notice')).toContainText(zh ? '下次提问' : 'next question');
      await expect(page.locator('.ai-conversation-page-running')).toBeVisible();
      expect(mutations).toEqual([expect.stringMatching(/\/conversation\/browser-conversation\/context$/)]);
      expect(pendingStreams).toHaveLength(1);
      const persisted = await page.evaluate(() => Object.keys(localStorage)
        .filter((key) => key.startsWith('smartperfetto-conversation'))
        .map((key) => localStorage.getItem(key)).join(''));
      expect(persisted).not.toContain('Keep this note');
      expect(persisted).not.toContain('sourceSelection');
      const overflow = await page.locator('.ai-conversation-page').evaluate((element) =>
        element.scrollWidth > element.clientWidth + 1);
      expect(overflow).toBe(false);
      await expect(page.locator('.ai-conversation-page-send')).toBeInViewport({ratio: 1});
      await page.screenshot({path: test.info().outputPath(`controls-${language}-${width}.png`), fullPage: true});
    });
  }

  test(`explicit continuation keeps an attached Trace (${language})`, async ({page}) => {
    await page.setViewportSize({width: language === 'zh-CN' ? 390 : 1440, height: 900});
    const {mutations, startInputs} = await openActiveConversation(page, language, false);
    const input = page.locator('.ai-conversation-page-composer textarea');
    await input.fill('Continue attached trace');
    await page.locator('[data-work-overview-toggle]').click();
    await page.locator('.ai-work-item [data-work-open]').first().click();
    await expect(page.locator('[data-work-continue]')).toBeEnabled();
    await page.locator('[data-work-continue]').click();
    await expect(page.locator('.ai-work-drawer')).toHaveCount(0);
    await expect(input).toHaveValue('Continue attached trace');
    await expect(page.locator('.ai-conversation-page-header')).toContainText(
      language === 'zh-CN' ? '已附加 Trace' : 'has an attached trace');
    expect(mutations).toEqual([]);
    await page.locator('.ai-conversation-page-send').click();
    await expect(page.locator('.ai-conversation-page-thread')).toContainText('Trace remains attached.');
    expect(startInputs).toEqual([expect.objectContaining({sessionId: 'archived-conversation',
      traceId: 'trace-archived', query: 'Continue attached trace'})]);
    expect(mutations).toEqual([expect.stringMatching(/\/conversation$/)]);
    await page.screenshot({path: test.info().outputPath(`attached-${language}.png`), fullPage: true});
  });
}
