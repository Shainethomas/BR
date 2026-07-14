/**
 * Port of MyApp.libs.battleroyale.BattleRoyaleBase — one instance per battle.
 *
 * Config vars are resolved from the BATTLE_ROYALE tier item's C sub-dict in
 * setData() and stored as direct instance properties (wt, tdr, max_health,
 * max_players, min_players, zone_radius) — same as the original.
 *
 * Battle state (info 's'): 'o' open/joinable → 'w' waiting → 'a' active →
 * 'e' ended, '' unknown.
 */
(function () {
    'use strict';

    function BattleRoyaleBase() {
        this._stats = {};
        this._info = {};
        this._members = {};
        this._atomic = {};
        this._tierConf = null;
        this._member_index = {};
        this._member_instances = {};
        this.br_id = null;
        this.ready = false;

        this.wt = 0;
        this.tdr = 0;
        this.max_health = 0;
        this.max_players = 0;
        this.min_players = 0;
        this.zone_radius = 0;
    }

    // map-visual-only spread radius at full convergence (no server counterpart)
    BattleRoyaleBase.prototype.BR_END_RADIUS = 5;

    // ---------------------------------------------------------------------
    // raw accessors
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.stats = function (property, def) {
        var v = this._stats[property];
        return v === undefined ? (def === undefined ? 0 : def) : v;
    };

    BattleRoyaleBase.prototype.getStatus = function () {
        return this._info.s || '';
    };

    BattleRoyaleBase.prototype.info = function (property, def) {
        var v = this._info[property];
        return v === undefined ? def : v;
    };

    BattleRoyaleBase.prototype.atomic = function (property, def) {
        var v = this._atomic[property];
        return v === undefined ? (def === undefined ? 0 : def) : v;
    };

    BattleRoyaleBase.prototype.members = function (uid, property, def) {
        if (uid === undefined) {
            return this._members;
        }
        var m = this._members[uid];
        if (property === undefined) {
            return m;
        }
        if (!m || m[property] === undefined) {
            return def === undefined ? 0 : def;
        }
        return m[property];
    };

    // ---------------------------------------------------------------------
    // members
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getMember = function (uid) {
        return this._member_instances[uid] || null;
    };

    BattleRoyaleBase.prototype.getMyMember = function () {
        return this.getMember(BRP.User.user_id);
    };

    BattleRoyaleBase.prototype.getUserBattleRoyaleInfo = function () {
        var bri = BRP.User.getBattleRoyaleInfo();
        if (bri.br_id !== this.br_id) {
            return {};
        }
        return bri;
    };

    BattleRoyaleBase.prototype.getAllMembers = function () {
        var list = [];
        for (var uid in this._member_instances) {
            list.push(this._member_instances[uid]);
        }
        return list;
    };

    BattleRoyaleBase.prototype.getSurvivorCount = function () {
        var count = 0;
        var all = this.getAllMembers();
        for (var i = 0; i < all.length; i++) {
            if (!all[i].isDead()) {
                count++;
            }
        }
        return count;
    };

    BattleRoyaleBase.prototype.getAliveMembers = function () {
        return this.getAllMembers().filter(function (m) {
            return !m.isDead();
        });
    };

    BattleRoyaleBase.prototype.getMyDeathRank = function () {
        var me = this.getMyMember();
        return me ? me._rank : null;
    };

    // ---------------------------------------------------------------------
    // prize pool / health
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getBasePrizePool = function () {
        if (!this._tierConf || !this._tierConf.OR || !this._tierConf.OR.dbup) {
            return 0;
        }
        return parseInt(this._tierConf.OR.dbup.c, 10) || 0;
    };

    BattleRoyaleBase.prototype.getPrizePool = function () {
        return this.atomic('brpc') + this.getBasePrizePool();
    };

    BattleRoyaleBase.prototype.getCurrentHealth = function () {
        var bri = this.getUserBattleRoyaleInfo();
        var dmg = bri.stats ? parseFloat(bri.stats.dmg) || 0 : 0;
        return Math.max(0, this.max_health - dmg);
    };

    BattleRoyaleBase.prototype.getHealthPercent = function () {
        if (this.max_health <= 0) {
            return 0;
        }
        return (this.getCurrentHealth() / this.max_health) * 100;
    };

    BattleRoyaleBase.prototype.getLevelRange = function () {
        var raw = String((this._tierConf && this._tierConf.C && this._tierConf.C.lvlr) || '').replace(/\s+/g, '');
        var parts = raw.split(/[~-]/);
        return {
            min: parseInt(parts[0], 10) || 1,
            max: parseInt(parts[1], 10) || 99
        };
    };

    // ---------------------------------------------------------------------
    // my state
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.isMyMemberDead = function () {
        var bri = this.getUserBattleRoyaleInfo();
        if (bri.info && bri.info.st !== undefined) {
            return bri.info.st === 'd';
        }
        var me = this.getMyMember();
        return me ? me.isDead() : false;
    };

    BattleRoyaleBase.prototype.getMyEliminatorUid = function () {
        var bri = this.getUserBattleRoyaleInfo();
        if (bri.info && bri.info.elim) {
            return String(bri.info.elim);
        }
        var me = this.getMyMember();
        if (me) {
            return String(me.get('elim') || '');
        }
        return '';
    };

    // ---------------------------------------------------------------------
    // timing (same stepped-cycle math as BattleRoyaleMemberBase — keep in sync)
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getTimeStart = function () {
        return parseInt(this.info('ts', 0), 10) || 0;
    };

    BattleRoyaleBase.prototype.getTimeEnd = function () {
        var ts = this.getTimeStart();
        if (!ts) {
            return 0;
        }
        return ts + this.wt + this.tdr;
    };

    /**
     * Returns { phaseRemaining, cycleIndex, cycleRemaining, converged }.
     * Zone cycles are counted from the ACTIVE start (ts + wt) using the
     * shared BRMath formula so timing UI and position math always agree.
     */
    BattleRoyaleBase.prototype.getTiming = function (now) {
        now = now || BRP.User.now();
        var status = this.getStatus();
        var ts = this.getTimeStart();
        var result = {
            phaseRemaining: 0,
            cycleIndex: 0,
            cycleRemaining: 0,
            converged: false
        };
        if (!ts) {
            return result;
        }
        if (status === 'w') {
            result.phaseRemaining = Math.max(0, ts + this.wt - now);
            return result;
        }
        if (status !== 'a') {
            return result;
        }
        result.phaseRemaining = Math.max(0, this.getTimeEnd() - now);

        var step = $$.getGameConfig('BRTRDS', 20) || 20;
        var travel = BRP.BRMath.travelDuration(this.getMemberCount(), this.max_players);
        var activeStart = ts + this.wt;
        var totalSteps = Math.floor(travel / step);
        var cycleIndex = Math.floor((now - activeStart) / step);
        cycleIndex = Math.min(Math.max(0, cycleIndex), totalSteps);
        result.cycleIndex = cycleIndex;
        result.converged = totalSteps > 0 && cycleIndex >= totalSteps;
        if (now <= activeStart || result.converged) {
            result.cycleRemaining = result.converged ? 0 : step;
        } else {
            result.cycleRemaining = step - ((now - activeStart) % step);
        }
        return result;
    };

    // ---------------------------------------------------------------------
    // target queries
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getNearbyTargets = function (now) {
        var me = this.getMyMember();
        if (!me) {
            return [];
        }
        now = now || BRP.User.now();
        return this.getAliveMembers().filter(function (m) {
            return m.isInZone(me, now);
        });
    };

    BattleRoyaleBase.prototype.getOutOfRangeTargets = function (now) {
        var me = this.getMyMember();
        if (!me) {
            return [];
        }
        now = now || BRP.User.now();
        return this.getAliveMembers().filter(function (m) {
            return !m.isInZone(me, now);
        });
    };

    BattleRoyaleBase.prototype.getEliminatedMembers = function () {
        return this.getAllMembers().filter(function (m) {
            return m.isDead();
        }).sort(function (a, b) {
            return (b.get('dt') || 0) - (a.get('dt') || 0);
        });
    };

    BattleRoyaleBase.prototype.getStandingsMembers = function () {
        return this.getAllMembers().sort(function (a, b) {
            var aDead = a.isDead() ? 1 : 0;
            var bDead = b.isDead() ? 1 : 0;
            if (aDead !== bDead) {
                return aDead - bDead;
            }
            return (a.get('dt') || 0) - (b.get('dt') || 0);
        });
    };

    BattleRoyaleBase.prototype.getLeaderboardMembers = function () {
        return this.getAllMembers().sort(function (a, b) {
            var ar = a.get('rnk') || 999;
            var br = b.get('rnk') || 999;
            return ar - br;
        });
    };

    BattleRoyaleBase.prototype.isUserMember = function (uid) {
        return this.getMember(uid) != null;
    };

    // ---------------------------------------------------------------------
    // identity / meta
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getBattleRoyaleId = function () {
        return this.br_id || null;
    };

    BattleRoyaleBase.prototype.getId = function () {
        return this.getBattleRoyaleId();
    };

    BattleRoyaleBase.prototype.getMemberCount = function () {
        return parseInt(this.stats('mbc'), 10) || 0;
    };

    BattleRoyaleBase.prototype.getWinnerUid = function () {
        var w = this.stats('w');
        if (w) {
            return String(w);
        }
        var all = this.getAllMembers();
        for (var i = 0; i < all.length; i++) {
            if (all[i].get('rnk') === 1) {
                return String(all[i].uid);
            }
        }
        return '';
    };

    BattleRoyaleBase.prototype.getBattleName = function () {
        return this.info('n', 'Battle Royale');
    };

    BattleRoyaleBase.prototype.getThumbUrl = function () {
        return $$.getItemThumb(this._tierConf);
    };

    BattleRoyaleBase.prototype.getTierName = function () {
        return $$.locale(this._tierConf, 'name');
    };

    // ---------------------------------------------------------------------
    // data in / out
    // ---------------------------------------------------------------------

    BattleRoyaleBase.prototype.getData = function () {
        return {
            br_id: this.br_id,
            stats: $$.copy(this._stats),
            info: $$.copy(this._info),
            members: $$.copy(this._members),
            atomic: $$.copy(this._atomic)
        };
    };

    BattleRoyaleBase.prototype.setData = function (data) {
        if (!data) {
            return;
        }
        this.br_id = data.br_id || this.br_id;
        this._stats = data.stats || {};
        this._info = data.info || {};
        this._members = data.members || {};
        this._atomic = data.atomic || this._atomic || {};

        // resolve tier config → direct instance properties
        var tierItem = $$.getItem(this._info.item_id);
        if (tierItem) {
            this._tierConf = tierItem;
            var C = tierItem.C || {};
            this.wt = parseInt(C.wt, 10) || 0;
            this.tdr = parseInt(C.td, 10) || 0;
            this.max_health = parseInt(C.rlh, 10) || 0;
            this.max_players = parseInt(C.mxpc, 10) || 0;
            this.min_players = parseInt(C.mpc, 10) || 0;
            this.zone_radius = parseInt(C.rlzrd, 10) || 0;
        }

        // rebuild member instances
        this._member_index = {};
        var instances = this._member_instances;
        var uid;
        for (uid in this._members) {
            this._member_index[uid] = this._members[uid];
            if (instances[uid]) {
                instances[uid].update(this._members[uid]);
            } else {
                instances[uid] = new BRP.BattleRoyaleMemberBase(this._members[uid], this);
            }
        }
        for (uid in instances) {
            if (!this._members[uid]) {
                delete instances[uid];
            }
        }

        // death ranks: dead members sorted by dt desc → rank 1..n; alive → null
        var dead = [];
        for (uid in instances) {
            if (instances[uid].isDead()) {
                dead.push(instances[uid]);
            } else {
                instances[uid]._rank = null;
            }
        }
        dead.sort(function (a, b) {
            return (b.get('dt') || 0) - (a.get('dt') || 0);
        });
        for (var i = 0; i < dead.length; i++) {
            dead[i]._rank = i + 1;
        }

        this.ready = true;
    };

    BRP.BattleRoyaleBase = BattleRoyaleBase;
})();
