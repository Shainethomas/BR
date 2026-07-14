/**
 * Port of BattleRoyaleJoinPanel — pre-battle lobby card.
 * Countdown to getTimeStart(), joined-player progress bar, JOIN/LEAVE,
 * tier stats. On countdown expiry: one-shot boundary reload through
 * App.canBoundaryReload(brId, 'join_expired') → App.viewBattleRoyale.
 */
(function () {
    'use strict';

    function BattleRoyaleJoinPanel(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._brActionPending = false;
        this._render();
        this.sub(BRP.User, 'TIMER_TICK', this.onTickTimer);
        this.setData();
    }

    BattleRoyaleJoinPanel.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleJoinPanel.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleJoinPanel');
        this.el.innerHTML =
            '<div class="JoinTitleRow">' +
                '<img class="JoinBattleIcon" src="assets/castle.svg" alt="">' +
                '<div class="JoinTitleText">' +
                    '<div class="JoinTitleName">BATTLE ROYALE</div>' +
                    '<div class="TierName"></div>' +
                '</div>' +
                '<div class="DifficultyBadge"></div>' +
            '</div>' +
            '<div class="JoinTopSection">' +
                '<div class="StartsInBox">' +
                    '<div class="BoxLabel">STARTS IN</div>' +
                    '<div class="CountdownCards">' +
                        '<div class="CdCard"><span class="StartsInHoursValue">0</span><label>HRS</label></div>' +
                        '<div class="CdCard"><span class="StartsInMinutesValue">0</span><label>MIN</label></div>' +
                        '<div class="CdCard"><span class="StartsInSecondsValue">0</span><label>SEC</label></div>' +
                    '</div>' +
                '</div>' +
                '<div class="PlayersJoinedBox">' +
                    '<div class="BoxLabel">PLAYERS JOINED</div>' +
                    '<div class="PlayerCount">0 / 0</div>' +
                    '<div class="PlayerProgressBar"><div class="PlayerProgressFill"></div></div>' +
                    '<div class="SpotsRemaining"></div>' +
                '</div>' +
            '</div>' +
            '<div class="JoinCtaFrame"><button class="BtnJoin">JOIN BATTLE</button></div>' +
            '<div class="JoinHealthCost"><img src="assets/ui/health.png" alt=""> Costs ' +
                BRP.Config.ECONOMY.ENTRY_HEALTH_COST + ' Health to enter</div>' +
            '<button class="BtnLeave hidden">LEAVE BATTLE</button>' +
            '<div class="RescheduleNote">📅 Not ready? This event reschedules with a new number until you join.</div>' +
            '<div class="JoinStatsRow">' +
                '<div class="JoinStat"><span class="MaxPlayers">-</span><label>MAX PLAYERS</label></div>' +
                '<div class="JoinStat"><span class="Duration">-</span><label>DURATION</label></div>' +
                '<div class="JoinStat"><span class="BasePrizePool">-</span><label>BASE PRIZE</label></div>' +
                '<div class="JoinStat"><span class="LevelRangeValue">-</span><label>LEVELS</label></div>' +
                '<div class="JoinStat"><span class="StatusValue">-</span><label>STATUS</label></div>' +
            '</div>' +
            '<div class="JoinInfoPanel">' +
                '<div class="JoinInfoTitle">HOW IT WORKS</div>' +
                '<ul>' +
                    '<li>100 players drop into the map with full Royal Health.</li>' +
                    '<li>Every zone cycle pulls all survivors toward the center.</li>' +
                    '<li>You can only attack players inside your zone range.</li>' +
                    '<li>Collect airdrops for med kits and combat boosts.</li>' +
                    '<li>Last player standing takes the biggest cut of the prize pool.</li>' +
                '</ul>' +
            '</div>';

        var self = this;
        this.q('.BtnJoin').addEventListener('click', function () {
            self.onTapBtnJoin();
        });
        this.q('.BtnLeave').addEventListener('click', function () {
            self.onTapBtnLeave();
        });
    };

    BattleRoyaleJoinPanel.prototype.setData = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var range = br.getLevelRange();
        var joined = br.getMemberCount();
        var max = br.max_players || 1;
        var pct = Math.min(100, (joined / max) * 100);
        var spots = Math.max(0, max - joined);

        this.q('.TierName').textContent = br.getTierName() + ' — ' + br.getBattleName();

        var diff = (br._tierConf && br._tierConf.C && br._tierConf.C.diff) || 'easy';
        var diffBadge = this.q('.DifficultyBadge');
        diffBadge.textContent = diff.toUpperCase();
        diffBadge.className = 'DifficultyBadge diff-' + diff;
        this.q('.PlayerCount').textContent = joined + ' / ' + max;
        this.q('.PlayerProgressFill').style.width = pct + '%';
        this.q('.SpotsRemaining').textContent = spots > 0 ? spots + ' spots remaining' : 'FULL';
        this.q('.MaxPlayers').textContent = max;
        this.q('.Duration').textContent = $$.formatDuration(br.tdr);
        this.q('.BasePrizePool').textContent = $$.formatCash(br.getBasePrizePool());
        this.q('.LevelRangeValue').textContent = range.min + '-' + range.max;

        var statusMap = {
            o: ['OPEN', 'state-open'],
            w: ['WAITING', 'state-waiting'],
            a: ['ACTIVE', 'state-active'],
            e: ['ENDED', 'state-ended']
        };
        var entry = statusMap[br.getStatus()] || ['UNKNOWN', ''];
        var statusEl = this.q('.StatusValue');
        statusEl.textContent = entry[0];
        statusEl.className = 'StatusValue ' + entry[1];

        var progressBox = this.q('.PlayersJoinedBox');
        progressBox.classList.remove('state-plenty', 'state-filling', 'state-critical', 'state-full');
        if (spots === 0) {
            progressBox.classList.add('state-full');
        } else if (pct >= 85) {
            progressBox.classList.add('state-critical');
        } else if (pct >= 50) {
            progressBox.classList.add('state-filling');
        } else {
            progressBox.classList.add('state-plenty');
        }

        var isMember = br.isUserMember(BRP.User.user_id);
        this.q('.JoinCtaFrame').classList.toggle('hidden', isMember || br.getStatus() !== 'o');
        this.q('.BtnLeave').classList.toggle('hidden', !isMember || br.getStatus() !== 'o');
    };

    BattleRoyaleJoinPanel.prototype.onTickTimer = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var remaining = Math.max(0, br.getTimeStart() - BRP.User.now());
        this.q('.StartsInHoursValue').textContent = Math.floor(remaining / 3600);
        this.q('.StartsInMinutesValue').textContent = Math.floor((remaining % 3600) / 60);
        this.q('.StartsInSecondsValue').textContent = remaining % 60;
        this.setData();

        // key includes ts so every reschedule gets its own one-shot boundary
        if (remaining <= 0 && BRP.App.canBoundaryReload(this._brId, 'join_expired:' + br.getTimeStart())) {
            var brId = this._brId;
            setTimeout(function () {
                BRP.App.viewBattleRoyale(brId);
            }, 1000 + Math.random() * 2000);
        }
    };

    BattleRoyaleJoinPanel.prototype.onTapBtnJoin = function () {
        if (this._brActionPending) {
            return;
        }
        var cost = BRP.Config.ECONOMY.ENTRY_HEALTH_COST;
        var regen = $$.calcHealthRegen(BRP.User.getEco(), BRP.User.now());
        if (regen.health < cost) {
            BRP.BattleRoyaleStoreModal.open({
                tab: 'health',
                neededHealth: cost - regen.health
            });
            return;
        }
        this._brActionPending = true;
        var self = this;
        var brId = this._brId;
        BRP.BattleRoyale.join(brId, function (response) {
            self._brActionPending = false;
            if (response.status === 's') {
                $$.flier('You joined the Battle Royale! Get ready…', 'pass');
                BRP.App.viewBattleRoyale(brId);
            } else {
                BRP.Gateway.showErrorMsg(response);
            }
        });
    };

    BattleRoyaleJoinPanel.prototype.onTapBtnLeave = function () {
        if (this._brActionPending) {
            return;
        }
        var self = this;
        var brId = this._brId;
        $$.confirm('Leave Battle', 'Are you sure you want to leave this Battle Royale?', function (btnIndex) {
            if (btnIndex !== 2) {
                return;
            }
            self._brActionPending = true;
            BRP.BattleRoyale.leave(brId, function (response) {
                self._brActionPending = false;
                if (response.status === 's') {
                    $$.flier('You left the Battle Royale.', 'info');
                    BRP.App.viewBattleRoyale(brId);
                } else {
                    BRP.Gateway.showErrorMsg(response);
                }
            });
        }, ['Cancel', 'Yes, Leave']);
    };

    BRP.BattleRoyaleJoinPanel = BattleRoyaleJoinPanel;
})();
