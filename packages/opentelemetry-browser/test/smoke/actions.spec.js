/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('addAction creates a named INTERNAL span with custom and session attributes', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() =>
        window.__rumSdk.addAction('checkout', {product: 'item-1', price: 9.99})
    );

    const spans = await collector.getSpans({flush: true});
    const actionSpan = spans.find((s) => s.name === 'checkout');
    expect(actionSpan).toBeTruthy();
    expect(actionSpan.kind).toBe('SPAN_KIND_INTERNAL');
    expect(actionSpan.attributes?.['product']).toBe('item-1');
    expect(actionSpan.attributes?.['session.id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(actionSpan.attributes?.['page.url']).toBeTruthy();
    expect(actionSpan.attributes?.['page.url.path']).toBeTruthy();
});

test('recordException creates an error span with exception event', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() =>
        window.__rumSdk.recordException(new Error('something broke'), {source: 'smoke-test'})
    );

    const spans = await collector.getSpans({flush: true});
    // Should have a span named 'exception' with ERROR status and an exception event
    const errSpan = spans.find(
        (s) => s.name === 'exception' &&
               (s.status === 'STATUS_CODE_ERROR' || s.events?.length > 0)
    );
    expect(errSpan).toBeTruthy();
    expect(errSpan.attributes?.['session.id']).toBeTruthy();
    const exceptionEvent = errSpan.events?.find((e) => e.name === 'exception');
    expect(exceptionEvent).toBeTruthy();
    expect(exceptionEvent.attributes?.['exception.message']).toContain('something broke');
});

test('addRelease tags subsequent spans with release attributes', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        window.__rumSdk.addRelease('my-app', '2.0.0');
        window.__rumSdk.addAction('post-release-action', {});
    });

    const spans = await collector.getSpans({flush: true});
    const releaseSpan = spans.find((s) => s.name === 'post-release-action');
    expect(releaseSpan).toBeTruthy();
    expect(releaseSpan.attributes?.['release.name']).toBe('my-app');
    expect(releaseSpan.attributes?.['release.version']).toBe('2.0.0');
});
