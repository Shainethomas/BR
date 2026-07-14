/**
 * Body-appended store overlay (same floating-above-everything pattern as
 * $$.confirm) — Health refills (paid in Diamonds) and Diamond packages
 * (mock IAP, no payment gateway). Opened from anywhere via the static
 * BattleRoyaleStoreModal.open({tab, neededHealth}) entry point:
 *   - the top stats bar's Diamonds/Health pills
 *   - BattleRoyaleJoinPanel, when a join is blocked for lack of Health
 *     (neededHealth = how much more is required to hit ENTRY_HEALTH_COST)
 *
 * Diamonds never buy in-battle power here — only Health, i.e. time, not
 * strength. Diamond packages show no mock dollar price, just the grant.
 */
(function () {
    'use strict';

    function BattleRoyaleStoreModal(opts) {
        BRP.ViewBase.call(this);
        this._neededHealth = (opts && opts.neededHealth) || 0;
        this._pending = false;
        this._render((opts && opts.tab) || 'health');
        this.sub(BRP.User, 'USER_INFO_UPDATE', this.onUserInfoUpdate);
        document.body.appendChild(this.el);
    }

    BattleRoyaleStoreModal.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleStoreModal.open = function (opts) {
        if (BattleRoyaleStoreModal._active) {
            BattleRoyaleStoreModal._active.destroy();
        }
        BattleRoyaleStoreModal._active = new BattleRoyaleStoreModal(opts);
    };

    BattleRoyaleStoreModal.prototype.destroy = function () {
        BRP.ViewBase.prototype.destroy.call(this);
        if (BattleRoyaleStoreModal._active === this) {
            BattleRoyaleStoreModal._active = null;
        }
    };

    BattleRoyaleStoreModal.prototype._render = function (tab) {
        this.el = $$.el('div', 'StoreModalOverlay');
        this.el.innerHTML =
            '<div class="StoreModalBox">' +
                '<button class="StoreModalClose">✕</button>' +
                '<div class="StoreModalTitle">THE STORE</div>' +
                '<div class="StoreTabs">' +
                    '<button class="StoreTabBtn" data-tab="health"><img src="assets/ui/health.png" alt=""> HEALTH</button>' +
                    '<button class="StoreTabBtn" data-tab="diamonds">💎 DIAMONDS</button>' +
                '</div>' +
                '<div class="StoreNeededBanner hidden"></div>' +
                '<div class="StorePanel StorePanelHealth"></div>' +
                '<div class="StorePanel StorePanelDiamonds"></div>' +
            '</div>';

        var self = this;
        this.q('.StoreModalClose').addEventListener('click', function () {
            self.destroy();
        });
        this.qa('.StoreTabBtn').forEach(function (btn) {
            btn.addEventListener('click', function () {
                self._setTab(btn.getAttribute('data-tab'));
            });
        });
        this._setTab(tab);
    };

    BattleRoyaleStoreModal.prototype._setTab = function (tab) {
        this._tab = tab;
        this.qa('.StoreTabBtn').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
        });
        this.q('.StorePanelHealth').classList.toggle('hidden', tab !== 'health');
        this.q('.StorePanelDiamonds').classList.toggle('hidden', tab !== 'diamonds');
        this._renderHealth();
        this._renderDiamonds();
    };

    BattleRoyaleStoreModal.prototype._renderHealth = function () {
        if (!this.el) {
            return;
        }
        var cfg = BRP.Config.ECONOMY;
        var eco = BRP.User.getEco();
        var regen = $$.calcHealthRegen(eco, BRP.User.now());
        var missing = eco.maxHealth - regen.health;

        var banner = this.q('.StoreNeededBanner');
        if (this._neededHealth > 0 && regen.health < cfg.ENTRY_HEALTH_COST) {
            banner.classList.remove('hidden');
            banner.textContent = 'You need ' + cfg.ENTRY_HEALTH_COST + ' Health to join — you have ' + regen.health + '.';
        } else {
            banner.classList.add('hidden');
        }

        var html = '<div class="StoreHealthRow"><img src="assets/ui/health.png" alt=""> <span>' +
            regen.health + ' / ' + eco.maxHealth + '</span></div>';

        if (missing <= 0) {
            html += '<div class="StoreHint">Health is full.</div>';
        } else {
            var fullCost = missing * cfg.DIAMONDS_PER_HEALTH;
            html += '<button class="BtnRefill" data-amount="' + missing + '"' +
                (eco.diamonds < fullCost ? ' disabled' : '') +
                '>Refill to Full — ' + fullCost + '💎</button>';

            if (this._neededHealth > 0 && this._neededHealth < missing) {
                var needCost = this._neededHealth * cfg.DIAMONDS_PER_HEALTH;
                html += '<button class="BtnRefill BtnRefillNeeded" data-amount="' + this._neededHealth + '"' +
                    (eco.diamonds < needCost ? ' disabled' : '') +
                    '>Refill Just ' + this._neededHealth + ' — ' + needCost + '💎</button>';
            }

            if (eco.diamonds < fullCost) {
                html += '<div class="StoreHint">Not enough Diamonds — <button class="LinkGetDiamonds">get more</button>, ' +
                    'or wait — Health regenerates 1 point every minute, for free.</div>';
            }
        }
        this.q('.StorePanelHealth').innerHTML = html;

        var self = this;
        this.qa('.BtnRefill').forEach(function (btn) {
            btn.addEventListener('click', function () {
                self._doRefill(parseInt(btn.getAttribute('data-amount'), 10));
            });
        });
        var link = this.q('.LinkGetDiamonds');
        if (link) {
            link.addEventListener('click', function () {
                self._setTab('diamonds');
            });
        }
    };

    BattleRoyaleStoreModal.prototype._renderDiamonds = function () {
        if (!this.el) {
            return;
        }
        var eco = BRP.User.getEco();
        var packages = BRP.Config.ECONOMY.DIAMOND_PACKAGES;
        var html = '<div class="StoreDiamondBalance">💎 ' + $$.formatNumber(eco.diamonds) + '</div>' +
            '<div class="DiamondPackageGrid">';
        packages.forEach(function (pkg) {
            html += '<button class="DiamondPackageCard" data-pkg="' + pkg.id + '">' +
                '<div class="PackageDiamonds">💎 ' + $$.formatNumber(pkg.diamonds) + '</div>' +
                '<div class="PackageLabel">' + $$.escapeHtml(pkg.label) + '</div>' +
                '<div class="PackageCta">GET</div>' +
                '</button>';
        });
        html += '</div><div class="StoreHint">Diamonds only ever buy Health refills — never in-battle power.</div>';
        this.q('.StorePanelDiamonds').innerHTML = html;

        var self = this;
        this.qa('.DiamondPackageCard').forEach(function (btn) {
            btn.addEventListener('click', function () {
                self._doBuyDiamonds(btn.getAttribute('data-pkg'), btn);
            });
        });
    };

    BattleRoyaleStoreModal.prototype._doRefill = function (amount) {
        if (!amount || this._pending) {
            return;
        }
        this._pending = true;
        var self = this;
        BRP.Gateway.call('economy.refill_health', {
            amount: amount
        }, function (response) {
            self._pending = false;
            if (!self.el) {
                return;
            }
            if (response.status === 's') {
                $$.flier('Refilled <b>' + amount + '</b> Health', 'pass');
                self._renderHealth();
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BattleRoyaleStoreModal.prototype._doBuyDiamonds = function (pkgId, btn) {
        if (this._pending) {
            return;
        }
        this._pending = true;
        btn.disabled = true;
        var self = this;
        BRP.Gateway.call('economy.buy_diamonds', {
            pkg: pkgId
        }, function (response) {
            self._pending = false;
            if (!self.el) {
                return;
            }
            if (response.status === 's') {
                $$.flier('💎 +' + response.granted + ' Diamonds added!', 'pass');
                self._renderDiamonds();
                self._renderHealth();
            } else {
                btn.disabled = false;
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BattleRoyaleStoreModal.prototype.onUserInfoUpdate = function (lui) {
        if (!lui || !lui.eco || !this.el) {
            return;
        }
        this._renderHealth();
        this._renderDiamonds();
    };

    BRP.BattleRoyaleStoreModal = BattleRoyaleStoreModal;
})();
