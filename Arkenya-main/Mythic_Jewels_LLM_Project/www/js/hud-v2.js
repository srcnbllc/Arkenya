/* ============================================================================
 * ARKENYA — HUD V2 & BOOSTERS VISUAL CONTROLLER (hudV2)
 *
 * Strict Guarantees:
 * - Independent reversible feature flag: window.ARKENYA_FLAGS.hudV2 (default true)
 *   + runtime toggle window.setArkenyaHudV2(bool) + ?hudV2=0|1
 * - Zero mutations to board geometry, motor, economy, difficulty, or arkenya_save_v11.
 * - Preserves every existing button ID (#dock-booster-*, #btn-use-ability,
 *   #gameplay-level-badge-*), onclick handler, and Lv1–4 onboarding rules verbatim.
 * - Uses 8 individual 192x192 transparent WebP icons in Assets/Art/hud_v2/.
 * ============================================================================ */
(function () {
    'use strict';

    // ------------------------------------------------------------------------
    // 1. INDEPENDENT FEATURE FLAG (NEVER touches arkenya_save_v11)
    // ------------------------------------------------------------------------
    window.ARKENYA_FLAGS = Object.assign(
        {
            mapVisualV2: true,
            boardVisualV2: true,
            uiShellV2: true,
            heroChronicleV2: true,
            innerScreensV2: true,
            hudV2: true
        },
        window.ARKENYA_FLAGS || {}
    );
    if (typeof window.ARKENYA_FLAGS.hudV2 !== 'boolean') {
        window.ARKENYA_FLAGS.hudV2 = true;
    }

    const LS_FLAG_KEY = 'arkenya_flag_hudV2';
    const ASSET_BASE = 'Assets/Art/hud_v2/';

    const BOOSTER_ICON_MAP = Object.freeze({
        zeus: ASSET_BASE + 'zeus.webp',
        athena: ASSET_BASE + 'athena.webp',
        hermes: ASSET_BASE + 'hermes.webp',
        ares: ASSET_BASE + 'ares.webp',
        shop: ASSET_BASE + 'hazine.webp',
        bolum: ASSET_BASE + 'bolum.webp',
        kilic: ASSET_BASE + 'kilic.webp',
        kilit: ASSET_BASE + 'kilit.webp'
    });

    function parseBoolOverride(val) {
        if (val === null || val === undefined) return null;
        const s = String(val).trim().toLowerCase();
        if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return true;
        if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false;
        return null;
    }

    try {
        if (typeof localStorage !== 'undefined') {
            const storedVal = parseBoolOverride(localStorage.getItem(LS_FLAG_KEY));
            if (storedVal !== null) {
                window.ARKENYA_FLAGS.hudV2 = storedVal;
            }
        }
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('hudV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.hudV2 = urlVal;
            }
        }
    } catch (_) {}

    function isHudV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.hudV2 === true);
    }

    function isEnglish() {
        return typeof window.gameState !== 'undefined' && window.gameState && window.gameState.language === 'en';
    }

    function isReducedMotion() {
        try {
            if (document.body && document.body.classList.contains('reduce-motion')) return true;
            if (window.gameState && window.gameState.reduceMotion) return true;
            if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
        } catch (_) {}
        return false;
    }

    const state = {
        hooksInstalled: false,
        legacy: {},
        wasAbilityReady: false,
        preloaded: false,
        timers: new Set(),
        visBound: false
    };

    function scheduleTimer(fn, ms) {
        const id = setTimeout(() => {
            state.timers.delete(id);
            try { fn(); } catch (_) {}
        }, ms);
        state.timers.add(id);
    }

    function clearVisualAnimations() {
        state.timers.forEach((id) => clearTimeout(id));
        state.timers.clear();
        document.querySelectorAll('.ark-used, .ark-ready-sheen').forEach((el) => {
            el.classList.remove('ark-used', 'ark-ready-sheen');
        });
    }

    function preloadIconsOnce() {
        if (state.preloaded || typeof Image === 'undefined') return;
        state.preloaded = true;
        Object.values(BOOSTER_ICON_MAP).forEach((src) => {
            try {
                const img = new Image();
                img.decoding = 'async';
                img.src = src;
            } catch (_) {}
        });
    }

    // ------------------------------------------------------------------------
    // 2. ENHANCE 4 BOOSTERS + HAZINE (#gameplay-booster-vertical-dock)
    // ------------------------------------------------------------------------
    function enhanceBoosterDock() {
        if (!isHudV2Active()) return;
        const dock = document.getElementById('gameplay-booster-vertical-dock');
        if (!dock) return;

        const gs = window.gameState || {};
        const inv = gs.inventory || {};
        const curLvl = Number(gs.currentPlayingLevel || gs.unlockedLevel || 1);
        const en = isEnglish();

        ['zeus', 'athena', 'hermes', 'ares'].forEach((id) => {
            const btn = document.getElementById(`dock-booster-${id}`);
            if (!btn) return;
            const count = Number(inv[id] || 0);
            const isTrial = (curLvl === 2 && id === 'zeus' && count > 0);
            const badgeText = isTrial ? (en ? 'TRIAL' : 'DENEME') : String(count);

            btn.classList.add('ark-tool');
            btn.setAttribute('data-kind', id);
            btn.setAttribute('data-state', count > 0 ? 'ready' : 'empty');
            btn.setAttribute('role', 'button');
            btn.setAttribute('tabindex', '0');
            btn.setAttribute('aria-label', `${btn.getAttribute('title') || id} (${badgeText})`);

            btn.innerHTML = `<img class="ark-tool-img" src="${BOOSTER_ICON_MAP[id]}" alt="" draggable="false" decoding="async"><span class="ark-count">${badgeText}</span>`;
        });

        const shopBtn = document.getElementById('dock-booster-shop');
        if (shopBtn) {
            const shopLbl = en ? 'Shop' : 'Hazine';
            shopBtn.classList.add('ark-tool', 'ark-shop');
            shopBtn.setAttribute('data-kind', 'shop');
            shopBtn.setAttribute('data-state', 'ready');
            shopBtn.setAttribute('role', 'button');
            shopBtn.setAttribute('tabindex', '0');
            shopBtn.setAttribute('aria-label', shopBtn.getAttribute('title') || shopLbl);
            shopBtn.innerHTML = `<img class="ark-tool-img" src="${BOOSTER_ICON_MAP.shop}" alt="" draggable="false" decoding="async"><span class="ark-shop-lbl">${shopLbl}</span>`;
        }
    }

    function pulseBoosterUse(godType) {
        if (!isHudV2Active() || isReducedMotion() || document.hidden) return;
        const btn = document.getElementById(`dock-booster-${godType}`);
        if (!btn) return;
        btn.classList.remove('ark-used');
        void btn.offsetWidth;
        btn.classList.add('ark-used');
        scheduleTimer(() => {
            btn.classList.remove('ark-used');
        }, 230);
    }

    // ------------------------------------------------------------------------
    // 3. ENHANCE BOTTOM-LEFT LEVEL CARD (#gameplay-level-badge-card)
    // ------------------------------------------------------------------------
    function enhanceLevelBadge() {
        if (!isHudV2Active()) return;
        const iconEl = document.getElementById('gameplay-level-badge-icon');
        if (iconEl) {
            iconEl.innerHTML = `<img class="ark-stage-img" src="${BOOSTER_ICON_MAP.bolum}" alt="" draggable="false" decoding="async">`;
        }

        // Hide "Sonraki" cleanly on Lv50 (no Lv51 exists)
        const gs = window.gameState || {};
        const curLvl = Number(gs.currentPlayingLevel || gs.unlockedLevel || 1);
        const nextEl = document.getElementById('gameplay-level-badge-next');
        if (nextEl) {
            nextEl.style.display = curLvl >= 50 ? 'none' : 'block';
        }
    }

    // ------------------------------------------------------------------------
    // 4. ENHANCE OLİMPOS KILICI ABILITY DOCK (#gameplay-hero-ability-dock)
    // ------------------------------------------------------------------------
    function enhanceHeroAbilityUI(gaugePercent) {
        if (!isHudV2Active()) return;
        const gs = window.gameState || {};
        const curLvl = Number(gs.currentPlayingLevel || 1);
        if (curLvl < 5) {
            state.wasAbilityReady = false;
            return;
        }

        const btnAbility = document.getElementById('btn-use-ability');
        const btnIcon = document.getElementById('btn-ability-icon');
        const heroIcon = document.getElementById('game-hero-icon');

        if (heroIcon) {
            heroIcon.innerHTML = `<img class="ark-skill-mini-img" src="${BOOSTER_ICON_MAP.kilic}" alt="" draggable="false" decoding="async">`;
        }
        if (btnIcon) {
            btnIcon.innerHTML = `<img class="ark-skill-img" src="${BOOSTER_ICON_MAP.kilic}" alt="" draggable="false" decoding="async">`;
        }

        if (btnAbility) {
            const pct = Number(gaugePercent !== undefined ? gaugePercent : (typeof window.gameGauge !== 'undefined' ? window.gameGauge : 0));
            const isReady = !btnAbility.disabled && pct >= 100;

            // Remove legacy inline gold/pulse styles so CSS state rules control muted vs ready cleanly
            btnAbility.style.animation = 'none';
            btnAbility.style.background = '';
            btnAbility.style.border = '';
            btnAbility.dataset.ready = isReady ? 'true' : 'false';

            // One-shot 300ms ready sheen ONLY on false -> true state transition
            if (isReady && !state.wasAbilityReady && !isReducedMotion() && !document.hidden) {
                btnAbility.classList.remove('ark-ready-sheen');
                void btnAbility.offsetWidth;
                btnAbility.classList.add('ark-ready-sheen');
                scheduleTimer(() => {
                    btnAbility.classList.remove('ark-ready-sheen');
                }, 320);
            }
            state.wasAbilityReady = isReady;
        }
    }

    // ------------------------------------------------------------------------
    // 5. NON-INVASIVE HOOK INSTALLATION & LIFECYCLE
    // ------------------------------------------------------------------------
    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        if (typeof window.updateGameplayPowerups === 'function') {
            state.legacy.updateGameplayPowerups = window.updateGameplayPowerups;
            window.updateGameplayPowerups = function () {
                const res = state.legacy.updateGameplayPowerups.apply(this, arguments);
                if (isHudV2Active()) {
                    enhanceLevelBadge();
                    enhanceBoosterDock();
                }
                return res;
            };
        }

        if (typeof window.updateGameplayLevelBadge === 'function') {
            state.legacy.updateGameplayLevelBadge = window.updateGameplayLevelBadge;
            window.updateGameplayLevelBadge = function () {
                const res = state.legacy.updateGameplayLevelBadge.apply(this, arguments);
                if (isHudV2Active()) {
                    enhanceLevelBadge();
                }
                return res;
            };
        }

        if (typeof window.updateHeroAbilityUI === 'function') {
            state.legacy.updateHeroAbilityUI = window.updateHeroAbilityUI;
            window.updateHeroAbilityUI = function (gaugePercent) {
                const res = state.legacy.updateHeroAbilityUI.apply(this, arguments);
                if (isHudV2Active()) {
                    enhanceHeroAbilityUI(gaugePercent);
                }
                return res;
            };
        }

        if (typeof window.handleBoosterTap === 'function') {
            state.legacy.handleBoosterTap = window.handleBoosterTap;
            window.handleBoosterTap = function (godType, e) {
                pulseBoosterUse(godType);
                return state.legacy.handleBoosterTap.apply(this, arguments);
            };
        }

        if (!state.visBound) {
            state.visBound = true;
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    clearVisualAnimations();
                }
            });
        }
    }

    function applyState() {
        if (!document.body) return;
        if (isHudV2Active()) {
            document.body.classList.add('ark-hud-v2');
            preloadIconsOnce();
            installHooks();
            // Force fresh render pass without relying on stale renderSig
            const dock = document.getElementById('gameplay-booster-vertical-dock');
            if (dock) delete dock.dataset.renderSig;
            if (typeof window.updateGameplayPowerups === 'function') window.updateGameplayPowerups();
            if (typeof window.updateHeroAbilityUI === 'function') window.updateHeroAbilityUI(window.gameGauge || 0);
        } else {
            document.body.classList.remove('ark-hud-v2');
            clearVisualAnimations();
            state.wasAbilityReady = false;
            const dock = document.getElementById('gameplay-booster-vertical-dock');
            if (dock) delete dock.dataset.renderSig;
            if (typeof window.updateGameplayPowerups === 'function') window.updateGameplayPowerups();
            if (typeof window.updateGameplayLevelBadge === 'function') window.updateGameplayLevelBadge();
            if (typeof window.updateHeroAbilityUI === 'function') window.updateHeroAbilityUI(window.gameGauge || 0);
            const nextEl = document.getElementById('gameplay-level-badge-next');
            if (nextEl) nextEl.style.display = '';
        }
    }

    window.setArkenyaHudV2 = function (enabled) {
        const next = Boolean(enabled);
        window.ARKENYA_FLAGS.hudV2 = next;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LS_FLAG_KEY, next ? '1' : '0');
            }
        } catch (_) {}
        applyState();
        return next;
    };

    window.ArkenyaHudV2 = Object.freeze({
        isActive: isHudV2Active,
        icons: BOOSTER_ICON_MAP,
        refresh: function () {
            enhanceLevelBadge();
            enhanceBoosterDock();
            enhanceHeroAbilityUI(window.gameGauge || 0);
        }
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyState);
    } else {
        applyState();
    }
})();
