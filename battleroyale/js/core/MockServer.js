/**
 * MockServer — replaces the entire game server for the Battle Royale feature.
 *
 * v2 additions:
 *   - PERSISTENCE: full state (battles, bots, bri, rewards) saved to
 *     localStorage every tick and restored on boot, with a catch-up pass
 *     that fast-forwards battles that progressed while the tab was closed
 *   - RESCHEDULING: an event that reaches its join deadline WITHOUT the
 *     player reschedules itself — same name, incremented counter
 *     ("Downtown Bloodbath #2") — until the player joins. When a battle
 *     ends, a successor event (counter + 1) is scheduled automatically.
 *   - ROUTES: at the waiting phase every member picks (or is assigned) one
 *     of 3 travel routes; spawn is near the route's first district and
 *     movement follows the waypoints (BRMath) into Downtown.
 *   - DIFFICULTY: tier C.bpm scales bot damage against the player, tier
 *     C.baggro scales how often bots target the player (easy = nerfed
 *     bots, hard = they hunt you down).
 *
 * Pushes reach the client exactly like the real transport:
 *   - HTTP responses carry `_br` / `_brupdates` / `_lui` / `bratk`
 *   - fires 'ROOM_UPDATE'  → mirrors Socket.ON_SOCKET_ROOM_UPDATE
 *   - fires 'USER_UPDATE'  → mirrors Socket.ON_SOCKET_USER_UPDATE
 */
