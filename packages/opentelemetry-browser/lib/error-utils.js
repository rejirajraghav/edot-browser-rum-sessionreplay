/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';
import {recordException} from './actions.js';

const BREADCRUMB_MAX = 50;

let _getSessionId = null;
let _errorHandler = null;
let _breadcrumbs = [];

/**
 * @param {() => string} getSessionIdFn
 */
export function initErrorUtils(getSessionIdFn) {
    _getSessionId = getSessionIdFn;
}

/**
 * @param {(error: Error) => boolean|object|void} fn
 */
export function setErrorHandler(fn) {
    _errorHandler = fn;
}

/**
 * @param {string} category
 * @param {string} message
 * @param {Record<string, any>} [data]
 */
export function addBreadcrumb(category, message, data = {}) {
    _breadcrumbs.push({ts: Date.now(), category, message, data});
    if (_breadcrumbs.length > BREADCRUMB_MAX) {
        _breadcrumbs.shift();
    }
}

/** @returns {Array<{ts: number, category: string, message: string, data: any}>} */
export function getBreadcrumbs() {
    return [..._breadcrumbs];
}

/**
 * Records an exception with full breadcrumb context.
 * Calls optional errorHandler first — if it returns false, suppresses.
 * @param {Error} error
 * @param {Record<string, any>} [attrs]
 */
export function recordExceptionWithContext(error, attrs = {}) {
    let extraAttrs = {};

    if (typeof _errorHandler === 'function') {
        try {
            const result = _errorHandler(error);
            if (result === false) {
                return;
            }
            if (result && typeof result === 'object') {
                extraAttrs = result;
            }
        } catch (handlerErr) {
            diag.debug('errorHandler threw', handlerErr);
        }
    }

    addBreadcrumb('error', error?.message || String(error));

    recordException(error, {
        'breadcrumbs': JSON.stringify(getBreadcrumbs()),
        'session.id': _getSessionId?.() ?? '',
        ...extraAttrs,
        ...attrs,
    });
}

/**
 * Patches componentDidCatch on any Error Boundary class.
 * No React import — duck-typing only.
 * @param {Function} ErrorBoundaryClass
 */
export function attachToErrorBoundary(ErrorBoundaryClass) {
    if (!ErrorBoundaryClass?.prototype?.componentDidCatch) {
        diag.warn('attachToErrorBoundary: class does not have componentDidCatch');
        return;
    }
    const original = ErrorBoundaryClass.prototype.componentDidCatch;
    ErrorBoundaryClass.prototype.componentDidCatch = function (error, info) {
        recordExceptionWithContext(error, {
            'componentStack': info?.componentStack ?? '',
        });
        return original.call(this, error, info);
    };
}
