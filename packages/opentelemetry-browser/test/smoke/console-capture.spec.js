/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('console.error produces log record with severityNumber 17 and matching body', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Trigger console.error via the fixture button
    await page.click('#btn-error');

    const logs = await collector.getLogs({flush: true});
    expect(logs.length).toBeGreaterThan(0);

    // Find the console-capture log (scope: elastic.rum.console)
    const consoleLogs = logs.filter(
        (l) => l.scope?.name === 'elastic.rum.console'
    );
    expect(consoleLogs.length).toBeGreaterThan(0);

    // Match by severity AND body — other SDK warnings may also fire at severity 17
    // (e.g. "Current logger will overwrite" from double-init) before the test click.
    const errorLog = consoleLogs.find(
        (l) => l.severityNumber === 17 && String(l.body ?? '').includes('test')
    );
    expect(errorLog).toBeTruthy();
    expect(String(errorLog.body)).toContain('test');
    expect(errorLog.attributes?.['log.level']).toBe('error');
    expect(errorLog.attributes?.['page.url']).toBeTruthy();
});