(function () {
    'use strict';

    var STORAGE_KEY = 'brproto_state_v3';

    var BOT_FIRST = ['Vinnie', 'Sal', 'Rocco', 'Lucky', 'Frankie', 'Tony', 'Joey', 'Paulie', 'Nico', 'Marco',
        'Carlo', 'Dino', 'Enzo', 'Gino', 'Aldo', 'Bruno', 'Cesare', 'Dante', 'Emilio', 'Fabio',
        'Giorgio', 'Hugo', 'Ivan', 'Jimmy', 'Knuckles', 'Lorenzo', 'Mickey', 'Nunzio', 'Otto', 'Primo',
        'Quinn', 'Ricco', 'Sonny', 'Turk', 'Ugo', 'Vito', 'Waxey', 'Xavi', 'Yuri', 'Zeno',
        'Ace', 'Blade', 'Cash', 'Dice', 'Edge', 'Fingers', 'Ghost', 'Hawk', 'Iron', 'Jack'];
    var BOT_LAST = ['the Blade', 'Two-Guns', 'Corleone', 'Moretti', 'Falcone', 'the Bull', 'Marino', 'Greco',
        'the Shark', 'Romano', 'Costa', 'the Wolf', 'Bianchi', 'Ricci', 'the Ghost', 'Russo',
        'Colombo', 'the Fixer', 'Gallo', 'De Luca', 'Mancini', 'the Snake', 'Villa', 'Ferrara',
        'the Hammer', 'Lombardi', 'Barone', 'the Rat', 'Santoro', 'Vitale'];

    var MockServer = {

        _battles: {},
        _botMeta: {},          // brId → { uid: { nextAtk } }
        _bri: null,
        _eco: null,            // { cash, diamonds, health, maxHealth, level, xp, lastRegenTs }
        _rewards: [],
        _rewardSeq: 1,
        _battleSeq: 1,
        _loop: null,

        // ------------------------------------------------------------------
        // boot / persistence
        // ------------------------------------------------------------------

        init: function () {
            var restored = this._restore();
            if (!restored) {
                var now = this.now();
                this._createBattle('Downtown Bloodbath', 'br_tier_street', now + BRP.Config.JOIN_WINDOW, 1);
                this._createBattle('Boss League Carnage', 'br_tier_boss', now + BRP.Config.JOIN_WINDOW + 60, 1);
            }
            if (!this._eco) {
                this._seedEco();
            }
            this._seedUser();

            var self = this;
            this._loop = setInterval(function () {
                self._tick(self.now());
                self._save();
            }, 1000);
        },

        reset: function () {
            try {
                localStorage.removeItem(STORAGE_KEY);
            } catch (e) { }
            location.reload();
        },

        now: function () {
            return Math.floor(Date.now() / 1000);
        },

        _save: function () {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({
                    v: 3,
                    savedAt: this.now(),
                    battles: this._battles,
                    botMeta: this._botMeta,
                    bri: this._bri,
                    eco: this._eco,
                    rewards: this._rewards,
                    rewardSeq: this._rewardSeq,
                    battleSeq: this._battleSeq
                }));
            } catch (e) { }
        },

        _restore: function () {
            var raw;
            try {
                raw = localStorage.getItem(STORAGE_KEY);
            } catch (e) {
                return false;
            }
            if (!raw) {
                return false;
            }
            var state;
            try {
                state = JSON.parse(raw);
            } catch (e) {
                return false;
            }
            if (!state || state.v !== 3 || !state.battles) {
                return false;
            }
            this._battles = state.battles;
            this._botMeta = state.botMeta || {};
            this._bri = state.bri || null;
            this._eco = state.eco || null;
            this._rewards = state.rewards || [];
            this._rewardSeq = state.rewardSeq || 1;
            this._battleSeq = state.battleSeq || 1;
            this._catchUp(state.savedAt || this.now());
            return true;
        },

        /** Fast-forward battles that progressed while the tab was closed. */
        _catchUp: function (savedAt) {
            var now = this.now();
            if (now <= savedAt) {
                return;
            }
            for (var brId in this._battles) {
                var battle = this._battles[brId];
                var guard = 0;
                while (guard++ < 20) {
                    var s = battle.info.s;
                    var conf = this._tierConf(battle);
                    if (s === 'o') {
                        if (now < battle.info.ts) {
                            break;
                        }
                        if (battle.members[BRP.User.user_id]) {
                            this._startWaiting(battle, battle.info.ts);
                        } else {
                            // missed windows collapse into one reschedule
                            var missed = Math.floor((now - battle.info.ts) / BRP.Config.RESCHEDULE_WINDOW) + 1;
                            battle.info.cnt = (battle.info.cnt || 1) + missed;
                            battle.info.ts = now + BRP.Config.RESCHEDULE_WINDOW;
                            battle.info.n = this._battleName(battle);
                            break;
                        }
                    } else if (s === 'w') {
                        if (now < battle.info.ts + conf.wt) {
                            break;
                        }
                        this._startActive(battle, battle.info.ts + conf.wt);
                    } else if (s === 'a') {
                        var end = battle.info.ts + conf.wt + conf.td;
                        var simFrom = Math.max(savedAt, battle.info.ts + conf.wt);
                        var simTo = Math.min(now, end + 1);
                        for (var t = simFrom; t <= simTo && battle.info.s === 'a'; t++) {
                            this._tickActive(battle, t);
                        }
                        break;
                    } else {
                        break;
                    }
                }
            }
        },

        _seedEco: function () {
            var cfg = BRP.Config.ECONOMY;
            this._eco = {
                cash: cfg.STARTING_CASH,
                diamonds: cfg.STARTING_DIAMONDS,
                health: cfg.MAX_HEALTH,
                maxHealth: cfg.MAX_HEALTH,
                level: 1,
                xp: 0,
                lastRegenTs: this.now()
            };
        },

        _settleHealth: function (now) {
            var regen = $$.calcHealthRegen(this._eco, now);
            this._eco.health = regen.health;
            this._eco.lastRegenTs = regen.lastRegenTs;
        },

        /** Adds XP, rolling through as many level-ups as the amount covers.
         *  Each level-up grants a free Diamond bonus + a full Health refill —
         *  the non-monetary trickle that keeps Diamonds from being pure-IAP. */
        _grantXp: function (amount) {
            var cfg = BRP.Config.ECONOMY;
            var eco = this._eco;
            eco.xp += amount;
            var leveled = false;
            var need = cfg.XP_BASE + (eco.level - 1) * cfg.XP_STEP;
            while (eco.xp >= need) {
                eco.xp -= need;
                eco.level++;
                eco.diamonds += cfg.LEVEL_UP_DIAMOND_BONUS;
                eco.health = eco.maxHealth;
                eco.lastRegenTs = this.now();
                leveled = true;
                need = cfg.XP_BASE + (eco.level - 1) * cfg.XP_STEP;
            }
            return leveled;
        },

        _pushEco: function () {
            this._pushUser({
                _lui: {
                    eco: $$.copy(this._eco)
                }
            });
        },

        _seedUser: function () {
            this._settleHealth(this.now());
            BRP.User.applyLocalUserInfo({
                bri: this._bri ? $$.copy(this._bri) : {},
                eco: $$.copy(this._eco)
            });
            BRP.User.applyAtomicUpdates({
                brrwd: this._uncollectedCount()
            });
        },

        // ------------------------------------------------------------------
        // battles
        // ------------------------------------------------------------------

        _createBattle: function (baseName, tierId, ts, cnt) {
            var brId = 'br_' + (1000 + this._battleSeq++);
            this._battles[brId] = {
                br_id: brId,
                info: {
                    br_id: brId,
                    s: 'o',
                    ts: ts,
                    base_n: baseName,
                    cnt: cnt || 1,
                    n: '',
                    item_id: tierId,
                    sock_token: 'room_' + brId
                },
                stats: {
                    mbc: 0,
                    w: ''
                },
                members: {},
                atomic: {
                    brpc: 0,
                    bralc: 0
                }
            };
            var battle = this._battles[brId];
            battle.info.n = this._battleName(battle);
            this._botMeta[brId] = {};
            return battle;
        },

        _battleName: function (battle) {
            var cnt = battle.info.cnt || 1;
            return battle.info.base_n + (cnt > 1 ? ' #' + cnt : '');
        },

        _tierConf: function (battle) {
            return $$.getGroupItem('BATTLE_ROYALE', battle.info.item_id).C;
        },

        // ------------------------------------------------------------------
        // simulation loop
        // ------------------------------------------------------------------

        _tick: function (now) {
            for (var brId in this._battles) {
                var battle = this._battles[brId];
                var s = battle.info.s;
                if (s === 'o') {
                    this._tickOpen(battle, now);
                } else if (s === 'w') {
                    this._tickWaiting(battle, now);
                } else if (s === 'a') {
                    this._tickActive(battle, now);
                }
            }
        },

        // --- open: stream bots in; at ts either start (user joined) or reschedule ---

        _tickOpen: function (battle, now) {
            var conf = this._tierConf(battle);
            var botCap = conf.mxpc - 1;
            var botCount = this._botCount(battle);
            var timeLeft = battle.info.ts - now;

            if (botCount < botCap && timeLeft > 3) {
                var needed = botCap - botCount;
                var perSec = Math.max(1, Math.ceil(needed / Math.max(1, timeLeft - 3)));
                var add = Math.min(needed, Math.random() < 0.8 ? $$.rand(1, perSec + 1) : 0);
                var joined = [];
                for (var i = 0; i < add; i++) {
                    joined.push(this._addBot(battle, now));
                }
                if (joined.length) {
                    this._emitRoom(battle, 'brj', {
                        names: joined
                    }, [this._statsDelta(battle)]);
                }
            }

            if (now >= battle.info.ts) {
                if (battle.members[BRP.User.user_id]) {
                    this._startWaiting(battle, now);
                } else {
                    this._reschedule(battle, now);
                }
            }
        },

        /** The player didn't join in time → same event, counter + 1, new ts. */
        _reschedule: function (battle, now) {
            battle.info.cnt = (battle.info.cnt || 1) + 1;
            battle.info.ts = now + BRP.Config.RESCHEDULE_WINDOW;
            battle.info.n = this._battleName(battle);
            this._emitRoom(battle, 'br_reschedule', {
                br_id: battle.br_id,
                n: battle.info.n
            }, [this._fullDelta(battle)]);
        },

        _botCount: function (battle) {
            var c = 0;
            for (var uid in battle.members) {
                if (uid !== BRP.User.user_id) {
                    c++;
                }
            }
            return c;
        },

        _addBot: function (battle, now) {
            var idx = Object.keys(battle.members).length + $$.rand(0, 999);
            var uid = battle.br_id + '_b' + idx;
            while (battle.members[uid]) {
                uid += 'x';
            }
            var conf = this._tierConf(battle);
            var range = this._levelRange(conf.lvlr);
            var name = BOT_FIRST[$$.rand(0, BOT_FIRST.length - 1)] + ' ' + BOT_LAST[$$.rand(0, BOT_LAST.length - 1)];
            battle.members[uid] = {
                uid: uid,
                n: name,
                lvl: $$.rand(range.min, range.max),
                t: now,
                st: 'a',
                rt: '',
                dmg: 0,
                kc: 0,
                ac: 0,
                dt: 0,
                elim: '',
                rnk: 0,
                can_attack: true
            };
            this._botMeta[battle.br_id][uid] = {
                nextAtk: 0
            };
            battle.stats.mbc = Object.keys(battle.members).length;
            battle.atomic.brpc += 5000;
            return name;
        },

        _levelRange: function (lvlr) {
            var parts = String(lvlr || '1~99').replace(/\s+/g, '').split(/[~-]/);
            return {
                min: parseInt(parts[0], 10) || 1,
                max: parseInt(parts[1], 10) || 99
            };
        },

        // --- 'w' waiting (2 min): routes picked, spawns assigned ---

        _routeIds: function () {
            return Object.keys(BRP.Config.ROUTES);
        },

        _spawnForRoute: function (routeId) {
            var route = BRP.Config.ROUTES[routeId];
            var start = BRP.Config.DISTRICTS[route.path[0]];
            var clampTo = function (v) {
                return Math.max(-48, Math.min(48, v));
            };
            return {
                x: Math.round(clampTo(start.x + $$.rand(-60, 60) / 10) * 1000) / 1000,
                y: Math.round(clampTo(start.y + $$.rand(-60, 60) / 10) * 1000) / 1000
            };
        },

        _assignRouteAndSpawn: function (member, routeId) {
            var routes = this._routeIds();
            member.rt = routeId || member.rt || routes[$$.rand(0, routes.length - 1)];
            var spawn = this._spawnForRoute(member.rt);
            member.spawn_x = spawn.x;
            member.spawn_y = spawn.y;
        },

        _startWaiting: function (battle, now) {
            battle.info.s = 'w';
            battle.info.ts = Math.min(battle.info.ts, now);

            // guarantee a full 100-player lobby before spawns are assigned
            var conf = this._tierConf(battle);
            var botCap = conf.mxpc - (battle.members[BRP.User.user_id] ? 1 : 0);
            while (this._botCount(battle) < botCap) {
                this._addBot(battle, now);
            }

            // bots are round-robined across the 3 routes so every path gets an
            // even ~33 players; the player keeps whatever route they picked
            var routes = this._routeIds();
            var botIdx = 0;
            for (var uid in battle.members) {
                var member = battle.members[uid];
                if (uid === BRP.User.user_id) {
                    this._assignRouteAndSpawn(member, member.rt);
                } else {
                    member.rt = routes[botIdx % routes.length];
                    botIdx++;
                    this._assignRouteAndSpawn(member, member.rt);
                }
            }
            battle.atomic.bralc = battle.stats.mbc;

            if (this._bri && this._bri.br_id === battle.br_id) {
                this._bri.info.rt = battle.members[BRP.User.user_id].rt;
            }
            this._emitRoom(battle, 'br_prep', {
                br_id: battle.br_id
            }, [this._fullDelta(battle)]);
            this._pushUserBattleState(battle);
        },

        _tickWaiting: function (battle, now) {
            var conf = this._tierConf(battle);
            if (now >= battle.info.ts + conf.wt) {
                this._startActive(battle, battle.info.ts + conf.wt);
            }
        },

        _startActive: function (battle, now) {
            battle.info.s = 'a';
            var meta = this._botMeta[battle.br_id];
            for (var uid in meta) {
                meta[uid].nextAtk = now + $$.rand(5, 85);
            }
            this._emitRoom(battle, 'br_start', {
                br_id: battle.br_id
            }, [this._fullDelta(battle)]);
            this._pushUserBattleState(battle);
        },

        // --- 'a' active (10 min): bot combat + end conditions ---

        _tickActive: function (battle, now) {
            var conf = this._tierConf(battle);
            var meta = this._botMeta[battle.br_id];
            var converged = this._isConverged(battle, now);
            var changed = {};
            var kills = [];

            for (var uid in meta) {
                var bot = battle.members[uid];
                if (!bot || bot.st === 'd' || meta[uid].nextAtk > now) {
                    continue;
                }
                // endgame: everyone converged → fights resolve fast
                meta[uid].nextAtk = now + (converged ? $$.rand(12, 25) : $$.rand(45, 85));
                var target = this._pickTarget(battle, bot, now);
                if (!target) {
                    meta[uid].nextAtk = now + $$.rand(8, 15);
                    continue;
                }
                var result = this._resolveHit(battle, bot, target, now);
                changed[bot.uid] = true;
                changed[target.uid] = true;
                if (result.killed) {
                    kills.push({
                        a: {
                            uid: bot.uid,
                            n: bot.n
                        },
                        d: {
                            uid: target.uid,
                            n: target.n
                        }
                    });
                }
                if (this._aliveCount(battle) <= 1) {
                    break;
                }
            }

            var uids = Object.keys(changed);
            if (uids.length) {
                var delta = this._deltaForMembers(battle, uids);
                if (kills.length) {
                    for (var i = 0; i < kills.length; i++) {
                        this._emitRoom(battle, 'br_atk', {
                            bratk: {
                                br_id: battle.br_id,
                                a: kills[i].a,
                                d: kills[i].d,
                                k: 1
                            }
                        }, i === 0 ? [delta] : null);
                    }
                } else {
                    this._emitRoom(battle, 'br_atk_tick', null, [delta]);
                }
            }

            if (this._aliveCount(battle) <= 1 || now >= battle.info.ts + conf.wt + conf.td) {
                this._endBattle(battle, now);
            }
        },

        _aliveCount: function (battle) {
            var c = 0;
            for (var uid in battle.members) {
                if (battle.members[uid].st !== 'd') {
                    c++;
                }
            }
            return c;
        },

        _progress: function (battle, now) {
            var conf = this._tierConf(battle);
            return BRP.BRMath.progress(now, battle.info.ts + conf.wt, battle.stats.mbc, conf.mxpc);
        },

        _isConverged: function (battle, now) {
            return this._progress(battle, now) >= 1;
        },

        _positionOf: function (battle, member, now) {
            if (battle.info.s !== 'a' || member.st === 'd') {
                return {
                    x: member.spawn_x || 0,
                    y: member.spawn_y || 0
                };
            }
            var t = this._progress(battle, now);
            return BRP.BRMath.positionFor(member.spawn_x || 0, member.spawn_y || 0, member.rt, Math.max(0, t));
        },

        _inRange: function (battle, m1, m2, now) {
            var conf = this._tierConf(battle);
            var radius = conf.rlzrd > 0 ? conf.rlzrd : 10;
            return BRP.BRMath.distance(
                this._positionOf(battle, m1, now),
                this._positionOf(battle, m2, now)
            ) <= radius;
        },

        _pickTarget: function (battle, attacker, now) {
            var conf = this._tierConf(battle);
            var candidates = [];
            for (var uid in battle.members) {
                var m = battle.members[uid];
                if (uid === attacker.uid || m.st === 'd') {
                    continue;
                }
                // difficulty: bots mostly ignore the player in easy events
                if (uid === BRP.User.user_id && Math.random() > (conf.baggro || 1)) {
                    continue;
                }
                if (this._inRange(battle, attacker, m, now)) {
                    candidates.push(m);
                }
            }
            if (!candidates.length) {
                return null;
            }
            return candidates[$$.rand(0, candidates.length - 1)];
        },

        _resolveHit: function (battle, attacker, target, now) {
            var conf = this._tierConf(battle);
            var dmg = $$.rand(8, 18);
            if (attacker.uid === BRP.User.user_id) {
                dmg = $$.rand(12, 22);
            }
            dmg = Math.round(dmg * (1 + this._boostPct(attacker.uid, 'rlab', now) / 100));
            dmg = Math.round(dmg * (1 - this._boostPct(target.uid, 'rldb', now) / 100));
            // difficulty: bot damage vs the player is scaled by the tier
            if (target.uid === BRP.User.user_id && attacker.uid !== BRP.User.user_id) {
                dmg = Math.round(dmg * (conf.bpm !== undefined ? conf.bpm : 1));
            }
            dmg = Math.max(1, dmg);

            target.dmg = (target.dmg || 0) + dmg;
            attacker.ac = (attacker.ac || 0) + 1;

            var killed = false;
            if (target.dmg >= conf.rlh && target.st !== 'd') {
                target.st = 'd';
                target.dt = now;
                target.elim = attacker.uid;
                attacker.kc = (attacker.kc || 0) + 1;
                battle.atomic.bralc = this._aliveCount(battle);
                killed = true;
            }

            if (this._bri && this._bri.br_id === battle.br_id) {
                var me = BRP.User.user_id;
                if (target.uid === me) {
                    this._bri.stats.dmg = target.dmg;
                    if (killed) {
                        this._bri.info.st = 'd';
                        this._bri.info.elim = attacker.uid;
                    }
                    this._pushUser({
                        a: 'ingamepush',
                        d: {
                            n: {
                                t: 'bratk'
                            }
                        },
                        _lui: {
                            bri: $$.copy(this._bri)
                        }
                    });
                } else if (attacker.uid === me) {
                    this._bri.stats.ac = attacker.ac;
                    this._bri.stats.kc = attacker.kc;
                }
            }
            return {
                killed: killed,
                dmg: dmg
            };
        },

        _boostPct: function (uid, key, now) {
            if (uid !== BRP.User.user_id || !this._bri) {
                return 0;
            }
            var boost = this._bri.info.active_boost;
            if (!boost || boost.end_ts <= now) {
                return 0;
            }
            return boost[key] || 0;
        },

        // --- end of battle + successor event ---

        _endBattle: function (battle, now) {
            battle.info.s = 'e';

            var alive = [];
            var dead = [];
            for (var uid in battle.members) {
                var m = battle.members[uid];
                if (m.st === 'd') {
                    dead.push(m);
                } else {
                    alive.push(m);
                }
            }
            alive.sort(function (a, b) {
                return (a.dmg || 0) - (b.dmg || 0);
            });
            dead.sort(function (a, b) {
                return (b.dt || 0) - (a.dt || 0);
            });
            var ranked = alive.concat(dead);
            for (var i = 0; i < ranked.length; i++) {
                ranked[i].rnk = i + 1;
            }
            battle.stats.w = ranked.length ? String(ranked[0].uid) : '';
            battle.atomic.bralc = alive.length;

            this._emitRoom(battle, 'br_end', {
                br_id: battle.br_id,
                w: battle.stats.w
            }, [this._fullDelta(battle)]);

            var me = battle.members[BRP.User.user_id];
            if (me) {
                var xpGain = (me.rnk === 1 ? 100 : me.rnk <= 3 ? 60 : me.rnk <= 10 ? 30 : 10) + (me.kc || 0) * 5;
                this._grantXp(xpGain);
                this._pushEco();

                var pool = battle.atomic.brpc + this._basePool(battle);
                var cut = me.rnk === 1 ? 0.5 : me.rnk === 2 ? 0.25 : me.rnk === 3 ? 0.1 : 0.01;
                this._rewards.unshift({
                    k: 'rw_' + (this._rewardSeq++),
                    _c: 0,
                    n: {
                        t: 'br_win',
                        br_id: battle.br_id,
                        br_n: battle.info.n,
                        rnk: me.rnk,
                        kc: me.kc,
                        ac: me.ac,
                        winner_uid: battle.stats.w,
                        dbup: {
                            c: Math.round(pool * cut)
                        },
                        ts: now
                    }
                });
                BRP.User.applyAtomicUpdates({
                    brrwd: this._uncollectedCount()
                });
                this._pushUserBattleState(battle);
            }

            // schedule the next run of this event: same name, counter + 1
            this._createBattle(
                battle.info.base_n,
                battle.info.item_id,
                now + BRP.Config.NEXT_EVENT_DELAY,
                (battle.info.cnt || 1) + 1
            );
        },

        _basePool: function (battle) {
            var tier = $$.getGroupItem('BATTLE_ROYALE', battle.info.item_id);
            return parseInt(tier.OR.dbup.c, 10) || 0;
        },

        _uncollectedCount: function () {
            var c = 0;
            for (var i = 0; i < this._rewards.length; i++) {
                if (!this._rewards[i]._c) {
                    c++;
                }
            }
            return c;
        },

        // ------------------------------------------------------------------
        // push plumbing (mirrors socket envelopes)
        // ------------------------------------------------------------------

        _emitRoom: function (battle, notifType, payload, deltas) {
            var eventData = {
                ty: 'battle_royale_events',
                to: battle.br_id,
                nfo: {
                    n: Object.assign({
                        t: notifType
                    }, payload || {})
                }
            };
            if (deltas && deltas.length) {
                eventData._brupdates = {};
                eventData._brupdates[battle.br_id] = deltas[0];
            }
            this.fireEvent('ROOM_UPDATE', eventData);
        },

        _pushUser: function (response) {
            this.fireEvent('USER_UPDATE', response);
        },

        _pushUserBattleState: function (battle) {
            if (this._bri && this._bri.br_id === battle.br_id) {
                this._pushUser({
                    _lui: {
                        bri: $$.copy(this._bri)
                    }
                });
            }
        },

        _fullDelta: function (battle) {
            return {
                info: $$.copy(battle.info),
                stats: $$.copy(battle.stats),
                atomic: $$.copy(battle.atomic),
                members: $$.copy(battle.members)
            };
        },

        _deltaForMembers: function (battle, uids) {
            var members = {};
            for (var i = 0; i < uids.length; i++) {
                members[uids[i]] = $$.copy(battle.members[uids[i]]);
            }
            return {
                stats: $$.copy(battle.stats),
                atomic: $$.copy(battle.atomic),
                members: members
            };
        },

        _statsDelta: function (battle) {
            return {
                stats: $$.copy(battle.stats),
                atomic: $$.copy(battle.atomic)
            };
        },

        // ------------------------------------------------------------------
        // API — battle_royale.* endpoints + attack.do_attack + feed.*
        // ------------------------------------------------------------------

        api: function (cmd, params) {
            var handler = this._api[cmd];
            if (!handler) {
                return {
                    status: 'f',
                    err: 'unknown_cmd'
                };
            }
            var response = handler.call(this, params || {});
            this._save();
            return response;
        },

        _api: {

            'battle_royale.get': function (params) {
                var battle = this._battles[params.br_id];
                if (!battle) {
                    return {
                        status: 'f',
                        err: 'brnf'
                    };
                }
                return {
                    status: 's',
                    _br: [$$.copy(battle)],
                    _lui: {
                        bri: this._bri ? $$.copy(this._bri) : {}
                    }
                };
            },

            'battle_royale.get_list': function (params) {
                var list = [];
                for (var brId in this._battles) {
                    var b = this._battles[brId];
                    if (params.s === 'o' && b.info.s !== 'o' && b.info.s !== 'w') {
                        continue;
                    }
                    list.push($$.copy(b));
                }
                if (params.s === 'brpc') {
                    list.sort(function (a, b) {
                        return b.atomic.brpc - a.atomic.brpc;
                    });
                } else {
                    list.sort(function (a, b) {
                        return a.info.ts - b.info.ts;
                    });
                }
                return {
                    status: 's',
                    list: list
                };
            },

            'battle_royale.join': function (params) {
                var battle = this._battles[params.br_id];
                var now = this.now();
                if (!battle) {
                    return {
                        status: 'f',
                        err: 'brnf'
                    };
                }
                if (battle.info.s !== 'o') {
                    return {
                        status: 'f',
                        err: 'bralrs'
                    };
                }
                if (this._bri && this._bri.br_id && this._bri.br_id !== params.br_id) {
                    return {
                        status: 'f',
                        err: 'alrinbr'
                    };
                }
                if (battle.members[BRP.User.user_id]) {
                    return {
                        status: 'f',
                        err: 'alrjbr'
                    };
                }
                var conf = this._tierConf(battle);
                if (battle.stats.mbc >= conf.mxpc) {
                    return {
                        status: 'f',
                        err: 'brpcm'
                    };
                }
                this._settleHealth(now);
                var entryCost = BRP.Config.ECONOMY.ENTRY_HEALTH_COST;
                if (this._eco.health < entryCost) {
                    return {
                        status: 'f',
                        err: 'nohealth'
                    };
                }
                this._eco.health -= entryCost;
                battle.members[BRP.User.user_id] = {
                    uid: BRP.User.user_id,
                    n: BRP.User.getName(),
                    lvl: BRP.User.getLevel(),
                    t: now,
                    st: 'a',
                    rt: '',
                    dmg: 0,
                    kc: 0,
                    ac: 0,
                    dt: 0,
                    elim: '',
                    rnk: 0,
                    can_attack: true
                };
                battle.stats.mbc = Object.keys(battle.members).length;
                battle.atomic.brpc += 5000;
                this._bri = {
                    br_id: battle.br_id,
                    stats: {
                        dmg: 0,
                        kc: 0,
                        ac: 0
                    },
                    info: {
                        st: 'a',
                        elim: '',
                        rt: '',
                        airdrop_info: {
                            tc: 0
                        },
                        active_boost: null
                    },
                    inventory: {
                        br_bandage: 1
                    }
                };
                this._emitRoom(battle, 'brj', {
                    names: [BRP.User.getName()]
                }, [this._fullDelta(battle)]);
                return {
                    status: 's',
                    _br: [$$.copy(battle)],
                    _lui: {
                        bri: $$.copy(this._bri),
                        eco: $$.copy(this._eco)
                    }
                };
            },

            'battle_royale.leave': function (params) {
                var battle = this._battles[params.br_id];
                if (!battle || !battle.members[BRP.User.user_id]) {
                    return {
                        status: 'f',
                        err: 'brnj'
                    };
                }
                if (battle.info.s !== 'o') {
                    return {
                        status: 'f',
                        err: 'bralrs'
                    };
                }
                delete battle.members[BRP.User.user_id];
                battle.stats.mbc = Object.keys(battle.members).length;
                this._bri = null;
                return {
                    status: 's',
                    _br: [$$.copy(battle)],
                    _lui: {
                        bri: {}
                    }
                };
            },

            /** Prototype endpoint: pick your travel route — waiting phase only. */
            'battle_royale.choose_route': function (params) {
                var battle = this._battles[params.br_id];
                if (!battle || !battle.members[BRP.User.user_id]) {
                    return {
                        status: 'f',
                        err: 'brnj'
                    };
                }
                if (battle.info.s !== 'w') {
                    return {
                        status: 'f',
                        err: 'bralrs'
                    };
                }
                if (!BRP.Config.ROUTES[params.rt]) {
                    return {
                        status: 'f',
                        err: 'invr'
                    };
                }
                var member = battle.members[BRP.User.user_id];
                member.rt = params.rt;
                if (battle.info.s === 'w') {
                    // spawns already assigned → respawn at the new route start
                    this._assignRouteAndSpawn(member, params.rt);
                }
                if (this._bri && this._bri.br_id === battle.br_id) {
                    this._bri.info.rt = params.rt;
                }
                return {
                    status: 's',
                    _br: [$$.copy(battle)],
                    _lui: {
                        bri: $$.copy(this._bri)
                    }
                };
            },

            'attack.do_attack': function (params) {
                if (params.at !== 'br') {
                    return {
                        status: 'f',
                        err: 'unknown_cmd'
                    };
                }
                var battle = this._battles[params.br_id];
                var now = this.now();
                if (!battle) {
                    return {
                        status: 'f',
                        err: 'brnf'
                    };
                }
                if (battle.info.s === 'e') {
                    return {
                        status: 'f',
                        err: 'br_end'
                    };
                }
                if (battle.info.s !== 'a') {
                    return {
                        status: 'f',
                        err: 'brnotend'
                    };
                }
                var me = battle.members[BRP.User.user_id];
                var target = battle.members[params.ouid];
                if (!me || me.st === 'd') {
                    return {
                        status: 'f',
                        err: 'brnj'
                    };
                }
                if (!target || target.st === 'd') {
                    return {
                        status: 'f',
                        err: 'nam'
                    };
                }
                if (!this._inRange(battle, me, target, now)) {
                    return {
                        status: 'f',
                        err: 'broor'
                    };
                }

                var conf = this._tierConf(battle);
                var out = this._resolveHit(battle, me, target, now);
                var counter = {
                    dmg: 0
                };
                if (!out.killed) {
                    counter = this._resolveHit(battle, target, me, now);
                }

                var loot = {};
                if (out.killed) {
                    var pool = ['br_bandage', 'br_medkit', 'br_adrenaline', 'br_armor'];
                    var itemId = pool[$$.rand(0, pool.length - 1)];
                    loot[itemId] = 1;
                    this._bri.inventory[itemId] = (this._bri.inventory[itemId] || 0) + 1;
                }

                this._bri.stats.ac = me.ac;
                this._bri.stats.kc = me.kc;
                this._bri.stats.dmg = me.dmg;
                if (me.st === 'd') {
                    this._bri.info.st = 'd';
                    this._bri.info.elim = me.elim;
                }

                var bratk = {
                    br_id: battle.br_id,
                    a: {
                        uid: me.uid,
                        n: me.n,
                        dmg: out.dmg,
                        hp: Math.max(0, conf.rlh - me.dmg),
                        st: me.st
                    },
                    d: {
                        uid: target.uid,
                        n: target.n,
                        dmg: counter.dmg,
                        hp: Math.max(0, conf.rlh - target.dmg),
                        st: target.st
                    },
                    li: loot
                };

                if (out.killed) {
                    this._emitRoom(battle, 'br_atk', {
                        bratk: {
                            br_id: battle.br_id,
                            a: {
                                uid: me.uid,
                                n: me.n
                            },
                            d: {
                                uid: target.uid,
                                n: target.n
                            },
                            k: 1
                        }
                    }, [this._deltaForMembers(battle, [me.uid, target.uid])]);
                }
                if (this._aliveCount(battle) <= 1) {
                    this._endBattle(battle, now);
                }

                return {
                    status: 's',
                    bratk: bratk,
                    _br: [$$.copy(battle)],
                    _lui: {
                        bri: $$.copy(this._bri)
                    }
                };
            },

            'battle_royale.collect_airdrop_rewards': function (params) {
                var battle = this._battles[params.br_id];
                var now = this.now();
                if (!battle || !this._bri || this._bri.br_id !== params.br_id) {
                    return {
                        status: 'f',
                        err: 'brnj'
                    };
                }
                var cooldown = $$.getGameConfig('RLDT', 60);
                var info = this._bri.info.airdrop_info;
                if (info.tc + cooldown > now) {
                    return {
                        status: 'f',
                        err: 'invr'
                    };
                }
                var pool = ['br_bandage', 'br_medkit', 'br_adrenaline', 'br_armor'];
                var granted = {};
                var count = $$.rand(1, 2);
                for (var i = 0; i < count; i++) {
                    var itemId = pool[$$.rand(0, pool.length - 1)];
                    granted[itemId] = (granted[itemId] || 0) + 1;
                    this._bri.inventory[itemId] = (this._bri.inventory[itemId] || 0) + 1;
                }
                info.tc = now;
                return {
                    status: 's',
                    li: granted,
                    _lui: {
                        bri: $$.copy(this._bri)
                    }
                };
            },

            'battle_royale.claim_airdrop_rewards': function (params) {
                var battle = this._battles[params.br_id];
                var now = this.now();
                if (!battle || !this._bri || this._bri.br_id !== params.br_id) {
                    return {
                        status: 'f',
                        err: 'brnj'
                    };
                }
                var itemId = params.iid;
                if (!this._bri.inventory[itemId]) {
                    return {
                        status: 'f',
                        err: 'noinv'
                    };
                }
                var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
                if (!item) {
                    return {
                        status: 'f',
                        err: 'inviid'
                    };
                }
                this._bri.inventory[itemId]--;
                if (!this._bri.inventory[itemId]) {
                    delete this._bri.inventory[itemId];
                }
                if (item.C.rlhb) {
                    var member = battle.members[BRP.User.user_id];
                    member.dmg = Math.max(0, (member.dmg || 0) - item.C.rlhb);
                    this._bri.stats.dmg = member.dmg;
                } else {
                    this._bri.info.active_boost = {
                        iid: itemId,
                        rlab: item.C.rlab || 0,
                        rldb: item.C.rldb || 0,
                        end_ts: now + (item.C.rlbd || 60)
                    };
                }
                return {
                    status: 's',
                    _lui: {
                        bri: $$.copy(this._bri)
                    },
                    _brupdates: this._briDelta(battle)
                };
            },

            'battle_royale.acknowledge_result': function () {
                this._bri = null;
                return {
                    status: 's',
                    _lui: {
                        bri: {}
                    }
                };
            },

            /** Instant Health refill, paid in Diamonds — never in-battle power,
             *  only ever buys back time. */
            'economy.refill_health': function (params) {
                var now = this.now();
                this._settleHealth(now);
                var eco = this._eco;
                var amount = Math.max(0, Math.min(parseInt(params.amount, 10) || 0, eco.maxHealth - eco.health));
                if (amount <= 0) {
                    return {
                        status: 'f',
                        err: 'healthfull'
                    };
                }
                var cost = amount * BRP.Config.ECONOMY.DIAMONDS_PER_HEALTH;
                if (eco.diamonds < cost) {
                    return {
                        status: 'f',
                        err: 'nodiamonds'
                    };
                }
                eco.diamonds -= cost;
                eco.health += amount;
                return {
                    status: 's',
                    _lui: {
                        eco: $$.copy(eco)
                    }
                };
            },

            /** Mock IAP grant — no payment gateway, just adds the package's
             *  Diamonds to the wallet. */
            'economy.buy_diamonds': function (params) {
                var packages = BRP.Config.ECONOMY.DIAMOND_PACKAGES;
                var pkg = null;
                for (var i = 0; i < packages.length; i++) {
                    if (packages[i].id === params.pkg) {
                        pkg = packages[i];
                        break;
                    }
                }
                if (!pkg) {
                    return {
                        status: 'f',
                        err: 'invpkg'
                    };
                }
                this._eco.diamonds += pkg.diamonds;
                return {
                    status: 's',
                    granted: pkg.diamonds,
                    _lui: {
                        eco: $$.copy(this._eco)
                    }
                };
            },

            'feed.get_list': function (params) {
                if (params.type !== 'battle_royale_rewards') {
                    return {
                        status: 's',
                        list: []
                    };
                }
                return {
                    status: 's',
                    list: $$.copy(this._rewards)
                };
            },

            'feed.collect_reward': function (params) {
                for (var i = 0; i < this._rewards.length; i++) {
                    var entry = this._rewards[i];
                    if (entry.k === params.k) {
                        if (entry._c) {
                            return {
                                status: 'f',
                                err: 'invr'
                            };
                        }
                        entry._c = 1;
                        this._eco.cash += (entry.n.dbup && entry.n.dbup.c) || 0;
                        BRP.User.applyAtomicUpdates({
                            brrwd: this._uncollectedCount()
                        });
                        return {
                            status: 's',
                            _fdrw: {
                                dbup: $$.copy(entry.n.dbup)
                            },
                            _lui: {
                                eco: $$.copy(this._eco)
                            }
                        };
                    }
                }
                return {
                    status: 'f',
                    err: 'invr'
                };
            }
        },

        _briDelta: function (battle) {
            var updates = {};
            updates[battle.br_id] = this._deltaForMembers(battle, [BRP.User.user_id]);
            return updates;
        }
    };

    BRP.Observable.mixin(MockServer);
    BRP.MockServer = MockServer;
})();
