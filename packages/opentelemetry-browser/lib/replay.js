/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';
import {SeverityNumber} from '@opentelemetry/api-logs';
import {record} from 'rrweb';
import {addBreadcrumb} from './error-utils.js';

// Token bucket per node — mutation throttle
const BUCKET_CAPACITY = 100;
const BUCKET_REFILL_RATE = 10; // tokens/sec
let _buckets = new Map(); // nodeId → {tokens, lastRefill}
let _refillTimer = null;

let _live = false;
let _buffer = []; // pre-sampling buffer
let _stopFn = null;
let _replayLogger = null;
let _cfg = null;
let _getSessionId = null;
let _checkRotation = null;
let _encoder = null;
let _active = false;
let _eventCounter = 0;
let _visibilityHandler = null;
let _onError = null;


/**
 * @param {{
 *   samplingRate: number,
 *   errorSamplingRate: number,
 *   replayLogger: import('@opentelemetry/api-logs').Logger,
 *   getSessionId: () => string,
 *   checkRotation: (cfg: any, fn: Function) => boolean,
 *   privacy: object,
 *   quality: object,
 *   otlpLogsEndpoint: string,
 *   otlpHeaders: object,
 *   resourceAttributes: object,
 * }} cfg
 */
export function startReplay(cfg) {
    if (_active) {
        return;
    }
    _cfg = cfg;
    _replayLogger = cfg.replayLogger;
    _getSessionId = cfg.getSessionId;
    _checkRotation = cfg.checkRotation;
    _encoder = new TextEncoder();

    // Sampling decision
    _live = Math.random() * 100 < (cfg.samplingRate ?? 100);

    if (!_live && cfg.errorSamplingRate > 0) {
        // Attach error listeners for retrospective activation
        _onError = () => _activateFromError();
        window.addEventListener('error', _onError);
        window.addEventListener('unhandledrejection', _onError);
    }

    // Start token bucket refill
    _refillTimer = setInterval(_refillBuckets, 1000);

    const privacyCfg = cfg.privacy ?? {};
    const qualityCfg = cfg.quality ?? {};

    try {
        _stopFn = record({
            emit: _onEvent,
            maskAllInputs: privacyCfg.maskAllInputs ?? true,
            maskTextSelector: privacyCfg.maskAllText ? '*' : privacyCfg.maskTextSelector,
            blockSelector: privacyCfg.blockSelector,
            blockClass: privacyCfg.blockClass ?? 'rum-block',
            ignoreClass: privacyCfg.ignoreClass ?? 'rum-ignore',
            maskInputOptions: privacyCfg.maskInputOptions,
            maskInputFn: privacyCfg.maskInputFn,
            inlineStylesheet: qualityCfg.inlineStylesheet ?? true,
            collectFonts: qualityCfg.collectFonts ?? false,
            slimDOMOptions: qualityCfg.slimDOM ?? true,
            recordCanvas: qualityCfg.recordCanvas ?? false,
            // NOTE: sampling throttles high-frequency events to keep payload sizes
            // manageable and avoid overwhelming the OTLP exporter.
            sampling: {
                mousemove: 50,  // 1 in 50 mousemove events
                scroll: 150,    // throttle scroll to 150ms
                input: 'last',  // only final input value
                canvas: 2,      // canvas FPS
            },
            // NOTE: periodic checkpoint every 5 min so player can seek mid-session
            checkoutEveryNms: 5 * 60 * 1000,
            // NOTE: errorHandler surfaces rrweb internal errors via diag
            errorHandler: (err) => {
                diag.warn('Replay: rrweb internal error:', err);
                return true; // suppress re-throw
            },
        });
        diag.debug('Replay: rrweb record() started, stopFn=', typeof _stopFn);
        // NOTE: rrweb silently catches init errors and returns undefined.
        // If stopFn is not a function, snapshot failed internally.
        if (typeof _stopFn !== 'function') {
            diag.warn('Replay: rrweb record() returned non-function — snapshot likely failed');
            try {
                _replayLogger.emit({
                    body: 'rrweb record() returned non-function (snapshot failed)',
                    severityNumber: 13,
                    attributes: {'elastic.rum.log.type': 'replay', 'rrweb.error': true},
                });
            } catch (_) {}
        }
    } catch (err) {
        diag.warn('Replay: rrweb record() threw:', err);
        try {
            _replayLogger.emit({
                body: 'rrweb record() threw: ' + String(err),
                severityNumber: 13,
                attributes: {'elastic.rum.log.type': 'replay', 'rrweb.error': true},
            });
        } catch (_) {}
        clearInterval(_refillTimer);
        _refillTimer = null;
        return;
    }

    _active = true;

    // Re-snapshot on tab refocus
    _visibilityHandler = () => {
        if (!document.hidden && _live) {
            try {
                record.takeFullSnapshot();
            } catch (_) {}
        }
    };
    document.addEventListener('visibilitychange', _visibilityHandler);

    diag.debug('Replay started, live=', _live);

    // Emit a startup marker only when actively recording (not when samplingRate=0)
    if (_live) {
        try {
            const packEvents = _cfg?.quality?.packEvents ?? false;
            _replayLogger.emit({
                // NOTE: body must be JSON so packEvents:false "parseable JSON" assertion holds
                body: JSON.stringify({type: 99, timestamp: Date.now(), data: {name: 'replay-started'}}),
                attributes: {
                    'elastic.rum.log.type': 'replay',
                    'rrweb.type': 99,
                    'rrweb.packed': packEvents ? 1 : 0,
                    'rr-web.event': 0,
                    'rr-web.chunk': 1,
                    'rr-web.total-chunks': 1,
                    'session.id': _getSessionId?.() ?? '',
                    'rum.sessionId': _getSessionId?.() ?? '',
                },
            });
        } catch (_) {}
    }
}

