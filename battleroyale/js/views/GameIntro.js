/**
 * GameIntro — the game's boot splash. Plays a short animated logo intro
 * with a fake "deploying" load bar, then waits for a tap and hands off to
 * the caller (App boot), which mounts the Battle Royale feature as the
 * actual game screen.
 */
(function () {
    'use strict';

    var GameIntro = {

        show: function (onDone) {
            var root = document.getElementById('SplashRoot');
            if (!root) {
                onDone();
                return;
            }

            root.innerHTML =
                '<div class="GameIntroScreen">' +
                    '<div class="GameIntroStripe top"></div>' +
                    '<div class="GameIntroGlow"></div>' +
                    '<div class="GameIntroSkull"></div>' +
                    '<div class="GameIntroBody">' +
                        '<div class="GameIntroLogo">' +
                            '<span class="GameIntroLogoLine1">BATTLE</span>' +
                            '<span class="GameIntroLogoLine2">ROYALE</span>' +
                        '</div>' +
                        '<div class="GameIntroTagline">100 ENTER &middot; ONE SURVIVES</div>' +
                        '<div class="GameIntroLoadBox">' +
                            '<div class="GameIntroLoadBar"><div class="GameIntroLoadFill"></div></div>' +
                            '<div class="GameIntroLoadLabel">DEPLOYING <span class="GameIntroLoadPct">0%</span></div>' +
                        '</div>' +
                        '<button class="GameIntroTapBtn hidden">TAP TO DEPLOY &#9656;</button>' +
                    '</div>' +
                    '<div class="GameIntroStripe bottom"></div>' +
                '</div>';

            var screen = root.querySelector('.GameIntroScreen');
            var fill = root.querySelector('.GameIntroLoadFill');
            var pct = root.querySelector('.GameIntroLoadPct');
            var tapBtn = root.querySelector('.GameIntroTapBtn');

            var DURATION = 2200;
            var start = null;
            var loaded = false;
            var leaving = false;
            var raf = null;

            function finishLoad() {
                if (loaded) {
                    return;
                }
                loaded = true;
                if (raf) {
                    cancelAnimationFrame(raf);
                }
                fill.style.width = '100%';
                pct.textContent = '100%';
                tapBtn.classList.remove('hidden');
            }

            function tick(ts) {
                if (start === null) {
                    start = ts;
                }
                var t = Math.min(1, (ts - start) / DURATION);
                var p = Math.floor(t * 100);
                fill.style.width = p + '%';
                pct.textContent = p + '%';
                if (t >= 1) {
                    finishLoad();
                    return;
                }
                raf = requestAnimationFrame(tick);
            }
            raf = requestAnimationFrame(tick);

            function enterGame() {
                if (leaving) {
                    return;
                }
                leaving = true;
                screen.classList.add('leaving');
                setTimeout(function () {
                    root.innerHTML = '';
                    onDone();
                }, 550);
            }

            screen.addEventListener('click', function () {
                if (!loaded) {
                    finishLoad();
                    return;
                }
                enterGame();
            });
        }
    };

    BRP.GameIntro = GameIntro;
})();
