/* ============================================================================
 * ARKENYA — A3: 3D CSS CHEST, REWARD, VICTORY & STORE ANIMATION CONTROLLER
 *
 * Strict Guarantees:
 * - Independent reversible feature flag: window.ARKENYA_FLAGS.rewardUIV2
 *   DEFAULT = false (explicit opt-in via setArkenyaRewardUIV2(true) or ?rewardUIV2=1).
 * - Zero side effects when flag is false.
 * - Strictly view-layer only: animation callbacks NEVER grant rewards, deduct
 *   lives, or mutate arkenya_save_v11.
 * - Reads read-only view model from window.ArkenyaEconomyV2.getViewModel() when
 *   economyV2 is active, else preserves live prices/displays cleanly.
 * - Stops transient animations on document.hidden; full reduced-motion support.
 * ============================================================================ */
(function () {
    'use strict';

    // ------------------------------------------------------------------------
    // 1. INDEPENDENT FEATURE FLAG (Default = false; NEVER touches arkenya_save_v11)
    // ------------------------------------------------------------------------
    window.ARKENYA_FLAGS = Object.assign(
        {
            mapVisualV2: true,
            boardVisualV2: true,
            uiShellV2: true,
            heroChronicleV2: true,
            innerScreensV2: true,
            rewardUIV2: false
        },
        window.ARKENYA_FLAGS || {}
    );
    if (typeof window.ARKENYA_FLAGS.rewardUIV2 !== 'boolean') {
        window.ARKENYA_FLAGS.rewardUIV2 = false;
    }

    const LS_FLAG_KEY = 'arkenya_flag_rewardUIV2';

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
                window.ARKENYA_FLAGS.rewardUIV2 = storedVal;
            }
        }
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('rewardUIV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.rewardUIV2 = urlVal;
            }
        }
    } catch (_) {}

    function isRewardUIV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.rewardUIV2 === true);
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

    function getEconomyViewModel() {
        try {
            if (
                window.ARKENYA_FLAGS &&
                window.ARKENYA_FLAGS.economyV2 === true &&
                window.ArkenyaEconomyV2 &&
                typeof window.ArkenyaEconomyV2.getViewModel === 'function'
            ) {
                return window.ArkenyaEconomyV2.getViewModel();
            }
        } catch (_) {}
        return null;
    }

    function isAdsV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.adsV2 === true);
    }

    function chestMarkup(isOpen) {
        return `<div class="rw-v2-relic${isOpen ? ' is-open' : ''}" aria-hidden="true"><div class="rw-v2-chest"><div class="rw-v2-lid"></div><div class="rw-v2-chestbase"><span class="rw-v2-clasp"></span></div></div></div>`;
    }

    // ------------------------------------------------------------------------
    // 2. INTERNAL STATE & TRANSIENT TIMER MANAGEMENT
    // ------------------------------------------------------------------------
    const state = {
        hooksInstalled: false,
        legacy: {},
        injectedNodes: new Set(),
        timers: new Set(),
        visBound: false
    };

    function scheduleCleanup(fn, ms) {
        const id = setTimeout(() => {
            state.timers.delete(id);
            try { fn(); } catch (_) {}
        }, ms);
        state.timers.add(id);
    }

    function clearAllTransientAnimations() {
        state.timers.forEach((id) => clearTimeout(id));
        state.timers.clear();
        document.querySelectorAll('.rw-v2-pop, .rw-v2-quest-pop, .rw-v2-star-reveal').forEach((el) => {
            el.classList.remove('rw-v2-pop', 'rw-v2-quest-pop', 'rw-v2-star-reveal');
        });
    }

    function removeInjectedNodes() {
        state.injectedNodes.forEach((node) => {
            if (node && node.parentNode) {
                node.parentNode.removeChild(node);
            }
        });
        state.injectedNodes.clear();
    }

    function triggerPop(el, cls, durationMs) {
        if (!el || !isRewardUIV2Active() || isReducedMotion() || document.hidden) return;
        const animCls = cls || 'rw-v2-pop';
        el.classList.remove(animCls);
        void el.offsetWidth;
        el.classList.add(animCls);
        scheduleCleanup(() => {
            el.classList.remove(animCls);
        }, durationMs || 450);
    }

    // ------------------------------------------------------------------------
    // 3. SCREEN 1: DAILY REWARD (#modal-daily-reward) — 3D CSS CHEST (520ms)
    // ------------------------------------------------------------------------
    function enhanceDailyRewardModal(triggerOpenAnim) {
        if (!isRewardUIV2Active()) return;
        const modal = document.getElementById('modal-daily-reward');
        if (!modal) return;
        const card = modal.querySelector('.modal-card');
        if (!card) return;

        const gs = window.gameState || {};
        const en = isEnglish();
        const vm = getEconomyViewModel();
        const streakDay = Math.max(1, Math.min(7, (vm && vm.daily && vm.daily.day) || gs.loginStreak || 1));
        const todayStr = new Date().toDateString();
        const alreadyClaimed = !!(
            (vm && vm.daily && vm.daily.claimedToday) ||
            (gs.dailyHub && gs.dailyHub.freeGiftDate === todayStr) ||
            gs.lastClaimedRewardDay === todayStr
        );

        let hero = card.querySelector('#rw-v2-daily-hero');
        if (!hero) {
            hero = document.createElement('div');
            hero.id = 'rw-v2-daily-hero';
            hero.className = 'rw-v2-hero';
            card.insertBefore(hero, card.firstChild);
            state.injectedNodes.add(hero);
        }

        const kicker = en ? `DAY ${streakDay} / 7` : `GÜN ${streakDay} / 7`;
        const title = en ? 'Daily Temple Gift' : 'Günlük Armağan';
        const sub = alreadyClaimed
            ? (en ? 'Today\'s gift is claimed. Return tomorrow for the next seal.' : 'Bugünkü ödül alındı. Yeni armağan için yarın tekrar gel.')
            : (en ? 'Open the sacred chest to collect today\'s streak reward.' : 'Ödül serin ilerledikçe yeni armağanlar açılır.');

        hero.innerHTML = `
            <div class="rw-v2-hero-copy">
                <div class="rw-v2-hero-kicker">${kicker}</div>
                <div class="rw-v2-hero-title">${title}</div>
                <p class="rw-v2-hero-sub">${sub}</p>
            </div>
            ${chestMarkup(alreadyClaimed || !!triggerOpenAnim)}
        `;

        if (triggerOpenAnim && !isReducedMotion()) {
            const daysEl = document.getElementById('daily-reward-days');
            if (daysEl) triggerPop(daysEl, 'rw-v2-pop', 450);
        }
    }

    // ------------------------------------------------------------------------
    // 4. SCREEN 2: STORE / KUTSAL HAZİNE (#screen-store)
    // ------------------------------------------------------------------------
    function enhanceStoreScreen() {
        if (!isRewardUIV2Active()) return;
        const scroll = document.getElementById('screen-store-scroll');
        if (!scroll) return;

        const en = isEnglish();
        const vm = getEconomyViewModel();
        const adsOn = isAdsV2Active();
        const gs = window.gameState || {};

        // 2a. 3D Chest Hero Banner at top of Store
        let hero = scroll.querySelector('#rw-v2-store-hero');
        if (!hero) {
            hero = document.createElement('div');
            hero.id = 'rw-v2-store-hero';
            hero.className = 'rw-v2-hero';
            scroll.insertBefore(hero, scroll.firstChild);
            state.injectedNodes.add(hero);
        }

        const todayStr = new Date().toDateString();
        const dailyClaimed = !!(
            (vm && vm.daily && vm.daily.claimedToday) ||
            (gs.dailyHub && gs.dailyHub.freeGiftDate === todayStr) ||
            gs.lastClaimedRewardDay === todayStr
        );

        hero.innerHTML = `
            <div class="rw-v2-hero-copy">
                <div class="rw-v2-hero-kicker">${en ? 'DAILY TEMPLE' : 'GÜNLÜK TAPINAK'}</div>
                <div class="rw-v2-hero-title">${en ? 'Gift of Olympus' : 'Olimpos\'un Armağanı'}</div>
                <p class="rw-v2-hero-sub">${dailyClaimed ? (en ? 'Daily reward collected.' : 'Günlük giriş ödülü alındı.') : (en ? 'Your daily login reward is ready.' : 'Günlük giriş ödülün hazır.')}</p>
            </div>
            ${chestMarkup(dailyClaimed)}
        `;

        // 2b. Dedicated Optional Video Reward Card (+15 Gold, 2/day when adsV2 active)
        let adCard = scroll.querySelector('#rw-v2-store-ad-card');
        if (adsOn) {
            if (!adCard) {
                adCard = document.createElement('div');
                adCard.id = 'rw-v2-store-ad-card';
                adCard.className = 'rw-v2-ad-card';
                hero.insertAdjacentElement('afterend', adCard);
                state.injectedNodes.add(adCard);
            }
            const adUsed = (vm && vm.ads && Number.isFinite(vm.ads.treasureUsedToday))
                ? vm.ads.treasureUsedToday
                : Math.min(2, Number((gs.dailyHub && gs.dailyHub.adChestCount) || 0));
            const adCap = (vm && vm.ads && vm.ads.treasureDailyCap) || 2;
            const adGold = (vm && vm.ads && vm.ads.treasureGold) || 15;
            const capped = adUsed >= adCap;

            adCard.innerHTML = `
                <div class="rw-v2-ad-card-copy">
                    <div class="rw-v2-ad-card-kicker">${en ? 'OPTIONAL VIDEO' : 'İSTEĞE BAĞLI VİDEO'}</div>
                    <div class="rw-v2-ad-card-title"><span class="rw-v2-coin" aria-hidden="true"></span><span>+${adGold} ${en ? 'Gold' : 'Altın'}</span></div>
                    <div class="rw-v2-ad-card-sub">${en ? `Today ${adUsed} / ${adCap} · Not required to play` : `Bugün ${adUsed} / ${adCap} · Oynamak için gerekmez`}</div>
                </div>
                <button type="button" class="rw-v2-ad-card-btn" id="rw-v2-btn-watch-ad" ${capped ? 'disabled' : ''}>${capped ? (en ? 'Limit Reached' : 'Limit Doldu') : (en ? 'Watch Video' : 'Video İzle')}</button>
            `;
            const adBtn = adCard.querySelector('#rw-v2-btn-watch-ad');
            if (adBtn && !capped) {
                adBtn.addEventListener('click', function () {
                    if (window.ArkenyaAdsV2 && typeof window.ArkenyaAdsV2.showTreasureRewarded === 'function') {
                        window.ArkenyaAdsV2.showTreasureRewarded();
                    } else if (typeof window.claimStoreAdChest === 'function') {
                        window.claimStoreAdChest();
                    }
                });
            }
        } else if (adCard && adCard.parentNode) {
            adCard.parentNode.removeChild(adCard);
            state.injectedNodes.delete(adCard);
        }

        // 2c. Reflect read-only candidate prices from ArkenyaEconomyV2.getViewModel() when economyV2 is active
        if (vm && vm.shop) {
            const mapPriceBtn = (id, text) => {
                const el = document.getElementById(id);
                if (el && !el.disabled && text) el.textContent = text;
            };
            if (vm.shop.zeus) {
                mapPriceBtn('btn-store-buy-zeus-gold', `${vm.shop.zeus.gold} 💰`);
                mapPriceBtn('btn-store-buy-zeus-gems', `${vm.shop.zeus.gem} 💎`);
            }
            if (vm.shop.hermes) {
                mapPriceBtn('btn-store-buy-hermes-gold', `${vm.shop.hermes.gold} 💰`);
                mapPriceBtn('btn-store-buy-hermes-gems', `${vm.shop.hermes.gem} 💎`);
            }
            if (vm.shop.athena) {
                mapPriceBtn('btn-store-buy-athena-gold', `${vm.shop.athena.gold} 💰`);
                mapPriceBtn('btn-store-buy-athena-gems', `${vm.shop.athena.gem} 💎`);
            }
            if (vm.shop.ares) {
                mapPriceBtn('btn-store-buy-ares-gold', `${vm.shop.ares.gold} 💰`);
                mapPriceBtn('btn-store-buy-ares-gems', `${vm.shop.ares.gem} 💎`);
            }
            if (vm.shop.trio) {
                mapPriceBtn('btn-store-buy-trio', `${vm.shop.trio.gem} 💎`);
            }
        }

        // 2d. Clear virtual-currency transparency note
        let note = scroll.querySelector('#rw-v2-economy-note');
        if (!note) {
            note = document.createElement('div');
            note.id = 'rw-v2-economy-note';
            note.className = 'rw-v2-economy-note';
            scroll.appendChild(note);
            state.injectedNodes.add(note);
        }
        note.textContent = en
            ? 'Uses in-game Gold and Gems only. No real-money purchases required.'
            : 'Sadece oyun içi altın ve elmas kullanılır. Gerçek para ile satın alma yoktur.';
    }

    // ------------------------------------------------------------------------
    // 5. SCREEN 3: DAILY QUESTS (#modal-daily-quests) — 420ms POP FEEDBACK
    // ------------------------------------------------------------------------
    function pulseDailyQuestsFeedback(targetId) {
        if (!isRewardUIV2Active()) return;
        const container = targetId
            ? document.querySelector(`#modal-daily-quests [data-quest-id="${targetId}"]`) || document.getElementById('daily-quests-master-chest')
            : document.getElementById('daily-quests-master-chest');
        if (container) {
            triggerPop(container, 'rw-v2-quest-pop', 450);
        }
    }

    // ------------------------------------------------------------------------
    // 6. SCREEN 4: VICTORY MODAL (#modal-victory) — 3D STAR & REWARD REVEAL
    // ------------------------------------------------------------------------
    function enhanceVictoryModal() {
        if (!isRewardUIV2Active()) return;
        const modal = document.getElementById('modal-victory');
        if (!modal) return;

        // 420ms staggered 3D star reveal (transform/opacity only)
        if (!isReducedMotion() && !document.hidden) {
            ['v-star-1', 'v-star-2', 'v-star-3'].forEach((id) => {
                const starEl = document.getElementById(id);
                if (starEl) {
                    starEl.classList.remove('rw-v2-star-reveal');
                    void starEl.offsetWidth;
                    starEl.classList.add('rw-v2-star-reveal');
                }
            });
            scheduleCleanup(() => {
                ['v-star-1', 'v-star-2', 'v-star-3'].forEach((id) => {
                    const starEl = document.getElementById(id);
                    if (starEl) starEl.classList.remove('rw-v2-star-reveal');
                });
            }, 620);
        }

        // 420ms 3D pop on earned gold & gems row
        const vGold = document.getElementById('victory-gold');
        const rewardBox = vGold ? vGold.closest('div[style*="justify-content: space-around"]') : null;
        if (rewardBox) {
            triggerPop(rewardBox, 'rw-v2-pop', 460);

            // Read-only breakdown pill when ArkenyaEconomyV2 view model provides lastLevelReward
            const vm = getEconomyViewModel();
            let breakdown = modal.querySelector('#rw-v2-victory-breakdown');
            if (vm && vm.lastLevelReward) {
                const r = vm.lastLevelReward;
                const en = isEnglish();
                if (!breakdown) {
                    breakdown = document.createElement('div');
                    breakdown.id = 'rw-v2-victory-breakdown';
                    breakdown.className = 'rw-v2-victory-breakdown';
                    rewardBox.insertAdjacentElement('afterend', breakdown);
                    state.injectedNodes.add(breakdown);
                }
                const modeLabel = r.isFirstWin
                    ? (en ? 'First Victory' : 'İlk Zafer')
                    : (r.newStars > 0 ? (en ? `+${r.newStars} New Star` : `+${r.newStars} Yeni Yıldız`) : (en ? `Replay (${r.replayUsedToday}/${r.replayDailyCap})` : `Tekrar (${r.replayUsedToday}/${r.replayDailyCap})`));
                breakdown.innerHTML = `
                    <span class="rw-v2-coin" aria-hidden="true"></span>
                    <span>${modeLabel}</span>
                    ${r.milestoneGems > 0 ? `<span class="rw-v2-diamond" aria-hidden="true"></span><span>+${r.milestoneGems} ${en ? 'Milestone' : 'Etap'}</span>` : ''}
                `;
            } else if (breakdown && breakdown.parentNode) {
                breakdown.parentNode.removeChild(breakdown);
                state.injectedNodes.delete(breakdown);
            }
        }
    }

    // ------------------------------------------------------------------------
    // 7. NON-INVASIVE HOOKS & LIFECYCLE
    // ------------------------------------------------------------------------
    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        if (typeof window.openModal === 'function') {
            state.legacy.openModal = window.openModal;
            window.openModal = function (modalId) {
                const res = state.legacy.openModal.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    if (modalId === 'modal-daily-reward') enhanceDailyRewardModal(false);
                    else if (modalId === 'modal-victory') enhanceVictoryModal();
                }
                return res;
            };
        }

        if (typeof window.claimDailyReward === 'function') {
            state.legacy.claimDailyReward = window.claimDailyReward;
            window.claimDailyReward = function () {
                const res = state.legacy.claimDailyReward.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    enhanceDailyRewardModal(true);
                    enhanceStoreScreen();
                }
                return res;
            };
        }

        if (typeof window.updateStoreUI === 'function') {
            state.legacy.updateStoreUI = window.updateStoreUI;
            window.updateStoreUI = function () {
                const res = state.legacy.updateStoreUI.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    enhanceStoreScreen();
                }
                return res;
            };
        }

        if (typeof window.claimDailyQuest === 'function') {
            state.legacy.claimDailyQuest = window.claimDailyQuest;
            window.claimDailyQuest = function (questId) {
                const res = state.legacy.claimDailyQuest.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    pulseDailyQuestsFeedback(questId);
                }
                return res;
            };
        }

        if (typeof window.claimDailyMasterChest === 'function') {
            state.legacy.claimDailyMasterChest = window.claimDailyMasterChest;
            window.claimDailyMasterChest = function () {
                const res = state.legacy.claimDailyMasterChest.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    pulseDailyQuestsFeedback(null);
                }
                return res;
            };
        }

        if (typeof window.showVictory === 'function') {
            state.legacy.showVictory = window.showVictory;
            window.showVictory = function () {
                const res = state.legacy.showVictory.apply(this, arguments);
                if (isRewardUIV2Active()) {
                    enhanceVictoryModal();
                }
                return res;
            };
        }

        if (!state.visBound) {
            state.visBound = true;
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    clearAllTransientAnimations();
                }
            });
        }
    }

    function applyState() {
        if (!document.body) return;
        if (isRewardUIV2Active()) {
            document.body.classList.add('reward-ui-v2');
            installHooks();
            const storeEl = document.getElementById('screen-store');
            if (storeEl && storeEl.classList.contains('active')) enhanceStoreScreen();
            const drEl = document.getElementById('modal-daily-reward');
            if (drEl && drEl.classList.contains('active')) enhanceDailyRewardModal(false);
            const vEl = document.getElementById('modal-victory');
            if (vEl && vEl.classList.contains('active')) enhanceVictoryModal();
        } else {
            document.body.classList.remove('reward-ui-v2');
            clearAllTransientAnimations();
            removeInjectedNodes();
        }
    }

    window.setArkenyaRewardUIV2 = function (enabled) {
        const next = Boolean(enabled);
        window.ARKENYA_FLAGS.rewardUIV2 = next;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LS_FLAG_KEY, next ? '1' : '0');
            }
        } catch (_) {}
        applyState();
        return next;
    };

    window.ArkenyaRewardUIV2 = Object.freeze({
        isActive: isRewardUIV2Active,
        refreshStore: enhanceStoreScreen,
        refreshDaily: enhanceDailyRewardModal,
        refreshVictory: enhanceVictoryModal
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyState);
    } else {
        applyState();
    }
})();
