/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';

let _globalAttrs = {};

/**
 * SpanProcessor that stamps every span with page.url, page.url.path,
 * and any attributes registered via setGlobalAttributes().
 * @implements {import('@opentelemetry/sdk-trace-base').SpanProcessor}
 */
export class PageContextSpanProcessor {
    onStart(span) {
        try {
            span.setAttribute('page.url', window.location.href);
            span.setAttribute('page.url.path', window.location.pathname);
            for (const [k, v] of Object.entries(_globalAttrs)) {
                span.setAttribute(k, v);
            }
        } catch (err) {
            diag.debug('PageContextSpanProcessor.onStart error', err);
        }
    }

    onEnd() {}

    shutdown() {
        return Promise.resolve();
    }

    forceFlush() {
        return Promise.resolve();
    }
}

/** @returns {PageContextSpanProcessor} */
export function createPageContextProcessor() {
    return new PageContextSpanProcessor();
}

/**
 * @param {Record<string, import('@opentelemetry/api').AttributeValue>} attrs
 */
export function setGlobalAttributes(attrs) {
    _globalAttrs = {..._globalAttrs, ...attrs};
}

/** @returns {Record<string, import('@opentelemetry/api').AttributeValue>} */
export function getGlobalAttributes() {
    return {..._globalAttrs};
}
