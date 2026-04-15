/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('recordMetric, incrementCounter and measure export data to /v1/metrics', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        window.__rumSdk.recordMetric('cart.total', 49.99, {currency: 'USD'});
        window.__rumSdk.incrementCounter('page.views', {route: '/home'});
        const t0 = Date.now();
        window.__rumSdk.measure('api.latency', {start: t0, end: t0 + 120});
    });

    // getMetrics({flush:true}) calls forceFlush and polls up to 7s for /v1/metrics
    // to arrive — more robust than a fixed waitForTimeout.
    await collector.getMetrics({flush: true});

    const metricRequests = collector.getRequests().filter(
        (r) => r.url.includes('/v1/metrics')
    );
    expect(metricRequests.length).toBeGreaterThan(0);

    // Verify the metrics payload contains our instrument names
    const payloads = metricRequests.flatMap((r) =>
        r.data?.resourceMetrics ?? []
    );
    expect(payloads.length).toBeGreaterThan(0);

    // Collect all metric names across all scope metrics
    const metricNames = payloads
        .flatMap((rm) => rm.scopeMetrics ?? [])
        .flatMap((sm) => sm.metrics ?? [])
        .map((m) => m.name);

    expect(metricNames.some((n) => n === 'cart.total')).toBe(true);
    expect(metricNames.some((n) => n === 'page.views')).toBe(true);
    expect(metricNames.some((n) => n === 'api.latency')).toBe(true);
});

test('startResourceTimingObserver emits resource.load spans for page resources', async ({page}) => {
    const collector = createCollector(page);
    // The resource timing observer is started during SDK init, buffered=true
    // so existing resources from page load are captured automatically.
    await page.goto('/fixtures/use-rum.html');

    const spans = await collector.getSpans({flush: true});
    // The page loads the RUM bundle — should produce a resource.load span for it
    const resourceSpans = spans.filter((s) => s.name === 'resource.load');
    expect(resourceSpans.length).toBeGreaterThan(0);

    const rumBundleSpan = resourceSpans.find((s) =>
        String(s.attributes?.['url.full'] ?? '').includes('elastic-otel-browser-rum')
    );
    expect(rumBundleSpan).toBeTruthy();
    expect(typeof rumBundleSpan.attributes?.['resource.duration.ms']).toBe('number');
    expect(rumBundleSpan.attributes?.['resource.initiator_type']).toBe('script');
});
