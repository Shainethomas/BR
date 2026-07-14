/**
 * BattleRoyaleEndSplash — full-screen match-result splash, shown once when
 * your battle resolves:
 *   win      → gold "VICTORY ROYALE" + confetti rain + prize cut
 *   dead     → red "ELIMINATED" + skull + who got you
 *   finished → "BATTLE FINISHED" + final rank (survived to the timeout)
 * Tap CONTINUE to dismiss; the ResultPanel underneath keeps the details.
 */
(function () {
    'use strict';

    var CONFETTI_COLORS = ['#ffc926', '#ff4130', '#9fe870', '#4da3ff', '#ffffff', '#ff8c1a'];

    function BattleRoyaleEndSplash(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._render();
    }

    BattleRoyaleEndSplash.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleEndSplash.prototype._render = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br) {
            return;
        }
        var me = br.getMyMember();
        var bri = br.getUserBattleRoyaleInfo();
        var stats = bri.stats || {};
        var iWon = br.getStatus() === 'e' && me && String(br.getWinnerUid()) === String(BRP.User.user_id);
        var iDied = br.isMyMemberDead();
        var variant = iWon ? 'win' : iDied ? 'dead' : 'finished';

        var rank = '';
        if (me && me.get('rnk')) {
            rank = '#' + me.get('rnk');
        } else if (me && me._rank !== null && br.getStatus() === 'a') {
            rank = '#' + (br.getSurvivorCount() + me._rank);
        }

        var title;
        var subtitle = '';
        if (iWon) {
            title = 'VICTORY<br>ROYALE';
            var pool = br.getPrizePool();
            subtitle = 'LAST MAN STANDING · <b>' + $$.formatCash(Math.round(pool * 0.5)) + '</b> PRIZE CUT';
        } else if (iDied) {
            title = 'ELIMINATED';
            var elimUid = br.getMyEliminatorUid();
            var elim = elimUid ? br.getMember(elimUid) : null;
            subtitle = elim ? 'Taken down by <b>' + $$.escapeHtml(elim.get('n') || elimUid) + '</b>' : 'You went down fighting';
        } else {
            title = 'BATTLE<br>FINISHED';
            subtitle = 'You survived to the final bell';
        }

        this.el = $$.el('div', 'BattleRoyaleEndSplash splash-' + variant);
        this.el.innerHTML =
            '<div class="SplashSmoke"></div>' +
            '<div class="SplashConfetti"></div>' +
            '<div class="SplashInner">' +
                (variant === 'dead' ? '<div class="SplashSkull"></div>' : '') +
                (variant === 'win' ? '<div class="SplashWinnerArt"></div>' : '') +
                '<div class="SplashTitle">' + title + '</div>' +
                (rank ? '<div class="SplashRank">FINAL RANK <b>' + rank + '</b></div>' : '') +
                '<div class="SplashSub">' + subtitle + '</div>' +
                '<div class="SplashStats">' +
                    '<div class="SplashStat"><span>' + (stats.kc || 0) + '</span><label>KILLS</label></div>' +
                    '<div class="SplashStat"><span>' + (stats.ac || 0) + '</span><label>ATTACKS</label></div>' +
                    '<div class="SplashStat"><span>' + br.getMemberCount() + '</span><label>PLAYERS</label></div>' +
                '</div>' +
                '<button class="BtnSplashContinue">CONTINUE</button>' +
            '</div>';

        if (variant === 'win') {
            this._spawnConfetti();
        }

        var self = this;
        this.q('.BtnSplashContinue').addEventListener('click', function () {
            self.el.classList.add('closing');
            setTimeout(function () {
                self.destroy();
            }, 320);
        });

        document.body.appendChild(this.el);
        requestAnimationFrame(function () {
            if (self.el) {
                self.el.classList.add('open');
            }
        });
    };

    BattleRoyaleEndSplash.prototype._spawnConfetti = function () {
        var container = this.q('.SplashConfetti');
        for (var i = 0; i < 48; i++) {
            var piece = $$.el('span', 'ConfettiPiece');
            piece.style.left = $$.rand(0, 100) + '%';
            piece.style.background = CONFETTI_COLORS[$$.rand(0, CONFETTI_COLORS.length - 1)];
            piece.style.animationDelay = ($$.rand(0, 2500) / 1000) + 's';
            piece.style.animationDuration = (2.4 + $$.rand(0, 2200) / 1000) + 's';
            piece.style.width = (0.3 + $$.rand(0, 4) / 10) + 'em';
            piece.style.transform = 'rotate(' + $$.rand(0, 360) + 'deg)';
            container.appendChild(piece);
        }
    };

    BRP.BattleRoyaleEndSplash = BattleRoyaleEndSplash;
})();
