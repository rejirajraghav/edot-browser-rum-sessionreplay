/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

// -- helpers

function cfgUrl(overrides) {
    return `/fixtures/use-rum-configurable.html?cfg=${encodeURIComponent(JSON.stringify(overrides))}`;
}

// NOTE: Replay requires navigator.webdriver === false (the synthetics guard).
// Firefox exposes navigator.webdriver via automation even with no override flag,
// so replay tests skip on Firefox.

// ── replay.samplingRate ───────────────────────────────────────────────────────

test('replay.samplingRate:0 — no elastic-rrweb logs are emitted', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 0, errorSamplingRate: 0}}));
    await page.click('#btn-click');

    // Wait enough time for any replay export that would happen
    await page.waitForTimeout(500);

    // forceFlush and collect whatever logs arrived
    const logs = await collector.getLogs({flush: true}).catch(() => []);

    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBe(0);
});

test('replay.samplingRate:100 — replay logs are emitted on forceFlush', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 100}}));
    await page.click('#btn-click');

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);
});

// ── replay.errorSamplingRate ──────────────────────────────────────────────────

test('replay.errorSamplingRate:100 — unhandledrejection triggers replay when base rate is 0', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    // samplingRate:0 so replay does NOT start normally;
    // errorSamplingRate:100 so any uncaught error activates it
    await page.goto(cfgUrl({replay: {samplingRate: 0, errorSamplingRate: 100}}));

    // Trigger an uncaught error to activate error sampling
    await page.evaluate(() => {
        window.addEventListener('error', () => {});  // prevent page crash
        setTimeout(() => { throw new Error('error-sampling-trigger'); }, 0);
    });
    await page.waitForTimeout(600);

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);
});

// ── replay.privacy.maskAllInputs ──────────────────────────────────────────────

test('replay.privacy.maskAllInputs:true — input text is masked in rrweb body', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 100, privacy: {maskAllInputs: true}}}));

    // Type into the input and blur to flush the mutation
    await page.fill('#inp-text', 'mysecret');
    await page.press('#inp-text', 'Tab');
    await page.waitForTimeout(300);

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);

    // The raw rrweb body must NOT contain the plain text value
    const bodies = rrwebLogs.map(l => l.body ?? '').join(' ');
    expect(bodies).not.toContain('mysecret');
});

test('replay.privacy.maskAllInputs:false — input text appears unmasked in rrweb body', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 100, privacy: {maskAllInputs: false}}}));

    // Type and blur to flush rrweb mutation event
    await page.fill('#inp-text', 'visible-value');
    await page.press('#inp-text', 'Tab');
    await page.waitForTimeout(300);

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);

    // At least one rrweb body should expose the typed value
    const bodies = rrwebLogs.map(l => l.body ?? '').join(' ');
    expect(bodies).toContain('visible-value');
});

// ── replay.quality.packEvents ─────────────────────────────────────────────────

test('replay.quality.packEvents:true — rrweb.packed attribute is 1', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 100, quality: {packEvents: true}}}));
    await page.click('#btn-click');

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);

    // All rrweb chunks should be marked as packed
    rrwebLogs.forEach(l => {
        expect(l.attributes?.['rrweb.packed']).toBe(1);
    });
});

test('replay.quality.packEvents:false (default) — rrweb.packed attribute is 0', async ({page, browserName}) => {
    test.skip(browserName === 'firefox', 'Firefox navigator.webdriver blocks replay');
    const collector = createCollector(page);
    await page.goto(cfgUrl({replay: {samplingRate: 100, quality: {packEvents: false}}}));
    await page.click('#btn-click');

    const logs = await collector.getLogs({flush: true});
    const rrwebLogs = logs.filter(l => l.scope?.name === 'elastic-rrweb');
    expect(rrwebLogs.length).toBeGreaterThan(0);

    rrwebLogs.forEach(l => {
        expect(l.attributes?.['rrweb.packed']).toBe(0);
        // Unpacked body is parseable JSON
        expect(() => JSON.parse(l.body)).not.toThrow();
    });
});

// ── kibanaUrl / getSessionUrl ─────────────────────────────────────────────────

test('kibanaUrl set — getSessionUrl() returns a Kibana Discover URL with session.id', async ({page}) => {
    await page.goto(cfgUrl({kibanaUrl: 'http://kibana.example.com'}));

    const result = await page.evaluate(() => {
        const sdk = window.__rumSdk;
        if (!sdk || !sdk.getSessionUrl) return null;
        return {
            url: sdk.getSessionUrl(),
            sessionId: sdk.sessionId,
        };
    });

    expect(result).toBeTruthy();
    expect(result.url).toContain('kibana.example.com');
    expect(result.url).toContain('session.id');
    expect(result.url).toContain(result.sessionId);
    expect(result.url).toContain('/app/discover');
});

test('kibanaUrl not set — getSessionUrl() returns null', async ({page}) => {
    await page.goto(cfgUrl({}));  // no kibanaUrl

    const url = await page.evaluate(() => window.__rumSdk?.getSessionUrl?.());
    expect(url).toBeNull();
});

test('getSessionUrl(fromMs, toMs) — includes from/to time params', async ({page}) => {
    await page.goto(cfgUrl({kibanaUrl: 'http://kibana.example.com'}));

    const url = await page.evaluate(() =>
        window.__rumSdk?.getSessionUrl?.(1700000000000, 1700003600000)
    );

    expect(url).toContain('from=1700000000000');
    expect(url).toContain('to=1700003600000');
});
