/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag, trace, metrics} from '@opentelemetry/api';
import {logs} from '@opentelemetry/api-logs';
import {OTLPLogExporter} from '@opentelemetry/exporter-logs-otlp-http';
import {BatchLogRecordProcessor, LoggerProvider} from '@opentelemetry/sdk-logs';
import {resourceFromAttributes} from '@opentelemetry/resources';

import {startBrowserSdk} from './sdk.js';
import {detectResource} from './detector.js';
import {initSession, getSessionId, checkRotation, closeSession} from './session.js';
import {initUser, setUser, getUser, clearUser} from './user.js';
import {
    createPageContextProcessor,
    setGlobalAttributes,
    getGlobalAttributes,
} from './span-enrichment.js';
import {attachLifecycleHandlers} from './lifecycle.js';
import {startConsoleCapture, wrapLogger} from './console-capture.js';
import {startRouteTracking, stopRouteTracking} from './route-tracker.js';
import {initActions, addAction, recordException, addRelease} from './actions.js';
import {
    initErrorUtils,
    setErrorHandler,
    addBreadcrumb,
    getBreadcrumbs,
    recordExceptionWithContext,
    attachToErrorBoundary,
} from './error-utils.js';
import {
    initMetricsApi,
    recordMetric,
    incrementCounter,
    measure,
    startResourceTimingObserver,
} from './metrics-api.js';
import {buildIgnoreUrlsMatcher, buildPropagationMatcher} from './network-config.js';
import {enableAdvancedNetworkCapture, buildRequestHook} from './network-advanced.js';
import {startReplay, pauseReplay, resumeReplay, stopReplay} from './replay.js';

let _sdkWithReplayStarted = false;

/**
 * @param {import('./config.js').BrowserSdkWithReplayConfiguration} cfg
 */
