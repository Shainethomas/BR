/**
 * Port of BattleRoyalePlayerList (+ BattleRoyalePlayerItem rows).
 * Branches on battle state exactly like the original syncTargetsList:
 *   open           → roster sorted by join time
 *   ended          → getLeaderboardMembers()  "FINAL STANDINGS"
 *   active + dead  → getStandingsMembers()    "STANDINGS"
 *   active + alive → In Range / Out of Range / Eliminated sections
 */
(function () {
    'use strict';

    function BattleRoyalePlayerList(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this.el = $$.el('div', 'BattleRoyalePlayerList');
        this.sub(BRP.BattleRoyale, 'BR_ROOM_EVENT', this.onBrRoomEvent);
        this.syncTargetsList();
    }

    BattleRoyalePlayerList.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyalePlayerList.prototype.onBrRoomEvent = function (brId, eventData, notifType) {
        if (brId !== this._brId || !this.el) {
            return;
        }
        if (notifType === 'brj' || notifType === 'br_end') {
            return;         // full view reload handles these
        }
        this.syncTargetsList();
    };

    BattleRoyalePlayerList.prototype.syncTargetsList = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        this.el.innerHTML = '';
        var status = br.getStatus();
        var now = BRP.User.now();

        if (status === 'o' || status === 'w') {
            var roster = br.getAllMembers().sort(function (a, b) {
                return (a.get('t') || 0) - (b.get('t') || 0);
            });
            this._renderSection('JOINED PLAYERS (' + roster.length + ')', roster, br, false);
            return;
        }

        if (status === 'e') {
            this._renderSection('FINAL STANDINGS', br.getLeaderboardMembers(), br, false, true);
            return;
        }

        if (br.isMyMemberDead() || !br.getUserBattleRoyaleInfo().br_id) {
            this._renderSection('STANDINGS', br.getStandingsMembers(), br, false);
            this._renderSection('ELIMINATED', br.getEliminatedMembers(), br, false);
            return;
        }

        var me = br.getMyMember();
        var inRange = br.getNearbyTargets(now).filter(function (m) {
            return !m.isMe();
        });
        var outOfRange = br.getOutOfRangeTargets(now);
        var eliminated = br.getEliminatedMembers();
        this._renderSection('IN RANGE — ATTACK NOW (' + inRange.length + ')', inRange, br, true);
        this._renderSection('OUT OF RANGE (' + outOfRange.length + ')', outOfRange, br, false);
        this._renderSection('ELIMINATED (' + eliminated.length + ')', eliminated, br, false);
    };

    BattleRoyalePlayerList.prototype._renderSection = function (title, members, br, allowAttack, showRank) {
        var section = $$.el('div', 'PlayerListSection');
        section.appendChild($$.el('div', 'PlayerListSectionTitle', title));
        if (!members.length) {
            section.appendChild($$.el('div', 'PlayerListEmpty', 'Nobody here.'));
            this.el.appendChild(section);
            return;
        }
        var me = br.getMyMember();
        var now = BRP.User.now();
        var self = this;
        var shown = 0;

        members.forEach(function (member, index) {
            if (shown >= 100) {
                return;
            }
            shown++;
            var row = $$.el('div', 'BattleRoyalePlayerItem' +
                (member.isMe() ? ' is-me' : '') +
                (member.isDead() ? ' is-eliminated' : ''));

            var indexLabel;
            if (showRank) {
                indexLabel = '#' + (member.get('rnk') || index + 1);
            } else if (member.isDead() && member._rank) {
                indexLabel = '💀';
            } else {
                indexLabel = String(index + 1);
            }

            var distance = (!member.isMe() && !member.isDead() && me && br.getStatus() === 'a') ?
                member.getDistanceLabel(me, now) : '';

            var eliminatedBy = '';
            if (member.isDead()) {
                var elim = br.getMember(member.get('elim'));
                if (elim) {
                    eliminatedBy = 'eliminated by ' + $$.escapeHtml(elim.get('n') || elim.uid);
                }
            }

            row.innerHTML =
                '<span class="PlayerIndex">' + indexLabel + '</span>' +
                '<span class="PlayerAvatar" style="background:' + self._colorFor(member.uid) + '">' +
                    $$.escapeHtml(String(member.get('n') || '?').charAt(0)) + '</span>' +
                '<span class="PlayerIdentity">' +
                    '<span class="PlayerName">' + $$.escapeHtml(member.get('n') || member.uid) +
                        (member.isMe() ? ' (YOU)' : '') + '</span>' +
                    '<span class="PlayerLevel">Lvl ' + (member.get('lvl') || '?') +
                        (distance ? ' · ' + distance : '') +
                        (eliminatedBy ? ' · ' + eliminatedBy : '') + '</span>' +
                '</span>' +
                '<span class="PlayerStats">' + (member.get('kc') || 0) + ' kills</span>';

            if (allowAttack && member.canAttack(me, now)) {
                var btn = $$.el('button', 'BtnAttack', 'ATTACK');
                btn.addEventListener('click', function () {
                    self.onTapBtnAttack(member.uid);
                });
                row.appendChild(btn);
            }
            section.appendChild(row);
        });
        this.el.appendChild(section);
    };

    BattleRoyalePlayerList.prototype._colorFor = function (uid) {
        var hash = 0;
        var str = String(uid);
        for (var i = 0; i < str.length; i++) {
            hash = (hash * 31 + str.charCodeAt(i)) & 0xffffff;
        }
        return 'hsl(' + (hash % 360) + ', 55%, 38%)';
    };

    BattleRoyalePlayerList.prototype.onTapBtnAttack = function (uid) {
        var battleView = BRP.App.getBattleView();
        if (battleView) {
            battleView.attackPlayer(uid, this._brId);
        }
    };

    BRP.BattleRoyalePlayerList = BattleRoyalePlayerList;
})();
