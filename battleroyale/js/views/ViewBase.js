/**
 * Tiny view base — stands in for Ext.Container ownership. Mirrors the
 * project's component-as-owner pattern: every view owns its DOM, its lib
 * subscriptions, and pairs each subscription with removal in destroy().
 */
(function () {
    'use strict';

    function ViewBase() {
        this.el = null;
        this._subs = [];
        this._destroyed = false;
    }

    // subscribe to a BRP.Observable and auto-clean on destroy
    ViewBase.prototype.sub = function (target, eventName, fn) {
        var bound = fn.bind(this);
        target.on(eventName, bound, this);
        this._subs.push({
            target: target,
            eventName: eventName,
            fn: bound
        });
        return bound;
    };

    ViewBase.prototype.destroy = function () {
        this._destroyed = true;
        for (var i = 0; i < this._subs.length; i++) {
            var s = this._subs[i];
            s.target.un(s.eventName, s.fn, this);
        }
        this._subs = [];
        if (this.el && this.el.parentNode) {
            this.el.parentNode.removeChild(this.el);
        }
        this.el = null;
    };

    ViewBase.prototype.q = function (selector) {
        return this.el ? this.el.querySelector(selector) : null;
    };

    ViewBase.prototype.qa = function (selector) {
        return this.el ? Array.prototype.slice.call(this.el.querySelectorAll(selector)) : [];
    };

    BRP.ViewBase = ViewBase;
})();
