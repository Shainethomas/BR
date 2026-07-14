/**
 * Mock of MyApp.libs.User — only the surface the BR feature touches:
 *   - user_id, name, level
 *   - now()                     server-synced clock (here: local)
 *   - info('bri')               per-battle player state, written ONLY by
 *                               "server" pushes (MockServer → _lui), never
 *                               by client code — same contract as the game
 *   - getBattleRoyaleInfo()
 *   - info('eco') / getEco()    meta profile (health/cash/diamonds/level/xp),
 *                               same server-push-only contract as 'bri' —
 *                               has nothing to do with in-battle Royal Health
 *   - atomic('brrwd')           reward badge counter
 *   - TIMER_TICK                1s heartbeat every view timer hangs off
 */
(function () {
    'use strict';

    var User = {

        user_id: 'u_me',
        _info: {},          // { bri: {...} }
        _atomic: {},        // { brrwd: n }
        _tickInterval: null,

        init: function () {
            var self = this;
            this._tickInterval = setInterval(function () {
                self.fireEvent('TIMER_TICK');
            }, 1000);
        },

        now: function () {
            return Math.floor(Date.now() / 1000);
        },

        info: function (key, def) {
            var v = this._info[key];
            return v === undefined ? def : v;
        },

        atomic: function (key, def) {
            var v = this._atomic[key];
            return v === undefined ? (def === undefined ? 0 : def) : v;
        },

        getBattleRoyaleInfo: function () {
            return this.info('bri') || {};
        },

        getEco: function () {
            return this.info('eco') || {};
        },

        getName: function () {
            return 'Marco';
        },

        getLevel: function () {
            return this.getEco().level || 1;
        },

        // ---- server push channel (mirrors the _lui / atomic_updates envelope) ----

        applyLocalUserInfo: function (lui) {
            if (!lui) {
                return;
            }
            for (var key in lui) {
                this._info[key] = lui[key];
            }
            this.fireEvent('USER_INFO_UPDATE', lui);
        },

        applyAtomicUpdates: function (updates) {
            if (!updates) {
                return;
            }
            for (var key in updates) {
                this._atomic[key] = updates[key];
            }
            this.fireEvent('USER_ATOMIC_UPDATE', updates);
        }
    };

    BRP.Observable.mixin(User);
    BRP.User = User;
})();
