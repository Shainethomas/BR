/**
 * Port of BattleRoyaleMapView — the battle map.
 *
 * Same technique as the original (itself ported from the clan turf map):
 *   - viewport (overflow hidden) containing a fixed 65em × 65em .Canvas
 *   - world coords are −50..+50 on both axes, _emPerUnit = 0.65
 *   - camera pans by setting Canvas margin-left/margin-top in em
 *   - player dots are absolutely-positioned items placed from
 *     member.getVisualPosition(now), re-evaluated every TIMER_TICK
 *   - dashed rotating zone circle (Pointer) at the world origin
 *   - idle modes (open/waiting/ended/dead/visitor) get an auto-orbiting
 *     camera around the alive-members centroid
 *   - once ALL members are fully converged, applyVisualSpread() fans the
 *     dots onto a disk of radius rlzrd so they don't stack at the origin
 *   - br_atk room events → queued "X eliminated Y" toasts over the map
 */
(function () {
    'use strict';

    var ORBIT_PERIOD_SECONDS = 60;
    var ORBIT_RADIUS = 15;

    function BattleRoyaleMapView(brId) {
        BRP.ViewBase.call(this);
        this._brId = brId;
        this._emPerUnit = 0.65;
        this.scale = 0;                 // px per em, measured from the Unit probe
        this._orbitStart = BRP.User.now();
        this._flierQueue = [];
        this._flierBusy = false;
        this._playerPanel = null;
        this._visualOverrides = {};     // uid → {x, y} once fully converged
        this._render();
        this.sub(BRP.BattleRoyale, 'BR_ROOM_EVENT', this.onBrMapRoomEvent);
        this.sub(BRP.User, 'TIMER_TICK', this.onTimerTickEvalPositions);
        this.sub(BRP.User, 'TIMER_TICK', this.onTimerTickAutoPan);
    }

    BattleRoyaleMapView.prototype = Object.create(BRP.ViewBase.prototype);

    BattleRoyaleMapView.prototype._render = function () {
        this.el = $$.el('div', 'BattleRoyaleMapView');
        this.el.innerHTML =
            '<div class="Unit"></div>' +
            '<div class="Canvas">' +
                '<div class="DistrictLabels"></div>' +
                '<div class="RoutePaths"></div>' +
                '<img class="MapCenterMarker" src="assets/castle.svg" alt="">' +
                '<div class="Pointer hidden"></div>' +
                '<div class="MapViewItems"></div>' +
            '</div>' +
            '<div class="MapEventFlierContainer hidden"><div class="MapEventFlierMessage"></div></div>' +
            '<div class="JoinedCountLabel hidden"></div>';
        this._renderDistrictLabels();
    };

    // static named-district markers on the canvas
    BattleRoyaleMapView.prototype._renderDistrictLabels = function () {
        var layer = this.q('.DistrictLabels');
        var districts = BRP.Config.DISTRICTS;
        for (var id in districts) {
            if (id === 'downtown') {
                continue;       // the castle marker owns the center
            }
            var d = districts[id];
            var label = $$.el('div', 'DistrictLabel', d.n.toUpperCase());
            label.style.marginLeft = this.clampCoordinate(d.x) + 'em';
            label.style.marginTop = this.clampCoordinate(d.y) + 'em';
            layer.appendChild(label);
        }
    };

    /**
     * Draws ALL three routes as dashed segments (district → mid → Downtown)
     * so it's obvious the lobby is split across different paths. The
     * viewer's own route is highlighted gold and starts at their actual
     * spawn; the other routes render dim.
     */
    BattleRoyaleMapView.prototype._renderMyRoutePath = function (br) {
        var layer = this.q('.RoutePaths');
        if (!layer) {
            return;
        }
        layer.innerHTML = '';
        var status = br.getStatus();
        if (status !== 'w' && status !== 'a') {
            return;
        }
        var me = br.getMyMember();
        var myRouteId = (me && !me.isDead()) ? me.getRouteId() : '';
        if (me && me.isFullyConverged(BRP.User.now())) {
            return;
        }
        var center = {
            x: 0,
            y: 0
        };
        for (var routeId in BRP.Config.ROUTES) {
            var route = BRP.Config.ROUTES[routeId];
            var isMine = routeId === myRouteId;
            var start = BRP.Config.DISTRICTS[route.path[0]];
            var mid = BRP.Config.DISTRICTS[route.path[1]];
            if (isMine && me) {
                start = me.getSpawn();
            }
            var cls = isMine ? 'mine' : 'other';
            this._addPathSegment(layer, start, mid, cls);
            this._addPathSegment(layer, mid, center, cls);
        }
    };

    BattleRoyaleMapView.prototype._addPathSegment = function (layer, from, to, cls) {
        var x1 = this.clampCoordinate(from.x);
        var y1 = this.clampCoordinate(from.y);
        var x2 = this.clampCoordinate(to.x);
        var y2 = this.clampCoordinate(to.y);
        var dx = x2 - x1;
        var dy = y2 - y1;
        var length = Math.sqrt(dx * dx + dy * dy);
        var angle = Math.atan2(dy, dx) * 180 / Math.PI;
        var seg = $$.el('div', 'RoutePathSeg ' + (cls || 'other'));
        seg.style.width = length + 'em';
        seg.style.marginLeft = x1 + 'em';
        seg.style.marginTop = y1 + 'em';
        seg.style.transform = 'rotate(' + angle + 'deg)';
        layer.appendChild(seg);
    };

    // ------------------------------------------------------------------
    // measurement + coordinate mapping
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype._measure = function () {
        var unit = this.q('.Unit');
        if (unit) {
            this.scale = unit.getBoundingClientRect().width || 16;
        }
    };

    // world coordinate (−50..+50) → em offset inside the 65em canvas
    BattleRoyaleMapView.prototype.clampCoordinate = function (v) {
        var n = Math.min(50, Math.max(-50, parseFloat(v) || 0));
        return (n + 50) * this._emPerUnit;
    };

    BattleRoyaleMapView.prototype._viewportSizeEm = function () {
        this._measure();
        var rect = this.el.getBoundingClientRect();
        return {
            w: rect.width / this.scale,
            h: rect.height / this.scale
        };
    };

    // ------------------------------------------------------------------
    // camera + zone pointer
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype.setCanvasFocus = function (x, y) {
        var canvas = this.q('.Canvas');
        if (!canvas) {
            return;
        }
        var vp = this._viewportSizeEm();
        var xEm = this.clampCoordinate(x);
        var yEm = this.clampCoordinate(y);
        canvas.style.marginLeft = (-xEm + vp.w / 2) + 'em';
        canvas.style.marginTop = (-yEm + vp.h / 2) + 'em';
    };

    BattleRoyaleMapView.prototype.setPointer = function (x, y, zoneRadius) {
        var pointer = this.q('.Pointer');
        if (!pointer) {
            return;
        }
        var diameter = zoneRadius * 2 * this._emPerUnit;
        pointer.classList.remove('hidden');
        pointer.style.width = diameter + 'em';
        pointer.style.height = diameter + 'em';
        pointer.style.marginLeft = (this.clampCoordinate(x) - diameter / 2) + 'em';
        pointer.style.marginTop = (this.clampCoordinate(y) - diameter / 2) + 'em';
        this.setCanvasFocus(x, y);
    };

    // ------------------------------------------------------------------
    // data → dots
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype.setBattleData = function (brId) {
        this._brId = brId || this._brId;
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el) {
            return;
        }
        var status = br.getStatus();
        var me = br.getMyMember();
        var bri = br.getUserBattleRoyaleInfo();
        var isParticipant = !!bri.br_id;
        var joinedLabel = this.q('.JoinedCountLabel');
        var pointer = this.q('.Pointer');

        this.el.classList.toggle('ended', status === 'e');
        this.el.classList.toggle('preparing', status === 'w');
        this.el.classList.toggle('joining', status === 'o');

        if (status === 'o') {
            // open lobby: no dots yet, just the joined counter + orbiting camera
            joinedLabel.classList.remove('hidden');
            joinedLabel.textContent = br.getMemberCount() + ' / ' + br.max_players + ' PLAYERS JOINED';
            pointer.classList.add('hidden');
            this._renderDots(br, []);
            this.el.classList.add('panning');
            return;
        }
        joinedLabel.classList.add('hidden');

        var alive = br.getAliveMembers();
        this.applyVisualSpread(br, alive);
        this._renderDots(br, alive);
        this._renderMyRoutePath(br);

        if (status === 'a' && isParticipant && me && !me.isDead()) {
            // combat frame: zone ring follows MY position along the route
            this.el.classList.remove('panning');
            var myPos = this._visualOverrides[me.uid] || me.getVisualPosition(BRP.User.now());
            this.setPointer(myPos.x, myPos.y, br.zone_radius > 0 ? br.zone_radius : 10);
        } else {
            // spectator / ended / dead: orbiting camera, no ring
            pointer.classList.add('hidden');
            this.el.classList.add('panning');
        }
    };

    BattleRoyaleMapView.prototype._renderDots = function (br, aliveMembers) {
        var container = this.q('.MapViewItems');
        if (!container) {
            return;
        }
        var now = BRP.User.now();
        var seen = {};
        var self = this;

        aliveMembers.forEach(function (member) {
            var uid = member.uid;
            seen[uid] = true;
            var dot = container.querySelector('[data-uid="' + uid + '"]');
            if (!dot) {
                dot = $$.el('div', 'BattleRoyaleMapViewItem');
                dot.setAttribute('data-uid', uid);
                dot.innerHTML =
                    '<span class="DotInitial">' + $$.escapeHtml(String(member.get('n') || '?').charAt(0)) + '</span>' +
                    '<span class="DotName">' + $$.escapeHtml(member.get('n') || uid) + '</span>';
                dot.style.background = self._colorFor(uid);
                if (member.isMe()) {
                    dot.classList.add('me');
                    dot.querySelector('.DotName').textContent = 'YOU';
                }
                dot.addEventListener('click', function () {
                    self.onTapItem(uid);
                });
                container.appendChild(dot);
            }
            self._positionDot(dot, member, now);
        });

        // remove dead / departed dots
        var dots = container.querySelectorAll('.BattleRoyaleMapViewItem');
        for (var i = 0; i < dots.length; i++) {
            if (!seen[dots[i].getAttribute('data-uid')]) {
                container.removeChild(dots[i]);
            }
        }
    };

    BattleRoyaleMapView.prototype._positionDot = function (dot, member, now) {
        var pos = this._visualOverrides[member.uid] || member.getVisualPosition(now);
        var half = 1.25;    // dot is 2.5em
        dot.style.marginLeft = (this.clampCoordinate(pos.x) - half) + 'em';
        dot.style.marginTop = (this.clampCoordinate(pos.y) - half) + 'em';
    };

    BattleRoyaleMapView.prototype._colorFor = function (uid) {
        var hash = 0;
        var str = String(uid);
        for (var i = 0; i < str.length; i++) {
            hash = (hash * 31 + str.charCodeAt(i)) & 0xffffff;
        }
        var hue = hash % 360;
        return 'hsl(' + hue + ', 55%, 38%)';
    };

    /**
     * Once every member is fully converged, fan the dots onto a disk of
     * radius rlzrd: me at the exact origin, others at their spawn angle with
     * a minimum angular separation — same intent as the original.
     */
    BattleRoyaleMapView.prototype.applyVisualSpread = function (br, aliveMembers) {
        this._visualOverrides = {};
        var now = BRP.User.now();
        if (!aliveMembers.length) {
            return;
        }
        for (var i = 0; i < aliveMembers.length; i++) {
            if (!aliveMembers[i].isFullyConverged(now)) {
                return;
            }
        }
        var groupC = ($$.getGroup('BATTLE_ROYALE') || {}).C || {};
        var radius = groupC.rlzrd > 0 ? groupC.rlzrd : 10;
        var GOLDEN_ANGLE = 2.399963;
        var minSeparation = (15 * Math.PI) / 180;

        var others = aliveMembers.filter(function (m) {
            return !m.isMe();
        }).sort(function (a, b) {
            return String(a.uid) < String(b.uid) ? -1 : 1;
        });

        var self = this;
        var lastAngle = null;
        others.forEach(function (member, index) {
            var spawn = member.getSpawn();
            var dist = Math.sqrt(spawn.x * spawn.x + spawn.y * spawn.y);
            var angle = dist > 0.001 ? Math.atan2(spawn.y, spawn.x) : index * GOLDEN_ANGLE;
            if (lastAngle !== null && Math.abs(angle - lastAngle) < minSeparation) {
                angle = lastAngle + minSeparation;
            }
            lastAngle = angle;
            self._visualOverrides[member.uid] = {
                x: Math.cos(angle) * radius,
                y: Math.sin(angle) * radius
            };
        });

        var me = br.getMyMember();
        if (me) {
            this._visualOverrides[me.uid] = {
                x: 0,
                y: 0
            };
        }
    };

    // ------------------------------------------------------------------
    // per-tick updates
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype.onTimerTickEvalPositions = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el || br.getStatus() !== 'a') {
            return;
        }
        var alive = br.getAliveMembers();
        this.applyVisualSpread(br, alive);
        this._renderDots(br, alive);
        this._renderMyRoutePath(br);

        // keep the zone ring + camera glued to my moving position
        var me = br.getMyMember();
        if (me && !me.isDead() && br.getUserBattleRoyaleInfo().br_id) {
            var myPos = this._visualOverrides[me.uid] || me.getVisualPosition(BRP.User.now());
            this.setPointer(myPos.x, myPos.y, br.zone_radius > 0 ? br.zone_radius : 10);
        }
    };

    BattleRoyaleMapView.prototype.onTimerTickAutoPan = function () {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br || !this.el || !this.el.classList.contains('panning')) {
            return;
        }
        var center = this._computePanCenter(br);
        var elapsed = BRP.User.now() - this._orbitStart;
        var angle = (elapsed / ORBIT_PERIOD_SECONDS) * Math.PI * 2;
        var x = Math.min(35, Math.max(-35, center.x + Math.cos(angle) * ORBIT_RADIUS));
        var y = Math.min(35, Math.max(-35, center.y + Math.sin(angle) * ORBIT_RADIUS));
        this.setCanvasFocus(x, y);
    };

    BattleRoyaleMapView.prototype._computePanCenter = function (br) {
        var alive = br.getAliveMembers();
        if (!alive.length) {
            return {
                x: 0,
                y: 0
            };
        }
        var now = BRP.User.now();
        var sx = 0;
        var sy = 0;
        for (var i = 0; i < alive.length; i++) {
            var pos = alive[i].getPosition(now);
            sx += pos.x;
            sy += pos.y;
        }
        return {
            x: Math.min(35, Math.max(-35, sx / alive.length)),
            y: Math.min(35, Math.max(-35, sy / alive.length))
        };
    };

    // ------------------------------------------------------------------
    // room events → kill fliers
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype.onBrMapRoomEvent = function (brId, eventData, notifType) {
        if (brId !== this._brId || !this.el) {
            return;
        }
        if (notifType !== 'brj' && notifType !== 'br_prep') {
            this.setBattleData(this._brId);
        }
        if (notifType === 'br_atk') {
            var n = eventData.nfo && eventData.nfo.n;
            if (n && n.bratk && n.bratk.k) {
                var attacker = n.bratk.a || {};
                var victim = n.bratk.d || {};
                this.showBattleEventFlier(
                    '💀 <b>' + $$.escapeHtml(attacker.n || '?') + '</b> eliminated <b>' +
                    $$.escapeHtml(victim.n || '?') + '</b>'
                );
            }
        } else if (notifType === 'brj') {
            var joined = eventData.nfo && eventData.nfo.n && eventData.nfo.n.names;
            if (joined && joined.length) {
                this.q('.JoinedCountLabel').textContent =
                    (BRP.BattleRoyale.get(this._brId) || {
                        getMemberCount: function () {
                            return 0;
                        }
                    }).getMemberCount() + ' PLAYERS JOINED';
            }
        }
    };

    BattleRoyaleMapView.prototype.showBattleEventFlier = function (html) {
        this._flierQueue.push(html);
        this._flushMapFliers();
    };

    BattleRoyaleMapView.prototype._flushMapFliers = function () {
        if (this._flierBusy || !this._flierQueue.length || !this.el) {
            return;
        }
        this._flierBusy = true;
        var container = this.q('.MapEventFlierContainer');
        var message = this.q('.MapEventFlierMessage');
        message.innerHTML = this._flierQueue.shift();
        container.classList.remove('hidden');
        container.classList.add('show');
        var self = this;
        setTimeout(function () {
            if (!self.el) {
                return;
            }
            container.classList.remove('show');
            setTimeout(function () {
                if (!self.el) {
                    return;
                }
                container.classList.add('hidden');
                self._flierBusy = false;
                self._flushMapFliers();
            }, 350);
        }, 2500);
    };

    // ------------------------------------------------------------------
    // dot tap → inline player panel
    // ------------------------------------------------------------------

    BattleRoyaleMapView.prototype.onTapItem = function (uid) {
        var br = BRP.BattleRoyale.get(this._brId);
        if (!br) {
            return;
        }
        var member = br.getMember(uid);
        if (!member) {
            return;
        }
        this.showPlayerInfo(member, br);
    };

    BattleRoyaleMapView.prototype.showPlayerInfo = function (member, br) {
        this.closePlayerPanel();
        var now = BRP.User.now();
        var me = br.getMyMember();
        var canAttack = me && member.canAttack(me, now);
        var distance = member.isMe() ? '' : member.getDistanceLabel(me, now);

        var panel = $$.el('div', 'BattleRoyaleMapPlayerPanel');
        panel.innerHTML =
            '<div class="PlayerPanelInfo">' +
                '<div class="PlayerPanelName">' + $$.escapeHtml(member.get('n') || member.uid) +
                    (member.isMe() ? ' (YOU)' : '') + '</div>' +
                '<div class="PlayerPanelMeta">Lvl ' + (member.get('lvl') || '?') +
                    (distance ? ' · ' + distance : '') +
                    ' · ' + (member.get('kc') || 0) + ' kills</div>' +
            '</div>' +
            '<div class="PlayerPanelActions">' +
                (canAttack ? '<button class="BtnMapAttack">ATTACK</button>' : '') +
                '<button class="BtnClosePlayerPanel">✕</button>' +
            '</div>';

        var self = this;
        if (canAttack) {
            panel.querySelector('.BtnMapAttack').addEventListener('click', function () {
                self.closePlayerPanel();
                var battleView = BRP.App.getBattleView();
                if (battleView) {
                    battleView.attackPlayer(member.uid, self._brId);
                }
            });
        }
        panel.querySelector('.BtnClosePlayerPanel').addEventListener('click', function () {
            self.closePlayerPanel();
        });

        this.el.parentNode.insertBefore(panel, this.el.nextSibling);
        requestAnimationFrame(function () {
            panel.classList.add('panel-open');
        });
        this._playerPanel = panel;
    };

    BattleRoyaleMapView.prototype.closePlayerPanel = function () {
        if (this._playerPanel && this._playerPanel.parentNode) {
            this._playerPanel.parentNode.removeChild(this._playerPanel);
        }
        this._playerPanel = null;
    };

    BattleRoyaleMapView.prototype.destroy = function () {
        this.closePlayerPanel();
        BRP.ViewBase.prototype.destroy.call(this);
    };

    BRP.BattleRoyaleMapView = BattleRoyaleMapView;
})();
