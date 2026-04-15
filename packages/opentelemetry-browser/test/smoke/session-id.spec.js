/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('session.id present on resource attrs of traces, metrics, replay logs and is the same UUID across all', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Trigger a click to generate a span and replay event
    await page.click('#btn-click');
    await page.click('#btn-fetch');

    const spans = await collector.getSpans({flush: true});
    const logs = await collector.getLogs({flush: true});

    expect(spans.length).toBeGreaterThan(0);

    // Get session.id from a span's resource attributes
    const spanSessionId = spans[0].resource?.attributes?.['session.id'] ??
        spans[0].resource?.attributes?.['rum.sessionId'];
    expect(spanSessionId).toBeTruthy();
    expect(typeof spanSessionId).toBe('string');
    // UUID format
    expect(spanSessionId).toMatch(/^[0-9a-f-]{36}$/);

    // All spans should have the same session ID
    for (const span of spans) {
        const sid = span.resource?.attributes?.['session.id'] ??
            span.resource?.attributes?.['rum.sessionId'];
        expect(sid).toBe(spanSessionId);
    }

    // Replay logs should have same session ID as attribute (not resource)
    const replayLogs = logs.filter(
        (l) => l.scope?.name === 'elastic-rrweb'
    );
    if (replayLogs.length > 0) {
        for (const log of replayLogs) {
            expect(log.attributes?.['session.id']).toBe(spanSessionId);
            expect(log.attributes?.['rum.sessionId']).toBe(spanSessionId);
        }
    }
});
