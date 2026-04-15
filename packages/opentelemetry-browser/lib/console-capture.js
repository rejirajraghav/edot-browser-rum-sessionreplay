/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';
import {logs} from '@opentelemetry/api-logs';

const SEVERITY_MAP = {
    error: 17,
    warn: 13,
    info: 9,
    log: 9,
    debug: 5,
};

const DEFAULT_LEVELS = ['error', 'warn'];
const RATE_LIMIT_PER_LEVEL = 50; // max logs per level per minute
const RATE_WINDOW_MS = 60_000;

let _active = false;
let _originals = {};
let _rateCounts = {};
let _rateWindowStart = Date.now();

/**
 * @param {{levels?: string[]}} [cfg]
 */
export function startConsoleCapture(cfg = {}) {
    if (_active) {
        return;
    }
    _active = true;

    const levels = cfg.levels ?? DEFAULT_LEVELS;

    for (const level of levels) {
        if (typeof console[level] !== 'function') continue;
        _originals[level] = console[level];

        console[level] = (...args) => {
            // Always call original so DevTools still gets it
            _originals[level].apply(console, args);
            _emitLog(level, args);
        };
    }
}

export function stopConsoleCapture() {
    for (const [level, orig] of Object.entries(_originals)) {
        console[level] = orig;
    }
    _originals = {};
    _active = false;
}

/**
 * Wraps a method on any object to also emit an OTel LogRecord.
 * @param {object} obj
 * @param {string} methodName
 * @param {{level?: string, attrs?: Record<string, any>}} [opts]
 * @returns {{unwrap: () => void}}
 */
export function wrapLogger(obj, methodName, {level = 'info', attrs = {}} = {}) {
    const original = obj[methodName];
    obj[methodName] = (...args) => {
        original.apply(obj, args);
        _emitLog(level, args, attrs);
    };
    return {
        unwrap() {
            obj[methodName] = original;
        },
    };
}

// -- helper functions

function _emitLog(level, args, extraAttrs = {}) {
    // Rate limiter
    const now = Date.now();
    if (now - _rateWindowStart > RATE_WINDOW_MS) {
        _rateCounts = {};
        _rateWindowStart = now;
    }
    _rateCounts[level] = (_rateCounts[level] || 0) + 1;
    if (_rateCounts[level] > RATE_LIMIT_PER_LEVEL) {
        return;
    }

    try {
        const logger = logs.getLogger('elastic.rum.console');
        const body = args
            .map((a) => (typeof a === 'string' ? a : _safeStringify(a)))
            .join(' ');
        logger.emit({
            severityNumber: SEVERITY_MAP[level] ?? 9,
            severityText: level.toUpperCase(),
            body,
            attributes: {
                'log.level': level,
                'page.url': window.location.href,
                'page.url.path': window.location.pathname,
                ...extraAttrs,
            },
        });
    } catch (err) {
        diag.debug('console-capture emit error', err);
    }
}

function _safeStringify(val) {
    try {
        return JSON.stringify(val);
    } catch (_) {
        return String(val);
    }
}
