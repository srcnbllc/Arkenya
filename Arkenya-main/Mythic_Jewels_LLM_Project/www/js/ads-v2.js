/* ============================================================================
 * ARKENYA - ADMOB & KIDS/FAMILIES COMPLIANT AD CONTROLLER V2 (A2)
 * Independent reversible feature flag: window.ARKENYA_FLAGS.adsV2 (default FALSE)
 * Runtime toggle: window.setArkenyaAdsV2(bool) + ?adsV2=1|0
 *
 * Zero side effects when adsV2 === false.
 * Never mutates arkenya_save_v11 directly; delegates currency grants to
 * window.ArkenyaEconomyV2.grantReward({ receiptId, source, ... }).
 * ============================================================================ */
(function () {
    'use strict';

    window.ARKENYA_FLAGS = Object.assign(
        {
            mapVisualV2: true,
            boardVisualV2: true,
            heroChronicleV2: true,
            uiShellV2: true,
            innerScreensV2: true,
            economyV2: false,
            adsV2: false,
            rewardUIV2: false,
            difficultyV2: false
        },
        window.ARKENYA_FLAGS || {}
    );

    const LS_FLAG_KEY = 'arkenya_flag_adsV2';
    const LS_LEDGER_KEY = 'arkenya_ads_v2_ledger';

    // Exact rules from ARKENYA_SWARM/config/economy.json & swarm/02-ads.md
    const ADS_CONFIG = Object.freeze({
        revision: 'ark-ads-candidate-1',
        noAdsBeforeLevel: 6,
        noAdScore: true,
        rewardedGlobalDailyCap: 4,
        treasure: Object.freeze({
            gold: 15,
            dailyCap: 2
        }),
        continue: Object.freeze({
            moves: 5,
            perRun: 1,
            dailyCap: 2
        }),
        interstitial: Object.freeze({
            defaultEnabled: false,
            minCompletedRounds: 3,
            minSecondsBetween: 180,
            dailyCap: 2,
            earliestLevel: 11
        }),
        realMoneyIAPDisabled: true,
        preserveNoAdsEntitlement: true
    });

    const VALID_STATES = Object.freeze([
        'idle',
        'eligible',
        'load',
        'show',
        'earned',
        'commit',
        'dismiss',
        'resume'
    ]);

    function parseBoolOverride(val) {
        if (val === null || val === undefined) return null;
        const s = String(val).trim().toLowerCase();
        if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return true;
        if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false;
        return null;
    }

    try {
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('adsV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.adsV2 = urlVal;
            }
        }
        if (typeof localStorage !== 'undefined') {
            const storedVal = parseBoolOverride(localStorage.getItem(LS_FLAG_KEY));
            if (storedVal !== null) {
                window.ARKENYA_FLAGS.adsV2 = storedVal;
            }
        }
    } catch (_) {}

    function isEnabled() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.adsV2 === true);
    }

    function getDateKey(nowMs) {
        const d = new Date(nowMs || Date.now());
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function getPlayerLevel() {
        if (typeof gameState !== 'undefined' && gameState) {
            const cur = Number(gameState.currentPlayingLevel || gameState.unlockedLevel || 1);
            const unl = Number(gameState.unlockedLevel || 1);
            return Math.max(1, Math.floor(Math.max(cur, unl)));
        }
        return 1;
    }

    function hasNoAdsEntitlement() {
        return !!(typeof gameState !== 'undefined' && gameState && (gameState.noAds || gameState.hasPurchasedNoAds));
    }

    function isOnline() {
        if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
            return navigator.onLine;
        }
        return true;
    }

    // Internal runtime state
    const runtime = {
        state: 'idle',
        audienceMode: 'unknown',        // 'unknown' | 'child' | 'general' (fail-closed!)
        sdkFamiliesCertified: false,    // Must be explicitly verified for Play Families SDK + mediation
        consentStatus: 'unknown',       // 'unknown' | 'not_required' | 'obtained' | 'denied'
        interstitialEnabled: false,     // OFF by default per policy
        activeRunId: null,
        canContinueCurrentRun: false,
        audioWasRunning: false,
        ledger: null
    };

    function createEmptyLedger(dateKey) {
        return {
            dateKey: dateKey || getDateKey(),
            used: {
                total: 0,
                treasure: 0,
                continue: 0,
                interstitial: 0
            },
            completedRounds: 0,
            lastInterstitialAt: 0,
            receipts: [],
            continuedRuns: [],
            pendingReceipt: null
        };
    }

    function loadLedger() {
        const today = getDateKey();
        if (runtime.ledger) {
            if (runtime.ledger.dateKey !== today) {
                rolloverLedgerDay(runtime.ledger, today);
            }
            return runtime.ledger;
        }
        let parsed = null;
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(LS_LEDGER_KEY);
                if (raw) parsed = JSON.parse(raw);
            }
        } catch (_) {}

        const ledger = (parsed && typeof parsed === 'object') ? Object.assign(createEmptyLedger(today), parsed) : createEmptyLedger(today);
        if (!ledger.used || typeof ledger.used !== 'object') {
            ledger.used = { total: 0, treasure: 0, continue: 0, interstitial: 0 };
        }
        if (!Array.isArray(ledger.receipts)) ledger.receipts = [];
        if (!Array.isArray(ledger.continuedRuns)) ledger.continuedRuns = [];
        if (ledger.dateKey !== today) {
            rolloverLedgerDay(ledger, today);
        }
        runtime.ledger = ledger;
        return ledger;
    }

    function rolloverLedgerDay(ledger, today) {
        ledger.dateKey = today;
        ledger.used = { total: 0, treasure: 0, continue: 0, interstitial: 0 };
        if (ledger.receipts.length > 200) {
            ledger.receipts = ledger.receipts.slice(-100);
        }
        if (ledger.continuedRuns.length > 50) {
            ledger.continuedRuns = ledger.continuedRuns.slice(-25);
        }
    }

    function saveLedger() {
        if (!isEnabled() || !runtime.ledger) return;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LS_LEDGER_KEY, JSON.stringify(runtime.ledger));
            }
        } catch (_) {}
    }

    function transition(nextState) {
        if (VALID_STATES.indexOf(nextState) === -1) {
            throw new Error('[ArkenyaAdsV2] Invalid state transition: ' + nextState);
        }
        runtime.state = nextState;
        return runtime.state;
    }

    function generateReceiptId(placement, runId) {
        const ts = Date.now();
        const rand = Math.random().toString(36).slice(2, 8);
        return 'adr_' + placement + '_' + (runId || 'global') + '_' + ts + '_' + rand;
    }

    // =========================================================================
    // 1. GOOGLE PLAY FAMILIES / AGE-AUDIENCE & CONSENT GUARD (FAIL-CLOSED)
    // =========================================================================
    function checkAudiencePolicy(adFormat) {
        const mode = runtime.audienceMode;
        if (mode === 'child' || mode === 'unknown') {
            if (adFormat === 'interstitial') {
                return { allowed: false, reason: 'families_interstitial_blocked' };
            }
            if (!runtime.sdkFamiliesCertified) {
                return { allowed: false, reason: 'families_sdk_not_certified' };
            }
            return {
                allowed: true,
                requestOptions: {
                    tagForChildDirectedTreatment: true,
                    tagForUnderAgeOfConsent: true,
                    maxAdContentRating: 'G',
                    npa: true
                }
            };
        }

        // General audience still requires valid consent state
        if (runtime.consentStatus !== 'obtained' && runtime.consentStatus !== 'not_required') {
            return { allowed: false, reason: 'consent_required' };
        }
        return {
            allowed: true,
            requestOptions: {
                tagForChildDirectedTreatment: false,
                tagForUnderAgeOfConsent: false,
                maxAdContentRating: 'PG',
                npa: false
            }
        };
    }

    // =========================================================================
    // 2. ELIGIBILITY CHECKS (Level Gate, Daily Caps, Run Binding, Policy)
    // =========================================================================
    function checkEligibility(placement, opts) {
        opts = opts || {};
        if (!isEnabled()) {
            return { ok: false, reason: 'ads_v2_disabled' };
        }
        if (runtime.state !== 'idle') {
            return { ok: false, reason: 'busy', state: runtime.state };
        }
        if (!isOnline() && !opts.allowOfflineTest) {
            return { ok: false, reason: 'offline' };
        }

        const level = Number.isFinite(Number(opts.level)) ? Math.floor(Number(opts.level)) : getPlayerLevel();
        if (level < ADS_CONFIG.noAdsBeforeLevel) {
            return { ok: false, reason: 'below_min_level', minLevel: ADS_CONFIG.noAdsBeforeLevel };
        }

        const ledger = loadLedger();

        if (placement === 'interstitial') {
            if (!runtime.interstitialEnabled) {
                return { ok: false, reason: 'interstitial_disabled_by_default' };
            }
            if (hasNoAdsEntitlement()) {
                return { ok: false, reason: 'no_ads_entitlement' };
            }
            const policy = checkAudiencePolicy('interstitial');
            if (!policy.allowed) {
                return { ok: false, reason: policy.reason };
            }
            if (level < ADS_CONFIG.interstitial.earliestLevel) {
                return { ok: false, reason: 'interstitial_below_level', minLevel: ADS_CONFIG.interstitial.earliestLevel };
            }
            if ((ledger.completedRounds || 0) < ADS_CONFIG.interstitial.minCompletedRounds) {
                return { ok: false, reason: 'interstitial_min_rounds', minRounds: ADS_CONFIG.interstitial.minCompletedRounds };
            }
            if (ledger.used.interstitial >= ADS_CONFIG.interstitial.dailyCap) {
                return { ok: false, reason: 'interstitial_daily_cap' };
            }
            const now = opts.nowMs || Date.now();
            const elapsedSec = (now - (ledger.lastInterstitialAt || 0)) / 1000;
            if (ledger.lastInterstitialAt > 0 && elapsedSec < ADS_CONFIG.interstitial.minSecondsBetween) {
                return {
                    ok: false,
                    reason: 'interstitial_cooldown',
                    remainingSec: Math.ceil(ADS_CONFIG.interstitial.minSecondsBetween - elapsedSec)
                };
            }
            return { ok: true, policy: policy };
        }

        if (placement !== 'treasure' && placement !== 'continue') {
            return { ok: false, reason: 'unsupported_placement' };
        }

        const policy = checkAudiencePolicy('rewarded');
        if (!policy.allowed) {
            return { ok: false, reason: policy.reason };
        }

        if (ledger.used.total >= ADS_CONFIG.rewardedGlobalDailyCap) {
            return { ok: false, reason: 'global_daily_cap' };
        }

        if (placement === 'treasure') {
            if (ledger.used.treasure >= ADS_CONFIG.treasure.dailyCap) {
                return { ok: false, reason: 'treasure_daily_cap' };
            }
            return { ok: true, policy: policy };
        }

        // placement === 'continue'
        const runId = opts.runId || runtime.activeRunId;
        if (!runId || runId !== runtime.activeRunId) {
            return { ok: false, reason: 'invalid_run_binding' };
        }
        if (!runtime.canContinueCurrentRun) {
            return { ok: false, reason: 'run_not_continuable' };
        }
        if (ledger.continuedRuns.indexOf(runId) !== -1) {
            return { ok: false, reason: 'continue_per_run_cap' };
        }
        if (ledger.used.continue >= ADS_CONFIG.continue.dailyCap) {
            return { ok: false, reason: 'continue_daily_cap' };
        }

        return { ok: true, policy: policy, runId: runId };
    }

    // =========================================================================
    // 3. AUDIO & FX LIFECYCLE PAUSE / RESUME
    // =========================================================================
    function pauseAudioAndFx() {
        window.__arkenyaAdGuardActive = true;
        try {
            if (typeof stopStoryVoice === 'function') stopStoryVoice();
        } catch (_) {}
        try {
            if (typeof sharedAudioContext !== 'undefined' && sharedAudioContext && sharedAudioContext.state === 'running') {
                runtime.audioWasRunning = true;
                sharedAudioContext.suspend().catch(function () {});
            } else {
                runtime.audioWasRunning = false;
            }
        } catch (_) {
            runtime.audioWasRunning = false;
        }
        try {
            if (window.ArkenyaBoardVFX && typeof window.ArkenyaBoardVFX.cancelAll === 'function') {
                window.ArkenyaBoardVFX.cancelAll();
            }
        } catch (_) {}
    }

    function resumeAudioAndFx() {
        window.__arkenyaAdGuardActive = false;
        try {
            if (runtime.audioWasRunning && typeof sharedAudioContext !== 'undefined' && sharedAudioContext && sharedAudioContext.state === 'suspended') {
                sharedAudioContext.resume().catch(function () {});
            }
        } catch (_) {}
        runtime.audioWasRunning = false;
    }

    // =========================================================================
    // 4. IDEMPOTENT REWARD COMMIT (DELEGATES TO ArkenyaEconomyV2.grantReward)
    // =========================================================================
    function commitEarnedReward(event, onGrantContinueMoves) {
        if (!event || !event.verified || event.type !== 'earned' || !event.receiptId) {
            return { ok: false, reason: 'not_verified_earned_event' };
        }
        const placement = event.placement;
        if (placement !== 'treasure' && placement !== 'continue') {
            return { ok: false, reason: 'invalid_placement' };
        }

        const ledger = loadLedger();
        if (ledger.receipts.indexOf(event.receiptId) !== -1) {
            return { ok: false, reason: 'duplicate_receipt' };
        }
        if (ledger.used.total >= ADS_CONFIG.rewardedGlobalDailyCap) {
            return { ok: false, reason: 'global_daily_cap' };
        }
        if (placement === 'treasure' && ledger.used.treasure >= ADS_CONFIG.treasure.dailyCap) {
            return { ok: false, reason: 'treasure_daily_cap' };
        }
        if (placement === 'continue') {
            const runId = event.runId;
            if (!runId || runId !== runtime.activeRunId || !runtime.canContinueCurrentRun || ledger.continuedRuns.indexOf(runId) !== -1 || ledger.used.continue >= ADS_CONFIG.continue.dailyCap) {
                return { ok: false, reason: 'continue_run_or_cap' };
            }
        }

        transition('commit');

        let grantResult = { ok: true };
        if (placement === 'treasure') {
            if (window.ArkenyaEconomyV2 && typeof window.ArkenyaEconomyV2.grantReward === 'function') {
                grantResult = window.ArkenyaEconomyV2.grantReward({
                    receiptId: event.receiptId,
                    source: 'ad_treasure',
                    gold: ADS_CONFIG.treasure.gold,
                    gems: 0
                });
            } else if (typeof gameState !== 'undefined' && gameState) {
                // Safe fallback if EconomyV2 script is not yet loaded
                gameState.gold = (gameState.gold || 0) + ADS_CONFIG.treasure.gold;
                if (typeof saveGame === 'function') saveGame();
                if (typeof syncAllHUDs === 'function') syncAllHUDs(true);
            }
        } else {
            // placement === 'continue': +5 moves (NEVER grants score!)
            ledger.continuedRuns.push(event.runId);
            runtime.canContinueCurrentRun = false;
            if (typeof onGrantContinueMoves === 'function') {
                onGrantContinueMoves(ADS_CONFIG.continue.moves);
            }
        }

        ledger.receipts.push(event.receiptId);
        ledger.used.total += 1;
        ledger.used[placement] += 1;
        ledger.pendingReceipt = null;
        saveLedger();

        return {
            ok: true,
            receiptId: event.receiptId,
            placement: placement,
            reward: placement === 'treasure'
                ? { gold: ADS_CONFIG.treasure.gold }
                : { moves: ADS_CONFIG.continue.moves },
            grantResult: grantResult
        };
    }

    // =========================================================================
    // 5. FULL REWARDED AD STATE MACHINE FLOW
    //    idle -> eligible -> load -> show -> earned -> commit -> dismiss -> resume -> idle
    // =========================================================================
    async function requestRewardedAd(placement, opts) {
        opts = opts || {};

        // Commit normal level rewards BEFORE showing any ad
        if (typeof opts.commitNormalRewardsBeforeAd === 'function') {
            try {
                opts.commitNormalRewardsBeforeAd();
            } catch (_) {}
        }

        const elig = checkEligibility(placement, opts);
        if (!elig.ok) {
            return elig;
        }

        transition('eligible');

        const ledger = loadLedger();
        const runId = placement === 'continue' ? (opts.runId || runtime.activeRunId) : null;
        const receiptId = generateReceiptId(placement, runId);

        // Persist pre-show receipt for process-death recovery
        ledger.pendingReceipt = {
            receiptId: receiptId,
            placement: placement,
            runId: runId,
            createdAt: Date.now(),
            earnedVerified: false,
            status: 'pending'
        };
        saveLedger();

        transition('load');
        pauseAudioAndFx();

        let earnedEvent = null;
        try {
            transition('show');

            // Adapter resolution: custom test adapter -> native Capacitor AdMob -> fail-closed
            if (typeof opts.adapter === 'function') {
                earnedEvent = await opts.adapter({
                    placement: placement,
                    receiptId: receiptId,
                    runId: runId,
                    requestOptions: elig.policy.requestOptions
                });
            } else if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob && window.AdGuard) {
                earnedEvent = await executeNativeRewarded(placement, receiptId, runId, elig.policy.requestOptions);
            } else {
                // Fail-closed: no verified native ad SDK available
                earnedEvent = { verified: false, type: 'no_fill', reason: 'no_native_admob_plugin' };
            }
        } catch (err) {
            earnedEvent = { verified: false, type: 'error', reason: (err && err.message) || 'ad_error' };
        }

        let commitResult = { ok: false, reason: 'dismissed_without_reward' };

        if (earnedEvent && earnedEvent.verified === true && earnedEvent.type === 'earned') {
            transition('earned');
            if (ledger.pendingReceipt && ledger.pendingReceipt.receiptId === receiptId) {
                ledger.pendingReceipt.earnedVerified = true;
                saveLedger();
            }
            commitResult = commitEarnedReward(
                {
                    verified: true,
                    type: 'earned',
                    receiptId: receiptId,
                    placement: placement,
                    runId: runId
                },
                opts.onGrantContinueMoves
            );
        } else {
            // Dismissed / skipped / no-fill / error: ZERO reward granted
            ledger.pendingReceipt = null;
            saveLedger();
            commitResult = {
                ok: false,
                reason: (earnedEvent && earnedEvent.reason) || 'dismissed_without_reward'
            };
        }

        transition('dismiss');
        transition('resume');
        resumeAudioAndFx();
        transition('idle');

        return commitResult;
    }

    async function executeNativeRewarded(placement, receiptId, runId, requestOptions) {
        const AdMob = window.Capacitor.Plugins.AdMob;
        const guardPlacement = placement === 'continue' ? 'extra_move' : 'coins';
        const adId = window.AdGuard.getRewardedAdUnitId(guardPlacement);
        if (!adId) {
            return { verified: false, type: 'no_fill', reason: 'missing_ad_unit_id' };
        }

        if (!window.AdGuard.admobInitialized && typeof window.AdGuard.initAdMob === 'function') {
            await window.AdGuard.initAdMob();
        }

        const prepOpts = Object.assign({ adId: adId }, requestOptions || {});
        await Promise.race([
            AdMob.prepareRewardVideoAd(prepOpts),
            new Promise(function (_, reject) {
                setTimeout(function () { reject(new Error('AD_PREPARE_TIMEOUT')); }, 10000);
            })
        ]);

        let earned = false;
        let rewardHandle = null;
        let dismissHandle = null;
        let failHandle = null;

        try {
            const dismissedPromise = new Promise(function (resolve) {
                let done = false;
                const finish = function (reason) {
                    if (done) return;
                    done = true;
                    resolve(reason);
                };
                if (typeof AdMob.addListener === 'function') {
                    Promise.resolve(AdMob.addListener('onRewardedVideoAdReward', function () {
                        earned = true;
                    })).then(function (h) { rewardHandle = h; }).catch(function () {});

                    Promise.resolve(AdMob.addListener('onRewardedVideoAdDismissed', function () {
                        finish('dismissed');
                    })).then(function (h) { dismissHandle = h; }).catch(function () {});

                    Promise.resolve(AdMob.addListener('onRewardedVideoAdFailedToShow', function () {
                        finish('failed_to_show');
                    })).then(function (h) { failHandle = h; }).catch(function () {});
                }
                setTimeout(function () { finish('timeout'); }, 65000);
            });

            const showRes = await AdMob.showRewardVideoAd();
            if (showRes && (showRes.amount > 0 || showRes.type)) {
                earned = true;
            }
            await dismissedPromise;
        } finally {
            try { if (rewardHandle && rewardHandle.remove) rewardHandle.remove(); } catch (_) {}
            try { if (dismissHandle && dismissHandle.remove) dismissHandle.remove(); } catch (_) {}
            try { if (failHandle && failHandle.remove) failHandle.remove(); } catch (_) {}
        }

        return earned
            ? { verified: true, type: 'earned', receiptId: receiptId, placement: placement, runId: runId }
            : { verified: false, type: 'dismissed', reason: 'user_dismissed_early' };
    }

    // =========================================================================
    // 6. PROCESS-DEATH RECOVERY & RUN BINDING API
    // =========================================================================
    function recoverPendingReceipt() {
        if (!isEnabled()) return { recovered: false, reason: 'ads_v2_disabled' };
        const ledger = loadLedger();
        const pending = ledger.pendingReceipt;
        if (!pending) return { recovered: false, reason: 'none' };

        if (pending.earnedVerified === true && ledger.receipts.indexOf(pending.receiptId) === -1) {
            if (pending.placement === 'treasure') {
                const res = commitEarnedReward({
                    verified: true,
                    type: 'earned',
                    receiptId: pending.receiptId,
                    placement: 'treasure',
                    runId: null
                });
                transition('idle');
                return { recovered: res.ok, result: res };
            }
        }

        // Unverified or expired continue receipt: clear without granting
        ledger.pendingReceipt = null;
        saveLedger();
        return { recovered: false, reason: 'cleared_unverified_pending' };
    }

    function beginRun(runId) {
        runtime.activeRunId = runId || ('run_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        runtime.canContinueCurrentRun = false;
        return runtime.activeRunId;
    }

    function markRunOutOfMoves(runId) {
        if (runId && runId !== runtime.activeRunId) return false;
        runtime.canContinueCurrentRun = true;
        return true;
    }

    function endRun(completed) {
        runtime.canContinueCurrentRun = false;
        if (completed && isEnabled()) {
            const ledger = loadLedger();
            ledger.completedRounds = (ledger.completedRounds || 0) + 1;
            saveLedger();
        }
        runtime.activeRunId = null;
    }

    // =========================================================================
    // 7. COMPLIANCE STATUS & PUBLIC API
    // =========================================================================
    function getComplianceStatus() {
        const ledger = isEnabled() ? loadLedger() : createEmptyLedger();
        return Object.freeze({
            enabled: isEnabled(),
            revision: ADS_CONFIG.revision,
            state: runtime.state,
            plugin: '@capacitor-community/admob@^8.1.0',
            audienceMode: runtime.audienceMode,
            sdkFamiliesCertified: runtime.sdkFamiliesCertified,
            consentStatus: runtime.consentStatus,
            interstitialEnabled: runtime.interstitialEnabled,
            noAdsBeforeLevel: ADS_CONFIG.noAdsBeforeLevel,
            noAdScore: ADS_CONFIG.noAdScore,
            hasNoAdsEntitlement: hasNoAdsEntitlement(),
            realMoneyIAPDisabled: ADS_CONFIG.realMoneyIAPDisabled,
            dailyUsed: Object.assign({}, ledger.used),
            dailyCaps: {
                treasure: ADS_CONFIG.treasure.dailyCap,
                continue: ADS_CONFIG.continue.dailyCap,
                global: ADS_CONFIG.rewardedGlobalDailyCap,
                interstitial: ADS_CONFIG.interstitial.dailyCap
            },
            ssvMode: 'client_only',
            ssvRiskNote:
                'No backend Server-Side Verification (SSV) endpoint exists in this build. ' +
                'Rewarded ad callbacks rely on native AdMob SDK events plus local receipt idempotency. ' +
                'Client-only verification cannot prevent rooted/tampered client spoofing until a backend SSV webhook is deployed.'
        });
    }

    window.setArkenyaAdsV2 = function (enabled, persist) {
        const next = !!enabled;
        window.ARKENYA_FLAGS.adsV2 = next;
        if (persist === true) {
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(LS_FLAG_KEY, next ? 'true' : 'false');
                }
            } catch (_) {}
        }
        if (next) {
            recoverPendingReceipt();
        }
        return next;
    };

    window.ArkenyaAdsV2 = {
        CONFIG: ADS_CONFIG,
        isEnabled: isEnabled,
        getState: function () { return runtime.state; },
        setAudienceMode: function (mode) {
            if (mode === 'unknown' || mode === 'child' || mode === 'general') {
                runtime.audienceMode = mode;
            }
            return runtime.audienceMode;
        },
        setConsentStatus: function (status) {
            if (status === 'unknown' || status === 'not_required' || status === 'obtained' || status === 'denied') {
                runtime.consentStatus = status;
            }
            return runtime.consentStatus;
        },
        setFamiliesCertification: function (certified) {
            runtime.sdkFamiliesCertified = !!certified;
            return runtime.sdkFamiliesCertified;
        },
        setInterstitialEnabled: function (enabled) {
            runtime.interstitialEnabled = !!enabled;
            return runtime.interstitialEnabled;
        },
        beginRun: beginRun,
        markRunOutOfMoves: markRunOutOfMoves,
        endRun: endRun,
        checkEligibility: checkEligibility,
        requestRewardedAd: requestRewardedAd,
        commitEarnedReward: commitEarnedReward,
        recoverPendingReceipt: recoverPendingReceipt,
        getComplianceStatus: getComplianceStatus,
        // Test helper to reset in-memory ledger without touching arkenya_save_v11
        _resetForTest: function () {
            runtime.state = 'idle';
            runtime.activeRunId = null;
            runtime.canContinueCurrentRun = false;
            runtime.ledger = createEmptyLedger();
            try {
                if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_LEDGER_KEY);
            } catch (_) {}
        }
    };

    if (isEnabled()) {
        recoverPendingReceipt();
    }
})();
