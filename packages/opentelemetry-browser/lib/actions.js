/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag, trace, SpanKind, SpanStatusCode} from '@opentelemetry/api';

let _getSessionId = null;
let _getGlobalAttrs = null;

/**
 * @param {() => string} getSessionIdFn
 * @param {() => Record<string, any>} getGlobalAttrsFn
 */
export function initActions(getSessionIdFn, getGlobalAttrsFn) {
    _getSessionId = getSessionIdFn;
    _getGlobalAttrs = getGlobalAttrsFn;
}

/**
 * Emit a zero-duration INTERNAL span representing a named user action.
 * @param {string} name
 * @param {Record<string, any>} [attrs]
 */
export function addAction(name, attrs = {}) {
    try {
        const tracer = trace.getTracer('elastic.rum.actions');
        const span = tracer.startSpan(name, {kind: SpanKind.INTERNAL});
        span.setAttributes({
            'page.url': window.location.href,
            'page.url.path': window.location.pathname,
            'session.id': _getSessionId?.() ?? '',
            ...(_getGlobalAttrs?.() ?? {}),
            ...attrs,
        });
        span.end();
    } catch (err) {
        diag.debug('addAction error', err);
    }
}

/**
 * Records an exception on the active span or creates a new error span.
 * @param {Error} error
 * @param {Record<string, any>} [attrs]
 */
export function recordException(error, attrs = {}) {
    try {
        const tracer = trace.getTracer('elastic.rum.actions');
        const activeSpan = trace.getActiveSpan();

        // Build exception attrs as span attributes so they survive ES ingestion.
        // span.recordException() adds these as a span EVENT which EDOT Collector
        // drops when exporting to Elasticsearch — setting them on the span attributes
        // ensures they are queryable and visible in the Kibana session replay plugin.
        const exceptionAttrs = {
            'exception.message': error?.message ?? String(error),
            'exception.type': error?.name ?? 'Error',
            'exception.stacktrace': error?.stack ?? '',
            'event.outcome': 'failure',
        };

        if (activeSpan) {
            activeSpan.recordException(error);
            activeSpan.setStatus({code: SpanStatusCode.ERROR});
            activeSpan.setAttributes({
                'session.id': _getSessionId?.() ?? '',
                ...exceptionAttrs,
                ...attrs,
            });
        } else {
            const span = tracer.startSpan('exception', {kind: SpanKind.INTERNAL});
            span.setAttributes({
                'page.url': window.location.href,
                'page.url.path': window.location.pathname,
                'session.id': _getSessionId?.() ?? '',
                ...(_getGlobalAttrs?.() ?? {}),
                ...exceptionAttrs,
                ...attrs,
            });
            span.recordException(error);
            span.setStatus({code: SpanStatusCode.ERROR});
            span.end();
        }
    } catch (err) {
        diag.debug('recordException error', err);
    }
}

/**
 * Tags all subsequent telemetry with a release name/version.
 * @param {string} name
 * @param {string} version
 */
export function addRelease(name, version) {
    const {setGlobalAttributes} = _getGlobalAttrsModule();
    setGlobalAttributes({'release.name': name, 'release.version': version});
}

// -- helper functions

function _getGlobalAttrsModule() {
    // Lazy import to avoid circular — span-enrichment exports setGlobalAttributes
    return {
        setGlobalAttributes: (attrs) => {
            if (_getGlobalAttrs) {
                // merge via the span-enrichment module imported in sdk-with-replay
                globalThis.__elasticRumSetGlobalAttrs?.(attrs);
            }
        },
    };
}
