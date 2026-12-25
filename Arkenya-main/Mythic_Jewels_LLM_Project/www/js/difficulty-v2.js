/* ============================================================================
 * Arkenya Difficulty V2 — 8-Level Candidate Move Revision (A4)
 * Revision: ark-diff-candidate-1
 * ============================================================================
 * - Independent reversible feature flag: window.ARKENYA_FLAGS.difficultyV2
 *   (default: false; override via ?difficultyV2=1 / ?difficultyV2=0 or
 *   window.setArkenyaDifficultyV2(bool)).
 * - Applies ONLY the 8 approved candidate move deltas to NEWLY STARTED runs:
 *     L10: 24 -> 25 (+1)   L13: 23 -> 24 (+1)   L14: 23 -> 24 (+1)
 *     L15: 24 -> 26 (+2)   L25: 23 -> 24 (+1)   L29: 25 -> 26 (+1)
 *     L40: 25 -> 26 (+1)   L45: 23 -> 24 (+1)
 * - Strictly preserves LEVEL_DATA (no mutation of targetScore, maxMoves,
 *   getStageMathematicalGemValue, scoreCap, hiddenAssist, hero passives,
 *   star thresholds, or L50 135,000 / 27 moves).
 * - Active / resumed runs (arkenya_active_match via resumeActiveMatchSession)
 *   are NEVER modified and keep their saved move budget.
 * ============================================================================ */
(function () {
    'use strict';

    const CONFIG_REVISION = 'ark-diff-candidate-1';

    const CANDIDATE_MOVE_DELTAS = Object.freeze({
        10: 1,
        13: 1,
        14: 1,
        15: 2,
        25: 1,
        29: 1,
        40: 1,
        45: 1
    });

    const BASELINE_REFERENCE_MOVES = Object.freeze({
        10: 24,
        13: 23,
        14: 23,
        15: 24,
        25: 23,
        29: 25,
        40: 25,
        45: 23
    });

    // 1. Independent Feature Flag (non-destructive merge, default: false)
    window.ARKENYA_FLAGS = Object.assign(
        { difficultyV2: false },
        window.ARKENYA_FLAGS || {}
    );
    if (typeof window.ARKENYA_FLAGS.difficultyV2 !== 'boolean') {
        window.ARKENYA_FLAGS.difficultyV2 = false;
    }

    // Optional URL query override: ?difficultyV2=1 or ?difficultyV2=0
    try {
        if (typeof window.location !== 'undefined' && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            if (params.has('difficultyV2')) {
                const raw = String(params.get('difficultyV2')).trim().toLowerCase();
                if (raw === '1' || raw === 'true') window.ARKENYA_FLAGS.difficultyV2 = true;
                else if (raw === '0' || raw === 'false') window.ARKENYA_FLAGS.difficultyV2 = false;
            }
        }
    } catch (_e) {
        // Ignore URL parsing errors in non-browser environments
    }

    function isEnabled() {
        return Boolean(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.difficultyV2 === true);
    }

    function setEnabled(enabled) {
        if (!window.ARKENYA_FLAGS) window.ARKENYA_FLAGS = {};
        window.ARKENYA_FLAGS.difficultyV2 = Boolean(enabled);
        return window.ARKENYA_FLAGS.difficultyV2;
    }

    function getMoveDelta(levelId) {
        if (!isEnabled()) return 0;
        const lvl = Number(levelId);
        return Object.prototype.hasOwnProperty.call(CANDIDATE_MOVE_DELTAS, lvl)
            ? CANDIDATE_MOVE_DELTAS[lvl]
            : 0;
    }

    function getEffectiveMaxMoves(levelId) {
        const lvl = Number(levelId) || 1;
        const baseMoves = (typeof window.LEVEL_DATA !== 'undefined' && window.LEVEL_DATA && window.LEVEL_DATA[lvl] && typeof window.LEVEL_DATA[lvl].maxMoves === 'number')
            ? window.LEVEL_DATA[lvl].maxMoves
            : (BASELINE_REFERENCE_MOVES[lvl] || 20);
        return baseMoves + getMoveDelta(lvl);
    }

    let wrappedStartGameplayCore = false;
    let lastAppliedRun = null;

    function installNewRunHook() {
        if (wrappedStartGameplayCore) return true;
        if (typeof window.startGameplayCore !== 'function') return false;

        const origStartGameplayCore = window.startGameplayCore;
        if (origStartGameplayCore.__arkenyaDifficultyV2Wrapped) {
            wrappedStartGameplayCore = true;
            return true;
        }

        function wrappedCore() {
            const gs = (typeof window.gameState !== 'undefined' && window.gameState) ? window.gameState : null;
            const lvl = (gs && gs.currentPlayingLevel) ? Number(gs.currentPlayingLevel) : 1;
            const hadEnergy = !(gs && gs.energy !== undefined && gs.energy < 1);

            const result = origStartGameplayCore.apply(this, arguments);

            if (!hadEnergy) return result;

            if (!isEnabled()) {
                window._stageDifficultyRevision = 'baseline';
                return result;
            }

            const delta = getMoveDelta(lvl);
            if (delta > 0 && typeof window.gameMoves === 'number' && window.gameMoves > 0) {
                if (typeof window.modifyGameMoves === 'function') {
                    window.modifyGameMoves(delta, 'difficulty_v2');
                } else {
                    window.gameMoves += delta;
                }
                window._stageInitialMoves = (Number(window._stageInitialMoves) || 0) + delta;
                window._stageDifficultyRevision = CONFIG_REVISION;

                if (typeof document !== 'undefined' && document.getElementById) {
                    const movesEl = document.getElementById('game-moves');
                    if (movesEl) movesEl.innerText = window.gameMoves;
                }

                lastAppliedRun = {
                    level: lvl,
                    delta: delta,
                    movesAfterDelta: window.gameMoves,
                    revision: CONFIG_REVISION
                };
            } else {
                window._stageDifficultyRevision = CONFIG_REVISION;
            }

            return result;
        }

        wrappedCore.__arkenyaDifficultyV2Wrapped = true;
        window.startGameplayCore = wrappedCore;
        wrappedStartGameplayCore = true;
        return true;
    }

    // Install immediately if startGameplayCore is already defined, else on DOMContentLoaded
    if (!installNewRunHook() && typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('DOMContentLoaded', installNewRunHook, { once: true });
    }

    window.setArkenyaDifficultyV2 = setEnabled;
    window.ArkenyaDifficultyV2 = Object.freeze({
        CONFIG_REVISION: CONFIG_REVISION,
        CANDIDATE_MOVE_DELTAS: CANDIDATE_MOVE_DELTAS,
        BASELINE_REFERENCE_MOVES: BASELINE_REFERENCE_MOVES,
        isEnabled: isEnabled,
        setEnabled: setEnabled,
        getMoveDelta: getMoveDelta,
        getEffectiveMaxMoves: getEffectiveMaxMoves,
        installNewRunHook: installNewRunHook,
        getStatus: function () {
            return {
                enabled: isEnabled(),
                revision: CONFIG_REVISION,
                hookInstalled: wrappedStartGameplayCore,
                revisedLevelCount: Object.keys(CANDIDATE_MOVE_DELTAS).length,
                revisedLevels: Object.assign({}, CANDIDATE_MOVE_DELTAS),
                lastAppliedRun: lastAppliedRun ? Object.assign({}, lastAppliedRun) : null
            };
        }
    });
})();
