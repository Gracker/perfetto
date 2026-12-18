// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2024-2026 Gracker (Chris)
// This file is part of SmartPerfetto. See LICENSE for details.

import {expect, type APIRequestContext, type Page} from '@playwright/test';
import {
  agentStatus,
  cancelAgent,
  deleteTrace,
  getDualTraceFixturePaths,
  listTraces,
  type WorkspaceTrace,
} from './smartperfetto_e2e_helper';
import {
  aiStatusLocator,
  acceptCookieConsent,
  BrowserNetworkLedger,
  dragSplitterToPercent,
  installFrameProbes,
  readFrameProbes,
  waitForEmbeddedTraces,
  type FrameProbe,
} from './dual_trace_browser_harness';
import {expectEmbeddedFramesWithoutAssistantOwners} from './dual_trace_assertions';

export class DualTraceScenario {
  readonly ledger: BrowserNetworkLedger;
  lightTrace: WorkspaceTrace | null = null;
  heavyHistoryTrace: WorkspaceTrace | null = null;
  initialFrameProbes: ReadonlyArray<FrameProbe> = [];
  initialTraceFileRequests: ReadonlyArray<string> = [];

  constructor(
    readonly page: Page,
    readonly request: APIRequestContext,
  ) {
    this.ledger = new BrowserNetworkLedger(page);
  }

  async open(): Promise<void> {
    const backendApiKey = process.env.SMARTPERFETTO_E2E_BACKEND_API_KEY;
    if (!backendApiKey) {
      throw new Error('Dual Trace E2E backend API key is unavailable');
    }
    await this.page.addInitScript((apiKey) => {
      localStorage.setItem(
        'smartperfetto-ai-settings',
        JSON.stringify({backendApiKey: apiKey}),
      );
      localStorage.setItem('ai-analysis-mode', 'full');
    }, backendApiKey);
    expect(await listTraces(this.request)).toEqual([]);
    const fixtures = getDualTraceFixturePaths();

    await this.page.goto('/');
    await acceptCookieConsent(this.page);
    await this.page.getByRole('button', {name: 'AI Assistant'}).click();
    await expect(this.page.locator('.ai-conversation-page')).toBeVisible();
    await this.page.locator('button[data-open-zero-trace-pair]').click();
    await expect(this.page.locator('.ai-trace-pair-workspace')).toBeVisible();

    await Promise.all([
      this.page
        .locator('input[data-trace-pair-upload="first"]')
        .setInputFiles(fixtures.heavy),
      this.page
        .locator('input[data-trace-pair-upload="second"]')
        .setInputFiles(fixtures.light),
    ]);
    await expect.poll(() => listTraces(this.request), {timeout: 120_000})
      .toHaveLength(2);
    const traces = await listTraces(this.request);
    this.lightTrace = traces.find(
      (trace) => trace.filename === 'launch_light.pftrace',
    ) ?? null;
    this.heavyHistoryTrace = traces.find(
      (trace) => trace.filename === 'lacunh_heavy.pftrace',
    ) ?? null;
    if (!this.lightTrace || !this.heavyHistoryTrace) {
      throw new Error('Zero-start pane uploads did not create both traces');
    }
    await expect(this.page.locator('.ai-trace-pair-summary')).toContainText(
      'lacunh_heavy.pftrace',
    );
    await expect(this.page.locator('.ai-trace-pair-summary')).toContainText(
      'launch_light.pftrace',
    );

    await waitForEmbeddedTraces(this.page);
    await this.page.reload();
    await expect(this.page.locator('.ai-conversation-page')).toBeVisible();
    await expect(this.page.locator('.ai-trace-pair-workspace')).toBeVisible();
    await expect(
      this.page.locator('section[data-trace-side="current"] select'),
    ).toHaveValue(this.heavyHistoryTrace.id);
    await expect(
      this.page.locator('section[data-trace-side="reference"] select'),
    ).toHaveValue(this.lightTrace.id);
    await waitForEmbeddedTraces(this.page);
    await this.page.locator('[data-trace-pair-assistant]').click();
    await expect(this.page).toHaveURL(/smartperfettoWorkspaceTraceId=/);
    await expect(aiStatusLocator(this.page)).toBeVisible({timeout: 120_000});
    await expect(this.page.locator('.ai-trace-pair-workspace')).toBeVisible();
    await waitForEmbeddedTraces(this.page);
    await this.page.locator('[data-trace-pair-assistant]').click();
    await expect(this.page.locator('.ai-panel')).toBeVisible();
    expect(this.ledger.traceFileUrls).toEqual([]);
    expect(this.ledger.traceViewerAuthenticated.length).toBeGreaterThanOrEqual(2);
    expect(this.ledger.traceViewerAuthenticated.every(Boolean)).toBe(true);
    const frameTraceIds = await this.page
      .locator('iframe.ai-trace-pair-frame')
      .evaluateAll((frames) =>
        frames.map((frame) => {
          if (!(frame instanceof HTMLIFrameElement)) {
            throw new Error('Trace pair frame is not an iframe');
          }
          const hashQuery = new URL(frame.src).hash.split('?')[1] ?? '';
          const params = new URLSearchParams(hashQuery);
          return {
            traceId: params.get('smartperfettoTraceId') ?? '',
            url: params.get('url'),
            source: frame.src,
          };
        }),
      );
    expect(frameTraceIds.map((frame) => frame.traceId).sort()).toEqual(
      [this.heavyHistoryTrace.id, this.lightTrace.id].sort(),
    );
    expect(frameTraceIds.every((frame) => frame.url === null)).toBe(true);
    expect(
      frameTraceIds.every(
        (frame) =>
          !frame.source.includes(backendApiKey) &&
          !frame.source.includes(process.env.SMARTPERFETTO_E2E_BACKEND_URL ?? ''),
      ),
    ).toBe(true);
    const viewerRequestsBeforeReload = this.ledger.traceViewerUrls.length;
    await this.page
      .locator('iframe[data-trace-side="reference"]')
      .evaluate((frame) => {
        if (!(frame instanceof HTMLIFrameElement)) {
          throw new Error('Reference trace frame is not an iframe');
        }
        frame.contentWindow?.location.reload();
      });
    await expect
      .poll(() => this.ledger.traceViewerUrls.length, {timeout: 120_000})
      .toBe(viewerRequestsBeforeReload + 1);
    await waitForEmbeddedTraces(this.page);
    await expectEmbeddedFramesWithoutAssistantOwners(this.page);
    await this.swapTraceRolesTwice();
    await waitForEmbeddedTraces(this.page);
    this.initialFrameProbes = await installFrameProbes(this.page);
    await dragSplitterToPercent(this.page, 58);
    await this.page.locator('section[data-trace-side="current"]').hover();
    await this.expectFramesStable();
    this.initialTraceFileRequests = this.ledger.traceFileSnapshot();
  }

