/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag, metrics, trace, SpanKind} from '@opentelemetry/api';

let _meter = null;
let _counters = {};
let _upDownCounters = {};
let _histograms = {};
let _resourceObserver = null;

export function initMetricsApi() {
    _meter = metrics.getMeter('elastic.rum');
    _counters = {};
    _upDownCounters = {};
    _histograms = {};
}

/**
 * Records a value on an UpDownCounter.
 * @param {string} name
 * @param {number} value
 * @param {Record<string, any>} [attrs]
 */
export function recordMetric(name, value, attrs = {}) {
    if (!_meter) return;
    if (!_upDownCounters[name]) {
        _upDownCounters[name] = _meter.createUpDownCounter(name);
    }
    _upDownCounters[name].add(value, attrs);
}

/**
 * Increments a Counter by 1.
 * @param {string} name
 * @param {Record<string, any>} [attrs]
 */
export function incrementCounter(name, attrs = {}) {
    if (!_meter) return;
    if (!_counters[name]) {
        _counters[name] = _meter.createCounter(name);
    }
    _counters[name].add(1, attrs);
}

/**
 * Records a duration on a Histogram.
 * @param {string} name
 * @param {{start: number|PerformanceMark, end: number|PerformanceMark, attrs?: Record<string, any>}} opts
 */
export function measure(name, {start, end, attrs = {}}) {
    if (!_meter) return;
    if (!_histograms[name]) {
        _histograms[name] = _meter.createHistogram(name, {unit: 'ms'});
    }
    const startMs = _markToMs(start);
    const endMs = _markToMs(end);
    _histograms[name].record(endMs - startMs, attrs);
}

/**
 * Observes resource timing entries and emits zero-duration spans.
 */
export function startResourceTimingObserver() {
    if (_resourceObserver || typeof PerformanceObserver === 'undefined') {
        return;
    }

    const otlpOrigin = _getOtlpOrigin();

    try {
        _resourceObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                // Filter out the SDK's own OTLP requests
                if (otlpOrigin && entry.name.startsWith(otlpOrigin)) {
                    continue;
                }
                try {
                    const tracer = trace.getTracer('elastic.rum.resources');
                    const span = tracer.startSpan('resource.load', {
                        kind: SpanKind.INTERNAL,
                    });
                    span.setAttributes({
                        'url.full': entry.name,
                        'http.response_content_length': entry.encodedBodySize ?? 0,
                        'resource.duration.ms': Math.round(entry.duration),
                        'resource.initiator_type': entry.initiatorType ?? '',
                        'page.url': window.location.href,
                        'page.url.path': window.location.pathname,
                    });
                    span.end();
                } catch (err) {
                    diag.debug('resourceObserver span error', err);
                }
            }
        });
        _resourceObserver.observe({type: 'resource', buffered: true});
    } catch (err) {
        diag.debug('startResourceTimingObserver error', err);
    }
}

// -- helper functions

function _markToMs(val) {
    if (val && typeof val === 'object' && 'startTime' in val) {
        return performance.timeOrigin + val.startTime;
    }
    return Number(val);
}

function _getOtlpOrigin() {
    try {
        // Append /v1/ so we only filter OTLP export paths, not same-origin assets
        // e.g. 'http://localhost:3099/v1/' — does NOT block /assets/ or /api paths
        const origin = globalThis.__elasticRumOtlpOrigin ?? '';
        return origin ? origin + '/v1/' : '';
    } catch (_) {
        return '';
    }
}
