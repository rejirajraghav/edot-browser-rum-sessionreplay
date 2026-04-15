/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';

// NOTE: captures potentially sensitive data.
// Users must configure ignoreUrls to exclude auth/payment endpoints.

const MAX_BODY_BYTES = 10 * 1024; // 10 KB
const PII_PATTERNS = [
    // Credit card numbers (Luhn-like 13-16 digit sequences)
    /\b(?:\d[ -]?){13,16}\b/g,
    // Passwords / secrets in JSON payloads
    /"(?:password|passwd|pwd|secret|token|api_key|apikey|auth|authorization|access_token|refresh_token|client_secret)"\s*:\s*"[^"]{0,200}"/gi,
    // Email addresses
    /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g,
    // US phone numbers (various formats)
    /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    // US Social Security Numbers
    /\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b/g,
    // Bearer / Basic tokens in headers
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/g,
];

let _enabled = false;

// Shared span reference between requestHook and _patchFetch.
// requestHook is called synchronously by OTel BEFORE calling original.apply(),
// so _pendingSpan is always populated before our fetch wrapper runs.
// NOTE: JavaScript is single-threaded. Multiple concurrent fetches are safely
// interleaved at await boundaries — not at the synchronous requestHook→apply step.
let _pendingSpan = null;

/**
 * Returns the FetchInstrumentation requestHook callback.
 * Must be added to the '@opentelemetry/instrumentation-fetch' config
 * in sdk-with-replay.js BEFORE startBrowserSdk() is called.
 *
 * The hook fires synchronously inside OTel's context.with() call,
 * right before OTel calls original.apply(). It receives the span directly,
 * bypassing any async context-propagation issues.
 *
 * @returns {(span: any, options: any) => void}
 */
export function buildRequestHook() {
    return function requestHook(span, options) {
        // Store span for use by _patchFetch (called immediately after by OTel)
        _pendingSpan = span;

        // Set request body attribute directly while we have the span synchronously
        const body =
            options instanceof Request ? '' : (options?.body ?? '');
        if (typeof body === 'string' && body) {
            span.setAttribute(
                'http.request.body',
                _truncateAndRedact(body)
            );
        }
    };
}

/**
 * Patches fetch and XHR to capture response bodies as span attributes.
 * Called only when cfg.advancedNetworkCapture === true, before startBrowserSdk().
 *
 * Call order after patching + OTel wrapping:
 *   user fetch → otelWrapper → ourWrapper → raw browser fetch
 *
 * requestHook sets _pendingSpan before otelWrapper calls ourWrapper, so
 * ourWrapper always captures the correct span reference.
 */
export function enableAdvancedNetworkCapture() {
    if (_enabled) {
        return;
    }
    _enabled = true;

    _patchFetch();
    _patchXHR();
}

// -- helper functions

function _patchFetch() {
    if (!window.fetch || window.fetch.__elasticAdvanced) {
        return;
    }
    const originalFetch = window.fetch;
    window.fetch = async function (input, init = {}) {
        // requestHook is called by OTel synchronously before original.apply(),
        // so _pendingSpan is the span for this request at this exact moment.
        // Capture and clear immediately to avoid cross-request confusion.
        const capturedSpan = _pendingSpan;
        _pendingSpan = null;

        // Also capture request body directly from init — belt-and-suspenders
        // approach alongside requestHook, since OTel may pass modified init.
        const reqBody =
            capturedSpan && typeof init?.body === 'string' && init.body
                ? _truncateAndRedact(init.body)
                : '';
        if (reqBody && capturedSpan) {
            capturedSpan.setAttribute('http.request.body', reqBody);
        }

        const response = await originalFetch.call(this, input, init);

        try {
            if (capturedSpan) {
                const cloned = response.clone();
                const respText = await cloned.text().catch(() => '');
                const respBody = _truncateAndRedact(respText);

                const serverTiming =
                    response.headers.get('server-timing') ?? '';
                const serverDuration = _parseServerTimingDuration(serverTiming);

                if (respBody) {
                    capturedSpan.setAttribute('http.response.body', respBody);
                }
                if (serverTiming) {
                    capturedSpan.setAttribute(
                        'http.response.header.server-timing',
                        serverTiming
                    );
                }
                if (serverDuration != null) {
                    capturedSpan.setAttribute(
                        'server.timing.total.ms',
                        serverDuration
                    );
                }
            }
        } catch (err) {
            diag.debug('advancedNetworkCapture fetch error', err);
        }

        return response;
    };
    window.fetch.__elasticAdvanced = true;
}

function _patchXHR() {
    const proto = XMLHttpRequest.prototype;
    if (proto.__elasticAdvancedOpen) {
        return;
    }

    const origOpen = proto.open;
    const origSend = proto.send;

    proto.open = function (method, url, ...rest) {
        this.__elasticUrl = url;
        return origOpen.apply(this, [method, url, ...rest]);
    };
    proto.__elasticAdvancedOpen = true;

    proto.send = function (body) {
        const reqBody = _truncateAndRedact(
            typeof body === 'string' ? body : ''
        );

        this.addEventListener('load', () => {
            try {
                const respBody = _truncateAndRedact(this.responseText ?? '');
                const serverTiming =
                    this.getResponseHeader('server-timing') ?? '';
                const serverDuration = _parseServerTimingDuration(serverTiming);

                // NOTE: For XHR, _pendingSpan is not reliable (no requestHook equivalent).
                // Use trace.getActiveSpan() as best-effort; it may be null in async load handlers.
                // TODO: improve XHR body capture via XHR instrumentation customAttributesHook.
                const activeSpan = _pendingSpan;
                if (activeSpan) {
                    if (reqBody) {
                        activeSpan.setAttribute('http.request.body', reqBody);
                    }
                    if (respBody) {
                        activeSpan.setAttribute('http.response.body', respBody);
                    }
                    if (serverTiming) {
                        activeSpan.setAttribute(
                            'http.response.header.server-timing',
                            serverTiming
                        );
                    }
                    if (serverDuration != null) {
                        activeSpan.setAttribute(
                            'server.timing.total.ms',
                            serverDuration
                        );
                    }
                }
            } catch (err) {
                diag.debug('advancedNetworkCapture XHR error', err);
            }
        });

        return origSend.call(this, body);
    };
}

function _truncateAndRedact(str) {
    if (!str) return '';
    let result = str.slice(0, MAX_BODY_BYTES);
    for (const pattern of PII_PATTERNS) {
        result = result.replace(pattern, '[REDACTED]');
    }
    return result;
}

function _parseServerTimingDuration(header) {
    if (!header) return null;
    // Server-Timing: total;dur=123.4, db;dur=20
    const match = header.match(/\bdur=([\d.]+)/);
    return match ? parseFloat(match[1]) : null;
}
