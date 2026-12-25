/* ============================================================================
 * ARKENYA — A1: Economy V2 & Save Safety (`ark-econ-candidate-1`)
 *
 * Strict Guarantees:
 * - Independent reversible feature flag: window.ARKENYA_FLAGS.economyV2
 *   defaults to FALSE (off until explicitly enabled via setArkenyaEconomyV2
 *   or ?economyV2=1). Zero arkenya_save_v11 mutations when flag is false.
 * - Single immutable config matching config/economy.json.
 * - Pure integer-safe reward calculators matching code/reward-reference.cjs.
 * - Atomic idempotent grant service for A2: ArkenyaEconomyV2.grantReward(...)
 * - Read-only view model for A3: ArkenyaEconomyV2.getViewModel()
 * - Preserves all legacy balances, completedLevels, pending offers, active
 *   daily streak, noAds & restorePurchases() entitlements.
 * ============================================================================ */
(function () {
    'use strict';

    // 1. Independent Feature Flag (defaults to FALSE)
    function parseBoolOverride(val) {
        if (val === '1' || val === 'true') return true;
        if (val === '0' || val === 'false') return false;
        return null;
    }

    function readInitialFlag() {
        try {
            if (typeof window.location !== 'undefined' && window.location && window.location.search) {
                const params = new URLSearchParams(window.location.search);
                const q = parseBoolOverride(params.get('economyV2'));
                if (q !== null) return q;
            }
        } catch (_) {}
        try {
            const stored = localStorage.getItem('arkenya_flag_economyV2');
            const s = parseBoolOverride(stored);
            if (s !== null) return s;
        } catch (_) {}
        if (window.ARKENYA_FLAGS && typeof window.ARKENYA_FLAGS.economyV2 === 'boolean') {
            return window.ARKENYA_FLAGS.economyV2;
        }
        return false;
    }

    window.ARKENYA_FLAGS = Object.assign(
        {
            mapVisualV2: true,
            boardVisualV2: true,
            uiShellV2: true,
            heroChronicleV2: true,
            innerScreensV2: true,
            economyV2: false
        },
        window.ARKENYA_FLAGS || {}
    );
    window.ARKENYA_FLAGS.economyV2 = readInitialFlag();

    // 2. Single Immutable Economy Config (matches config/economy.json)
    const CONFIG = Object.freeze({
        status: 'proposal_disabled_until_approved',
        revision: 'ark-econ-candidate-1',
        currency: Object.freeze({
            gold: 'Altın',
            gem: 'Elmas',
            scoreIsNotCurrency: true,
            payoutGemGoldReference: 15
        }),
        dailyCycle: Object.freeze([
            Object.freeze({ day: 1, gold: 10 }),
            Object.freeze({ day: 2, gem: 1 }),
            Object.freeze({ day: 3, gold: 15 }),
            Object.freeze({ day: 4, gold: 10 }),
            Object.freeze({ day: 5, gold: 20, life: 1 }),
            Object.freeze({ day: 6, gem: 1 }),
            Object.freeze({ day: 7, gold: 20, gem: 1, zeus: 1 })
        ]),
        tasks: Object.freeze([
            Object.freeze({ id: 'pop100', legacyId: 'q1', target: 100, gold: 10, gem: 0 }),
            Object.freeze({ id: 'win2',   legacyId: 'q2', target: 2,   gold: 15, gem: 0 }),
            Object.freeze({ id: 'hero1',  legacyId: 'q3', target: 1,   gold: 5,  gem: 0 }),
            Object.freeze({ id: 'all3',   legacyId: 'master', target: 3, gold: 15, gem: 1 })
        ]),
        firstWinTiers: Object.freeze([
            Object.freeze({ from: 1,  to: 10, gold: 20 }),
            Object.freeze({ from: 11, to: 15, gold: 25 }),
            Object.freeze({ from: 16, to: 30, gold: 30 }),
            Object.freeze({ from: 31, to: 40, gold: 35 }),
            Object.freeze({ from: 41, to: 45, gold: 40 }),
            Object.freeze({ from: 46, to: 50, gold: 45 })
        ]),
        additionalGoldPerNewStar: 5,
        milestoneGems: Object.freeze({
            5: 1, 10: 2, 15: 2, 20: 2, 25: 3,
            30: 3, 35: 3, 40: 4, 45: 4, 50: 6
        }),
        repeatWin: Object.freeze({ gold: 8, dailyCap: 3 }),
        ads: Object.freeze({
            treasure: Object.freeze({ gold: 15, dailyCap: 2 }),
            continue: Object.freeze({ moves: 5, perRun: 1, dailyCap: 2 }),
            rewardedGlobalDailyCap: 4,
            interstitial: Object.freeze({
                defaultEnabled: false,
                minCompletedRounds: 3,
                minSecondsBetween: 180,
                dailyCap: 2,
                earliestLevel: 11
            }),
            noAdsBeforeLevel: 6,
            noAdScore: true
        }),
        shop: Object.freeze({
            hermes:     Object.freeze({ gold: 250, gem: 17 }),
            zeus:       Object.freeze({ gold: 300, gem: 20 }),
            athena:     Object.freeze({ gold: 350, gem: 24 }),
            ares:       Object.freeze({ gold: 450, gem: 30 }),
            smallGold:  Object.freeze({ gem: 15, gold: 225 }),
            largeGold:  Object.freeze({ gem: 30, gold: 450 }),
            divineTrio: Object.freeze({ gem: 54, zeus: 1, hermes: 1, athena: 1 }),
            life:       Object.freeze({ gold: 75, gem: 5 }),
            starter:    Object.freeze({ enabled: false }),
            adFreePass: Object.freeze({ newSalesEnabled: false, preserveEntitlement: true }),
            gemChest:   Object.freeze({ enabled: false })
        }),
        legacy: Object.freeze({
            normalizeBalances: false,
            honorEarned: true,
            noRealMoneyIAP: true,
            noAutoConvert: true
        })
    });

    const MAX_GOLD = 5000000;
    const MAX_GEMS = 500000;
    const MAX_RECEIPTS_HISTORY = 200;

    function isEnabled() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.economyV2 === true);
    }

    function getTodayIso(nowMs) {
        const d = nowMs ? new Date(nowMs) : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function getTodayDateString(nowMs) {
        return (nowMs ? new Date(nowMs) : new Date()).toDateString();
    }

    // ------------------------------------------------------------------------
    // 3. PURE REWARD CALCULATORS (matches code/reward-reference.cjs 100%)
    // ------------------------------------------------------------------------
    function findTier(id) {
        for (let i = 0; i < CONFIG.firstWinTiers.length; i++) {
            const t = CONFIG.firstWinTiers[i];
            if (id >= t.from && id <= t.to) return t;
        }
        return null;
    }

    function calculateLevelReward(input) {
        if (!input || typeof input !== 'object') {
            throw new Error('invalid reward input');
        }
        const id = input.id;
        const stars = input.stars;
        const priorStars = input.priorStars === undefined ? 0 : input.priorStars;
        const firstWin = !!input.firstWin;
        const repeatUsed = input.repeatUsed === undefined ? 0 : input.repeatUsed;
        const tier = findTier(id);

        if (
            !Number.isInteger(id) || !tier ||
            !Number.isInteger(stars) || stars < 1 || stars > 3 ||
            !Number.isInteger(priorStars) || priorStars < 0 || priorStars > 3 ||
            !Number.isInteger(repeatUsed) || repeatUsed < 0
        ) {
            throw new Error('invalid reward input');
        }
        if (firstWin && priorStars !== 0) {
            throw new Error('inconsistent first win');
        }

        const improvement = Math.max(0, stars - Math.max(1, priorStars));
        const baseGold = firstWin
            ? tier.gold
            : (repeatUsed < CONFIG.repeatWin.dailyCap ? CONFIG.repeatWin.gold : 0);
        const starGold = improvement * CONFIG.additionalGoldPerNewStar;
        const gold = baseGold + starGold;
        const gem = firstWin ? (CONFIG.milestoneGems[id] || 0) : 0;
        const repeatSlot = !firstWin && repeatUsed < CONFIG.repeatWin.dailyCap;
        const starWatermark = Math.max(priorStars, stars);

        return {
            gold: gold,
            baseGold: baseGold,
            starGold: starGold,
            gem: gem,
            repeatSlot: repeatSlot,
            starWatermark: starWatermark,
            firstWin: firstWin
        };
    }

    function evaluateRewardedAd(state, event) {
        if (!state || typeof state !== 'object' || !event || typeof event !== 'object') {
            return { ok: false, reason: 'not verified earned event' };
        }
        if (!event.verified || event.type !== 'earned' || !event.id || (event.placement !== 'treasure' && event.placement !== 'continue')) {
            return { ok: false, reason: 'not verified earned event' };
        }
        const receipts = Array.isArray(state.receipts) ? state.receipts : [];
        if (receipts.indexOf(event.id) !== -1) {
            return { ok: false, reason: 'duplicate' };
        }
        const used = state.used || { total: 0, treasure: 0, continue: 0 };
        if (used.total >= CONFIG.ads.rewardedGlobalDailyCap) {
            return { ok: false, reason: 'global cap' };
        }
        if (event.placement === 'treasure' && used.treasure >= CONFIG.ads.treasure.dailyCap) {
            return { ok: false, reason: 'cap' };
        }
        const continuedRuns = Array.isArray(state.continuedRuns) ? state.continuedRuns : [];
        if (
            event.placement === 'continue' &&
            (
                !event.runId ||
                event.runId !== state.activeRunId ||
                !state.canContinue ||
                continuedRuns.indexOf(event.runId) !== -1 ||
                used.continue >= CONFIG.ads.continue.dailyCap
            )
        ) {
            return { ok: false, reason: 'run or cap' };
        }

        const next = {
            receipts: receipts.concat([event.id]),
            used: {
                total: used.total + 1,
                treasure: used.treasure + (event.placement === 'treasure' ? 1 : 0),
                continue: used.continue + (event.placement === 'continue' ? 1 : 0)
            },
            gold: (state.gold || 0) + (event.placement === 'treasure' ? CONFIG.ads.treasure.gold : 0),
            moves: (state.moves || 0) + (event.placement === 'continue' ? CONFIG.ads.continue.moves : 0),
            activeRunId: state.activeRunId || null,
            canContinue: event.placement === 'continue' ? false : !!state.canContinue,
            continuedRuns: event.placement === 'continue' ? continuedRuns.concat([event.runId]) : continuedRuns.slice()
        };
        return { ok: true, next: next };
    }

    function calculateDailyReward(dayNumber) {
        const idx = Math.max(1, Math.min(7, Number.isInteger(dayNumber) ? dayNumber : 1)) - 1;
        return CONFIG.dailyCycle[idx];
    }

    function calculateTaskReward(taskId) {
        for (let i = 0; i < CONFIG.tasks.length; i++) {
            const t = CONFIG.tasks[i];
            if (t.id === taskId || t.legacyId === taskId) return t;
        }
        return null;
    }

    // ------------------------------------------------------------------------
    // 4. ADDITIVE PERSISTENCE (ONLY on active commit when economyV2 === true)
    // ------------------------------------------------------------------------
    function getGameState() {
        return (typeof window.gameState === 'object' && window.gameState) ? window.gameState : null;
    }

    function ensureAdditiveStateForWrite(nowMs) {
        const gs = getGameState();
        if (!gs) return null;
        const todayIso = getTodayIso(nowMs);
        if (!gs.economyV2 || typeof gs.economyV2 !== 'object') {
            gs.economyV2 = {
                revision: CONFIG.revision,
                receipts: [],
                repeatWinsDate: todayIso,
                repeatWinsUsed: 0,
                starWatermarks: {},
                lastLevelReward: null
            };
        }
        const ev = gs.economyV2;
        ev.revision = CONFIG.revision;
        if (!Array.isArray(ev.receipts)) ev.receipts = [];
        if (!ev.starWatermarks || typeof ev.starWatermarks !== 'object') ev.starWatermarks = {};
        if (ev.repeatWinsDate !== todayIso) {
            ev.repeatWinsDate = todayIso;
            ev.repeatWinsUsed = 0;
        }
        if (!Number.isInteger(ev.repeatWinsUsed) || ev.repeatWinsUsed < 0) {
            ev.repeatWinsUsed = 0;
        }
        return ev;
    }

    function getPriorStarWatermark(gs, levelId) {
        const legacyStars = (gs && gs.completedLevels && Number.isInteger(gs.completedLevels[levelId]))
            ? gs.completedLevels[levelId]
            : 0;
        const v2Stars = (gs && gs.economyV2 && gs.economyV2.starWatermarks && Number.isInteger(gs.economyV2.starWatermarks[levelId]))
            ? gs.economyV2.starWatermarks[levelId]
            : 0;
        return Math.max(0, Math.min(3, Math.max(legacyStars, v2Stars)));
    }

    function getRepeatWinsUsedToday(gs, nowMs) {
        if (!gs || !gs.economyV2) return 0;
        const todayIso = getTodayIso(nowMs);
        if (gs.economyV2.repeatWinsDate !== todayIso) return 0;
        return Number.isInteger(gs.economyV2.repeatWinsUsed) && gs.economyV2.repeatWinsUsed >= 0
            ? gs.economyV2.repeatWinsUsed
            : 0;
    }

    function isNonNegSafeInt(v) {
        return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
    }

    function persistAndSync() {
        try {
            if (typeof window.saveGame === 'function') window.saveGame();
        } catch (_) {}
        try {
            if (typeof window.syncAllHUDs === 'function') window.syncAllHUDs(true);
        } catch (_) {}
    }

    // ------------------------------------------------------------------------
    // 5. ATOMIC IDEMPOTENT GRANT SERVICE (Exposed to A2 & Internal Commits)
    // ------------------------------------------------------------------------
    function grantReward(req) {
        if (!req || typeof req !== 'object') {
            return { ok: false, reason: 'invalid_request' };
        }
        const receiptId = typeof req.receiptId === 'string' ? req.receiptId.trim() : '';
        if (!receiptId) {
            return { ok: false, reason: 'missing_receipt_id' };
        }
        const gs = getGameState();
        if (!gs) {
            return { ok: false, reason: 'no_game_state' };
        }

        const gold = req.gold === undefined ? 0 : req.gold;
        const gems = req.gems === undefined ? 0 : req.gems;
        const lives = req.lives === undefined ? 0 : req.lives;
        const moves = req.moves === undefined ? 0 : req.moves;
        const boosters = (req.boosters && typeof req.boosters === 'object') ? req.boosters : null;

        if (!isNonNegSafeInt(gold) || !isNonNegSafeInt(gems) || !isNonNegSafeInt(lives) || !isNonNegSafeInt(moves)) {
            return { ok: false, reason: 'invalid_amount' };
        }
        if (boosters) {
            const keys = Object.keys(boosters);
            for (let i = 0; i < keys.length; i++) {
                if (!isNonNegSafeInt(boosters[keys[i]])) {
                    return { ok: false, reason: 'invalid_booster_amount' };
                }
            }
        }

        const ev = ensureAdditiveStateForWrite(req.nowMs);
        if (ev.receipts.indexOf(receiptId) !== -1) {
            return { ok: false, duplicate: true, reason: 'duplicate', receiptId: receiptId };
        }

        const maxStock = (typeof window.MAX_BOOSTER_STOCK === 'number' && window.MAX_BOOSTER_STOCK > 0)
            ? window.MAX_BOOSTER_STOCK
            : 3;
        const maxLives = (typeof gs.maxEnergy === 'number' && gs.maxEnergy > 0) ? gs.maxEnergy : 5;

        // Atomic write: wallet + inventory + lives + moves + receipt
        const prevGold = Number.isFinite(gs.gold) ? Math.floor(gs.gold) : 0;
        const prevGems = Number.isFinite(gs.gems) ? Math.floor(gs.gems) : 0;
        const prevLives = Number.isFinite(gs.energy) ? Math.floor(gs.energy) : 0;

        gs.gold = Math.min(MAX_GOLD, prevGold + gold);
        gs.gems = Math.min(MAX_GEMS, prevGems + gems);

        if (lives > 0) {
            gs.energy = Math.min(maxLives, prevLives + lives);
            gs.lastEnergyUpdate = Date.now();
            if (gs.energy >= maxLives) {
                gs.energyRegenSecondsRemaining = 0;
            }
        }

        if (boosters) {
            if (!gs.inventory || typeof gs.inventory !== 'object') {
                gs.inventory = { zeus: 0, athena: 0, hermes: 0, ares: 0, energy: 0 };
            }
            const bKeys = Object.keys(boosters);
            for (let i = 0; i < bKeys.length; i++) {
                const k = bKeys[i];
                const cur = Number.isFinite(gs.inventory[k]) ? Math.floor(gs.inventory[k]) : 0;
                gs.inventory[k] = Math.min(maxStock, cur + boosters[k]);
            }
        }

        if (moves > 0 && typeof window.modifyGameMoves === 'function') {
            window.modifyGameMoves(moves);
        }

        ev.receipts.push(receiptId);
        if (ev.receipts.length > MAX_RECEIPTS_HISTORY) {
            ev.receipts.splice(0, ev.receipts.length - MAX_RECEIPTS_HISTORY);
        }

        if (!req.skipPersist) {
            persistAndSync();
        }

        return {
            ok: true,
            receiptId: receiptId,
            source: req.source || 'unknown',
            granted: {
                gold: gs.gold - prevGold,
                gems: gs.gems - prevGems,
                lives: gs.energy - prevLives,
                moves: moves,
                boosters: boosters ? Object.assign({}, boosters) : {}
            },
            balances: {
                gold: gs.gold,
                gems: gs.gems,
                lives: gs.energy
            }
        };
    }

    // ------------------------------------------------------------------------
    // 6. LEVEL COMPLETION COMMIT (Call BEFORE updating completedLevels[lvl])
    // ------------------------------------------------------------------------
    function commitLevelVictoryReward(levelId, stars, runId) {
        if (!isEnabled()) return null;
        const gs = getGameState();
        if (!gs) return null;

        const lvl = Math.floor(Number(levelId) || 0);
        const clampedStars = Math.max(1, Math.min(3, Math.floor(Number(stars) || 1)));
        if (lvl < 1 || lvl > 50) return null;

        const nowMs = Date.now();
        const priorStars = getPriorStarWatermark(gs, lvl);
        const firstWin = priorStars === 0;
        const repeatUsed = getRepeatWinsUsedToday(gs, nowMs);

        const calc = calculateLevelReward({
            id: lvl,
            stars: clampedStars,
            priorStars: priorStars,
            firstWin: firstWin,
            repeatUsed: repeatUsed
        });

        const ev = ensureAdditiveStateForWrite(nowMs);
        const receiptId = runId
            ? ('level:' + lvl + ':' + String(runId))
            : ('level:' + lvl + ':' + getTodayIso(nowMs) + ':' + (gs.stats ? (gs.stats.levelsPlayedToday || 0) : 0) + ':' + clampedStars);

        const grantRes = grantReward({
            receiptId: receiptId,
            source: firstWin ? 'level_first_win' : 'level_replay',
            gold: calc.gold,
            gems: calc.gem,
            nowMs: nowMs,
            skipPersist: true
        });

        if (grantRes.ok) {
            ev.starWatermarks[lvl] = calc.starWatermark;
            if (calc.repeatSlot) {
                ev.repeatWinsUsed = Math.min(CONFIG.repeatWin.dailyCap, repeatUsed + 1);
            }
            ev.lastLevelReward = {
                levelId: lvl,
                stars: clampedStars,
                priorStars: priorStars,
                firstWin: firstWin,
                gold: calc.gold,
                baseGold: calc.baseGold,
                starGold: calc.starGold,
                gem: calc.gem,
                repeatSlot: calc.repeatSlot,
                repeatUsedAfter: ev.repeatWinsUsed,
                repeatDailyCap: CONFIG.repeatWin.dailyCap,
                receiptId: receiptId,
                timestamp: nowMs
            };
            persistAndSync();
        }
        return ev.lastLevelReward;
    }

    // ------------------------------------------------------------------------
    // 7. READ-ONLY VIEW MODEL (Exposed to A3 — ZERO gameState mutations)
    // ------------------------------------------------------------------------
    function getViewModel() {
        const gs = getGameState();
        const nowMs = Date.now();
        const todayIso = getTodayIso(nowMs);
        const todayStr = getTodayDateString(nowMs);
        const enabled = isEnabled();

        const gold = gs && Number.isFinite(gs.gold) ? Math.floor(gs.gold) : 0;
        const gems = gs && Number.isFinite(gs.gems) ? Math.floor(gs.gems) : 0;
        const lives = gs && Number.isFinite(gs.energy) ? Math.floor(gs.energy) : 0;
        const maxLives = gs && Number.isFinite(gs.maxEnergy) ? Math.floor(gs.maxEnergy) : 5;
        const inv = (gs && gs.inventory) ? gs.inventory : {};

        const streakDay = Math.max(1, Math.min(7, (gs && Number.isInteger(gs.loginStreak)) ? gs.loginStreak : 1));
        const dailyClaimedToday = !!(
            gs &&
            (gs.lastClaimedRewardDay === todayStr || (gs.dailyHub && gs.dailyHub.freeGiftDate === todayStr))
        );

        const qState = (gs && gs.dailyHub && gs.dailyHub.quests) ? gs.dailyHub.quests : {};
        const qClaimed = (qState && qState.claimed) ? qState.claimed : {};
        const taskProgress = {
            q1: qState.q1_gems || 0,
            q2: qState.q2_levels || 0,
            q3: qState.q3_powers || 0
        };

        const tasksVm = CONFIG.tasks.slice(0, 3).map(function (t) {
            const current = taskProgress[t.legacyId] || 0;
            const claimed = !!qClaimed[t.legacyId];
            return Object.freeze({
                id: t.id,
                legacyId: t.legacyId,
                target: t.target,
                current: current,
                gold: t.gold,
                gem: t.gem,
                completed: current >= t.target,
                claimed: claimed
            });
        });

        const completedTaskCount = tasksVm.filter(function (x) { return x.completed; }).length;
        const allTasksClaimed = tasksVm.every(function (x) { return x.claimed; });
        const masterCfg = CONFIG.tasks[3];

        const repeatUsed = getRepeatWinsUsedToday(gs, nowMs);
        const hasNoAds = !!(gs && (gs.noAds || gs.hasPurchasedNoAds));

        return Object.freeze({
            enabled: enabled,
            revision: CONFIG.revision,
            todayKey: todayIso,
            currency: CONFIG.currency,
            balances: Object.freeze({
                gold: gold,
                gems: gems,
                lives: lives,
                maxLives: maxLives,
                inventory: Object.freeze({
                    zeus: inv.zeus || 0,
                    athena: inv.athena || 0,
                    hermes: inv.hermes || 0,
                    ares: inv.ares || 0
                })
            }),
            daily: Object.freeze({
                streakDay: streakDay,
                claimedToday: dailyClaimedToday,
                todayReward: calculateDailyReward(streakDay),
                cycle: CONFIG.dailyCycle,
                totalCycleSummary: Object.freeze({ gold: 75, gems: 3, zeus: 1, lives: 1 })
            }),
            tasks: Object.freeze(tasksVm),
            masterChest: Object.freeze({
                id: masterCfg.id,
                target: masterCfg.target,
                completedCount: completedTaskCount,
                ready: allTasksClaimed && !qClaimed.master,
                claimed: !!qClaimed.master,
                gold: masterCfg.gold,
                gem: masterCfg.gem
            }),
            replay: Object.freeze({
                usedToday: repeatUsed,
                dailyCap: CONFIG.repeatWin.dailyCap,
                remainingToday: Math.max(0, CONFIG.repeatWin.dailyCap - repeatUsed),
                goldPerWin: CONFIG.repeatWin.gold
            }),
            shop: Object.freeze({
                prices: CONFIG.shop,
                realMoneyIapDisabled: CONFIG.legacy.noRealMoneyIAP,
                adFreePass: Object.freeze({
                    owned: hasNoAds,
                    newSalesEnabled: CONFIG.shop.adFreePass.newSalesEnabled,
                    preserveEntitlement: CONFIG.shop.adFreePass.preserveEntitlement
                })
            }),
            ads: CONFIG.ads,
            lastLevelReward: (gs && gs.economyV2 && gs.economyV2.lastLevelReward)
                ? Object.freeze(Object.assign({}, gs.economyV2.lastLevelReward))
                : null
        });
    }

    // ------------------------------------------------------------------------
    // 8. REVERSIBLE RUNTIME WRAPPERS (No-op pass-through when economyV2=false)
    // ------------------------------------------------------------------------
    function formatRewardLabel(r) {
        const parts = [];
        if (r.gold) parts.push('+' + r.gold + ' Altın');
        if (r.gem) parts.push('+' + r.gem + ' Elmas');
        if (r.zeus) parts.push('+' + r.zeus + ' Zeus');
        if (r.life) parts.push('+' + r.life + ' Can');
        return parts.join(' • ');
    }

    function installWrappers() {
        // A. Daily Reward (7-day streak shared claim with Store Daily Gift)
        if (typeof window.claimDailyReward === 'function' && !window.claimDailyReward.__arkenyaEconV2) {
            const origClaimDaily = window.claimDailyReward;
            const wrappedClaimDaily = function () {
                if (!isEnabled()) return origClaimDaily.apply(this, arguments);
                const gs = getGameState();
                if (!gs) return;
                const todayStr = getTodayDateString();
                const todayIso = getTodayIso();
                if (!gs.dailyHub) gs.dailyHub = {};
                if (gs.lastClaimedRewardDay === todayStr || gs.dailyHub.freeGiftDate === todayStr) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Bugünün armağanını zaten aldın! Yarın tekrar gel.', 'info');
                    }
                    if (typeof window.closeModal === 'function') window.closeModal('modal-daily-reward');
                    return;
                }
                const streakDay = Math.max(1, Math.min(7, gs.loginStreak || 1));
                const rew = calculateDailyReward(streakDay);
                const res = grantReward({
                    receiptId: 'daily:' + todayIso + ':day' + streakDay,
                    source: 'daily_streak',
                    gold: rew.gold || 0,
                    gems: rew.gem || 0,
                    lives: rew.life || 0,
                    boosters: rew.zeus ? { zeus: rew.zeus } : null,
                    skipPersist: true
                });
                if (res.ok) {
                    gs.lastClaimedRewardDay = todayStr;
                    gs.dailyHub.freeGiftDate = todayStr;
                    gs.dailyHub.lastRewardTimestamp = Date.now();
                    persistAndSync();
                    if (typeof window.updateDailyHubUI === 'function') window.updateDailyHubUI();
                    if (typeof window.updateGameplayPowerups === 'function') window.updateGameplayPowerups();
                    if (typeof window.showToast === 'function') {
                        window.showToast('Gün ' + streakDay + ' Armağanı: ' + formatRewardLabel(rew), 'success');
                    }
                }
                if (typeof window.closeModal === 'function') window.closeModal('modal-daily-reward');
            };
            wrappedClaimDaily.__arkenyaEconV2 = true;
            window.claimDailyReward = wrappedClaimDaily;
        }

        // B. Daily Quests (10 / 15 / 5 gold)
        if (typeof window.claimDailyQuest === 'function' && !window.claimDailyQuest.__arkenyaEconV2) {
            const origClaimQuest = window.claimDailyQuest;
            const wrappedClaimQuest = function (questId) {
                if (!isEnabled()) return origClaimQuest.apply(this, arguments);
                if (typeof window.ensureDailyHubData === 'function') window.ensureDailyHubData();
                const gs = getGameState();
                const cfg = calculateTaskReward(questId);
                if (!gs || !cfg || cfg.legacyId === 'master') return;
                const qState = (gs.dailyHub && gs.dailyHub.quests) ? gs.dailyHub.quests : {};
                const current = cfg.legacyId === 'q1' ? (qState.q1_gems || 0)
                    : (cfg.legacyId === 'q2' ? (qState.q2_levels || 0) : (qState.q3_powers || 0));
                if (current < cfg.target) {
                    if (typeof window.showToast === 'function') window.showToast('Bu görevi henüz tamamlamadın!', 'info');
                    return;
                }
                if (qState.claimed && qState.claimed[cfg.legacyId]) {
                    if (typeof window.showToast === 'function') window.showToast('Bu ödülü zaten aldın!', 'info');
                    return;
                }
                const res = grantReward({
                    receiptId: 'task:' + getTodayIso() + ':' + cfg.id,
                    source: 'daily_task',
                    gold: cfg.gold,
                    gems: cfg.gem,
                    skipPersist: true
                });
                if (res.ok) {
                    if (!qState.claimed) qState.claimed = {};
                    qState.claimed[cfg.legacyId] = true;
                    persistAndSync();
                    if (typeof window.sfxVictory === 'function') window.sfxVictory();
                    if (typeof window.showToast === 'function') {
                        window.showToast('Görev Ödülü: +' + cfg.gold + ' Altın', 'success');
                    }
                    if (typeof window.renderDailyQuestsModal === 'function') window.renderDailyQuestsModal();
                    if (typeof window.updateDailyHubUI === 'function') window.updateDailyHubUI();
                }
            };
            wrappedClaimQuest.__arkenyaEconV2 = true;
            window.claimDailyQuest = wrappedClaimQuest;
        }

        // C. Grand Temple Chest (15 gold + 1 gem)
        if (typeof window.claimDailyMasterChest === 'function' && !window.claimDailyMasterChest.__arkenyaEconV2) {
            const origMaster = window.claimDailyMasterChest;
            const wrappedMaster = function () {
                if (!isEnabled()) return origMaster.apply(this, arguments);
                if (typeof window.ensureDailyHubData === 'function') window.ensureDailyHubData();
                const gs = getGameState();
                const claimed = (gs && gs.dailyHub && gs.dailyHub.quests && gs.dailyHub.quests.claimed) ? gs.dailyHub.quests.claimed : null;
                if (!claimed || !claimed.q1 || !claimed.q2 || !claimed.q3) {
                    if (typeof window.showToast === 'function') window.showToast('Büyük sandığı açmak için 3 görevi de tamamlamalısın!', 'info');
                    return;
                }
                if (claimed.master) {
                    if (typeof window.showToast === 'function') window.showToast('Bugünkü Büyük Sandığı zaten açtın!', 'info');
                    return;
                }
                const masterCfg = CONFIG.tasks[3];
                const res = grantReward({
                    receiptId: 'task:' + getTodayIso() + ':all3',
                    source: 'daily_master_chest',
                    gold: masterCfg.gold,
                    gems: masterCfg.gem,
                    skipPersist: true
                });
                if (res.ok) {
                    claimed.master = true;
                    persistAndSync();
                    if (typeof window.sfxVictory === 'function') window.sfxVictory();
                    if (typeof window.showToast === 'function') {
                        window.showToast('Büyük Tapınak Sandığı: +' + masterCfg.gold + ' Altın • +' + masterCfg.gem + ' Elmas', 'success');
                    }
                    if (typeof window.renderDailyQuestsModal === 'function') window.renderDailyQuestsModal();
                    if (typeof window.updateDailyHubUI === 'function') window.updateDailyHubUI();
                }
            };
            wrappedMaster.__arkenyaEconV2 = true;
            window.claimDailyMasterChest = wrappedMaster;
        }

        // D. Disable new real-money IAP sales when economyV2 === true (preserve existing entitlements & restorePurchases)
        if (typeof window.purchaseIAP === 'function' && !window.purchaseIAP.__arkenyaEconV2) {
            const origIAP = window.purchaseIAP;
            const wrappedIAP = function () {
                if (!isEnabled()) return origIAP.apply(this, arguments);
                if (typeof window.showToast === 'function') {
                    window.showToast('Gerçek para satın alımları bu sürümde kapalıdır. Mevcut hakların korunur.', 'info');
                }
                return false;
            };
            wrappedIAP.__arkenyaEconV2 = true;
            window.purchaseIAP = wrappedIAP;
        }

        if (typeof window.purchaseNoAdsWithGems === 'function' && !window.purchaseNoAdsWithGems.__arkenyaEconV2) {
            const origNoAds = window.purchaseNoAdsWithGems;
            const wrappedNoAds = function () {
                if (!isEnabled()) return origNoAds.apply(this, arguments);
                const gs = getGameState();
                if (gs && (gs.noAds || gs.hasPurchasedNoAds)) {
                    if (typeof window.showToast === 'function') window.showToast('Reklamsız erişim hakkın aktif ve korunuyor.', 'info');
                    return true;
                }
                if (typeof window.showToast === 'function') {
                    window.showToast('Reklamsız paket yeni satışa kapalıdır; mevcut sahiplikler korunur.', 'info');
                }
                return false;
            };
            wrappedNoAds.__arkenyaEconV2 = true;
            window.purchaseNoAdsWithGems = wrappedNoAds;
        }

        // E. Extra Life candidate price (5 gems or 75 gold)
        if (typeof window.buyStoreExtraLifeWithGems === 'function' && !window.buyStoreExtraLifeWithGems.__arkenyaEconV2) {
            const origLife = window.buyStoreExtraLifeWithGems;
            const wrappedLife = function () {
                if (!isEnabled()) return origLife.apply(this, arguments);
                return purchaseShopItem('life', 'gem');
            };
            wrappedLife.__arkenyaEconV2 = true;
            window.buyStoreExtraLifeWithGems = wrappedLife;
        }
    }

    // Candidate Store Purchase Helper (gold or gem, integer safe, stock-capped)
    function purchaseShopItem(itemKey, currency) {
        if (!isEnabled()) return { ok: false, reason: 'flag_disabled' };
        const gs = getGameState();
        if (!gs) return { ok: false, reason: 'no_game_state' };
        const cfg = CONFIG.shop[itemKey];
        if (!cfg || cfg.enabled === false || cfg.newSalesEnabled === false) {
            return { ok: false, reason: 'item_disabled' };
        }
        const maxStock = (typeof window.MAX_BOOSTER_STOCK === 'number' && window.MAX_BOOSTER_STOCK > 0)
            ? window.MAX_BOOSTER_STOCK
            : 3;
        const maxLives = (typeof gs.maxEnergy === 'number' && gs.maxEnergy > 0) ? gs.maxEnergy : 5;

        if (itemKey === 'life') {
            if ((gs.energy || 0) >= maxLives) {
                if (typeof window.showToast === 'function') window.showToast('Canların zaten dolu!', 'info');
                return { ok: false, reason: 'lives_full' };
            }
            const useGold = currency === 'gold';
            const cost = useGold ? cfg.gold : cfg.gem;
            if ((useGold ? (gs.gold || 0) : (gs.gems || 0)) < cost) {
                if (typeof window.showToast === 'function') window.showToast('Yetersiz bakiye!', 'error');
                return { ok: false, reason: 'insufficient_funds' };
            }
            if (useGold) gs.gold -= cost; else gs.gems -= cost;
            gs.energy = Math.min(maxLives, (gs.energy || 0) + 1);
            gs.lastEnergyUpdate = Date.now();
            gs.energyRegenSecondsRemaining = gs.energy < maxLives ? 1800 : 0;
            persistAndSync();
            return { ok: true, itemKey: itemKey, currency: currency, cost: cost };
        }

        if (itemKey === 'smallGold' || itemKey === 'largeGold') {
            if ((gs.gems || 0) < cfg.gem) {
                if (typeof window.showToast === 'function') window.showToast('Yetersiz Elmas!', 'error');
                return { ok: false, reason: 'insufficient_funds' };
            }
            gs.gems -= cfg.gem;
            gs.gold = Math.min(MAX_GOLD, (gs.gold || 0) + cfg.gold);
            persistAndSync();
            return { ok: true, itemKey: itemKey, currency: 'gem', cost: cfg.gem, goldAdded: cfg.gold };
        }

        if (itemKey === 'divineTrio') {
            if ((gs.gems || 0) < cfg.gem) {
                if (typeof window.showToast === 'function') window.showToast('Yetersiz Elmas!', 'error');
                return { ok: false, reason: 'insufficient_funds' };
            }
            if (!gs.inventory) gs.inventory = { zeus: 0, athena: 0, hermes: 0, ares: 0, energy: 0 };
            if ((gs.inventory.zeus || 0) >= maxStock && (gs.inventory.hermes || 0) >= maxStock && (gs.inventory.athena || 0) >= maxStock) {
                return { ok: false, reason: 'stock_full' };
            }
            gs.gems -= cfg.gem;
            gs.inventory.zeus = Math.min(maxStock, (gs.inventory.zeus || 0) + cfg.zeus);
            gs.inventory.hermes = Math.min(maxStock, (gs.inventory.hermes || 0) + cfg.hermes);
            gs.inventory.athena = Math.min(maxStock, (gs.inventory.athena || 0) + cfg.athena);
            persistAndSync();
            return { ok: true, itemKey: itemKey, currency: 'gem', cost: cfg.gem };
        }

        // Single boosters: hermes, zeus, athena, ares
        if (itemKey === 'hermes' || itemKey === 'zeus' || itemKey === 'athena' || itemKey === 'ares') {
            if (!gs.inventory) gs.inventory = { zeus: 0, athena: 0, hermes: 0, ares: 0, energy: 0 };
            if ((gs.inventory[itemKey] || 0) >= maxStock) {
                if (typeof window.showToast === 'function') window.showToast('Stok dolu!', 'info');
                return { ok: false, reason: 'stock_full' };
            }
            const useGold = currency !== 'gem';
            const cost = useGold ? cfg.gold : cfg.gem;
            if ((useGold ? (gs.gold || 0) : (gs.gems || 0)) < cost) {
                if (typeof window.showToast === 'function') window.showToast('Yetersiz bakiye!', 'error');
                return { ok: false, reason: 'insufficient_funds' };
            }
            if (useGold) gs.gold -= cost; else gs.gems -= cost;
            gs.inventory[itemKey] = Math.min(maxStock, (gs.inventory[itemKey] || 0) + 1);
            persistAndSync();
            return { ok: true, itemKey: itemKey, currency: useGold ? 'gold' : 'gem', cost: cost };
        }

        return { ok: false, reason: 'unknown_item' };
    }

    // ------------------------------------------------------------------------
    // 9. TOGGLE & PUBLIC API
    // ------------------------------------------------------------------------
    window.setArkenyaEconomyV2 = function setArkenyaEconomyV2(enabled, persist) {
        window.ARKENYA_FLAGS.economyV2 = !!enabled;
        if (persist) {
            try { localStorage.setItem('arkenya_flag_economyV2', enabled ? '1' : '0'); } catch (_) {}
        }
        try {
            if (typeof window.updateStoreUI === 'function') window.updateStoreUI();
            if (typeof window.renderDailyQuestsModal === 'function') window.renderDailyQuestsModal();
        } catch (_) {}
        return isEnabled();
    };

    window.ArkenyaEconomyV2 = Object.freeze({
        CONFIG: CONFIG,
        isEnabled: isEnabled,
        calculateLevelReward: calculateLevelReward,
        evaluateRewardedAd: evaluateRewardedAd,
        calculateDailyReward: calculateDailyReward,
        calculateTaskReward: calculateTaskReward,
        grantReward: grantReward,
        commitLevelVictoryReward: commitLevelVictoryReward,
        purchaseShopItem: purchaseShopItem,
        getViewModel: getViewModel
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installWrappers, { once: true });
    } else {
        installWrappers();
    }
})();
