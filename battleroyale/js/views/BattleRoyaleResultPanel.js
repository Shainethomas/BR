/**
 * Port of BattleRoyaleResultPanel — "You were Eliminated" / "You Won" /
 * "Battle Finished" card with final rank + eliminated-by, and the OK
 * button that calls battle_royale.acknowledge_result (server clears bri)
 * then routes back to the lobby.
 */
(function () {
    'use strict';

    function BattleRoyaleResultPanel(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._acceptPending = false;
        this.el = $$.el('div', 'BattleRoyaleResultPanel');
        this.setData(brId);
    }

    BattleRoyaleResultPanel.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleResultPanel.prototype.setData = function (brId) {
        this._brId = brId || this._brId;
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var bri = br.getUserBattleRoyaleInfo();
        var isParticipant = !!bri.br_id;
        var status = br.getStatus();
        var iAmDead = br.isMyMemberDead();
        var me = br.getMyMember();
        var iWon = status === 'e' && me && String(br.getWinnerUid()) === String(BRP.User.user_id);

        var title;
        var subtitle = '';
        if (iWon) {
            title = '🏆 YOU WON THE BATTLE ROYALE!';
        } else if (iAmDead) {
            title = '💀 YOU WERE ELIMINATED';
            var elimUid = br.getMyEliminatorUid();
            var elim = elimUid ? br.getMember(elimUid) : null;
            if (elim) {
                subtitle = 'Eliminated by <b>' + $$.escapeHtml(elim.get('n') || elimUid) + '</b>';
            }
        } else if (status === 'e') {
            title = 'BATTLE FINISHED';
        } else {
            this.el.innerHTML = '';
            return;
        }

        var rank = '';
        if (me && me.get('rnk')) {
            rank = '#' + me.get('rnk');
        } else if (me && me._rank !== null && status === 'a') {
            // died mid-battle: death rank counts up from the most recent death
            rank = '#' + (br.getSurvivorCount() + me._rank);
        }

        var stats = bri.stats || {};
        this.el.innerHTML =
            '<div class="ResultTitle">' + title + '</div>' +
            (subtitle ? '<div class="ResultEliminatedBy">' + subtitle + '</div>' : '') +
            (rank ? '<div class="ResultFinalRank">FINAL RANK <b>' + rank + '</b></div>' : '') +
            (isParticipant ?
                '<div class="ResultStats">' + (stats.kc || 0) + ' kills · ' + (stats.ac || 0) + ' attacks</div>' : '') +
            (isParticipant ? '<button class="BtnAccept">OK! BACK TO LOBBY</button>' : '');

        var btn = this.q('.BtnAccept');
        if (btn) {
            var self = this;
            btn.addEventListener('click', function () {
                self.onTapBtnAccept();
            });
        }
    };

    BattleRoyaleResultPanel.prototype.onTapBtnAccept = function () {
        if (this._acceptPending) {
            return;
        }
        this._acceptPending = true;
        var self = this;
        BRP.BattleRoyale.acknowledgeResult(function (response) {
            self._acceptPending = false;
            if (response.status === 's') {
                BRP.App.renderTab('lobby');
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BRP.BattleRoyaleResultPanel = BattleRoyaleResultPanel;
})();
