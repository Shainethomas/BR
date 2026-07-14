/**
 * Port of BattleRoyaleView — the battle-screen orchestrator.
 *
 * Computes a display mode (open | active | ended | dead) from
 * getStatus() + isMyMemberDead() and stamps it as a mode-* class — child
 * visibility is CSS-driven, exactly like the original. Owns:
 *   ResultPanel · TopPanel · map section (MapView + winners podium) ·
 *   sub-tabs (TARGETS PlayerList / EVENTS log) · StickyPanel (dynamic)
 *
 * Time-driven behaviour hangs off User TIMER_TICK (checkTimer):
 *   waiting→active boundary, battle-end boundary, self-death detection,
 *   zone-cycle advance re-render. Room events arrive via BR_ROOM_EVENT.
 */
(function () {
    'use strict';

    function BattleRoyaleView(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._attackPending = false;
        this._observedAliveInBattle = false;
        this._lastTraversalCycle = -1;
        this._eventLog = [];
        this._children = {};
        this._stickyPanel = null;
        this._activeSubTab = 'targets';
        this._lastObservedDmg = null;
        this._damageFlashEl = null;
        this._render();
        this.sub(BRP.BattleRoyale, 'BR_ROOM_EVENT', this.onBrRoomEvent);
        this.sub(BRP.BattleRoyale, 'BR_STATS_UPDATE', this.onBrStatsFlash);
        this.sub(BRP.User, 'TIMER_TICK', this.checkTimer);
        this.setData(brId);
    }

    BattleRoyaleView.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleView.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleView');
        this.el.innerHTML =
            '<div class="ResultPanelSlot"></div>' +
            '<div class="RoutePanelSlot"></div>' +
            '<div class="TopPanelSlot"></div>' +
            '<div class="BattleMapSection">' +
                '<div class="MapSlot"></div>' +
                '<div class="BattleWinners"></div>' +
            '</div>' +
            '<div class="ContentTabs">' +
                '<button class="TabBtn active" data-tab="targets">PLAYERS</button>' +
                '<button class="TabBtn" data-tab="events">EVENTS</button>' +
            '</div>' +
            '<div class="TabContentSlot"></div>';

        var self = this;
        this.qa('.TabBtn').forEach(function (btn) {
            btn.addEventListener('click', function () {
                self.onToggleContentTab(btn.getAttribute('data-tab'));
            });
        });
    };

    // ------------------------------------------------------------------
    // data / children
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.setData = function (brId) {
        this._brId = brId || this._brId;
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        BRP.BattleRoyale.viewingBattleRoyale = br;

        if (!this._observedAliveInBattle && br.getUserBattleRoyaleInfo().br_id && !br.isMyMemberDead()) {
            this._observedAliveInBattle = true;
        }

        this.syncStateVisibility(br);

        if (!this._children.routePanel) {
            this._children.routePanel = new BRP.BattleRoyaleRoutePanel(this._brId);
            this.q('.RoutePanelSlot').appendChild(this._children.routePanel.el);
        } else {
            this._children.routePanel.setData(this._brId);
        }

        if (!this._children.topPanel) {
            this._children.topPanel = new BRP.BattleRoyaleViewTopPanel(this._brId);
            this.q('.TopPanelSlot').appendChild(this._children.topPanel.el);
        } else {
            this._children.topPanel.setData(this._brId);
        }

        if (!this._children.mapView) {
            this._children.mapView = new BRP.BattleRoyaleMapView(this._brId);
            this.q('.MapSlot').appendChild(this._children.mapView.el);
        }
        this._children.mapView.setBattleData(this._brId);

        if (!this._children.resultPanel) {
            this._children.resultPanel = new BRP.BattleRoyaleResultPanel(this._brId);
            this.q('.ResultPanelSlot').appendChild(this._children.resultPanel.el);
        } else {
            this._children.resultPanel.setData(this._brId);
        }

        this._renderSubTab();
        this.updateWinners(br);
        this.updateStickyPanel(br);
        this._updateTabLabel(br);

        // seed the damage baseline so the first update isn't a false flash
        var bri = br.getUserBattleRoyaleInfo();
        if (this._lastObservedDmg === null && bri.br_id && bri.stats) {
            this._lastObservedDmg = parseFloat(bri.stats.dmg) || 0;
        }
        this._maybeShowEndSplash(br);
    };

    // ------------------------------------------------------------------
    // end splash + damage flash
    // ------------------------------------------------------------------

    /** One-shot full-screen result splash when MY battle resolves. */
    BattleRoyaleView.prototype._maybeShowEndSplash = function (br) {
        var bri = br.getUserBattleRoyaleInfo();
        if (!bri.br_id) {
            return;
        }
        var status = br.getStatus();
        var dead = br.isMyMemberDead();
        if (status !== 'e' && !(status === 'a' && dead)) {
            return;
        }
        if (!BRP.App.canBoundaryReload(this._brId, 'end_splash')) {
            return;
        }
        new BRP.BattleRoyaleEndSplash(this._brId);
    };

    /** Red screen-edge vignette whenever my damage total goes UP. */
    BattleRoyaleView.prototype.onBrStatsFlash = function (brId) {
        if (brId !== this._brId) {
            return;
        }
        var bri = BRP.User.getBattleRoyaleInfo();
        if (bri.br_id !== brId || !bri.stats) {
            return;
        }
        var dmg = parseFloat(bri.stats.dmg) || 0;
        if (this._lastObservedDmg !== null && dmg > this._lastObservedDmg) {
            this._flashDamage();
        }
        this._lastObservedDmg = dmg;
    };

    BattleRoyaleView.prototype._flashDamage = function () {
        if (!this._damageFlashEl) {
            this._damageFlashEl = $$.el('div', 'DamageFlash');
            document.body.appendChild(this._damageFlashEl);
        }
        var el = this._damageFlashEl;
        el.classList.remove('hit');
        // force reflow so back-to-back hits restart the animation
        void el.offsetWidth;
        el.classList.add('hit');
    };

    BattleRoyaleView.prototype.syncStateVisibility = function (br) {
        var status = br.getStatus();
        var mode;
        if (status === 'e') {
            mode = 'ended';
        } else if (status === 'a' && br.isMyMemberDead() && br.getUserBattleRoyaleInfo().br_id) {
            mode = 'dead';
        } else if (status === 'a' || status === 'w') {
            mode = 'active';
        } else {
            mode = 'open';
        }
        this.el.classList.remove('mode-open', 'mode-active', 'mode-ended', 'mode-dead');
        this.el.classList.add('mode-' + mode);
    };

    BattleRoyaleView.prototype._updateTabLabel = function (br) {
        // PLAYERS → LEADERBOARD (ended) → STANDINGS (dead), like the original
        var label = 'PLAYERS';
        if (br.getStatus() === 'e') {
            label = 'LEADERBOARD';
        } else if (br.isMyMemberDead()) {
            label = 'STANDINGS';
        }
        var btn = this.q('.TabBtn[data-tab="targets"]');
        if (btn) {
            btn.textContent = label;
        }
    };

    // ------------------------------------------------------------------
    // sub-tabs (targets / events)
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.onToggleContentTab = function (tabId) {
        this._activeSubTab = tabId;
        var self = this;
        this.qa('.TabBtn').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-tab') === self._activeSubTab);
        });
        this._renderSubTab();
    };

    BattleRoyaleView.prototype._renderSubTab = function () {
        var slot = this.q('.TabContentSlot');
        if (!slot) {
            return;
        }
        if (this._activeSubTab === 'targets') {
            if (!this._children.playerList) {
                if (this._children.eventLog) {
                    this._children.eventLog = null;
                }
                slot.innerHTML = '';
                this._children.playerList = new BRP.BattleRoyalePlayerList(this._brId);
                slot.appendChild(this._children.playerList.el);
            } else {
                this._children.playerList.syncTargetsList();
            }
        } else {
            if (this._children.playerList) {
                this._children.playerList.destroy();
                this._children.playerList = null;
            }
            slot.innerHTML = '';
            var log = $$.el('div', 'BattleRoyaleEventsFeed');
            if (!this._eventLog.length) {
                log.appendChild($$.el('div', 'PlayerListEmpty', 'No battle events yet.'));
            }
            for (var i = 0; i < this._eventLog.length; i++) {
                log.appendChild($$.el('div', 'BattleEventItem', this._eventLog[i]));
            }
            slot.appendChild(log);
            this._children.eventLog = log;
        }
    };

    BattleRoyaleView.prototype.createUpdateEventItem = function (eventData, notifType) {
        var n = (eventData.nfo && eventData.nfo.n) || {};
        var html = '';
        if (notifType === 'br_atk' && n.bratk && n.bratk.k) {
            html = '💀 <b>' + $$.escapeHtml((n.bratk.a || {}).n || '?') + '</b> eliminated <b>' +
                $$.escapeHtml((n.bratk.d || {}).n || '?') + '</b>';
        } else if (notifType === 'brj' && n.names) {
            html = '👤 <b>' + $$.escapeHtml(n.names.join(', ')) + '</b> joined the battle';
        } else if (notifType === 'br_prep') {
            html = '⏳ Battle is preparing — spawn positions assigned';
        } else if (notifType === 'br_start') {
            html = '🔫 <b>THE BATTLE HAS STARTED!</b>';
        } else if (notifType === 'br_end') {
            html = '🏁 <b>THE BATTLE HAS ENDED</b>';
        } else if (notifType === 'br_reschedule') {
            html = '📅 Event rescheduled as <b>' + $$.escapeHtml(n.n || '') + '</b>';
        }
        if (!html) {
            return;
        }
        this._eventLog.unshift(html);
        if (this._eventLog.length > 30) {
            this._eventLog.pop();
        }
        if (this._activeSubTab === 'events') {
            this._renderSubTab();
        }
    };

    // ------------------------------------------------------------------
    // room events
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.onBrRoomEvent = function (brId, eventData, notifType) {
        if (brId !== this._brId || !this.el) {
            return;
        }
        if (notifType === 'br_end') {
            this._triggerBattleEndReload();
        } else if (notifType === 'br_reschedule') {
            var br = BRP.BattleRoyale.get(this._brId);
            if (br) {
                $$.flier('Event rescheduled: <b>' + $$.escapeHtml(br.getBattleName()) + '</b> — join before it starts!', 'info');
                BRP.App.setPageHeader(br.getBattleName());
            }
            this.setData(this._brId);
        } else if (notifType !== 'brj' && notifType !== 'br_atk_tick') {
            this.setData(this._brId);
        } else if (notifType === 'br_atk_tick' && this._children.playerList) {
            this._children.playerList.syncTargetsList();
        }
        this.createUpdateEventItem(eventData, notifType);
    };

    BattleRoyaleView.prototype._triggerBattleEndReload = function () {
        if (!BRP.App.canBoundaryReload(this._brId, 'battle_end')) {
            return;
        }
        $$.flier('Hold on… fetching the battle results', 'info');
        var brId = this._brId;
        setTimeout(function () {
            BRP.App.viewBattleRoyale(brId);
        }, 1000 + Math.random() * 2000);
    };

    // ------------------------------------------------------------------
    // timer boundaries
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.checkTimer = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var now = BRP.User.now();
        var status = br.getStatus();

        if (status === 'w') {
            if (now >= br.getTimeStart() + br.wt &&
                BRP.App.canBoundaryReload(this._brId, 'waiting_expired')) {
                var brId = this._brId;
                setTimeout(function () {
                    BRP.App.viewBattleRoyale(brId);
                }, 1000 + Math.random() * 2000);
            }
            return;
        }

        if (status !== 'a') {
            return;
        }

        // self-death transition → full reload into dead mode
        if (this._observedAliveInBattle && br.isMyMemberDead()) {
            this._observedAliveInBattle = false;
            this._triggerBattleEndReload();
            return;
        }

        // end-time expiry (server should fire br_end; this is the fallback)
        if (br.getTimeEnd() && now >= br.getTimeEnd() + 3) {
            this._triggerBattleEndReload();
            return;
        }

        // zone-cycle advance → re-render targets + map
        var timing = br.getTiming(now);
        if (timing.cycleIndex !== this._lastTraversalCycle) {
            this._lastTraversalCycle = timing.cycleIndex;
            this.setData(this._brId);
        }
    };

    // ------------------------------------------------------------------
    // combat
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.attackPlayer = function (uid, brId) {
        if (this._attackPending) {
            return;
        }
        this._attackPending = true;
        var self = this;
        // mirrors MyApp.libs.Attack.attackNow({ ouid, at: 'br', br_id })
        BRP.Gateway.call('attack.do_attack', {
            ouid: uid,
            at: 'br',
            br_id: brId || this._brId
        }, function (response) {
            self._attackPending = false;
            if (!self.el) {
                return;
            }
            if (response.status === 's') {
                new BRP.BattleRoyaleFightBox(response.bratk, self._brId);
                self.setData(self._brId);
            } else {
                BRP.Gateway.showErrorMsg(response);
                self.setData(self._brId);
            }
        });
    };

    // ------------------------------------------------------------------
    // winners podium (ended state, ranks 1-3 overlaid on the map)
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.updateWinners = function (br) {
        var container = this.q('.BattleWinners');
        if (!container) {
            return;
        }
        container.innerHTML = '';
        if (br.getStatus() !== 'e') {
            return;
        }
        var winners = br.getAllMembers().filter(function (m) {
            var rnk = m.get('rnk');
            return rnk >= 1 && rnk <= 3;
        }).sort(function (a, b) {
            return a.get('rnk') - b.get('rnk');
        });
        var medals = ['🥇', '🥈', '🥉'];
        winners.forEach(function (member) {
            var rnk = member.get('rnk');
            var item = $$.el('div', 'BattleRoyaleWinnersItem rank-' + rnk,
                '<div class="WinnerMedal">' + medals[rnk - 1] + '</div>' +
                '<div class="WinnerName">' + $$.escapeHtml(member.get('n') || member.uid) + '</div>' +
                '<div class="WinnerStats">' + (member.get('kc') || 0) + ' kills</div>');
            container.appendChild(item);
        });
    };

    // ------------------------------------------------------------------
    // sticky HUD
    // ------------------------------------------------------------------

    BattleRoyaleView.prototype.updateStickyPanel = function (br) {
        var shouldExist = br.getStatus() === 'a' &&
            !!br.getUserBattleRoyaleInfo().br_id && !br.isMyMemberDead();
        if (shouldExist && !this._stickyPanel) {
            var anchor = this._children.topPanel ? this._children.topPanel.q('.BoostListPanel') : null;
            this._stickyPanel = new BRP.BattleRoyaleStickyPanel(this._brId, anchor);
        } else if (!shouldExist && this._stickyPanel) {
            this._stickyPanel.destroy();
            this._stickyPanel = null;
        } else if (this._stickyPanel) {
            this._stickyPanel.setData();
        }
    };

    BattleRoyaleView.prototype.destroy = function () {
        if (BRP.BattleRoyale.viewingBattleRoyale &&
            BRP.BattleRoyale.viewingBattleRoyale.br_id === this._brId) {
            BRP.BattleRoyale.viewingBattleRoyale = null;
        }
        if (this._damageFlashEl && this._damageFlashEl.parentNode) {
            this._damageFlashEl.parentNode.removeChild(this._damageFlashEl);
        }
        this._damageFlashEl = null;
        if (this._stickyPanel) {
            this._stickyPanel.destroy();
            this._stickyPanel = null;
        }
        for (var key in this._children) {
            if (this._children[key] && this._children[key].destroy) {
                this._children[key].destroy();
            }
        }
        this._children = {};
        BRP.ViewBase.prototype.destroy.call(this);
    };

    BRP.BattleRoyaleView = BattleRoyaleView;
})();
