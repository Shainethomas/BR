/**
 * Port of BattleRoyaleFightBox — the attack-result window (the real one is
 * mounted inside AttackRewardPanel; here it's a modal). Renders the bratk
 * payload from attack.do_attack: attacker/defender columns with damage
 * dealt, HP remaining, elimination state, loot, plus next in-range targets
 * for attack chaining.
 */
(function () {
    'use strict';

    function BattleRoyaleFightBox(bratk, brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._bratk = bratk;
        this._render();
    }

    BattleRoyaleFightBox.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleFightBox.prototype._render = function () {
        var bratk = this._bratk;
        var a = bratk.a || {};
        var d = bratk.d || {};
        var br = BRP.BattleRoyale.get(this._brId);
        var maxHealth = br ? br.max_health : 100;
        var killed = d.st === 'd';
        var iDied = a.st === 'd';

        this.el = $$.el('div', 'FightBoxOverlay');
        var lootHtml = '';
        var li = bratk.li || {};
        var lootParts = [];
        for (var itemId in li) {
            var item = $$.getGroupItem('BATTLE_ROYALE_ITEMS', itemId);
            lootParts.push((item ? item.icon + ' ' + $$.locale(item, 'name') : itemId) + ' x' + li[itemId]);
        }
        if (lootParts.length) {
            lootHtml = '<div class="FightLoot">📦 Looted: ' + lootParts.join(', ') + '</div>';
        }

        this.el.innerHTML =
            '<div class="BattleRoyaleFightBox">' +
                '<div class="FightTitle">' +
                    (killed ? '💀 TARGET ELIMINATED!' : iDied ? '☠️ YOU WERE ELIMINATED!' : '⚔️ ATTACK RESULT') +
                '</div>' +
                '<div class="FightColumns">' +
                    this._sideHtml('YOU', a, maxHealth, true) +
                    '<div class="FightVs">VS</div>' +
                    this._sideHtml($$.escapeHtml(d.n || 'Target'), d, maxHealth, false) +
                '</div>' +
                lootHtml +
                '<div class="FightButtons">' +
                    (!killed && !iDied ? '<button class="BtnAttackAgain">ATTACK AGAIN</button>' : '') +
                    '<button class="BtnCloseFight">CLOSE</button>' +
                '</div>' +
                '<div class="NextTargetsList"></div>' +
            '</div>';

        var self = this;
        var attackAgain = this.q('.BtnAttackAgain');
        if (attackAgain) {
            attackAgain.addEventListener('click', function () {
                var uid = self._bratk.d.uid;
                self.destroy();
                var battleView = BRP.App.getBattleView();
                if (battleView) {
                    battleView.attackPlayer(uid, self._brId);
                }
            });
        }
        this.q('.BtnCloseFight').addEventListener('click', function () {
            self.destroy();
        });
        this._renderNextTargets();
        document.body.appendChild(this.el);
    };

    BattleRoyaleFightBox.prototype._sideHtml = function (label, side, maxHealth, isMe) {
        var hp = Math.max(0, side.hp || 0);
        var pct = maxHealth > 0 ? (hp / maxHealth) * 100 : 0;
        var dead = side.st === 'd';
        return '<div class="FightSide' + (isMe ? ' mine' : '') + (dead ? ' is-eliminated' : '') + '">' +
            '<div class="FightSideName">' + label + '</div>' +
            '<div class="FightSideDamage">' + (side.dmg ? '-' + side.dmg + ' HP dealt' : 'no counter') + '</div>' +
            '<div class="HealthBar"><div class="HealthBarFill' + (pct <= 30 ? ' low' : '') + '" style="width:' + pct + '%"></div></div>' +
            '<div class="FightSideHp">' + (dead ? 'ELIMINATED' : hp + ' / ' + maxHealth + ' HP') + '</div>' +
        '</div>';
    };

    BattleRoyaleFightBox.prototype._renderNextTargets = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        var container = this.q('.NextTargetsList');
        if (!br || !container || br.getStatus() !== 'a' || br.isMyMemberDead()) {
            return;
        }
        var me = br.getMyMember();
        var now = BRP.User.now();
        var next = br.getNearbyTargets(now).filter(function (m) {
            return !m.isMe() && m.uid !== (this._bratk.d || {}).uid;
        }, this).slice(0, 3);
        if (!next.length) {
            return;
        }
        container.appendChild($$.el('div', 'NextTargetsTitle', 'NEXT TARGETS IN RANGE'));
        var self = this;
        next.forEach(function (member) {
            var row = $$.el('div', 'NextTargetRow',
                '<span>' + $$.escapeHtml(member.get('n')) + ' (Lvl ' + member.get('lvl') + ') · ' +
                member.getDistanceLabel(me, now) + '</span>');
            var btn = $$.el('button', 'BtnAttack', 'ATTACK');
            btn.addEventListener('click', function () {
                self.destroy();
                var battleView = BRP.App.getBattleView();
                if (battleView) {
                    battleView.attackPlayer(member.uid, self._brId);
                }
            });
            row.appendChild(btn);
            container.appendChild(row);
        });
    };

    BRP.BattleRoyaleFightBox = BattleRoyaleFightBox;
})();
