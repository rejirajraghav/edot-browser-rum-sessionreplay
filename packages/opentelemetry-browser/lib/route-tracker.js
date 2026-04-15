/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag, trace, SpanKind} from '@opentelemetry/api';

let _tracer = null;
let _currentRoute = window.location.href;
let _active = false;
let _onPopstate = null;
let _onHashchange = null;

/**
 * @param {import('@opentelemetry/api').Tracer} tracer
 */
export function startRouteTracking(tracer) {
    if (_active) {
        return;
    }
    _active = true;
    _tracer = tracer;

    wrap(history, 'pushState', (orig) => {
        return function (...args) {
            const result = orig.apply(this, args);
            _emitRouteChange('pushState');
            return result;
        };
    });

    wrap(history, 'replaceState', (orig) => {
        return function (...args) {
            const result = orig.apply(this, args);
            _emitRouteChange('replaceState');
            return result;
        };
    });

    _onPopstate = () => _emitRouteChange('popstate');
    _onHashchange = () => _emitRouteChange('hashchange');
    window.addEventListener('popstate', _onPopstate);
    window.addEventListener('hashchange', _onHashchange);
}

/** @returns {string} */
export function getCurrentRoute() {
    return _currentRoute;
}

export function stopRouteTracking() {
    unwrap(history, 'pushState');
    unwrap(history, 'replaceState');
    if (_onPopstate) {
        window.removeEventListener('popstate', _onPopstate);
        _onPopstate = null;
    }
    if (_onHashchange) {
        window.removeEventListener('hashchange', _onHashchange);
        _onHashchange = null;
    }
    _active = false;
}

// -- helper functions

function _emitRouteChange(navType) {
    const prev = _currentRoute;
    _currentRoute = window.location.href;

    if (!_tracer) return;

    try {
        const span = _tracer.startSpan('navigation.route_change', {
            kind: SpanKind.INTERNAL,
            attributes: {
                'page.url': _currentRoute,
                'page.url.path': window.location.pathname,
                'navigation.type': navType,
                'navigation.previous_url': prev,
            },
        });
        span.end();
    } catch (err) {
        diag.debug('route-tracker emit error', err);
    }
}

function wrap(nodule, name, wrapper) {
    if (!nodule || typeof nodule[name] !== 'function') {
        return;
    }
    const original = nodule[name];
    const wrapped = wrapper(original);
    if (typeof original.toString === 'function') {
        wrapped.toString = original.toString.bind(original);
    }
    wrapped.__original = original;
    wrapped.__unwrap = () => {
        if (nodule[name] === wrapped) {
            nodule[name] = original;
        }
    };
    nodule[name] = wrapped;
}

function unwrap(nodule, name) {
    const fn = nodule && nodule[name];
    if (fn && fn.__unwrap) {
        fn.__unwrap();
    }
}
