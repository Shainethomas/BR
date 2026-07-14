/**
 * Port of MyApp.libs.battleroyale.BattleRoyaleMemberBase — one instance per
 * player per battle.
 *
 * Spawn coordinates parsed once in constructor / update() and clamped to the
 * BATTLE_ROYALE group's rlminc/rlmxc bounds. `_rank` is written externally by
 * BattleRoyaleBase.setData() (null = alive, 1-based = dead).
 *
 * All movement is client-computed: position = spawn * (1 - t) with a stepped
 * convergence t derived from BRTRDS/BRTRD config, scaled by player count.
 * MockServer implements the identical formula for its range checks.
 */
(function () {
    'use strict';

    function BattleRoyaleMemberBase(data, br) {
        this._data = data || {};
        this._br = br;
        this.uid = this._data.uid;
        this._spawnX = 0;
        this._spawnY = 0;
        this._rank = null;
        this._parseSpawn();
    }

    BattleRoyaleMemberBase.prototype.update = function (data) {
        this._data = data || {};
        this.uid = this._data.uid || this.uid;
        this._parseSpawn();
    };

    BattleRoyaleMemberBase.prototype._parseSpawn = function () {
        var group = $$.getGroup('BATTLE_ROYALE');
        var C = (group && group.C) || {};
        var minC = C.rlminc !== undefined ? C.rlminc : 0;
        var maxC = C.rlmxc !== undefined ? C.rlmxc : 100;
        var rawX = this._data.spawn_x !== undefined ? this._data.spawn_x : this._data.x;
        var rawY = this._data.spawn_y !== undefined ? this._data.spawn_y : this._data.y;
        var x = parseFloat(rawX) || 0;
        var y = parseFloat(rawY) || 0;
        this._spawnX = Math.min(maxC, Math.max(minC, x));
        this._spawnY = Math.min(maxC, Math.max(minC, y));
    };

    BattleRoyaleMemberBase.prototype.get = function (key, def) {
        var v = this._data[key];
        return v === undefined ? (def === undefined ? null : def) : v;
    };

    BattleRoyaleMemberBase.prototype.isDead = function () {
        if (this.isMe()) {
            var bri = BRP.User.getBattleRoyaleInfo();
            if (bri.br_id === this._br.br_id && bri.info && bri.info.st !== undefined) {
                return bri.info.st === 'd';
            }
        }
        var st = this._data.status || this._data.st;
        return st === 'd';
    };

    BattleRoyaleMemberBase.prototype.isMe = function () {
        return String(this.uid) === String(BRP.User.user_id);
    };

    BattleRoyaleMemberBase.prototype.getSpawn = function () {
        return {
            x: this._spawnX,
            y: this._spawnY
        };
    };

    BattleRoyaleMemberBase.prototype.getRouteId = function () {
        return this._data.rt || '';
    };

    BattleRoyaleMemberBase.prototype.getRoute = function () {
        return BRP.Config.ROUTES[this.getRouteId()] || null;
    };

    /**
     * Stepped convergence progress t ∈ [0, 1], or -1 when not applicable
     * (battle not active, or member dead). Travel counts from the ACTIVE
     * start (ts + wt) — shared formula in BRMath, identical to MockServer.
     */
    BattleRoyaleMemberBase.prototype._convergenceProgress = function (now) {
        if (this._br.getStatus() !== 'a' || this.isDead()) {
            return -1;
        }
        now = now || BRP.User.now();
        var ts = this._br.getTimeStart();
        if (!ts) {
            return -1;
        }
        var t = BRP.BRMath.progress(now, ts + this._br.wt,
            this._br.getMemberCount(), this._br.max_players);
        return t < 0 ? 0 : t;
    };

    BattleRoyaleMemberBase.prototype.isFullyConverged = function (now) {
        return this._convergenceProgress(now) >= 1;
    };

    /**
     * Authoritative data position — travels the member's route waypoints
     * (spawn district → mid district → Downtown). Matches the server math;
     * used for range checks and distance labels.
     */
    BattleRoyaleMemberBase.prototype.getPosition = function (now) {
        var t = this._convergenceProgress(now);
        if (t < 0) {
            return this.getSpawn();
        }
        return BRP.BRMath.positionFor(this._spawnX, this._spawnY, this.getRouteId(), t);
    };

    /**
     * Map-rendering-only position: converges onto a disk of radius
     * BR_END_RADIUS instead of stacking every dot at the origin.
     * Never use for range logic or labels.
     */
    BattleRoyaleMemberBase.prototype.getVisualPosition = function (now) {
        var t = this._convergenceProgress(now);
        if (t < 0) {
            return this.getSpawn();
        }
        if (t < 1) {
            // route travel already spreads players — render the true position
            return this.getPosition(now);
        }
        // fully converged: project onto a small disk so dots don't stack
        var spawn = this.getSpawn();
        var dist = Math.sqrt(spawn.x * spawn.x + spawn.y * spawn.y);
        if (dist <= 0.001) {
            return {
                x: 0,
                y: 0
            };
        }
        var endRadius = this._br.BR_END_RADIUS;
        return {
            x: (spawn.x / dist) * endRadius,
            y: (spawn.y / dist) * endRadius
        };
    };

    BattleRoyaleMemberBase.prototype.getDistanceTo = function (otherMember, now) {
        if (!otherMember) {
            return 0;
        }
        var p1 = this.getPosition(now);
        var p2 = otherMember.getPosition(now);
        var dx = p1.x - p2.x;
        var dy = p1.y - p2.y;
        return Math.sqrt(dx * dx + dy * dy);
    };

    BattleRoyaleMemberBase.prototype.isInZone = function (myMember, now) {
        if (!myMember || String(myMember.uid) === String(this.uid)) {
            return true;
        }
        var radius = this._br.zone_radius > 0 ? this._br.zone_radius : 10;
        return this.getDistanceTo(myMember, now) <= radius;
    };

    BattleRoyaleMemberBase.prototype.canAttack = function (myMember, now) {
        if (this.isMe() || this.isDead()) {
            return false;
        }
        if (this._data.can_attack === false) {
            return false;
        }
        var status = this._br.getStatus();
        if (status === '' || status === 'o' || status === 'w' || status === 'e') {
            return false;
        }
        return this.isInZone(myMember, now);
    };

    BattleRoyaleMemberBase.prototype.getDistanceLabel = function (myMember, now) {
        if (!myMember || String(myMember.uid) === String(this.uid)) {
            return '';
        }
        var d = this.getDistanceTo(myMember, now);
        return (Math.ceil(d) * 10) + 'm away';
    };

    BRP.BattleRoyaleMemberBase = BattleRoyaleMemberBase;
})();
