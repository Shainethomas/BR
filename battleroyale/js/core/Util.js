/**
 * Mock of MyApp.libs.Util ($$) — only the helpers the BR feature uses.
 */
(function () {
    'use strict';

    var Util = {

        // ---- config accessors (mirror real signatures) ----

        getGameConfig: function (key, def) {
            var v = BRP.Config.GAME_CONFIG[key];
            return v === undefined ? def : v;
        },

        getGroup: function (groupName) {
            return BRP.Config.GROUPS[groupName] || null;
        },

        getGroupItem: function (groupName, itemName) {
            var group = BRP.Config.GROUPS[groupName];
            if (!group || !group.items) {
                return null;
            }
            return group.items[itemName] || null;
        },

        // In the real game item_id resolves through $$.getItem(); here tier
        // item ids ARE the group item names.
        getItem: function (itemId) {
            var groups = BRP.Config.GROUPS;
            for (var g in groups) {
                if (groups[g].items && groups[g].items[itemId]) {
                    return groups[g].items[itemId];
                }
            }
            return null;
        },

        locale: function (item, key) {
            if (!item) {
                return '';
            }
            if (item.LEN && item.LEN[key]) {
                return item.LEN[key];
            }
            return item[key] || '';
        },

        getItemThumb: function (item) {
            return (item && item.C && item.C.thumb) || '';
        },

        // ---- generic helpers ----

        copy: function (obj) {
            return obj === undefined ? obj : JSON.parse(JSON.stringify(obj));
        },

        rand: function (min, max) {
            return Math.floor(Math.random() * (max - min + 1)) + min;
        },

        formatNumber: function (n) {
            n = parseInt(n, 10) || 0;
            return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        },

        formatCash: function (n) {
            return '$' + this.formatNumber(n);
        },

        // Pure regen projection for the meta Health stat (distinct from in-battle
        // Royal Health). Reused by MockServer (settles + persists) and by views
        // (client-side ticking projection, no network round trip) so the math
        // for "how much health right now" lives in exactly one place.
        calcHealthRegen: function (eco, now) {
            if (eco.health >= eco.maxHealth) {
                return {
                    health: eco.maxHealth,
                    lastRegenTs: now
                };
            }
            var step = BRP.Config.ECONOMY.HEALTH_REGEN_SECONDS;
            var gained = Math.floor((now - eco.lastRegenTs) / step);
            var health = Math.min(eco.maxHealth, eco.health + gained);
            var consumedGain = health - eco.health;
            return {
                health: health,
                lastRegenTs: eco.lastRegenTs + consumedGain * step
            };
        },

        // m:ss (or h:mm:ss above one hour)
        formatDuration: function (seconds) {
            seconds = Math.max(0, Math.floor(seconds));
            var h = Math.floor(seconds / 3600);
            var m = Math.floor((seconds % 3600) / 60);
            var s = seconds % 60;
            var pad = function (v) {
                return (v < 10 ? '0' : '') + v;
            };
            if (h > 0) {
                return h + ':' + pad(m) + ':' + pad(s);
            }
            return m + ':' + pad(s);
        },

        escapeHtml: function (str) {
            return String(str == null ? '' : str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        },

        // ---- fliers (top-of-screen toasts, mirrors $$.flier) ----

        _flierQueue: [],
        _flierBusy: false,

        flier: function (msg, type) {
            this._flierQueue.push({
                msg: msg,
                type: type || 'info'
            });
            this._flushFliers();
        },

        _flushFliers: function () {
            if (this._flierBusy || !this._flierQueue.length) {
                return;
            }
            this._flierBusy = true;
            var entry = this._flierQueue.shift();
            var node = document.createElement('div');
            node.className = 'GlobalFlier flier-' + entry.type;
            node.innerHTML = entry.msg;
            document.body.appendChild(node);
            var self = this;
            requestAnimationFrame(function () {
                node.classList.add('show');
            });
            setTimeout(function () {
                node.classList.remove('show');
                setTimeout(function () {
                    if (node.parentNode) {
                        node.parentNode.removeChild(node);
                    }
                    self._flierBusy = false;
                    self._flushFliers();
                }, 350);
            }, 2200);
        },

        // ---- confirm dialog (mirrors $$.confirm signature: btnIndex 1 = cancel, 2 = confirm) ----

        confirm: function (title, message, callback, labels) {
            labels = labels || ['Cancel', 'OK'];
            var overlay = document.createElement('div');
            overlay.className = 'ConfirmOverlay';
            overlay.innerHTML =
                '<div class="ConfirmBox">' +
                    '<div class="ConfirmTitle">' + this.escapeHtml(title) + '</div>' +
                    '<div class="ConfirmMessage">' + this.escapeHtml(message) + '</div>' +
                    '<div class="ConfirmButtons">' +
                        '<button class="BtnCancel">' + this.escapeHtml(labels[0]) + '</button>' +
                        '<button class="BtnConfirm">' + this.escapeHtml(labels[1]) + '</button>' +
                    '</div>' +
                '</div>';
            document.body.appendChild(overlay);
            var close = function (btnIndex) {
                overlay.parentNode.removeChild(overlay);
                if (callback) {
                    callback(btnIndex);
                }
            };
            overlay.querySelector('.BtnCancel').addEventListener('click', function () {
                close(1);
            });
            overlay.querySelector('.BtnConfirm').addEventListener('click', function () {
                close(2);
            });
        },

        // ---- DOM helper for views ----

        el: function (tag, cls, html) {
            var node = document.createElement(tag);
            if (cls) {
                node.className = cls;
            }
            if (html !== undefined) {
                node.innerHTML = html;
            }
            return node;
        }
    };

    window.$$ = Util;
    BRP.Util = Util;
})();
