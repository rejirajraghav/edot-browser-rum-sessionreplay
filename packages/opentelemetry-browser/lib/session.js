/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';

const SESSION_KEY = 'elastic.rum.sid';
const CHANNEL_NAME = 'elastic-rum-session';
const DEFAULT_MAX_MS = 14 * 60 * 1000; // 14 min
const DEFAULT_IDLE_MS = 30 * 60 * 1000; // 30 min

let _id = null;
let _startedAt = 0;
let _lastActivity = Date.now();
let _channel = null;
// When persistSession:true, idle timeout in seconds for the cookie max-age.
// Refreshed on every activity burst — same value as DEFAULT_IDLE_MS.
let _persistSession = false;

/**
 * @param {{maxMs?: number, idleMs?: number, persistSession?: boolean}} [cfg]
 * @returns {string} session ID
 */
export function initSession(cfg = {}) {
    if (_id) {
        return _id;
    }

    _persistSession = cfg.persistSession === true;

    const stored = _persistSession ? _readCookie() : _readStorage();
    _id = stored || _generateUUID();
    _startedAt = Date.now();
    _lastActivity = Date.now();

    _writeSession(_id);

    // Activity tracking — passive listeners
    // When persistSession is on, also refresh the cookie max-age on activity
    // so the cookie doesn't expire while the user is actively using the app.
    const onActivity = () => {
        _lastActivity = Date.now();
        if (_persistSession) {
            _writeCookie(_id);
        }
    };
    for (const ev of ['click', 'keydown', 'scroll', 'touchstart']) {
        window.addEventListener(ev, onActivity, {passive: true, capture: true});
    }

    // BroadcastChannel for cross-tab session sync
    try {
        _channel = new BroadcastChannel(CHANNEL_NAME);
        _channel.onmessage = (e) => {
            if (e.data && e.data.type === 'rotate') {
                _id = e.data.id;
                _startedAt = Date.now();
                _lastActivity = Date.now();
                _writeSession(_id);
            }
        };
    } catch (err) {
        diag.debug('BroadcastChannel not available', err);
    }

    return _id;
}

/** @returns {string} */
export function getSessionId() {
    return _id;
}

/**
 * @param {{maxMs?: number, idleMs?: number}} [cfg]
 * @param {(newId: string) => void} [onRotateFn]
 * @returns {boolean} whether rotation occurred
 */
export function checkRotation(cfg = {}, onRotateFn) {
    const maxMs = cfg.maxMs ?? DEFAULT_MAX_MS;
    const idleMs = cfg.idleMs ?? DEFAULT_IDLE_MS;
    const now = Date.now();
    const elapsed = now - _startedAt;
    const idle = now - _lastActivity;

    if (elapsed < maxMs && idle < idleMs) {
        return false;
    }

    const newId = _generateUUID();
    _id = newId;
    _startedAt = now;
    _lastActivity = now;
    _writeSession(newId);

    try {
        _channel && _channel.postMessage({type: 'rotate', id: newId});
    } catch (_) {}

    if (typeof onRotateFn === 'function') {
        onRotateFn(newId);
    }

    diag.debug('Session rotated', newId);
    return true;
}

/**
 * Closes the BroadcastChannel and resets module state.
 * Call during SDK shutdown to prevent listener leaks.
 */
export function closeSession() {
    if (_channel) {
        try {
            _channel.close();
        } catch (_) {}
        _channel = null;
    }
    _id = null;
    _startedAt = 0;
    _lastActivity = 0;
    _persistSession = false;
}

// -- helper functions

/**
 * Writes to the appropriate storage based on persistSession flag.
 * persistSession:false → sessionStorage (cleared on tab close)
 * persistSession:true  → cookie (survives tab close, expires after idle timeout)
 */
function _writeSession(id) {
    if (_persistSession) {
        _writeCookie(id);
    } else {
        _writeStorage(id);
    }
}

function _readStorage() {
    try {
        return sessionStorage.getItem(SESSION_KEY) || null;
    } catch (_) {
        return null;
    }
}

function _writeStorage(id) {
    try {
        sessionStorage.setItem(SESSION_KEY, id);
    } catch (_) {}
}

/**
 * Reads session ID from a first-party cookie.
 * Returns null if cookie is absent or expired.
 */
function _readCookie() {
    try {
        const match = document.cookie
            .split('; ')
            .find((row) => row.startsWith(SESSION_KEY + '='));
        return match ? decodeURIComponent(match.split('=')[1]) : null;
    } catch (_) {
        return null;
    }
}

/**
 * Writes session ID as a first-party cookie.
 * max-age = idle timeout (1800 s) — refreshed on every activity burst.
 * SameSite=Strict prevents cross-site request inclusion.
 * NOTE: Cannot set HttpOnly from JS. Session ID is low-sensitivity but
 * users should be aware this cookie appears in their cookie consent audit.
 */
function _writeCookie(id) {
    try {
        const maxAge = Math.floor(DEFAULT_IDLE_MS / 1000); // 1800 s
        const secure = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `${SESSION_KEY}=${encodeURIComponent(id)}; max-age=${maxAge}; SameSite=Strict; path=/${secure}`;
    } catch (_) {}
}

function _generateUUID() {
    // Use crypto.randomUUID() when available (HTTPS / modern browsers).
    // Fall back to Math.random()-based UUID v4 for non-secure contexts (HTTP).
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    // RFC 4122 UUID v4 fallback
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}
