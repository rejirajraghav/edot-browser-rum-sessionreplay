/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

// NOTE: Replay requires navigator.webdriver === false (the synthetics guard).
// Firefox exposes navigator.webdriver via automation even with no override flag,
// so skip this test there.
test('after click + forceFlush, logs contain elastic-rrweb scope with required attributes', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox sets navigator.webdriver — replay is skipped by synthetics guard');
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Click triggers an interaction — rrweb records incremental snapshot
    await page.click('#btn-click');

    const logs = await collector.getLogs({flush: true});
    expect(logs.length).toBeGreaterThan(0);

    const replayLogs = logs.filter((l) => l.scope?.name === 'elastic-rrweb');
    expect(replayLogs.length).toBeGreaterThan(0);

    // Find a real rrweb event (not the startup marker at event 0)
    const eventLog = replayLogs.find((l) => l.attributes?.['rr-web.event'] > 0) ?? replayLogs[0];

    // Required attributes per data-contract.md — use bracket access for dotted keys
    // (toHaveProperty treats dots as nested path separators)
    expect(eventLog.attributes?.['rr-web.event']).toBeDefined();
    expect(eventLog.attributes?.['rr-web.chunk']).toBeDefined();
    expect(eventLog.attributes?.['rr-web.total-chunks']).toBeDefined();
    expect(eventLog.attributes?.['rrweb.type']).toBeDefined();
    expect(eventLog.attributes?.['session.id']).toBeDefined();
    expect(eventLog.attributes?.['rum.sessionId']).toBeDefined();
    expect(eventLog.attributes?.['page.url']).toBeDefined();
    expect(eventLog.attributes?.['page.url.path']).toBeDefined();

    // session.id must be a non-empty UUID-like string
    expect(eventLog.attributes['session.id']).toMatch(/^[0-9a-f-]{36}$/);

    // body must be present and parseable JSON
    expect(eventLog.body).toBeTruthy();
    expect(() => JSON.parse(eventLog.body)).not.toThrow();
});
