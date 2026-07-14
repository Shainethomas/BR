/**
 * BattleRoyaleRoutePanel — during the 2-minute waiting phase (and while the
 * lobby is still open) the player picks one of 3 travel routes, e.g.
 * Hospital → Midtown → Downtown. The choice sets the spawn district and the
 * waypoints the player travels into the center. Bots get random routes.
 */
(function () {
    'use strict';

    function BattleRoyaleRoutePanel(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._pending = false;
        this.el = $$.el('div', 'BattleRoyaleRoutePanel');
        this.sub(BRP.User, 'TIMER_TICK', this.onTickTimer);
        this.setData(brId);
    }

    BattleRoyaleRoutePanel.prototype = Object.create(BRP.ViewBase.prototype);

    // route picking opens only AFTER the joining phase — during the
    // 2-minute waiting/prep window ('w'), once spawns exist
    BattleRoyaleRoutePanel.prototype._shouldShow = function (br) {
        if (!br || !br.getUserBattleRoyaleInfo().br_id) {
            return false;
        }
        return br.getStatus() === 'w';
    };

    BattleRoyaleRoutePanel.prototype.setData = function (brId) {
        this._brId = brId || this._brId;
        var br = BRP.BattleRoyale.get(this._brId);
        if (!this.el) {
            return;
        }
        if (!this._shouldShow(br)) {
            this.el.classList.add('hidden');
            return;
        }
        this.el.classList.remove('hidden');

        var me = br.getMyMember();
        var myRoute = me ? me.get('rt') : '';
        var routesHtml = '';
        var routeIds = Object.keys(BRP.Config.ROUTES);
        var counts = this._routeCounts(br);

        for (var i = 0; i < routeIds.length; i++) {
            var route = BRP.Config.ROUTES[routeIds[i]];
            var names = [];
            for (var p = 0; p < route.path.length; p++) {
                var district = BRP.Config.DISTRICTS[route.path[p]];
                names.push(district ? district.n : route.path[p]);
            }
            var count = counts[route.id] || 0;
            routesHtml +=
                '<div class="RouteCard' + (myRoute === route.id ? ' selected' : '') + '" data-rt="' + route.id + '">' +
                    '<div class="RouteName">' + route.name + '</div>' +
                    '<div class="RoutePathLabel">' + names.join(' › ') + '</div>' +
                    '<div class="RouteCount' + (count ? '' : ' hidden') + '" data-rt-count="' + route.id + '">' +
                        count + ' PLAYERS</div>' +
                    '<div class="RoutePicked">' + (myRoute === route.id ? '✔ YOUR ROUTE' : 'TAP TO PICK') + '</div>' +
                '</div>';
        }

        this.el.innerHTML =
            '<div class="RoutePanelTitle">⏳ CHOOSE YOUR ROUTE — <span class="RouteCountdown"></span></div>' +
            '<div class="RoutePanelSub">You spawn at the first district and fight your way through to Downtown.</div>' +
            '<div class="RouteCards">' + routesHtml + '</div>';

        var self = this;
        this.qa('.RouteCard').forEach(function (card) {
            card.addEventListener('click', function () {
                self.onTapRouteCard(card.getAttribute('data-rt'));
            });
        });
        this.onTickTimer();
    };

    BattleRoyaleRoutePanel.prototype.onTapRouteCard = function (routeId) {
        if (this._pending) {
            return;
        }
        var br = BRP.BattleRoyale.get(this._brId);
        var me = br && br.getMyMember();
        if (me && me.get('rt') === routeId) {
            return;
        }
        this._pending = true;
        var self = this;
        BRP.Gateway.call('battle_royale.choose_route', {
            br_id: this._brId,
            rt: routeId
        }, function (response) {
            self._pending = false;
            if (response.status === 's') {
                var route = BRP.Config.ROUTES[routeId];
                $$.flier('Route locked in: <b>' + route.name + '</b>', 'pass');
                self.setData();
                var battleView = BRP.App.getBattleView();
                if (battleView) {
                    battleView.setData(self._brId);
                }
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    /** Members per route (assigned at the prep phase). */
    BattleRoyaleRoutePanel.prototype._routeCounts = function (br) {
        var counts = {};
        var all = br.getAllMembers();
        for (var i = 0; i < all.length; i++) {
            var rt = all[i].get('rt');
            if (rt) {
                counts[rt] = (counts[rt] || 0) + 1;
            }
        }
        return counts;
    };

    BattleRoyaleRoutePanel.prototype.onTickTimer = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!this.el || !br) {
            return;
        }
        var node = this.q('.RouteCountdown');
        if (node && br.getStatus() === 'w') {
            node.textContent = $$.formatDuration(br.getTiming().phaseRemaining) + ' TO BATTLE';
        }
        var counts = this._routeCounts(br);
        var self = this;
        this.qa('[data-rt-count]').forEach(function (el) {
            var count = counts[el.getAttribute('data-rt-count')] || 0;
            el.textContent = count + ' PLAYERS';
            el.classList.toggle('hidden', !count);
        });
    };

    BRP.BattleRoyaleRoutePanel = BattleRoyaleRoutePanel;
})();
