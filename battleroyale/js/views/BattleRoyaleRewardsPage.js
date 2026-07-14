/**
 * Port of the rewards sub-tab (FeedsList type 'battle_royale_rewards' +
 * BattleRoyaleRewardItem rows). Each row shows the battle, final rank,
 * kills/attacks and the cash reward; COLLECT calls feed.collect_reward
 * with the entry key — same endpoint contract as the real client.
 */
(function () {
    'use strict';

    function BattleRoyaleRewardsPage() {
        BRP.ViewBase.call(this);
        this.el = $$.el('div', 'BattleRoyaleRewardsPage');
        this.el.innerHTML =
            '<div class="RewardsTip">Rewards from your Battle Royale placements land here. Collect them!</div>' +
            '<div class="RewardsList"><div class="ListLoading">Loading rewards…</div></div>';
        this.getList();
    }

    BattleRoyaleRewardsPage.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleRewardsPage.prototype.getList = function () {
        var self = this;
        BRP.Gateway.call('feed.get_list', {
            type: 'battle_royale_rewards'
        }, function (response) {
            if (!self.el) {
                return;
            }
            self._renderList(response.list || []);
        });
    };

    BattleRoyaleRewardsPage.prototype._renderList = function (entries) {
        var container = this.q('.RewardsList');
        container.innerHTML = '';
        if (!entries.length) {
            container.appendChild($$.el('div', 'ListEmpty',
                'No rewards yet — survive a Battle Royale to earn a cut of the prize pool.'));
            return;
        }
        var self = this;
        entries.forEach(function (entry) {
            var n = entry.n || {};
            var row = $$.el('div', 'BattleRoyaleRewardItem' + (entry._c ? ' collected' : ''));
            row.innerHTML =
                '<div class="RewardInfo">' +
                    '<div class="RewardTitle">🏆 ' + $$.escapeHtml(n.br_n || 'Battle Royale') +
                        ' — RANK #' + (n.rnk || '?') + '</div>' +
                    '<div class="RewardMeta">' + (n.kc || 0) + ' kills · ' + (n.ac || 0) + ' attacks</div>' +
                    '<div class="RewardAmount">' + $$.formatCash((n.dbup && n.dbup.c) || 0) + '</div>' +
                '</div>';
            var btn = $$.el('button', 'BtnCollect', entry._c ? 'COLLECTED' : 'COLLECT');
            btn.disabled = !!entry._c;
            btn.addEventListener('click', function () {
                self.doCollect(entry.k, btn);
            });
            row.appendChild(btn);
            container.appendChild(row);
        });
    };

    BattleRoyaleRewardsPage.prototype.doCollect = function (key, btn) {
        var self = this;
        btn.disabled = true;
        BRP.Gateway.call('feed.collect_reward', {
            type: 'battle_royale_rewards',
            k: key
        }, function (response) {
            if (response.status === 's') {
                var cash = (response._fdrw && response._fdrw.dbup && response._fdrw.dbup.c) || 0;
                $$.flier('🎉 Collected <b>' + $$.formatCash(cash) + '</b>!', 'pass');
                if (self.el) {
                    self.getList();
                }
            } else {
                btn.disabled = false;
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BRP.BattleRoyaleRewardsPage = BattleRoyaleRewardsPage;
})();
