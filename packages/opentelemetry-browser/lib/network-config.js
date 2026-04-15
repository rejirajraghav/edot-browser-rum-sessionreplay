/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Returns an array of RegExp patterns for OTel's `ignoreUrls` config.
 * OTel's `isUrlIgnored` iterates the array and calls `url.match(pattern)`,
 * so each element must be a RegExp or string (NOT a function).
 *
 * Always includes a pattern for the SDK's own OTLP /v1/ paths so they
 * are never traced. Appends any user-supplied patterns.
 *
 * @param {Array<string|RegExp>} [ignoreUrls]
 * @param {string} [otlpEndpoint]
 * @returns {RegExp[]}
 */
export function buildIgnoreUrlsMatcher(ignoreUrls = [], otlpEndpoint = '') {
    const patterns = [];

    // Always ignore the SDK's own OTLP /v1/* paths — not the full origin,
    // so same-host app APIs are still traced.
    if (otlpEndpoint) {
        const prefix = otlpEndpoint.replace(/\/$/, '') + '/v1/';
        patterns.push(new RegExp('^' + escapeRegExp(prefix)));
    }

    // User-supplied patterns
    for (const pattern of ignoreUrls) {
        patterns.push(
            pattern instanceof RegExp ? pattern : new RegExp(escapeRegExp(pattern))
        );
    }

    return patterns;
}

/**
 * Returns a value suitable for propagateTraceHeaderCorsUrls.
 * NOTE: this controls trace header injection for CROSS-ORIGIN requests only.
 * Same-origin requests always receive trace headers regardless of this setting.
 *
 * Defaults to same-origin only (empty array → OTel injects only for same-origin).
 *
 * @param {Array<string|RegExp>} [targets]
 * @returns {RegExp|RegExp[]}
 */
export function buildPropagationMatcher(targets = []) {
    if (!targets || targets.length === 0) {
        // Restrict cross-origin propagation to same origin (OTel default)
        return new RegExp(`^${escapeRegExp(window.location.origin)}`);
    }
    return targets.map((t) =>
        t instanceof RegExp ? t : new RegExp(escapeRegExp(t))
    );
}

// -- helper functions

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
