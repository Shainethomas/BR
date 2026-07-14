/**
 * BRMath — the ONE movement formula, shared by MockServer (range checks)
 * and BattleRoyaleMemberBase (rendering + client range checks) so server
 * and client always agree. (The real codebase duplicates this formula in
 * BattleRoyaleBase.getTiming and MemberBase._convergenceProgress; here it
 * is extracted.)
 *
 * Travel model (prototype route system):
 *   Each member spawns near their route's first district and travels the
 *   route's waypoints, arriving at Downtown (0,0) at full convergence:
 *     t < 0.5  : spawn → mid district
 *     t >= 0.5 : mid district → (0,0)
 *   t is stepped by BRTRDS and runs over BRTRD scaled by lobby fullness,
 *   counted from the ACTIVE start (ts + wt).
 */
(function () {
    'use strict';

    BRP.BRMath = {

        scaleFactor: function (memberCount, maxPlayers) {
            return Math.max(0.3, Math.sqrt(Math.min(1, memberCount / (maxPlayers || 1))));
        },

        travelDuration: function (memberCount, maxPlayers) {
            var total = $$.getGameConfig('BRTRD', 480) || 480;
            return Math.max(1, Math.floor(total * this.scaleFactor(memberCount, maxPlayers)));
        },

        /**
         * Stepped convergence progress t ∈ [0, 1] from the active-phase start.
         * Returns -1 when travel hasn't begun (now before activeStart).
         */
        progress: function (now, activeStart, memberCount, maxPlayers) {
            if (!activeStart || now < activeStart) {
                return -1;
            }
            var step = $$.getGameConfig('BRTRDS', 20) || 20;
            var travel = this.travelDuration(memberCount, maxPlayers);
            var elapsed = now - activeStart;
            var t = (Math.floor(elapsed / step) * step) / travel;
            return Math.min(1, t);
        },

        routeMidPoint: function (routeId) {
            var route = BRP.Config.ROUTES[routeId];
            if (!route) {
                return {
                    x: 0,
                    y: 0
                };
            }
            var mid = BRP.Config.DISTRICTS[route.path[1]];
            return {
                x: mid ? mid.x : 0,
                y: mid ? mid.y : 0
            };
        },

        /**
         * Position along the member's route for progress t.
         * t <= 0 → spawn; t >= 1 → (0,0).
         */
        positionFor: function (spawnX, spawnY, routeId, t) {
            if (t <= 0) {
                return {
                    x: spawnX,
                    y: spawnY
                };
            }
            if (t >= 1) {
                return {
                    x: 0,
                    y: 0
                };
            }
            var mid = this.routeMidPoint(routeId);
            var x;
            var y;
            if (t < 0.5) {
                var t1 = t * 2;
                x = spawnX + (mid.x - spawnX) * t1;
                y = spawnY + (mid.y - spawnY) * t1;
            } else {
                var t2 = (t - 0.5) * 2;
                x = mid.x * (1 - t2);
                y = mid.y * (1 - t2);
            }
            return {
                x: Math.round(x * 1000) / 1000,
                y: Math.round(y * 1000) / 1000
            };
        },

        distance: function (p1, p2) {
            var dx = p1.x - p2.x;
            var dy = p1.y - p2.y;
            return Math.sqrt(dx * dx + dy * dy);
        }
    };
})();