export function startBrowserSdkWithReplay(cfg = {}) {
    if (_sdkWithReplayStarted) {
        return;
    }

    const resolved = resolveConfig(cfg);

    if (resolved.disabled) {
        return;
    }

    // 1. Session + User
    const sessionId = initSession({
        maxMs: 840_000,
        idleMs: 1_800_000,
        persistSession: resolved.persistSession,
    });
    initUser();

    // Expose setGlobalAttributes globally for actions.js addRelease
    globalThis.__elasticRumSetGlobalAttrs = setGlobalAttributes;
    globalThis.__elasticRumOtlpOrigin = _safeOrigin(resolved.otlpEndpoint);

    // Merge session ID into resource attributes
    resolved.resourceAttributes = {
        ...resolved.resourceAttributes,
        'session.id': sessionId,
        'rum.sessionId': sessionId,
        'service.name': resolved.serviceName,
        'browser.user_agent': navigator.userAgent,
        'url.full': window.location.href,
    };

    // 2. Network config
    // buildIgnoreUrlsMatcher returns a RegExp[] — compatible with OTel's isUrlIgnored
    // which calls url.match(pattern) for each pattern. A function would be coerced
    // into a regex from its source string, producing unreliable results.
    const ignoreUrlPatterns = buildIgnoreUrlsMatcher(
        resolved.ignoreUrls,
        resolved.otlpEndpoint
    );
    const propagationMatcher = buildPropagationMatcher(
        resolved.tracePropagationTargets
    );

    // Merge network config into instrumentation config.
    // NOTE: requestHook is added when advancedNetworkCapture is enabled. The hook
    // fires synchronously inside OTel's context.with() before calling original.apply(),
    // giving us the span reference directly without async context propagation.
    const fetchAdvancedConfig = resolved.advancedNetworkCapture
        ? {requestHook: buildRequestHook()}
        : {};
    resolved.instrumentations = {
        ...resolved.instrumentations,
        '@opentelemetry/instrumentation-fetch': {
            semconvStabilityOptIn: 'http',
            ignoreUrls: ignoreUrlPatterns,
            propagateTraceHeaderCorsUrls: propagationMatcher,
            ...fetchAdvancedConfig,
            ...(resolved.instrumentations?.['@opentelemetry/instrumentation-fetch'] ?? {}),
        },
        '@opentelemetry/instrumentation-xml-http-request': {
            semconvStabilityOptIn: 'http',
            ignoreUrls: ignoreUrlPatterns,
            propagateTraceHeaderCorsUrls: propagationMatcher,
            ...(resolved.instrumentations?.['@opentelemetry/instrumentation-xml-http-request'] ?? {}),
        },
    };

    // 3. Advanced network capture (opt-in) — must be registered BEFORE startBrowserSdk
    // so that our fetch wrapper is *under* OTel's wrapper in the call stack:
    //   user fetch → otelWrapper → ourWrapper → raw browser fetch
    // requestHook (above) sets _pendingSpan before otelWrapper calls ourWrapper,
    // so ourWrapper always captures the correct span reference.
    if (resolved.advancedNetworkCapture) {
        enableAdvancedNetworkCapture();
    }

    // 4. Start base SDK
    const baseSdk = startBrowserSdk(resolved);

    // 5. Add PageContextSpanProcessor (after startBrowserSdk so tracerProvider is registered)
    try {
        const tp = trace.getTracerProvider();
        if (tp && typeof tp.addSpanProcessor === 'function') {
            tp.addSpanProcessor(createPageContextProcessor());
        }
    } catch (err) {
        diag.debug('Could not add PageContextSpanProcessor', err);
    }

    // 5. Dedicated replay LoggerProvider (scope: elastic-rrweb)
    // NOTE: Use minimal resourceFromAttributes (not detectResource) — detectResource
    // adds browser.brands as an array value which causes OTLPLogExporter serialisation
    // failures with large rrweb bodies in @opentelemetry/sdk-logs v0.213.0.
    const logsEndpoint = _appendPath(resolved.otlpEndpoint, 'v1/logs');
    const replayResource = resourceFromAttributes({
        'service.name': resolved.serviceName,
        'rum.session.id': sessionId,
        'rum.sessionId': sessionId,
        'telemetry.distro.name': 'elastic',
    });
    const replayLoggerProvider = new LoggerProvider({
        resource: replayResource,
        processors: [
            new BatchLogRecordProcessor(
                new OTLPLogExporter({
                    url: logsEndpoint,
                    headers: resolved.exportHeaders,
                })
            ),
        ],
    });
    const replayLogger = replayLoggerProvider.getLogger('elastic-rrweb');

    // 6. Console capture
    startConsoleCapture({levels: ['error', 'warn', 'info', 'debug']});

    // 7. SPA route tracking
    const tracer = trace.getTracer('elastic.rum');
    startRouteTracking(tracer);

    // 8. Actions, error utils, metrics
    initActions(getSessionId, getGlobalAttributes);
    initErrorUtils(getSessionId);
    initMetricsApi();
    startResourceTimingObserver();

    // 10. Synthetics guard — skip replay for synthetic monitors
    const isSynthetic =
        navigator.webdriver === true ||
        globalThis.syntheticsRunId != null;

    if (!isSynthetic) {
        try {
            startReplay({
                samplingRate: resolved.replay.samplingRate,
                errorSamplingRate: resolved.replay.errorSamplingRate,
                replayLogger,
                getSessionId,
                checkRotation,
                privacy: resolved.replay.privacy,
                quality: resolved.replay.quality,
                // NOTE: Direct OTLP transport endpoint — bypasses BatchLogRecordProcessor
                // which silently drops large FullSnapshot payloads (200 KB–1 MB).
                otlpLogsEndpoint: logsEndpoint,
                otlpHeaders: resolved.exportHeaders,
                resourceAttributes: resolved.resourceAttributes,
            });
        } catch (err) {
            diag.warn('startReplay failed, replay disabled:', err);
        }
    }

    // 11. Combined forceFlush
    const forceFlush = () =>
        Promise.all([
            baseSdk?.forceFlush?.() ?? Promise.resolve(),
            replayLoggerProvider.forceFlush(),
        ]).then(() => {});

    // 12. Lifecycle handlers
    attachLifecycleHandlers(forceFlush, logsEndpoint);

    _sdkWithReplayStarted = true;
    diag.debug('startBrowserSdkWithReplay: started', {sessionId});

    // 13. shutdown — stops all recording, removes listeners, flushes providers
    const shutdown = async () => {
        diag.debug('startBrowserSdkWithReplay: shutdown called');
        stopReplay();
        stopRouteTracking();
        try {
            await forceFlush();
        } catch (err) {
            diag.warn('shutdown: forceFlush failed', err);
        }
        try {
            await replayLoggerProvider.shutdown();
        } catch (err) {
            diag.warn('shutdown: replayLoggerProvider.shutdown failed', err);
        }
        closeSession();
        _sdkWithReplayStarted = false;
    };

    // 14. Return public API
    return {
        sessionId,
        sampled: true,
        forceFlush,
        shutdown,
        setUser,
        getUser,
        clearUser,
        addAction,
        recordException: recordExceptionWithContext,
        addRelease,
        setGlobalAttributes,
        getGlobalAttributes,
        pauseReplay,
        resumeReplay,
        setErrorHandler,
        addBreadcrumb,
        getBreadcrumbs,
        attachToErrorBoundary,
        recordMetric,
        incrementCounter,
        measure,
        wrapLogger,
        getSessionUrl(fromMs, toMs) {
            if (!resolved.kibanaUrl) return null;
            const base = resolved.kibanaUrl.replace(/\/$/, '');
            const params = new URLSearchParams({
                'query': `session.id:"${getSessionId()}"`,
                ...(fromMs ? {'from': fromMs} : {}),
                ...(toMs ? {'to': toMs} : {}),
            });
            return `${base}/app/discover#/?${params}`;
        },
    };
}

