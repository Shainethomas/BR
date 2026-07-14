/**
 * Port of TabBattleRoyale — the root tab / app shell.
 *
 * Sub-tabs mirror the real ones: landing (hidden — a specific battle) /
 * lobby / rewards. viewBattleRoyale(brId) is THE single entry point for
 * viewing a battle; canBoundaryReload(brId, context) is the centralized
 * one-shot guard for countdown-boundary reloads (contexts: join_expired,
 * waiting_expired, battle_end) — same as the original.
 *
 * Landing render is faithful too: getOrRefresh → JoinPanel stacked above
 * BattleRoyaleView when the battle is still open, BattleRoyaleView always.
 */
(function () {
    'use strict';

    var App = {

        _brId: null,
        _activeTab: null,
        _renderSeq: 0,
        _boundaryReloadedContexts: {},
        _views: [],
        _battleView: null,

        init: function () {
            var root = document.getElementById('AppRoot');
            root.innerHTML =
                '<div class="HeaderGraphicPanel">' +
                    '<div class="HeaderGraphicPanelLabel">BATTLE ROYALE</div>' +
                    '<div class="HeaderSub">100 PLAYERS · LAST MAN STANDING</div>' +
                    '<button class="BtnResetDemo" title="Clear saved state and restart the demo">RESET</button>' +
                '</div>' +
                '<div id="TopStatsBarRoot"></div>' +
                '<div class="TabPanel">' +
                    '<button class="TabPanelBtn" data-tab="lobby">LOBBY</button>' +
                    '<button class="TabPanelBtn" data-tab="rewards">REWARDS <span class="RewardsBadge hidden"></span></button>' +
                '</div>' +
                '<div class="PageHeader hidden">' +
                    '<button class="BtnBack">‹ BACK</button>' +
                    '<div class="PageTitle"></div>' +
                '</div>' +
                '<div id="TabContent"></div>';

            var self = this;
            var buttons = root.querySelectorAll('.TabPanelBtn');
            for (var i = 0; i < buttons.length; i++) {
                (function (btn) {
                    btn.addEventListener('click', function () {
                        self.renderTab(btn.getAttribute('data-tab'));
                    });
                })(buttons[i]);
            }
            root.querySelector('.BtnBack').addEventListener('click', function () {
                self.renderTab('lobby');
            });
            root.querySelector('.BtnResetDemo').addEventListener('click', function () {
                $$.confirm('Reset Demo', 'Wipe all saved battles, rewards and progress?', function (btnIndex) {
                    if (btnIndex === 2) {
                        BRP.MockServer.reset();
                    }
                }, ['Cancel', 'Yes, Reset']);
            });

            BRP.User.on('USER_ATOMIC_UPDATE', this.updateBadges, this);
            this.updateBadges();

            this._statsBar = new BRP.BattleRoyaleTopStatsBar();
            root.querySelector('#TopStatsBarRoot').appendChild(this._statsBar.el);

            // routing priority mirrors TabBattleRoyale.initialize:
            // own joined battle → straight to it, else lobby
            var myBrId = BRP.BattleRoyale.getMyBattleRoyaleId();
            if (myBrId) {
                this.viewBattleRoyale(myBrId);
            } else {
                this.renderTab('lobby');
            }
        },

        getBattleView: function () {
            return this._battleView;
        },

        // ------------------------------------------------------------------
        // boundary reload guard (one-shot per brId + context)
        // ------------------------------------------------------------------

        canBoundaryReload: function (brId, context) {
            var key = (brId || '') + ':' + context;
            if (this._boundaryReloadedContexts[key]) {
                return false;
            }
            this._boundaryReloadedContexts[key] = 1;
            return true;
        },

        // ------------------------------------------------------------------
        // navigation
        // ------------------------------------------------------------------

        viewBattleRoyale: function (brId) {
            brId = brId || BRP.BattleRoyale.getMyBattleRoyaleId();
            if (!brId) {
                this.renderTab('lobby');
                return;
            }
            this._brId = brId;
            this.renderTab('landing');
        },

        setPageHeader: function (title) {
            var header = document.querySelector('#AppRoot .PageHeader');
            header.classList.toggle('hidden', !title);
            header.querySelector('.PageTitle').textContent = title || '';
        },

        renderTab: function (tabId) {
            this._activeTab = tabId;
            var seq = ++this._renderSeq;
            var container = document.getElementById('TabContent');

            // destroy previous tree (views unsubscribe their lib listeners)
            for (var i = 0; i < this._views.length; i++) {
                this._views[i].destroy();
            }
            this._views = [];
            this._battleView = null;
            container.innerHTML = '';
            window.scrollTo(0, 0);

            var buttons = document.querySelectorAll('#AppRoot .TabPanelBtn');
            for (var b = 0; b < buttons.length; b++) {
                buttons[b].classList.toggle('active', buttons[b].getAttribute('data-tab') === tabId);
            }

            if (tabId === 'lobby') {
                this.setPageHeader('');
                var page = new BRP.BattleRoyaleListPage();
                this._views.push(page);
                container.appendChild(page.el);
                return;
            }

            if (tabId === 'rewards') {
                this.setPageHeader('');
                var rewards = new BRP.BattleRoyaleRewardsPage();
                this._views.push(rewards);
                container.appendChild(rewards.el);
                return;
            }

            if (tabId === 'landing') {
                var self = this;
                var brId = this._brId;
                BRP.BattleRoyale.getOrRefresh(brId, function (br) {
                    if (seq !== self._renderSeq || !br) {
                        return;
                    }
                    self.setPageHeader(br.getBattleName());
                    BRP.BattleRoyale.viewingBattleRoyale = br;

                    // open battle → JoinPanel stacked ABOVE the view (faithful)
                    var status = br.getStatus();
                    if (status === '' || status === 'o') {
                        var joinPanel = new BRP.BattleRoyaleJoinPanel(brId);
                        self._views.push(joinPanel);
                        container.appendChild(joinPanel.el);
                    }

                    var view = new BRP.BattleRoyaleView(brId);
                    self._views.push(view);
                    self._battleView = view;
                    container.appendChild(view.el);
                    view.checkTimer();
                });
            }
        },

        // ------------------------------------------------------------------
        // rewards badge (atomic 'brrwd', same as User.js:1097 wiring)
        // ------------------------------------------------------------------

        updateBadges: function () {
            var badge = document.querySelector('#AppRoot .RewardsBadge');
            if (!badge) {
                return;
            }
            var count = BRP.User.atomic('brrwd', 0);
            badge.classList.toggle('hidden', !count);
            badge.textContent = count || '';
        }
    };

    BRP.App = App;

    // ---- boot sequence: intro splash, then game launch (mirrors app launch →
    // User.setInfo → BattleRoyale.init), with Battle Royale as the game itself ----
    window.addEventListener('DOMContentLoaded', function () {
        BRP.GameIntro.show(function () {
            BRP.MockServer.init();
            BRP.User.init();
            BRP.BattleRoyale.init();
            BRP.App.init();
        });
    });
})();
