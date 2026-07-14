/**
 * Mock of MyApp.libs.Gateway — same call(cmd, params, callback) surface.
 * Routes every command to MockServer with a small fake latency, then fires
 * ON_IO_RESPONSE before invoking the callback — the same ordering as the
 * real transport (BattleRoyale._io_listener ingests _br/_brupdates/_lui
 * BEFORE the caller's callback runs, so `BattleRoyale.get(brId)` is always
 * fresh inside callbacks).
 */
(function () {
    'use strict';

    var ERROR_MESSAGES = {
        lvnir: 'Your level is not in range for this Battle Royale.',
        brpcm: 'This Battle Royale is already full.',
        bralrs: 'This Battle Royale has already started.',
        alrjbr: 'You already joined this Battle Royale.',
        alrinbr: 'You are already in another Battle Royale.',
        brnj: 'You have not joined this Battle Royale.',
        brnf: 'Battle Royale not found.',
        brnotend: 'This Battle Royale has not started yet.',
        br_end: 'This Battle Royale has ended.',
        broor: 'Target is out of your zone range.',
        nam: 'Target is not an active member.',
        inviid: 'Invalid item.',
        invbr: 'Invalid Battle Royale event.',
        noinv: 'You do not have this item in your battle inventory.',
        invr: 'Airdrop is not ready yet.',
        nohealth: 'Not enough Health to join. Refill from the Health store.',
        nodiamonds: 'Not enough Diamonds for that.',
        healthfull: 'Health is already full.',
        invpkg: 'Invalid diamond package.',
        unknown_cmd: 'Unknown command.'
    };

    var Gateway = {

        call: function (cmd, params, callback) {
            var self = this;
            setTimeout(function () {
                var response = BRP.MockServer.api(cmd, params);
                // ingest push payloads exactly like io.ON_IO_RESPONSE
                if (response._lui) {
                    BRP.User.applyLocalUserInfo(response._lui);
                }
                self.fireEvent('ON_IO_RESPONSE', response);
                if (callback) {
                    callback(response);
                }
            }, $$.rand(120, 350));
        },

        showErrorMsg: function (response) {
            var code = response && response.err;
            $$.flier(ERROR_MESSAGES[code] || 'Something went wrong.', 'fail');
        }
    };

    BRP.Observable.mixin(Gateway);
    BRP.Gateway = Gateway;
})();
