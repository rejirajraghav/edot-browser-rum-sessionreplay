/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('visibilitychange hidden triggers forceFlush — pending spans are exported', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Emit a span that hasn't been flushed yet
    await page.evaluate(() => window.__rumSdk.addAction('pre-hide-action', {}));

    // Simulate page becoming hidden by overriding document.hidden and dispatching
    // the visibilitychange event. The lifecycle handler checks document.hidden.
    await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', {
            value: true,
            configurable: true,
            writable: true,
        });
        Object.defineProperty(document, 'visibilityState', {
            value: 'hidden',
            configurable: true,
            writable: true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
    });

    // Give the flush a moment to complete and export
    await page.waitForTimeout(1500);

    const spans = collector.getRequests()
        .filter((r) => r.url.includes('/v1/traces'))
        .flatMap((r) => r.data?.resourceSpans ?? [])
        .flatMap((rs) => rs.scopeSpans ?? [])
        .flatMap((ss) => ss.spans ?? []);

    const hiddenSpan = spans.find((s) => s.name === 'pre-hide-action');
    expect(hiddenSpan).toBeTruthy();
});
