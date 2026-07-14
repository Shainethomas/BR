/**
 * Port of BattleRoyaleStickyPanel — the fixed HUD (health + zone timer)
 * shown only while the battle is active, you're alive, and the top panel's
 * health section has scrolled off the top (IntersectionObserver, same as
 * the original's anchor logic).
 */
(function () {
    'use strict';

    function BattleRoyaleStickyPanel(brId, anchorEl) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._anchorPastTop = false;
        this._observer = null;
        this._render();
        this.sub(BRP.BattleRoyale, 'BR_STATS_UPDATE', this.onBrStatsUpdate);
        this.sub(BRP.User, 'TIMER_TICK', this.onTickTimer);
        this._setupIntersectionObserver(anchorEl);
        this.setData();
    }

    BattleRoyaleStickyPanel.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleStickyPanel.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleStickyPanel hidden');
        this.el.innerHTML =
            '<div class="StickyHealthSection">' +
                '<span class="StickyTitle"><img src="assets/hp_icon.svg" alt=""> ROYAL HEALTH</span>' +
                '<span class="HealthValue">0 / 0</span>' +
                '<div class="StickyHealthBar"><div class="HealthFill"></div></div>' +
            '</div>' +
            '<div class="StickyZoneSection">' +
                '<span class="StickyTitle">ZONE</span>' +
                '<span class="StickyZoneTimer">-</span>' +
            '</div>';
        document.body.appendChild(this.el);
    };

    BattleRoyaleStickyPanel.prototype._setupIntersectionObserver = function (anchorEl) {
        if (!anchorEl || typeof IntersectionObserver === 'undefined') {
            this._anchorPastTop = true;
            return;
        }
        var self = this;
        this._observer = new IntersectionObserver(function (entries) {
            var entry = entries[0];
            // "past top" only when the anchor's bottom edge left through the
            // top of the viewport — not when it's below the fold
            self._anchorPastTop = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
            self.syncVisibility();
        }, {
            threshold: 0
        });
        this._observer.observe(anchorEl);
    };

    BattleRoyaleStickyPanel.prototype.syncVisibility = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!this.el) {
            return;
        }
        var show = br && br.getStatus() === 'a' && !br.isMyMemberDead() &&
            !!br.getUserBattleRoyaleInfo().br_id && this._anchorPastTop;
        this.el.classList.toggle('hidden', !show);
    };

    BattleRoyaleStickyPanel.prototype.setData = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        this.q('.HealthValue').textContent = br.getCurrentHealth() + ' / ' + br.max_health;
        var pct = br.getHealthPercent();
        var fill = this.q('.HealthFill');
        fill.style.width = pct + '%';
        fill.classList.toggle('low', pct <= 30);
        this.syncVisibility();
    };

    BattleRoyaleStickyPanel.prototype.onBrStatsUpdate = function (brId) {
        if (brId !== this._brId) {
            return;
        }
        this.setData();
    };

    BattleRoyaleStickyPanel.prototype.onTickTimer = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var timing = br.getTiming();
        this.q('.StickyZoneTimer').textContent = timing.converged ? 'MAX' : $$.formatDuration(timing.cycleRemaining);
        this.syncVisibility();
    };

    BattleRoyaleStickyPanel.prototype.destroy = function () {
        if (this._observer) {
            this._observer.disconnect();
            this._observer = null;
        }
        BRP.ViewBase.prototype.destroy.call(this);
    };

    BRP.BattleRoyaleStickyPanel = BattleRoyaleStickyPanel;
})();