// -- helper functions

/**
 * Deep-merges user cfg with defaults.
 * @param {object} cfg
 * @returns {object}
 */
function resolveConfig(cfg) {
    return {
        // base SDK keys
        serviceName: cfg.serviceName ?? 'unknown_service:web',
        serviceVersion: cfg.serviceVersion,
        otlpEndpoint: cfg.otlpEndpoint ?? 'http://localhost:4318',
        logLevel: cfg.logLevel ?? 'warn',
        sampleRate: cfg.sampleRate ?? 1,
        resourceAttributes: {...(cfg.resourceAttributes ?? {})},
        exportHeaders: {...(cfg.exportHeaders ?? {})},
        instrumentations: {...(cfg.instrumentations ?? {})},
        disabled: cfg.disabled ?? false,

        // new keys
        kibanaUrl: cfg.kibanaUrl ?? null,
        persistSession: cfg.persistSession ?? false,
        ignoreUrls: cfg.ignoreUrls ?? [],
        tracePropagationTargets: cfg.tracePropagationTargets ?? [],
        advancedNetworkCapture: cfg.advancedNetworkCapture ?? false,

        replay: {
            samplingRate: cfg.replay?.samplingRate ?? 100,
            errorSamplingRate: cfg.replay?.errorSamplingRate ?? 100,
            privacy: {
                maskAllInputs: cfg.replay?.privacy?.maskAllInputs ?? true,
                maskAllText: cfg.replay?.privacy?.maskAllText ?? false,
                maskTextSelector: cfg.replay?.privacy?.maskTextSelector,
                blockSelector: cfg.replay?.privacy?.blockSelector,
                blockClass: cfg.replay?.privacy?.blockClass ?? 'rum-block',
                ignoreClass: cfg.replay?.privacy?.ignoreClass ?? 'rum-ignore',
                maskInputOptions: cfg.replay?.privacy?.maskInputOptions,
                maskInputFn: cfg.replay?.privacy?.maskInputFn,
            },
            quality: {
                inlineStylesheet: cfg.replay?.quality?.inlineStylesheet ?? true,
                collectFonts: cfg.replay?.quality?.collectFonts ?? false,
                slimDOM: cfg.replay?.quality?.slimDOM ?? true,
                packEvents: cfg.replay?.quality?.packEvents ?? false,
                recordCanvas: cfg.replay?.quality?.recordCanvas ?? false,
            },
        },
    };
}

function _appendPath(endpoint, path) {
    try {
        const url = new URL(endpoint);
        url.pathname = (url.pathname + path).replace('//', '/');
        return url.href;
    } catch (_) {
        return endpoint + '/' + path;
    }
}

function _safeOrigin(endpoint) {
    try {
        return new URL(endpoint).origin;
    } catch (_) {
        return '';
    }
}
