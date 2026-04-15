/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {diag} from '@opentelemetry/api';
import {setGlobalAttributes} from './span-enrichment.js';

const USER_KEY = 'elastic.rum.user';

let _user = {};

/** Restore user from sessionStorage on startup */
export function initUser() {
    try {
        const raw = sessionStorage.getItem(USER_KEY);
        if (raw) {
            _user = JSON.parse(raw);
            _applyToGlobalAttrs();
        }
    } catch (err) {
        diag.debug('initUser: could not restore user', err);
    }
}

/**
 * @param {{id?: string, email?: string, name?: string}} user
 */
export function setUser(user) {
    _user = {
        ..._user,
        ...(user.id != null ? {'user.id': user.id} : {}),
        ...(user.email != null ? {'user.email': user.email} : {}),
        ...(user.name != null ? {'user.name': user.name} : {}),
    };
    _applyToGlobalAttrs();
    try {
        sessionStorage.setItem(USER_KEY, JSON.stringify(_user));
    } catch (_) {}
    diag.debug('setUser', _user);
}

/** @returns {Record<string, string>} */
export function getUser() {
    return {..._user};
}

export function clearUser() {
    _user = {};
    try {
        sessionStorage.removeItem(USER_KEY);
    } catch (_) {}
    setGlobalAttributes({'user.id': undefined, 'user.email': undefined, 'user.name': undefined});
}

// -- helper functions

function _applyToGlobalAttrs() {
    const attrs = {};
    if (_user['user.id']) attrs['user.id'] = _user['user.id'];
    if (_user['user.email']) attrs['user.email'] = _user['user.email'];
    if (_user['user.name']) attrs['user.name'] = _user['user.name'];
    setGlobalAttributes(attrs);
}
