/**
 * Port of BattleRoyaleViewTopPanel (+ BattleRoyalePlayerDetailsPanel +
 * BattleRoyaleBoostListPanel folded in) — the header block of the battle
 * screen: title/tier row, Battle-Ends-In / Survivors / Zone-Change-In stat
 * boxes, prize pool, own health bar, boost inventory + airdrop button,
 * active boost countdown.
 */
(function () {
    'use strict';

    function BattleRoyaleViewTopPanel(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._airdropPending = false;
        this._render();
        this.sub(BRP.User, 'TIMER_TICK', this.onTickTimer);
        this.sub(BRP.BattleRoyale, 'BR_STATS_UPDATE', this.onBrStatsUpdate);
        this.setData(brId);
    }

    BattleRoyaleViewTopPanel.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleViewTopPanel.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleViewTopPanel');
        this.el.innerHTML =
            '<div class="BRTitleRow">' +
                '<img class="BRTitleIcon" src="assets/castle.svg" alt="">' +
                '<div class="BRTitleText">' +
                    '<div class="BRTitleName">BATTLE ROYALE</div>' +
                    '<div class="BRTierName"></div>' +
                '</div>' +
            '</div>' +
            '<div class="BattleStatsRow">' +
                '<div class="StatBox BattleEndsIn">' +
                    '<div class="StatValue BattleEndsInValue">-</div>' +
                    '<div class="StatLabel BattleEndsInLabel">BATTLE ENDS IN</div>' +
                '</div>' +
                '<div class="StatBox SurvivorCount">' +
                    '<div class="StatValue SurvivorCountValue">-</div>' +
                    '<div class="StatLabel">SURVIVORS</div>' +
                '</div>' +
                '<div class="StatBox TimeLeft">' +
                    '<div class="StatValue TimeLeftValue">-</div>' +
                    '<div class="StatLabel">ZONE CHANGE IN</div>' +
                '</div>' +
            '</div>' +
            '<div class="BattlePrizePoolContainer">' +
                '<img class="PrizePoolIcon" src="assets/prizepool.png" alt="">' +
                '<span class="PrizePoolLabel">PRIZE POOL</span>' +
                '<span class="BattlePrizePoolAmount">$0</span>' +
            '</div>' +
            '<div class="BattlePlayerDetailsPanel">' +
                '<div class="PlayerDetailsRow">' +
                    '<div class="PlayerDetailsIdentity">' +
                        '<div class="PlayerDetailsName"></div>' +
                        '<div class="PlayerDetailsStats">' +
                            '<span class="PlayerDetailsKillCount">0</span> kills · ' +
                            '<span class="PlayerDetailsAttackCount">0</span> attacks' +
                        '</div>' +
                    '</div>' +
                    '<div class="PlayerDetailsHealth">' +
                        '<div class="HealthTitle"><img src="assets/hp_icon.svg" alt=""> ROYAL HEALTH <span class="BattleHealthValue">0 / 0</span></div>' +
                        '<div class="HealthBar"><div class="HealthBarFill"></div></div>' +
                    '</div>' +
                '</div>' +
                '<div class="BoostListPanel">' +
                    '<button class="BtnAirdrop"><img src="assets/supplycrate.png" alt=""><span class="AirdropLabel">AIRDROP</span></button>' +
                    '<div class="BoostItems"></div>' +
                '</div>' +
                '<div class="BoostActiveContainer hidden">' +
                    '<span class="BoostActiveIcon"></span>' +
                    '<span class="BoostActiveLabel"></span>' +
                    '<span class="BoostActiveTimer"></span>' +
                '</div>' +
            '</div>';

        var self = this;
        this.q('.BtnAirdrop').addEventListener('click', function () {
            self.onTapBtnAirdrop();
        });
    };

    BattleRoyaleViewTopPanel.prototype.setData = function (brId) {
        this._brId = brId || this._brId;
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        this.q('.BRTierName').textContent = br.getTierName() + ' — ' + br.getBattleName();
        this.q('.BattlePrizePoolAmount').textContent = $$.formatCash(br.getPrizePool());
        this.q('.SurvivorCountValue').textContent = br.getSurvivorCount();
        this.q('.PlayerDetailsName').textContent = BRP.User.getName() + ' (Lvl ' + BRP.User.getLevel() + ')';

        var bri = br.getUserBattleRoyaleInfo();
        var isParticipant = !!bri.br_id;
        this.q('.BattlePlayerDetailsPanel').classList.toggle('visitor', !isParticipant);
        this.q('.TimeLeft').classList.toggle('inactive', !isParticipant || br.isMyMemberDead());

        if (isParticipant) {
            var stats = bri.stats || {};
            this.q('.PlayerDetailsKillCount').textContent = stats.kc || 0;
            this.q('.PlayerDetailsAttackCount').textContent = stats.ac || 0;
            this.updateHealth(br);
            this.renderBoosts(br, bri);
        }
        this.checkTimer();
    };

    BattleRoyaleViewTopPanel.prototype.updateHealth = function (br) {
        br = br || BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var current = br.getCurrentHealth();
        this.q('.BattleHealthValue').textContent = current + ' / ' + br.max_health;
        var fill = this.q('.HealthBarFill');
        var pct = br.getHealthPercent();
        fill.style.width = pct + '%';
        fill.classList.toggle('low', pct <= 30);
    };

    BattleRoyaleViewTopPanel.prototype.renderBoosts = function (br, bri) {
        var container = this.q('.BoostItems');
        container.innerHTML = '';
        var inventory = bri.inventory || {};
        var self = this;
        Object.keys(inventory).forEach(function (itemId) {
            var qty = inventory[itemId];
            if (!qty) {
                return;
            }
            var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
            if (!item) {
                return;
            }
            var btn = $$.el('button', 'BoostItem',
                '<span class="BoostIcon">' + item.icon + '</span>' +
                '<span class="BoostName">' + $$.locale(item, 'name') + '</span>' +
                '<span class="BoostQty">x' + qty + '</span>');
            btn.addEventListener('click', function () {
                self.onTapBoostItem(itemId);
            });
            container.appendChild(btn);
        });
        if (!container.children.length) {
            container.appendChild($$.el('div', 'BoostEmpty', 'No battle items — collect an airdrop'));
        }
    };

    BattleRoyaleViewTopPanel.prototype.onTapBoostItem = function (itemId) {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || br.getStatus() !== 'a' || br.isMyMemberDead()) {
            $$.flier('You can only use battle items while alive in an active battle.', 'fail');
            return;
        }
        var self = this;
        BRP.BattleRoyale.claimAirdropRewards(this._brId, itemId, function (response) {
            if (response.status === 's') {
                var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
                $$.flier('Used <b>' + $$.locale(item, 'name') + '</b>', 'pass');
                self.setData();
                BRP.BattleRoyale.fireEvent('BR_STATS_UPDATE', self._brId);
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BattleRoyaleViewTopPanel.prototype.onTapBtnAirdrop = function () {
        if (this._airdropPending) {
            return;
        }
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || br.getStatus() !== 'a' || br.isMyMemberDead()) {
            $$.flier('Airdrops are only available while alive in an active battle.', 'fail');
            return;
        }
        this._airdropPending = true;
        var self = this;
        BRP.BattleRoyale.collectAirdropRewards(this._brId, function (response) {
            self._airdropPending = false;
            if (response.status === 's') {
                var names = [];
                for (var itemId in response.li) {
                    var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
                    names.push($$.locale(item, 'name') + ' x' + response.li[itemId]);
                }
                $$.flier('📦 Airdrop collected: <b>' + names.join(', ') + '</b>', 'pass');
                self.setData();
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BattleRoyaleViewTopPanel.prototype.onBrStatsUpdate = function (brId) {
        if (brId !== this._brId || !this.el) {
            return;
        }
        this.setData();
    };

    BattleRoyaleViewTopPanel.prototype.onTickTimer = function () {
        this.checkTimer();
        this._updateAirdropButton();
        this._updateActiveBoost();
    };

    BattleRoyaleViewTopPanel.prototype.checkTimer = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var now = BRP.User.now();
        var status = br.getStatus();
        var timing = br.getTiming(now);
        var endsValue = this.q('.BattleEndsInValue');
        var endsLabel = this.q('.BattleEndsInLabel');
        var zoneValue = this.q('.TimeLeftValue');

        if (status === 'w') {
            endsLabel.textContent = 'BATTLE STARTS IN';
            endsValue.textContent = $$.formatDuration(timing.phaseRemaining);
            zoneValue.textContent = '-';
        } else if (status === 'a') {
            endsLabel.textContent = 'BATTLE ENDS IN';
            endsValue.textContent = $$.formatDuration(Math.max(0, br.getTimeEnd() - now));
            zoneValue.textContent = timing.converged ? 'MAX' : $$.formatDuration(timing.cycleRemaining);
        } else if (status === 'e') {
            endsLabel.textContent = 'BATTLE';
            endsValue.textContent = 'ENDED';
            zoneValue.textContent = '-';
        } else {
            endsLabel.textContent = 'BATTLE STARTS IN';
            endsValue.textContent = $$.formatDuration(Math.max(0, br.getTimeStart() + br.wt - now));
            zoneValue.textContent = '-';
        }
        this.q('.SurvivorCountValue').textContent = br.getSurvivorCount();
    };

    BattleRoyaleViewTopPanel.prototype._updateAirdropButton = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var bri = br.getUserBattleRoyaleInfo();
        var btn = this.q('.BtnAirdrop');
        var label = this.q('.AirdropLabel');
        if (!bri.br_id || !bri.info) {
            btn.disabled = true;
            label.textContent = 'AIRDROP';
            return;
        }
        var cooldown = $$.getGameConfig('RLDT', 60);
        var tc = (bri.info.airdrop_info && bri.info.airdrop_info.tc) || 0;
        var ready = tc + cooldown - BRP.User.now();
        if (ready <= 0 && br.getStatus() === 'a' && !br.isMyMemberDead()) {
            btn.disabled = false;
            btn.classList.add('ready');
            label.textContent = 'AIRDROP READY!';
        } else {
            btn.disabled = true;
            btn.classList.remove('ready');
            label.textContent = ready > 0 ? 'AIRDROP ' + $$.formatDuration(ready) : 'AIRDROP';
        }
    };

    BattleRoyaleViewTopPanel.prototype._updateActiveBoost = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var bri = br.getUserBattleRoyaleInfo();
        var container = this.q('.BoostActiveContainer');
        var boost = bri.info && bri.info.active_boost;
        var remaining = boost ? boost.end_ts - BRP.User.now() : 0;
        if (!boost || remaining <= 0) {
            container.classList.add('hidden');
            return;
        }
        var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', boost.iid);
        container.classList.remove('hidden');
        this.q('.BoostActiveIcon').textContent = item ? item.icon : '✨';
        this.q('.BoostActiveLabel').textContent = (item ? $$.locale(item, 'name') : 'Boost') +
            (boost.rlab ? ' +' + boost.rlab + '% ATK' : '') +
            (boost.rldb ? ' +' + boost.rldb + '% DEF' : '');
        this.q('.BoostActiveTimer').textContent = $$.formatDuration(remaining);
    };

    BRP.BattleRoyaleViewTopPanel = BattleRoyaleViewTopPanel;
})();
