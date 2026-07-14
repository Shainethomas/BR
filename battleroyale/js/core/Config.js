/**
 * Mock game config. Mirrors the real server-driven config surface the
 * Battle Royale feature reads:
 *   - $$.getGameConfig('BRTRDS' | 'BRTRD' | 'RLDT')
 *   - $$.getGroup('BATTLE_ROYALE').C  → rlminc / rlmxc / rlzrd
 *   - $$.getGroupItem('BATTLE_ROYALE', name) → tier item with C + OR.dbup.c
 *   - BATTLE_ROYALE_ITEMS group → boost item confs (rlhb / rlab / rldb / rlbd)
 *
 * Prototype additions:
 *   - DISTRICTS + ROUTES: named map districts and the three travel routes a
 *     player picks during the waiting phase (spawn district → mid district →
 *     Downtown center)
 *   - tier C.diff / C.bpm / C.baggro: difficulty knobs — bot damage
 *     multiplier vs the player and how often bots pick the player as target
 */
(function () {
    'use strict';

    BRP.Config = {

        GAME_CONFIG: {
            BRTRDS: 20,    // zone travel step (seconds per cycle)
            BRTRD: 480,    // total travel duration (secs) — converge in ~8 of the 10 min
            RLDT: 45       // airdrop cooldown (seconds)
        },

        JOIN_WINDOW: 90,       // seconds a new/rescheduled event stays open
        RESCHEDULE_WINDOW: 120, // push-back when the player hasn't joined yet
        NEXT_EVENT_DELAY: 150,  // successor event opens this long after one ends

        // Meta-economy: Health/Cash/Diamonds/Level — a top-level player profile,
        // entirely separate from the in-battle "Royal Health" HP bar (rlh).
        // Health gates event entry; Diamonds instantly refill it; Cash is a pure
        // skill-earned wallet (never purchasable); Level/XP come from battle
        // performance and grant a free Diamond + Health bonus on level-up.
        ECONOMY: {
            ENTRY_HEALTH_COST: 5,
            MAX_HEALTH: 15,              // 3 entries per full tank
            HEALTH_REGEN_SECONDS: 60,    // +1 health per minute
            STARTING_DIAMONDS: 20,
            STARTING_CASH: 0,
            DIAMONDS_PER_HEALTH: 4,      // refill cost
            LEVEL_UP_DIAMOND_BONUS: 5,   // + a full health refill, every level-up
            XP_BASE: 100,
            XP_STEP: 50,                 // xp needed for level N = XP_BASE + (N-1)*XP_STEP
            DIAMOND_PACKAGES: [
                { id: 'pack_small', diamonds: 100, label: 'Handful of Diamonds' },
                { id: 'pack_medium', diamonds: 300, label: 'Pouch of Diamonds' },
                { id: 'pack_large', diamonds: 800, label: 'Satchel of Diamonds' },
                { id: 'pack_mega', diamonds: 2000, label: 'Diamond Vault' }
            ]
        },

        // world is −50..+50 on both axes; Downtown is the convergence center
        DISTRICTS: {
            downtown: {
                n: 'Downtown',
                x: 0,
                y: 0
            },
            hospital: {
                n: 'Hospital',
                x: -32,
                y: -20
            },
            midtown: {
                n: 'Midtown',
                x: -10,
                y: -6
            },
            bunkers: {
                n: 'Bunkers',
                x: 34,
                y: -26
            },
            harbor: {
                n: 'Harbor',
                x: -28,
                y: 28
            },
            casino: {
                n: 'Casino',
                x: 18,
                y: 16
            }
        },

        ROUTES: {
            rt_hospital: {
                id: 'rt_hospital',
                name: 'MEDIC RUN',
                path: ['hospital', 'midtown', 'downtown']
            },
            rt_bunkers: {
                id: 'rt_bunkers',
                name: 'BUNKER CRAWL',
                path: ['bunkers', 'hospital', 'downtown']
            },
            rt_harbor: {
                id: 'rt_harbor',
                name: 'HARBOR SWEEP',
                path: ['harbor', 'casino', 'downtown']
            }
        },

        GROUPS: {
            BATTLE_ROYALE: {
                C: {
                    rlminc: -50,   // spawn clamp min coordinate
                    rlmxc: 50,     // spawn clamp max coordinate
                    rlzrd: 12      // zone radius (attack range)
                },
                items: {
                    br_tier_street: {
                        name: 'br_tier_street',
                        LEN: {
                            name: 'Street Brawl'
                        },
                        C: {
                            wt: 120,        // waiting phase: 2 minutes (route pick)
                            td: 600,        // fight time: 10 minutes
                            rlh: 100,       // max royal health
                            mxpc: 100,      // max players (99 bots + you)
                            mpc: 10,
                            rlzrd: 12,
                            lvlr: '1~40',
                            thumb: 'assets/brbanner.png',
                            diff: 'easy',
                            bpm: 0.35,      // bot damage vs player ×0.35 (nerfed)
                            baggro: 0.25    // bots only consider the player 25% of the time
                        },
                        OR: {
                            dbup: {
                                c: 250000
                            }
                        }
                    },
                    br_tier_boss: {
                        name: 'br_tier_boss',
                        LEN: {
                            name: 'Boss League'
                        },
                        C: {
                            wt: 120,
                            td: 600,
                            rlh: 100,
                            mxpc: 100,
                            mpc: 10,
                            rlzrd: 12,
                            lvlr: '41~99',
                            thumb: 'assets/brbanner.png',
                            diff: 'hard',
                            bpm: 1.25,      // bots hit the player HARD
                            baggro: 1.0     // bots always consider the player
                        },
                        OR: {
                            dbup: {
                                c: 1000000
                            }
                        }
                    }
                }
            },

            BATTLE_ROYALE_ITEMS: {
                items: {
                    br_bandage: {
                        name: 'br_bandage',
                        LEN: {
                            name: 'Bandage'
                        },
                        icon: '🩹',
                        C: {
                            rlhb: 20
                        }
                    },
                    br_medkit: {
                        name: 'br_medkit',
                        LEN: {
                            name: 'Med Kit'
                        },
                        icon: '💊',
                        C: {
                            rlhb: 50
                        }
                    },
                    br_adrenaline: {
                        name: 'br_adrenaline',
                        LEN: {
                            name: 'Adrenaline'
                        },
                        icon: '⚡',
                        C: {
                            rlab: 30,
                            rlbd: 90
                        }
                    },
                    br_armor: {
                        name: 'br_armor',
                        LEN: {
                            name: 'Body Armor'
                        },
                        icon: '🛡️',
                        C: {
                            rldb: 30,
                            rlbd: 90
                        }
                    }
                }
            }
        }
    };
})();
