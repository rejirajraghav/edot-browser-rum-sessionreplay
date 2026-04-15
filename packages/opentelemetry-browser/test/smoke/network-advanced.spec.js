/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('advancedNetworkCapture attaches request and response body to fetch span', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum-advanced.html');

    // POST with JSON body — server echoes it back
    await page.click('#btn-post');
    // Wait for OTel's 300ms setTimeout (OBSERVER_WAIT_TIME_MS) to fire span.end(),
    // plus margin for slow CI / parallel execution.
    await page.waitForTimeout(600);

    const spans = await collector.getSpans({flush: true});

    // Find the fetch span for /echo — filter by scope so resource.load spans (INTERNAL)
    // from startResourceTimingObserver do not shadow the actual HTTP client span.
    const echoSpan = spans.find((s) =>
        s.scope?.name === '@opentelemetry/instrumentation-fetch' &&
        String(s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '').includes('/echo')
    );
    expect(echoSpan).toBeTruthy();
    expect(echoSpan.attributes?.['http.request.body']).toContain('book');
    expect(echoSpan.attributes?.['http.response.body']).toContain('echo');
});

test('advancedNetworkCapture redacts passwords and credit cards from captured bodies', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum-advanced.html');

    await page.click('#btn-sensitive');
    await page.waitForTimeout(600);

    const spans = await collector.getSpans({flush: true});
    const echoSpan = spans.find((s) =>
        s.scope?.name === '@opentelemetry/instrumentation-fetch' &&
        String(s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '').includes('/echo')
    );
    expect(echoSpan).toBeTruthy();

    const reqBody = echoSpan.attributes?.['http.request.body'] ?? '';
    // Password value must be redacted
    expect(reqBody).not.toContain('s3cr3t');
    // Credit card number must be redacted
    expect(reqBody).not.toContain('4111111111111111');
    expect(reqBody).toContain('[REDACTED]');
});
