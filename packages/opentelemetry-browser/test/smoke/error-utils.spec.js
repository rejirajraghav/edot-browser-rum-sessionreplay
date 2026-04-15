/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('addBreadcrumb stores entries retrievable via getBreadcrumbs', async ({page}) => {
    await page.goto('/fixtures/use-rum.html');

    const crumbs = await page.evaluate(() => {
        window.__rumSdk.addBreadcrumb('ui', 'button clicked', {id: 'btn-1'});
        window.__rumSdk.addBreadcrumb('navigation', 'route changed', {path: '/new'});
        return window.__rumSdk.getBreadcrumbs();
    });

    expect(crumbs.length).toBeGreaterThanOrEqual(2);
    expect(crumbs.some((c) => c.category === 'ui' && c.message === 'button clicked')).toBe(true);
    expect(crumbs.some((c) => c.category === 'navigation' && c.message === 'route changed')).toBe(true);
    // Each breadcrumb has ts, category, message, data
    const uiCrumb = crumbs.find((c) => c.category === 'ui');
    expect(typeof uiCrumb.ts).toBe('number');
    expect(uiCrumb.data?.id).toBe('btn-1');
});

test('setErrorHandler can suppress recordException from emitting a span', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        // Handler returns false → suppresses the exception
        window.__rumSdk.setErrorHandler(() => false);
        window.__rumSdk.recordException(new Error('suppressed error'), {});
    });

    const spans = await collector.getSpans({flush: true});
    const suppressed = spans.find((s) =>
        s.events?.some((e) =>
            String(e.attributes?.['exception.message'] ?? '').includes('suppressed')
        )
    );
    expect(suppressed).toBeUndefined();
});

test('setErrorHandler can add extra attributes to the recorded span', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        window.__rumSdk.setErrorHandler(() => ({'extra.tag': 'from-handler'}));
        window.__rumSdk.recordException(new Error('tagged error'), {});
    });

    const spans = await collector.getSpans({flush: true});
    const taggedSpan = spans.find((s) => s.name === 'exception');
    expect(taggedSpan).toBeTruthy();
    expect(taggedSpan.attributes?.['extra.tag']).toBe('from-handler');
});

test('recordException attaches breadcrumbs as JSON attribute on the span', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        window.__rumSdk.addBreadcrumb('api', 'fetch started', {url: '/checkout'});
        window.__rumSdk.recordException(new Error('checkout failed'), {});
    });

    const spans = await collector.getSpans({flush: true});
    const errSpan = spans.find((s) => s.name === 'exception');
    expect(errSpan).toBeTruthy();
    const crumbsJson = errSpan.attributes?.['breadcrumbs'];
    expect(crumbsJson).toBeTruthy();
    const crumbs = JSON.parse(crumbsJson);
    expect(crumbs.some((c) => c.category === 'api')).toBe(true);
});

test('attachToErrorBoundary patches componentDidCatch on a class', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        // Simulate a React-like Error Boundary class
        class FakeBoundary {
            componentDidCatch(error, info) {
                this._caught = {error, info};
            }
        }
        window.__rumSdk.attachToErrorBoundary(FakeBoundary);
        // Invoke componentDidCatch as React would
        const instance = new FakeBoundary();
        instance.componentDidCatch(
            new Error('render failed'),
            {componentStack: '\n  at MyComp'}
        );
    });

    const spans = await collector.getSpans({flush: true});
    const boundarySpan = spans.find((s) =>
        s.events?.some((e) =>
            String(e.attributes?.['exception.message'] ?? '').includes('render failed')
        )
    );
    expect(boundarySpan).toBeTruthy();
});
