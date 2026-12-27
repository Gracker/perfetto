// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Gracker (Chris)

import {createEmbedder} from './embedder/create_embedder';
import {initializeAppImplForTesting} from './fake_trace_impl';

describe('SmartPerfetto deployment origin', () => {
  for (const origin of [
    'http://localhost:10000',
    'http://127.0.0.1:10000',
    'https://localhost:10000',
    'https://perfetto.example.org',
    'https://ui.perfetto.dev.example.org',
  ]) {
    test(`does not enable Google-hosted services on ${origin}`, () => {
      const embedder = createEmbedder(false, origin);
      expect(embedder.googleHosted).toBeFalsy();
      expect(embedder.analyticsId).toBeUndefined();
      expect(embedder.extensionServer).toBeUndefined();
    });
  }

  test('keeps the local policy even with an internal-user answer', async () => {
    localStorage.setItem('isInternalUser', '1');
    const app = initializeAppImplForTesting();
    expect(app.policy.googlerOnlyFeatures).toBe(false);
    const answer = Promise.resolve(true);
    app.setIsInternalUser(answer);
    await answer;
    expect(app.policy.googlerOnlyFeatures).toBe(false);
    expect(app.analytics.isEnabled()).toBe(false);
  });
});
