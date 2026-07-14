/**
 * Minimal stand-in for Ext.mixin.Observable.
 * Same on / un / fireEvent surface the real BR libs and views use.
 */
(function () {
    'use strict';

    window.BRP = window.BRP || {};

    BRP.Observable = function () {
        this._listeners = {};
    };

    BRP.Observable.prototype.on = function (eventName, fn, scope) {
        if (!this._listeners) {
            this._listeners = {};
        }
        if (!this._listeners[eventName]) {
            this._listeners[eventName] = [];
        }
        this._listeners[eventName].push({
            fn: fn,
            scope: scope || null
        });
    };

    BRP.Observable.prototype.un = function (eventName, fn, scope) {
        var list = this._listeners && this._listeners[eventName];
        if (!list) {
            return;
        }
        for (var i = list.length - 1; i >= 0; i--) {
            if (list[i].fn === fn && (scope === undefined || list[i].scope === scope)) {
                list.splice(i, 1);
            }
        }
    };

    BRP.Observable.prototype.fireEvent = function (eventName) {
        var list = this._listeners && this._listeners[eventName];
        if (!list || !list.length) {
            return;
        }
        var args = Array.prototype.slice.call(arguments, 1);
        var snapshot = list.slice();
        for (var i = 0; i < snapshot.length; i++) {
            var entry = snapshot[i];
            var handler = typeof entry.fn === 'string' ? entry.scope[entry.fn] : entry.fn;
            try {
                handler.apply(entry.scope || this, args);
            } catch (e) {
                console.error('[Observable] listener error on "' + eventName + '"', e);
            }
        }
    };

    // Mix into an existing object (used by singletons)
    BRP.Observable.mixin = function (target) {
        target._listeners = {};
        target.on = BRP.Observable.prototype.on;
        target.un = BRP.Observable.prototype.un;
        target.fireEvent = BRP.Observable.prototype.fireEvent;
        return target;
    };
})();
