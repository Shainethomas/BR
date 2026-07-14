/**
 * Port of MyApp.libs.battleroyale.BattleRoyale (singleton).
 *
 * Same responsibilities as the original:
 *   - master index of battles (_battleRoyaleIndex)
 *   - ingests full entities (`_br`) and deltas (`_brupdates`) from every
 *     transport channel (HTTP responses + socket pushes — here MockServer)
 *   - re-fires exactly two Observable events the views consume:
 *       BR_STATS_UPDATE(brId)
 *       BR_ROOM_EVENT(brId, eventData, notifType)
 *   - wraps the 7 battle_royale.* endpoints
 */
(function () {
    'use strict';

    var BattleRoyale = {

        _battleRoyaleIndex: {},
        viewingBattleRoyale: null,

        init: function () {
            BRP.Gateway.on('ON_IO_RESPONSE', this._io_listener, this);
            BRP.MockServer.on('USER_UPDATE', this.onSocketUserUpdate, this);
            BRP.MockServer.on('ROOM_UPDATE', this.onSocketRoomUpdate, this);
        },

        // ------------------------------------------------------------------
        // transport listeners
        // ------------------------------------------------------------------

        _io_listener: function (response) {
            if (!response) {
                return;
            }
            if (response._br) {
                this.ingestBattleList(response._br);
            }
            if (response._brupdates) {
                this._applyBrUpdates(response._brupdates);
            }
            if (response.bratk && response.bratk.br_id) {
                this._notifyLoot(response.bratk);
                this.fireEvent('BR_STATS_UPDATE', response.bratk.br_id);
            }
        },

        onSocketUserUpdate: function (response) {
            if (!response) {
                return;
            }
            if (response._lui) {
                BRP.User.applyLocalUserInfo(response._lui);
            }
            if (response._brupdates) {
                this._applyBrUpdates(response._brupdates);
            }
            if (response.a === 'ingamepush' && response.d && response.d.n && response.d.n.t === 'bratk') {
                var bri = BRP.User.getBattleRoyaleInfo();
                if (bri.br_id) {
                    this.fireEvent('BR_STATS_UPDATE', bri.br_id);
                }
            }
        },

        onSocketRoomUpdate: function (eventData) {
            if (!eventData || eventData.ty !== 'battle_royale_events') {
                return;
            }
            var brId = eventData.to;
            if (eventData._brupdates) {
                this._applyBrUpdates(eventData._brupdates);
            }
            var notifType = '';
            if (eventData.nfo && eventData.nfo.n && eventData.nfo.n.t) {
                notifType = String(eventData.nfo.n.t).toLowerCase();
            }
            if (this.viewingBattleRoyale && this.viewingBattleRoyale.br_id === brId) {
                this.fireEvent('BR_ROOM_EVENT', brId, eventData, notifType);
            }
        },

        _notifyLoot: function (bratk) {
            var li = bratk.li || {};
            for (var itemId in li) {
                var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
                var name = item ? $$.locale(item, 'name') : itemId;
                $$.flier('Looted <b>' + name + '</b> x' + li[itemId], 'pass');
            }
        },

        // ------------------------------------------------------------------
        // index
        // ------------------------------------------------------------------

        getMyBattleRoyaleId: function () {
            return BRP.User.getBattleRoyaleInfo().br_id || '';
        },

        getMyBattleRoyale: function () {
            return this.get(this.getMyBattleRoyaleId());
        },

        ingestBattleList: function (datalist) {
            var rows = [];
            for (var i = 0; i < (datalist || []).length; i++) {
                var br = this._upsert(datalist[i]);
                if (br) {
                    rows.push(br);
                }
            }
            return rows;
        },

        _upsert: function (data) {
            if (!data) {
                return null;
            }
            var brId = data.br_id || data._id;
            if (!brId) {
                return null;
            }
            data.br_id = brId;
            if (data.info) {
                data.info.br_id = brId;
            }
            var br = this._battleRoyaleIndex[brId];
            if (!br) {
                br = new BRP.BattleRoyaleBase();
                this._battleRoyaleIndex[brId] = br;
            }
            br.setData(data);
            return br;
        },

        get: function (brId) {
            if (!brId) {
                return null;
            }
            return this._battleRoyaleIndex[brId] || null;
        },

        /**
         * Partial-sync envelope:
         * _brupdates: { <br_id>: { atomic: {}, stats: {}, info: {}, members: { <uid>: {} } } }
         * atomic/stats/info merge key-by-key; member deltas are patched onto a
         * full snapshot and re-applied through setData so member instances and
         * death ranks recompute — same as the original.
         */
        _applyBrUpdates: function (brUpdates) {
            for (var brId in brUpdates) {
                var br = this._battleRoyaleIndex[brId];
                var delta = brUpdates[brId];
                if (!br) {
                    continue;
                }
                var key;
                if (delta.atomic) {
                    for (key in delta.atomic) {
                        br._atomic[key] = delta.atomic[key];
                    }
                }
                if (delta.stats) {
                    for (key in delta.stats) {
                        br._stats[key] = delta.stats[key];
                    }
                }
                if (delta.info) {
                    for (key in delta.info) {
                        br._info[key] = delta.info[key];
                    }
                }
                if (delta.members) {
                    var snapshot = br.getData();
                    for (var uid in delta.members) {
                        var patch = delta.members[uid];
                        var target = snapshot.members[uid] || {};
                        for (key in patch) {
                            target[key] = patch[key];
                        }
                        snapshot.members[uid] = target;
                    }
                    br.setData(snapshot);
                }
            }
        },

        // ------------------------------------------------------------------
        // API wrappers (exact endpoint strings of the real client)
        // ------------------------------------------------------------------

        getOrRefresh: function (brId, callback) {
            if (!brId) {
                callback(null, null);
                return;
            }
            var self = this;
            BRP.Gateway.call('battle_royale.get', {
                br_id: brId
            }, function (response) {
                callback(self.get(brId), response);
            });
        },

        getList: function (params, callback) {
            var self = this;
            BRP.Gateway.call('battle_royale.get_list', params || {}, function (response) {
                var rows = self.ingestBattleList(response.list || []);
                callback(rows, response);
            });
        },

        join: function (brId, callback) {
            BRP.Gateway.call('battle_royale.join', {
                br_id: brId
            }, function (response) {
                callback(response);
            });
        },

        leave: function (brId, callback) {
            BRP.Gateway.call('battle_royale.leave', {
                br_id: brId
            }, function (response) {
                callback(response);
            });
        },

        claimAirdropRewards: function (brId, itemId, callback) {
            BRP.Gateway.call('battle_royale.claim_airdrop_rewards', {
                iid: itemId,
                br_id: brId
            }, function (response) {
                callback(response);
            });
        },

        collectAirdropRewards: function (brId, callback) {
            BRP.Gateway.call('battle_royale.collect_airdrop_rewards', {
                br_id: brId
            }, function (response) {
                callback(response);
            });
        },

        acknowledgeResult: function (callback) {
            BRP.Gateway.call('battle_royale.acknowledge_result', {}, function (response) {
                callback(response);
            });
        }
    };

    BRP.Observable.mixin(BattleRoyale);
    BRP.BattleRoyale = BattleRoyale;
})();
