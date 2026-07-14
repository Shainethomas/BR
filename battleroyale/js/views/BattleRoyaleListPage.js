/**
 * Port of BattleRoyaleListPage — the lobby: filter tabs (Open / Latest /
 * Biggest → get_list with s:'o' / none / s:'brpc') + battle rows with live
 * countdowns and a SELECT button. Includes the "my battle" alert banner
 * (BattleRoyaleAlertPanel) when the user already has a bri.br_id.
 */
(function () {
    'use strict';

    function BattleRoyaleListPage() {
        BRP.ViewBase.call(this);
        this._filter = 'open_events';
        this._rows = [];
        this._render();
        this.sub(BRP.User, 'TIMER_TICK', this.onTickEventsTimer);
        this.getList();
    }

    BattleRoyaleListPage.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleListPage.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleListPage');
        this.el.innerHTML =
            '<div class="AlertPanelSlot"></div>' +
            '<div class="BattleRoyaleTabPanelRow">' +
                '<button class="FilterBtn active" data-filter="open_events">OPEN</button>' +
                '<button class="FilterBtn" data-filter="latest_events">LATEST</button>' +
                '<button class="FilterBtn" data-filter="history_events">BIGGEST</button>' +
            '</div>' +
            '<div class="BattleRoyaleList"><div class="ListLoading">Loading battles…</div></div>';

        var self = this;
        this.qa('.FilterBtn').forEach(function (btn) {
            btn.addEventListener('click', function () {
                self.onToggleEventFilterTab(btn.getAttribute('data-filter'));
            });
        });
        this._renderAlertPanel();
    };

    // "You are in a battle" reminder — port of BattleRoyaleAlertPanel
    BattleRoyaleListPage.prototype._renderAlertPanel = function () {
        var slot = this.q('.AlertPanelSlot');
        slot.innerHTML = '';
        var bri = BRP.User.getBattleRoyaleInfo();
        if (!bri.br_id) {
            return;
        }
        var br = BRP.BattleRoyale.get(bri.br_id);
        var name = br ? br.getBattleName() : 'your Battle Royale';
        var stats = bri.stats || {};
        var dead = bri.info && bri.info.st === 'd';
        var panel = $$.el('div', 'BattleRoyaleAlertPanel',
            '<img src="assets/castle.svg" alt="">' +
            '<div class="AlertText">' +
                '<b>' + $$.escapeHtml(name) + '</b><br>' +
                (dead ? 'You were eliminated' : 'You are in this battle') +
                ' · ' + (stats.kc || 0) + ' kills · ' + (stats.ac || 0) + ' attacks' +
            '</div>');
        var btn = $$.el('button', 'BtnGo', 'GO');
        btn.addEventListener('click', function () {
            BRP.App.viewBattleRoyale(bri.br_id);
        });
        panel.appendChild(btn);
        slot.appendChild(panel);
    };

    BattleRoyaleListPage.prototype.onToggleEventFilterTab = function (filter) {
        this._filter = filter;
        var self = this;
        this.qa('.FilterBtn').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-filter') === self._filter);
        });
        this.getList();
    };

    BattleRoyaleListPage.prototype.getList = function () {
        // same param mapping as the original: open → s:'o', biggest → s:'brpc'
        var params = {
            o: 0
        };
        if (this._filter === 'open_events') {
            params.s = 'o';
        } else if (this._filter === 'history_events') {
            params.s = 'brpc';
        }
        var self = this;
        BRP.BattleRoyale.getList(params, function (rows) {
            if (!self.el) {
                return;
            }
            self._rows = rows || [];
            self._renderList();
        });
    };

    BattleRoyaleListPage.prototype._renderList = function () {
        var container = this.q('.BattleRoyaleList');
        container.innerHTML = '';
        if (!this._rows.length) {
            container.appendChild($$.el('div', 'ListEmpty',
                'No battles here right now. Check the LATEST tab.'));
            return;
        }
        var self = this;
        this._rows.forEach(function (br) {
            var row = $$.el('div', 'BattleRoyaleListItem');
            row.setAttribute('data-brid', br.br_id);
            row.innerHTML =
                '<img class="ListItemThumb" src="' + br.getThumbUrl() + '" alt="">' +
                '<div class="ListItemInfo">' +
                    '<div class="ListItemName">' + $$.escapeHtml(br.getBattleName()) +
                        ' <span class="DifficultyBadge diff-' + (((br._tierConf || {}).C || {}).diff || 'easy') + '">' +
                        ((((br._tierConf || {}).C || {}).diff || 'easy')).toUpperCase() + '</span></div>' +
                    '<div class="ListItemMeta">' + br.getTierName() +
                        ' · Lvl ' + br.getLevelRange().min + '-' + br.getLevelRange().max +
                        ' · <span class="ListItemPlayers">' + br.getMemberCount() + '/' + br.max_players + '</span></div>' +
                    '<div class="ListItemPrize">💰 ' + $$.formatCash(br.getPrizePool()) + '</div>' +
                '</div>' +
                '<div class="ListItemRight">' +
                    '<div class="ListItemCountdown"></div>' +
                    '<button class="BtnView">SELECT</button>' +
                '</div>';
            row.querySelector('.BtnView').addEventListener('click', function () {
                BRP.App.viewBattleRoyale(br.br_id);
            });
            container.appendChild(row);
            self._updateRowCountdown(row, br);
        });
    };

    BattleRoyaleListPage.prototype._updateRowCountdown = function (row, br) {
        var node = row.querySelector('.ListItemCountdown');
        var players = row.querySelector('.ListItemPlayers');
        if (!node) {
            return;
        }
        if (players) {
            players.textContent = br.getMemberCount() + '/' + br.max_players;
        }
        var now = BRP.User.now();
        var status = br.getStatus();
        if (status === 'o') {
            node.innerHTML = 'Join ends in<br><b>' + $$.formatDuration(br.getTimeStart() - now) + '</b>';
        } else if (status === 'w') {
            node.innerHTML = 'Battle starts in<br><b>' + $$.formatDuration(br.getTimeStart() + br.wt - now) + '</b>';
        } else if (status === 'a') {
            node.innerHTML = '<span class="live-dot"></span> LIVE<br><b>' + $$.formatDuration(br.getTimeEnd() - now) + '</b>';
        } else {
            var winner = br.getMember(br.getWinnerUid());
            node.innerHTML = 'ENDED' + (winner ? '<br>🏆 ' + $$.escapeHtml(winner.get('n')) : '');
        }
    };

    BattleRoyaleListPage.prototype.onTickEventsTimer = function () {
        if (!this.el) {
            return;
        }
        var self = this;
        this.qa('.BattleRoyaleListItem').forEach(function (row) {
            var br = BRP.BattleRoyale.get(row.getAttribute('data-brid'));
            if (br) {
                self._updateRowCountdown(row, br);
            }
        });
        this._renderAlertPanel();
    };

    BRP.BattleRoyaleListPage = BattleRoyaleListPage;
})();
