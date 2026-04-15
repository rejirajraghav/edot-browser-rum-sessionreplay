/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('after setUser(), spans carry user.id as a global attribute', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Set user then emit a named action — addAction() explicitly reads globalAttrs
    // so user.id is guaranteed to be stamped on the span regardless of processor order.
    await page.click('#btn-user');
    await page.evaluate(() =>
        window.__rumSdk && window.__rumSdk.addAction('user-identity-check', {})
    );

    const spans = await collector.getSpans({flush: true});
    expect(spans.length).toBeGreaterThan(0);

    const actionSpan = spans.find((s) => s.name === 'user-identity-check');
    expect(actionSpan).toBeTruthy();
    expect(actionSpan.attributes?.['user.id']).toBe('u1');
    expect(actionSpan.attributes?.['user.email']).toBe('u1@test.com');
});
