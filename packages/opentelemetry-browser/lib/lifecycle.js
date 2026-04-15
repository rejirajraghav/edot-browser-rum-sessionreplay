/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';

let _attached = false;

/**
 * Attaches visibilitychange and pagehide handlers to flush telemetry
 * before the page is unloaded.
 *
 * NOTE: sendBeacon has no custom header support — proxy handles auth.
 *
 * @param {() => Promise<void>} forceFlushFn
 * @param {string} logsEndpoint
 */
export function attachLifecycleHandlers(forceFlushFn, logsEndpoint) {
    if (_attached) {
        return;
    }
    _attached = true;

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            diag.debug('Lifecycle: page hidden — flushing');
            forceFlushFn().catch((err) => { diag.warn('Lifecycle: forceFlush failed', err); });
        }
    });

    window.addEventListener('pagehide', () => {
        diag.debug('Lifecycle: pagehide — flushing + beacon');
        forceFlushFn().catch((err) => { diag.warn('Lifecycle: forceFlush failed', err); });
        // sendBeacon as keepalive — no auth headers, proxy handles it
        try {
            navigator.sendBeacon(logsEndpoint, new Blob([], {type: 'application/json'}));
        } catch (err) {
            diag.debug('sendBeacon failed', err);
        }
    });
}