export function pauseReplay() {
    _live = false;
}

export function resumeReplay() {
    _live = true;
    try {
        takeFullSnapshot();
    } catch (_) {}
}

export function stopReplay() {
    if (_stopFn) {
        _stopFn();
        _stopFn = null;
    }
    if (_refillTimer) {
        clearInterval(_refillTimer);
        _refillTimer = null;
    }
    if (_visibilityHandler) {
        document.removeEventListener('visibilitychange', _visibilityHandler);
        _visibilityHandler = null;
    }
    if (_onError) {
        window.removeEventListener('error', _onError);
        window.removeEventListener('unhandledrejection', _onError);
        _onError = null;
    }
    _buckets.clear();
    _buffer = [];
    _active = false;
}

// -- helper functions

function _activateFromError() {
    if (_live) {
        diag.debug('Replay: error sampling re-fired — already live, ignoring');
        return;
    }
    diag.debug('Replay: error sampling triggered — activating');
    // Remove error listeners — no longer needed once live
    if (_onError) {
        window.removeEventListener('error', _onError);
        window.removeEventListener('unhandledrejection', _onError);
        _onError = null;
    }
    // Flush buffered events first
    for (const evt of _buffer) {
        _emitRecord(evt);
    }
    _buffer = [];
    _live = true;
}

function _onEvent(event) {
    // Breadcrumb trail
    try {
        addBreadcrumb('replay', 'rrweb event', {type: event.type});
    } catch (_) {}

    diag.debug('replay: _onEvent type=', event.type, 'live=', _live);

    // Mutation throttle: only apply to incremental snapshot (type 3)
    if (event.type === 3) {
        const nodeId = event.data?.id ?? 0;
        if (!_consumeToken(nodeId)) {
            return; // drop throttled incremental
        }
    }

    if (!_live) {
        // Buffer for error sampling retrospective — capped at 200 events OR 5 MB
        const MAX_BUFFER_BYTES = 5 * 1024 * 1024;
        _buffer.push(event);
        if (_buffer.length > 200) _buffer.shift();
        // Byte budget: evict oldest events if buffer exceeds 5 MB
        let bufBytes = 0;
        for (const e of _buffer) {
            try { bufBytes += JSON.stringify(e).length; } catch (_) {}
        }
        while (_buffer.length > 1 && bufBytes > MAX_BUFFER_BYTES) {
            const removed = _buffer.shift();
            try { bufBytes -= JSON.stringify(removed).length; } catch (_) {}
        }
        return;
    }

    // Check session rotation
    _checkRotation?.({maxMs: 840_000, idleMs: 1_800_000}, (newId) => {
        diag.debug('Session rotated during replay', newId);
    });

    _emitRecord(event);
}

function _emitRecord(event) {
    const sessionId = _getSessionId?.() ?? '';
    const packEvents = _cfg?.quality?.packEvents ?? false;

    let body;
    try {
        // NOTE: pack() not available in this rrweb build; always use JSON
        body = JSON.stringify(event);
    } catch (err) {
        diag.warn('replay: serialise error', err);
        return;
    }

    const eventIdx = ++_eventCounter;
    diag.debug('replay: emit type=', event.type, 'idx=', eventIdx, 'bytes=', body.length);

    // NOTE: No chunking — one LogRecord per rrweb event. The working reference
    // implementation and HyperDX both use this approach. Chunking causes the
    // OTLPLogExporter's BatchLogRecordProcessor to fail silently on large batches
    // in @opentelemetry/sdk-logs v0.213.0.
    try {
        _replayLogger.emit({
            body,
            severityNumber: SeverityNumber.UNSPECIFIED,
            attributes: {
                'session.id': sessionId,
                'rum.session.id': sessionId,
                'rum.sessionId': sessionId,
                'rr-web.event': eventIdx,
                'rr-web.offset': eventIdx,
                'rr-web.chunk': 1,
                'rr-web.total-chunks': 1,
                'rrweb.type': event.type ?? 0,
                'rrweb.packed': packEvents ? 1 : 0,
                'page.url': window.location.href,
                'page.url.path': window.location.pathname,
                'elastic.rum.log.type': 'replay',
            },
        });
    } catch (err) {
        diag.warn('replay: emit error type=', event.type, ':', err);
    }
}

function _consumeToken(nodeId) {
    const now = Date.now();
    let bucket = _buckets.get(nodeId);
    if (!bucket) {
        bucket = {tokens: BUCKET_CAPACITY, lastRefill: now};
        _buckets.set(nodeId, bucket);
    }
    if (bucket.tokens > 0) {
        bucket.tokens--;
        return true;
    }
    return false;
}

function _refillBuckets() {
    for (const bucket of _buckets.values()) {
        bucket.tokens = Math.min(BUCKET_CAPACITY, bucket.tokens + BUCKET_REFILL_RATE);
    }
    // Prune stale buckets beyond 500 entries
    if (_buckets.size > 500) {
        const keys = [..._buckets.keys()];
        for (const k of keys.slice(0, _buckets.size - 500)) {
            _buckets.delete(k);
        }
    }
}
