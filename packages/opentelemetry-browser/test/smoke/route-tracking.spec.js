/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('history.pushState produces navigation.route_change span with correct page.url.path', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // Trigger SPA navigation
    await page.click('#btn-nav');

    const spans = await collector.getSpans({flush: true});
    expect(spans.length).toBeGreaterThan(0);

    const navSpan = spans.find((s) => s.name === 'navigation.route_change');
    expect(navSpan).toBeTruthy();
    expect(navSpan.attributes?.['page.url.path']).toBe('/new-page');
    expect(navSpan.attributes?.['navigation.type']).toBe('pushState');
    expect(navSpan.attributes?.['page.url']).toContain('/new-page');
});
