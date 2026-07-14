/**
 * Persistent meta-stats bar — Level/XP, Cash, Diamonds, Health. Lives in
 * App's header shell (instantiated once in App.init, never destroyed by
 * renderTab), NOT inside a per-tab view. Entirely separate concept from the
 * in-battle "Royal Health" HP bar in BattleRoyaleViewTopPanel.
 *
 * Health ticks live client-side every second via $$.calcHealthRegen (same
 * technique BattleRoyaleJoinPanel uses for countdowns) — no network round
 * trip needed just to show the regen clock advancing.
 */
(function () {
    'use strict';

    function BattleRoyaleTopStatsBar() {
        BRP.ViewBase.call(this);
        this._lastLevel = null;
        this._render();
        this.sub(BRP.User, 'USER_INFO_UPDATE', this.onUserInfoUpdate);
        this.sub(BRP.User, 'TIMER_TICK', this.onTickTimer);
        this.setData();
    }

    BattleRoyaleTopStatsBar.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleTopStatsBar.prototype._render = function () {
        this.el = $$.el('div', 'TopStatsBar');
        this.el.innerHTML =
            '<div class="StatPill StatPillLevel">' +
                '<div class="StatPillBadge">LVL <span class="LevelValue">1</span></div>' +
                '<div class="LevelXpBar"><div class="LevelXpBarFill"></div></div>' +
            '</div>' +
            '<div class="StatPill StatPillCash">' +
                '<img class="StatPillIcon" src="assets/ui/cash.png" alt="">' +
                '<div class="StatPillBody"><div class="StatPillValue CashValue">$0</div></div>' +
            '</div>' +
            '<button class="StatPill StatPillDiamonds">' +
                '<span class="StatPillIcon StatPillEmoji">💎</span>' +
                '<div class="StatPillBody"><div class="StatPillValue DiamondsValue">0</div></div>' +
            '</button>' +
            '<button class="StatPill StatPillHealth">' +
                '<img class="StatPillIcon" src="assets/ui/health.png" alt="">' +
                '<div class="StatPillBody">' +
                    '<div class="StatPillValue HealthValue">0/0</div>' +
                    '<div class="StatPillSub HealthRegenValue"></div>' +
                '</div>' +
            '</button>';

        this.q('.StatPillDiamonds').addEventListener('click', function () {
            BRP.BattleRoyaleStoreModal.open({
                tab: 'diamonds'
            });
        });
        this.q('.StatPillHealth').addEventListener('click', function () {
            BRP.BattleRoyaleStoreModal.open({
                tab: 'health'
            });
        });
    };

    BattleRoyaleTopStatsBar.prototype.setData = function () {
        if (!this.el) {
            return;
        }
        var cfg = BRP.Config.ECONOMY;
        var eco = BRP.User.getEco();
        var level = eco.level || 1;
        var xp = eco.xp || 0;
        var need = cfg.XP_BASE + (level - 1) * cfg.XP_STEP;

        if (this._lastLevel !== null && level > this._lastLevel) {
            $$.flier('⭐ LEVEL UP! Level <b>' + level + '</b> — +' + cfg.LEVEL_UP_DIAMOND_BONUS +
                '💎 and Health refilled!', 'pass');
        }
        this._lastLevel = level;

        this.q('.LevelValue').textContent = level;
        this.q('.LevelXpBarFill').style.width = Math.min(100, (xp / need) * 100) + '%';
        this.q('.CashValue').textContent = $$.formatCash(eco.cash || 0);
        this.q('.DiamondsValue').textContent = $$.formatNumber(eco.diamonds || 0);

        this._updateHealth();
    };

    BattleRoyaleTopStatsBar.prototype._updateHealth = function () {
        if (!this.el) {
            return;
        }
        var cfg = BRP.Config.ECONOMY;
        var eco = BRP.User.getEco();
        var now = BRP.User.now();
        var regen = $$.calcHealthRegen(eco, now);

        this.q('.HealthValue').textContent = regen.health + '/' + (eco.maxHealth || cfg.MAX_HEALTH);
        this.q('.StatPillHealth').classList.toggle('low', regen.health < cfg.ENTRY_HEALTH_COST);

        var regenLabel = this.q('.HealthRegenValue');
        if (regen.health >= (eco.maxHealth || cfg.MAX_HEALTH)) {
            regenLabel.textContent = '';
        } else {
            var secToNext = cfg.HEALTH_REGEN_SECONDS - (now - regen.lastRegenTs);
            regenLabel.textContent = '+1 in ' + $$.formatDuration(secToNext);
        }
    };

    BattleRoyaleTopStatsBar.prototype.onUserInfoUpdate = function (lui) {
        if (!lui || !lui.eco) {
            return;
        }
        this.setData();
    };

    BattleRoyaleTopStatsBar.prototype.onTickTimer = function () {
        this._updateHealth();
    };

    BRP.BattleRoyaleTopStatsBar = BattleRoyaleTopStatsBar;
})();