  async expectFramesStable(): Promise<void> {
    expect(await readFrameProbes(this.page)).toEqual(this.initialFrameProbes);
    expect(this.ledger.traceFileSnapshot()).toEqual(
      this.initialTraceFileRequests.length === 0
        ? this.ledger.traceFileSnapshot()
        : this.initialTraceFileRequests,
    );
  }

  async cleanup(activeSessionId?: string, activeRunId?: string): Promise<void> {
    if (activeSessionId && activeRunId) {
      try {
        const status = await agentStatus(this.request, activeSessionId);
        if (
          status.status === 'pending' ||
          status.status === 'running' ||
          status.status === 'awaiting_user'
        ) {
          await cancelAgent(this.request, activeSessionId, activeRunId);
          await expect
            .poll(
              async () =>
                (await agentStatus(this.request, activeSessionId)).status,
              {timeout: 30_000},
            )
            .toBe('cancelled');
        }
      } catch {}
    }
    const exitButton = this.page.locator('button[data-trace-pair-exit]');
    if ((await exitButton.count()) > 0) {
      await expect(exitButton).toBeEnabled();
      await exitButton.click();
      await expect(this.page.locator('iframe.ai-trace-pair-frame')).toHaveCount(
        0,
      );
    }
    if (this.heavyHistoryTrace) {
      await deleteTrace(this.request, this.heavyHistoryTrace.id);
      this.heavyHistoryTrace = null;
    }
    if (this.lightTrace) {
      await deleteTrace(this.request, this.lightTrace.id);
      this.lightTrace = null;
    }
    expect(await listTraces(this.request)).toEqual([]);
  }

  private async swapTraceRolesTwice(): Promise<void> {
    const swap = this.page.locator('button[data-trace-pair-swap]');
    const first = this.heavyHistoryTrace!.id;
    const second = this.lightTrace!.id;
    for (const [current, reference] of [[second, first], [first, second]] as const) {
      const start = this.ledger.traceViewerUrls.length;
      await swap.click();
      await expect(this.page.locator('section[data-trace-side="current"] select')).toHaveValue(current);
      await expect(this.page.locator('section[data-trace-side="reference"] select')).toHaveValue(reference);
      await expect.poll(() => this.ledger.traceViewerUrls.slice(start)
        .map(url => new URL(url).pathname.split('/').at(-2)).sort()).toEqual([current, reference].sort());
      await waitForEmbeddedTraces(this.page);
      await expect(this.page.locator('.ai-trace-pair-overlay')).toHaveCount(0);
    }
  }
}
