/* ============================================================================
 * ARKENYA — UNIFIED UI SHELL V2 CONTROLLER (Stages B, C, D)
 * Strictly View-Layer Non-Invasive Refresh over v1.0.14
 *
 * Guarantees:
 * - Independent reversible flag: window.ARKENYA_FLAGS.uiShellV2 (default true)
 *   + runtime toggle window.setArkenyaUiShellV2(bool) + ?uiShellV2=0|1
 * - Zero writes to arkenya_save_v11, score, rewards, or lives.
 * - Read-only snapshots of gameState; every action delegates to existing handlers.
 * - Life-loss and rewards are NEVER bound to animation callbacks.
 * - Preserves #global-hud, #global-bottom-nav, and #screen-mainmenu DOM IDs.
 * - Accessible modal focus management (focus trap, background inert, restore
 *   lastFocus on close) + safe Android hardware back stacking.
 * ============================================================================ */
(function () {
    'use strict';

    // ------------------------------------------------------------------------
    // 1. INDEPENDENT FEATURE FLAG (NEVER touches arkenya_save_v11)
    // ------------------------------------------------------------------------
    window.ARKENYA_FLAGS = Object.assign(
        { mapVisualV2: true, boardVisualV2: true, uiShellV2: true },
        window.ARKENYA_FLAGS || {}
    );
    if (typeof window.ARKENYA_FLAGS.uiShellV2 !== 'boolean') {
        window.ARKENYA_FLAGS.uiShellV2 = true;
    }

    const LS_FLAG_KEY = 'arkenya_flag_uiShellV2';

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
                window.ARKENYA_FLAGS.uiShellV2 = storedVal;
            }
        }
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('uiShellV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.uiShellV2 = urlVal;
            }
        }
    } catch (_) {
        // Ignore restricted storage or URL environments
    }

    function isUiV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.uiShellV2 === true);
    }

    function isEnglish() {
        return typeof window.gameState !== 'undefined' && window.gameState && window.gameState.language === 'en';
    }

    // ------------------------------------------------------------------------
    // 2. STAGE B: 1–2 TONE INLINE SVG ICON KIT
    // ------------------------------------------------------------------------
    const SVG_ICONS = Object.freeze({
        shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2.5L4.5 5.8v5.7c0 4.9 3.2 9.1 7.5 10.5 4.3-1.4 7.5-5.6 7.5-10.5V5.8L12 2.5z" fill="currentColor" fill-opacity="0.16"/><path d="M12 6.8l3 4.2-3 4.2-3-4.2 3-4.2z" fill="#49c5d4" stroke="#49c5d4" stroke-width="1.2"/></svg>',
        chest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="9.5" width="18" height="10.5" rx="2" fill="currentColor" fill-opacity="0.16"/><path d="M3 9.5C3 6.2 6.6 4.5 12 4.5s9 1.7 9 5H3z" fill="currentColor" fill-opacity="0.26"/><path d="M3 13h18"/><rect x="10.5" y="11.5" width="3" height="3.5" rx="0.8" fill="#d4af57" stroke="#d4af57"/></svg>',
        scroll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6.5 3.5h11a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z" fill="currentColor" fill-opacity="0.15"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4.5" stroke="#d4af57"/></svg>',
        pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="6" y="4.5" width="4.5" height="15" rx="1.5" fill="currentColor" fill-opacity="0.22"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.5" fill="currentColor" fill-opacity="0.22"/></svg>',
        heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.8-9.2-9.2C1.6 8 3.6 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 5.6 3.5 4.4 6.8-1.7 4.4-9.2 9.2-9.2 9.2z" fill="currentColor" fill-opacity="0.25"/></svg>',
        'broken-heart': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.8-9.2-9.2C1.6 8 3.6 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 5.6 3.5 4.4 6.8-1.7 4.4-9.2 9.2-9.2 9.2z" fill="currentColor" fill-opacity="0.22"/><path d="M12 7.2l-1.8 3.6 2.8 1.7-1.9 4.5" stroke="#f7c5c8" stroke-width="1.9"/></svg>',
        gem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="6.5,4 17.5,4 21,9.5 12,20.5 3,9.5" fill="currentColor" fill-opacity="0.2"/><path d="M3 9.5h18M9 4l-1.5 5.5L12 20.5l4.5-11L15 4" stroke-opacity="0.75"/></svg>',
        star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="12,3 14.9,8.9 21.4,9.8 16.7,14.4 17.8,20.8 12,17.8 6.2,20.8 7.3,14.4 2.6,9.8 9.1,8.9" fill="currentColor" fill-opacity="0.25"/></svg>',
        settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3.2" fill="currentColor" fill-opacity="0.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
        play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="6.5,4.5 19.5,12 6.5,19.5" fill="currentColor" fill-opacity="0.28"/></svg>',
        map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="3,6 9,3.5 15,6 21,3.5 21,18 15,20.5 9,18 3,20.5" fill="currentColor" fill-opacity="0.16"/><line x1="9" y1="3.5" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="20.5"/></svg>',
        heroes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c-4.2 0-7 2.8-7 7v4l7 6.5L19 14v-4c0-4.2-2.8-7-7-7z" fill="currentColor" fill-opacity="0.16"/><path d="M12 3v9M8.5 10.5h7" stroke="#d4af57"/></svg>',
        coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.22"/><circle cx="12" cy="12" r="5" stroke-opacity="0.7"/></svg>'
    });

    function svgIcon(name, sizePx, color) {
        const raw = SVG_ICONS[name] || SVG_ICONS.star;
        const size = Number(sizePx) || 20;
        const colStyle = color ? `color:${color};` : '';
        return `<span class="ui-svg-icon" style="width:${size}px;height:${size}px;${colStyle}">${raw}</span>`;
    }

    window.ArkenyaSvgKit = Object.freeze({
        icons: SVG_ICONS,
        render: svgIcon
    });

    function stripLeadingEmoji(text) {
        return String(text || '')
            .replace(/^[\s\uFE0F\u200D]*(?:[\u2600-\u27BF]|[\uD83C-\uDBFF][\uDC00-\uDFFF])+[\s\uFE0F\u200D]*/g, '')
            .trim();
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // ------------------------------------------------------------------------
    // 3. INTERNAL VIEW STATE (Reversible Snapshots & Double-Tap Guards)
    // ------------------------------------------------------------------------
    const state = {
        hooksInstalled: false,
        legacy: {},
        savedDom: new Map(),
        modalStack: [],
        confirmAbandonLock: false,
        claimingQuests: new Set(),
        claimingMaster: false,
        boundElements: new WeakSet()
    };

    function rememberLegacyHtml(el) {
        if (!el || state.savedDom.has(el)) return;
        state.savedDom.set(el, el.innerHTML);
    }

    function restoreAllLegacyHtml() {
        state.savedDom.forEach((html, el) => {
            if (el && el.isConnected) {
                el.classList.remove('ui-modal-emblem', 'ui-dq-header', 'ui-dq-footer-close');
                el.innerHTML = html;
            }
        });
        state.savedDom.clear();
    }

    // ------------------------------------------------------------------------
    // 4. STAGE C: MAIN MENU REFRESH (Read-Only State Snapshot)
    // ------------------------------------------------------------------------
    function enhanceMainMenu() {
        if (!isUiV2Active()) return;
        const screen = document.getElementById('screen-mainmenu');
        if (!screen) return;

        // 1. Profile pill: accessible full name even if truncated
        const profilePill = screen.querySelector('.mainmenu-profile-pill');
        const nameEl = document.getElementById('mainmenu-player-name');
        if (profilePill && nameEl) {
            const fullName = (nameEl.textContent || '').trim() || 'KAHRAMAN';
            profilePill.setAttribute('role', 'button');
            profilePill.setAttribute('tabindex', '0');
            profilePill.setAttribute('aria-label', `${fullName} — ${isEnglish() ? 'Player Profile' : 'Oyuncu Profili'}`);
            profilePill.setAttribute('title', fullName);
            bindKeyboardActivate(profilePill);
        }

        // 2. Currency pills: replace noisy emojis with crisp SVGs & keyboard access
        const goldPill = document.getElementById('mainmenu-gold-pill');
        if (goldPill) {
            const icon = goldPill.querySelector('.currency-icon');
            if (icon) {
                rememberLegacyHtml(icon);
                icon.innerHTML = svgIcon('coin', 18, '#d4af57');
            }
            goldPill.setAttribute('role', 'button');
            goldPill.setAttribute('tabindex', '0');
            bindKeyboardActivate(goldPill);
        }

        const gemsPill = document.getElementById('mainmenu-gems-pill');
        if (gemsPill) {
            const icon = gemsPill.querySelector('.currency-icon');
            if (icon) {
                rememberLegacyHtml(icon);
                icon.innerHTML = svgIcon('gem', 18, '#49c5d4');
            }
            gemsPill.setAttribute('role', 'button');
            gemsPill.setAttribute('tabindex', '0');
            bindKeyboardActivate(gemsPill);
        }

        // 3. Settings button: clean SVG icon
        const settingsBtn = document.getElementById('mainmenu-btn-settings');
        if (settingsBtn) {
            rememberLegacyHtml(settingsBtn);
            settingsBtn.innerHTML = svgIcon('settings', 22, '#d4af57');
            settingsBtn.setAttribute('aria-label', isEnglish() ? 'Settings' : 'Ayarlar');
        }

        // 4. Right Action Cards (League, Treasures, Daily Quests)
        const leagueCard = document.getElementById('mainmenu-card-league');
        if (leagueCard) {
            const crest = leagueCard.querySelector('.league-crest-badge');
            if (crest) {
                rememberLegacyHtml(crest);
                crest.innerHTML = svgIcon('shield', 20, '#d4af57');
            }
            const trophy = leagueCard.querySelector('.reward-trophy-icon');
            if (trophy) {
                rememberLegacyHtml(trophy);
                trophy.innerHTML = svgIcon('star', 14, '#d4af57');
            }
            const chest = leagueCard.querySelector('.reward-chest-icon');
            if (chest) {
                rememberLegacyHtml(chest);
                chest.innerHTML = svgIcon('chest', 15, '#49c5d4');
            }
            leagueCard.setAttribute('role', 'button');
            leagueCard.setAttribute('tabindex', '0');
            bindKeyboardActivate(leagueCard);
        }

        const treasureCard = document.getElementById('mainmenu-card-treasures');
        if (treasureCard) {
            const visual = treasureCard.querySelector('.treasures-chest-visual');
            if (visual) {
                rememberLegacyHtml(visual);
                visual.innerHTML = svgIcon('chest', 20, '#d4af57');
            }
            treasureCard.setAttribute('role', 'button');
            treasureCard.setAttribute('tabindex', '0');
            bindKeyboardActivate(treasureCard);
        }

        const questsCard = document.getElementById('mainmenu-card-dailyquests');
        if (questsCard) {
            const glyph = questsCard.querySelector('.scroll-icon-glyph');
            if (glyph) {
                rememberLegacyHtml(glyph);
                glyph.innerHTML = svgIcon('scroll', 18, '#d4af57');
            }
            questsCard.setAttribute('role', 'button');
            questsCard.setAttribute('tabindex', '0');
            bindKeyboardActivate(questsCard);
        }

        // Real badge visibility only (zero false badges)
        syncRealMainMenuBadges();

        // 5. Primary Play CTA
        const playBtn = document.getElementById('btn-main-play');
        if (playBtn) {
            const swords = playBtn.querySelector('.play-swords-icon');
            if (swords) {
                rememberLegacyHtml(swords);
                swords.innerHTML = svgIcon('play', 20, '#0b111d');
            }
        }

        // 6. Bottom 3 Cards (Heroes, Map, Treasure)
        const navHeroes = document.getElementById('mainmenu-nav-heroes');
        if (navHeroes) {
            const wrap = navHeroes.querySelector('.nav-card-icon-wrap');
            if (wrap) {
                const svg = wrap.querySelector('.nav-card-svg');
                if (svg) {
                    rememberLegacyHtml(wrap);
                    const dot = document.createElement('span');
                    dot.className = 'nav-card-red-dot';
                    dot.style.display = 'none';
                    wrap.innerHTML = svgIcon('heroes', 22, '#d4af57');
                    wrap.appendChild(dot);
                }
            }
            navHeroes.setAttribute('role', 'button');
            navHeroes.setAttribute('tabindex', '0');
            bindKeyboardActivate(navHeroes);
        }

        const navMap = document.getElementById('mainmenu-nav-map');
        if (navMap) {
            const wrap = navMap.querySelector('.nav-card-icon-wrap');
            if (wrap) {
                rememberLegacyHtml(wrap);
                wrap.innerHTML = svgIcon('map', 22, '#49c5d4');
            }
            navMap.setAttribute('role', 'button');
            navMap.setAttribute('tabindex', '0');
            bindKeyboardActivate(navMap);
        }

        // Both Treasure entries MUST route to the exact same existing handler (openStoreScreen)
        const navStore = document.getElementById('mainmenu-nav-pantheon');
        if (navStore) {
            const wrap = navStore.querySelector('.nav-card-icon-wrap');
            if (wrap) {
                rememberLegacyHtml(wrap);
                wrap.innerHTML = svgIcon('chest', 22, '#d4af57');
            }
            navStore.setAttribute('role', 'button');
            navStore.setAttribute('tabindex', '0');
            if (!state.boundElements.has(navStore)) {
                state.boundElements.add(navStore);
                navStore.addEventListener('click', function (e) {
                    if (!isUiV2Active()) return;
                    if (typeof window.openStoreScreen === 'function') {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        window.openStoreScreen();
                    }
                }, true);
            }
            bindKeyboardActivate(navStore);
        }
    }

    function syncRealMainMenuBadges() {
        const gs = window.gameState;
        // 1. Daily Quests red dot: ONLY when a quest or master chest is genuinely claimable
        const qDot = document.querySelector('#mainmenu-card-dailyquests .dailyquests-red-dot');
        if (qDot) {
            let hasClaimable = false;
            try {
                const cfg = (typeof window.DAILY_QUESTS_CONFIG !== 'undefined') ? window.DAILY_QUESTS_CONFIG : [];
                const claimed = (gs && gs.dailyHub && gs.dailyHub.quests && gs.dailyHub.quests.claimed) || {};
                for (let i = 0; i < cfg.length; i++) {
                    const q = cfg[i];
                    const cur = typeof q.getCurrent === 'function' ? q.getCurrent() : 0;
                    if (cur >= q.target && !claimed[q.id]) {
                        hasClaimable = true;
                        break;
                    }
                }
                if (!hasClaimable && claimed.q1 && claimed.q2 && claimed.q3 && !claimed.master) {
                    hasClaimable = true;
                }
                if (!hasClaimable && gs && gs.pendingSeasonReward && !gs.pendingSeasonReward.claimed) {
                    hasClaimable = true;
                }
            } catch (_) {
                hasClaimable = false;
            }
            qDot.style.display = hasClaimable ? 'block' : 'none';
        }

        // 2. Heroes red dot: ONLY when an unlocked hero can be upgraded or a new hero can be unlocked with current gold/gems
        const hDot = document.querySelector('#mainmenu-nav-heroes .nav-card-red-dot');
        if (hDot) {
            let heroActionable = false;
            try {
                if (gs && typeof window.HEROES !== 'undefined' && window.HEROES) {
                    const gold = Number(gs.gold || 0);
                    const unlockedLvl = Number(gs.unlockedLevel || 1);
                    const unlockedHeroes = gs.unlockedHeroes || { arkenya: true };
                    const heroLevels = gs.heroLevels || {};
                    const costs = (typeof window.HERO_UPGRADE_COSTS !== 'undefined') ? window.HERO_UPGRADE_COSTS : { 1: 250, 2: 500, 3: 1000, 4: 2000 };
                    Object.keys(window.HEROES).forEach((id) => {
                        if (heroActionable) return;
                        const h = window.HEROES[id];
                        if (!h) return;
                        const isUnl = !!unlockedHeroes[id] || id === 'arkenya';
                        if (isUnl) {
                            const curLv = Number(heroLevels[id] || 1);
                            const upCost = costs[curLv] || (curLv * 500);
                            if (curLv < 5 && gold >= upCost) heroActionable = true;
                        } else if (unlockedLvl >= (h.unlockReqLvl || 99) && (gold >= (h.unlockGoldCost || 999999) || Number(gs.gems || 0) >= (h.unlockGemsCost || 999999))) {
                            heroActionable = true;
                        }
                    });
                }
            } catch (_) {
                heroActionable = false;
            }
            hDot.style.display = heroActionable ? 'block' : 'none';
        }
    }

    function bindKeyboardActivate(el) {
        if (!el || el.dataset.uiV2KeyBound === '1') return;
        el.dataset.uiV2KeyBound = '1';
        el.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                el.click();
            }
        });
    }

    // ------------------------------------------------------------------------
    // 5. STAGE C: PAUSE MODAL & EXIT/RESTART CONFIRM MODAL
    // ------------------------------------------------------------------------
    function enhancePauseModal() {
        if (!isUiV2Active()) return;
        const modal = document.getElementById('modal-pause');
        if (!modal) return;
        const card = modal.querySelector('.modal-card');
        if (!card) return;

        // Replace emoji pause icon with crisp SVG emblem
        const divs = card.querySelectorAll(':scope > div');
        for (let i = 0; i < divs.length; i++) {
            const d = divs[i];
            if (!d.className && (d.textContent || '').includes('⏸')) {
                rememberLegacyHtml(d);
                d.classList.add('ui-modal-emblem');
                d.removeAttribute('style');
                d.innerHTML = svgIcon('pause', 28, '#d4af57');
                break;
            }
        }

        const resumeBtn = card.querySelector('.btn-action-gold');
        if (resumeBtn) {
            rememberLegacyHtml(resumeBtn);
            const label = stripLeadingEmoji(resumeBtn.textContent) || (isEnglish() ? 'RESUME GAME' : 'OYUNA DEVAM ET');
            resumeBtn.innerHTML = `${svgIcon('play', 18, '#0b111d')}<span>${escapeHtml(label)}</span>`;
        }

        const restartBtn = card.querySelector('.btn-action-amber');
        if (restartBtn) {
            rememberLegacyHtml(restartBtn);
            const label = stripLeadingEmoji(restartBtn.textContent) || (isEnglish() ? 'RESTART (-1 Life)' : 'TEKRAR BAŞLAT (-1 Can)');
            restartBtn.innerHTML = `${svgIcon('heart', 16, '#c9474c')}<span>${escapeHtml(label)}</span>`;
        }

        const quitBtn = card.querySelector('.btn-action-sub');
        if (quitBtn) {
            rememberLegacyHtml(quitBtn);
            const label = stripLeadingEmoji(quitBtn.textContent) || (isEnglish() ? 'EXIT TO MENU (-1 Life)' : 'ANA MENÜYE DÖN (-1 Can)');
            quitBtn.innerHTML = `${svgIcon('map', 16, '#b5c1d0')}<span>${escapeHtml(label)}</span>`;
        }
    }

    function enhanceConfirmAbandonModal() {
        if (!isUiV2Active()) return;
        const modal = document.getElementById('modal-confirm-abandon');
        if (!modal) return;
        const card = modal.querySelector('.modal-card');
        if (!card) return;

        // Replace broken-heart emoji with crisp SVG emblem
        const divs = card.querySelectorAll(':scope > div');
        for (let i = 0; i < divs.length; i++) {
            const d = divs[i];
            if (!d.className && !d.id && (d.textContent || '').includes('💔')) {
                rememberLegacyHtml(d);
                d.classList.add('ui-modal-emblem');
                d.removeAttribute('style');
                d.innerHTML = svgIcon('broken-heart', 28, '#c9474c');
                break;
            }
        }

        // Read-only life preview from gameState.energy
        const previewEl = document.getElementById('confirm-abandon-hearts-preview');
        if (previewEl) {
            const curEnergy = Math.max(0, (window.gameState && window.gameState.energy !== undefined) ? Number(window.gameState.energy) : 0);
            const nextEnergy = Math.max(0, curEnergy - 1);
            const curLbl = isEnglish() ? 'Current' : 'Mevcut';
            const nextLbl = isEnglish() ? 'Remaining' : 'Kalan';
            const nextColor = nextEnergy === 0 ? '#f7c5c8' : '#49c5d4';
            previewEl.innerHTML = `
                <span style="display:inline-flex;align-items:center;gap:5px;">
                    ${svgIcon('heart', 16, '#c9474c')}
                    <span>${curLbl} <b>${curEnergy}</b></span>
                </span>
                <span aria-hidden="true" style="color:#b5c1d0;font-weight:900;">→</span>
                <span style="display:inline-flex;align-items:center;gap:5px;color:${nextColor};">
                    ${svgIcon(nextEnergy === 0 ? 'broken-heart' : 'heart', 16, nextEnergy === 0 ? '#c9474c' : '#49c5d4')}
                    <span>${nextLbl} <b>${nextEnergy}</b></span>
                </span>
            `;
        }

        // Ensure actions container places Safe Cancel first (primary) and Red Confirm second
        const yesBtn = document.getElementById('btn-confirm-abandon-yes');
        const cancelBtn = card.querySelector('.btn-action-sub');
        if (yesBtn && cancelBtn) {
            if (!card.querySelector('.ui-abandon-actions-wrap')) {
                const wrap = document.createElement('div');
                wrap.className = 'ui-abandon-actions-wrap';
                yesBtn.parentNode.insertBefore(wrap, yesBtn);
                wrap.appendChild(cancelBtn);
                wrap.appendChild(yesBtn);
            }

            // Clean labels without noisy emojis
            rememberLegacyHtml(yesBtn);
            const yesText = stripLeadingEmoji(yesBtn.textContent) || (isEnglish() ? 'CONFIRM (-1 LIFE)' : 'EVET, AYRIL (-1 CAN)');
            yesBtn.innerHTML = `${svgIcon('broken-heart', 16, '#ffffff')}<span>${escapeHtml(yesText)}</span>`;

            rememberLegacyHtml(cancelBtn);
            const cancelText = stripLeadingEmoji(cancelBtn.textContent).replace(/^✕\s*/, '') || (isEnglish() ? 'CANCEL, KEEP PLAYING' : 'HAYIR, OYUNA DEVAM ET');
            cancelBtn.innerHTML = `${svgIcon('play', 16, '#0b111d')}<span>${escapeHtml(cancelText)}</span>`;

            // Ensure Cancel always closes immediately (bypassing 450ms open debounce)
            if (!state.boundElements.has(cancelBtn)) {
                state.boundElements.add(cancelBtn);
                cancelBtn.addEventListener('click', function (e) {
                    if (!isUiV2Active()) return;
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (typeof window.closeModal === 'function') {
                        window.closeModal('modal-confirm-abandon', true);
                    }
                }, true);
            }

            // Double-tap guard on destructive Confirm button
            yesBtn.disabled = false;
            state.confirmAbandonLock = false;
            if (!state.boundElements.has(yesBtn)) {
                state.boundElements.add(yesBtn);
                yesBtn.addEventListener('click', function (e) {
                    if (!isUiV2Active()) return;
                    if (state.confirmAbandonLock) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        return;
                    }
                    state.confirmAbandonLock = true;
                    yesBtn.disabled = true;
                    setTimeout(() => {
                        state.confirmAbandonLock = false;
                        yesBtn.disabled = false;
                    }, 900);
                }, true);
            }
        }
    }

    // ------------------------------------------------------------------------
    // 6. STAGE D: DAILY QUESTS MODAL (#modal-daily-quests)
    // ------------------------------------------------------------------------
    function enhanceDailyQuestsChrome() {
        if (!isUiV2Active()) return;
        const modal = document.getElementById('modal-daily-quests');
        if (!modal) return;
        const card = modal.querySelector('.modal-card');
        if (!card) return;

        // Upgrade header chrome and keep bilingual text synchronized
        const firstChild = card.firstElementChild;
        const titleTxt = isEnglish() ? 'DAILY TEMPLE QUESTS' : 'GÜNLÜK TAPINAK GÖREVLERİ';
        const subTxt = isEnglish()
            ? 'Divine quests and the grand chest reset every 24 hours'
            : 'Her 24 saatte bir ilahi görevler ve sandık yenilenir';
        const closeLbl = isEnglish() ? 'Close' : 'Kapat';
        if (firstChild && !firstChild.classList.contains('ui-dq-header')) {
            rememberLegacyHtml(firstChild);
            firstChild.classList.add('ui-dq-header');
            firstChild.removeAttribute('style');
            firstChild.innerHTML = `
                <div class="ui-dq-header-left">
                    <div class="ui-dq-header-icon">${svgIcon('scroll', 22, '#d4af57')}</div>
                    <div>
                        <div class="ui-dq-title">${titleTxt}</div>
                        <div class="ui-dq-subtitle">${subTxt}</div>
                    </div>
                </div>
                <button type="button" class="ui-dq-close-x" aria-label="${closeLbl}">✕</button>
            `;
            const closeX = firstChild.querySelector('.ui-dq-close-x');
            if (closeX) {
                closeX.addEventListener('click', function () {
                    if (typeof window.closeModal === 'function') {
                        window.closeModal('modal-daily-quests', true);
                    }
                });
            }
        } else if (firstChild && firstChild.classList.contains('ui-dq-header')) {
            const tEl = firstChild.querySelector('.ui-dq-title');
            const sEl = firstChild.querySelector('.ui-dq-subtitle');
            const cEl = firstChild.querySelector('.ui-dq-close-x');
            if (tEl) tEl.textContent = titleTxt;
            if (sEl) sEl.textContent = subTxt;
            if (cEl) cEl.setAttribute('aria-label', closeLbl);
        }

        const footerClose = card.querySelector('.btn-action-sub');
        if (footerClose) {
            rememberLegacyHtml(footerClose);
            footerClose.classList.add('ui-dq-footer-close');
            const closeLabel = isEnglish() ? 'CLOSE' : 'KAPAT';
            footerClose.textContent = closeLabel;
            if (!state.boundElements.has(footerClose)) {
                state.boundElements.add(footerClose);
                footerClose.addEventListener('click', function (e) {
                    if (!isUiV2Active()) return;
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (typeof window.closeModal === 'function') {
                        window.closeModal('modal-daily-quests', true);
                    }
                }, true);
            }
        }
    }

    function renderDailyQuestsV2() {
        enhanceDailyQuestsChrome();
        const listEl = document.getElementById('daily-quests-list');
        const masterChestEl = document.getElementById('daily-quests-master-chest');
        if (!listEl) return;

        const gs = window.gameState || {};
        const questsState = (gs.dailyHub && gs.dailyHub.quests) ? gs.dailyHub.quests : {};
        const claimed = questsState.claimed || {};
        const config = (typeof window.DAILY_QUESTS_CONFIG !== 'undefined' && Array.isArray(window.DAILY_QUESTS_CONFIG))
            ? window.DAILY_QUESTS_CONFIG
            : [];
        const en = isEnglish();

        let html = '';

        // Preserve pending monthly season reward card if present & unclaimed (read-only)
        if (gs.pendingSeasonReward && !gs.pendingSeasonReward.claimed) {
            const sr = gs.pendingSeasonReward;
            const srItem = stripLeadingEmoji(en ? sr.itemEn : sr.itemTr);
            const srTitle = en ? `OLYMPUS SEASON #${sr.rank} REWARD` : `OLİMPOS SEZONU ${sr.rank}. SIRA ÖDÜLÜ`;
            const srBtn = en ? 'CLAIM REWARD' : 'ÖDÜLÜ AL';
            html += `
                <div class="ui-dq-card is-ready">
                    <div class="ui-dq-card-body">
                        <div class="ui-dq-card-title">${svgIcon('star', 16, '#d4af57')}<span>${escapeHtml(srTitle)}</span></div>
                        <div class="ui-dq-card-reward"><b>+${sr.gems} ${en ? 'Gems' : 'Elmas'} • +${sr.gold} ${en ? 'Gold' : 'Altın'} • ${escapeHtml(srItem)}</b></div>
                    </div>
                    <div class="ui-dq-action-col">
                        <button type="button" class="ui-dq-claim-btn" data-ui-season-claim="1">${srBtn}</button>
                    </div>
                </div>
            `;
        }

        let allClaimed = config.length > 0;
        let completedCount = 0;
        const questIconById = { q1: 'gem', q2: 'shield', q3: 'star' };

        config.forEach((q) => {
            const current = typeof q.getCurrent === 'function' ? Number(q.getCurrent() || 0) : 0;
            const target = Math.max(1, Number(q.target || 1));
            const progressPct = Math.min(100, Math.floor((current / target) * 100));
            const isComplete = current >= target;
            const isClaimed = !!claimed[q.id];
            if (!isClaimed) allClaimed = false;
            if (isComplete) completedCount++;

            const cleanTitle = stripLeadingEmoji(q.title);
            const cleanReward = cleanRewardText(q.rewardText, q.reward, en);
            const iconName = questIconById[q.id] || 'scroll';
            const cardCls = isClaimed ? 'ui-dq-card is-claimed' : (isComplete ? 'ui-dq-card is-ready' : 'ui-dq-card');

            let actionHtml = '';
            if (isClaimed) {
                actionHtml = `<span class="ui-dq-status-pill is-claimed">${en ? '✓ CLAIMED' : '✓ ALINDI'}</span>`;
            } else if (isComplete) {
                const disabledAttr = state.claimingQuests.has(q.id) ? 'disabled' : '';
                actionHtml = `<button type="button" class="ui-dq-claim-btn" data-ui-quest-claim="${escapeHtml(q.id)}" ${disabledAttr}>${en ? 'CLAIM' : 'ÖDÜLÜ AL'}</button>`;
            } else {
                actionHtml = `<span class="ui-dq-status-pill">${Math.min(current, target)} / ${target}</span>`;
            }

            html += `
                <div class="${cardCls}" data-quest-id="${escapeHtml(q.id)}">
                    <div class="ui-dq-card-body">
                        <div class="ui-dq-card-title">
                            ${svgIcon(iconName, 16, isComplete ? '#d4af57' : '#49c5d4')}
                            <span>${escapeHtml(cleanTitle)}</span>
                        </div>
                        <div class="ui-dq-card-reward">${en ? 'Reward:' : 'Ödül:'} <b>${escapeHtml(cleanReward)}</b></div>
                        <div class="ui-dq-progress-track" role="progressbar" aria-valuenow="${Math.min(current, target)}" aria-valuemin="0" aria-valuemax="${target}">
                            <div class="ui-dq-progress-fill" style="width:${progressPct}%;"></div>
                        </div>
                    </div>
                    <div class="ui-dq-action-col">${actionHtml}</div>
                </div>
            `;
        });

        listEl.innerHTML = html;

        // Bind guarded single-claim listeners (delegating strictly to existing handlers)
        listEl.querySelectorAll('[data-ui-quest-claim]').forEach((btn) => {
            btn.addEventListener('click', function () {
                const qid = btn.getAttribute('data-ui-quest-claim');
                if (!qid || state.claimingQuests.has(qid)) return;
                state.claimingQuests.add(qid);
                btn.disabled = true;
                try {
                    if (typeof window.claimDailyQuest === 'function') {
                        window.claimDailyQuest(qid);
                    }
                } finally {
                    setTimeout(() => { state.claimingQuests.delete(qid); }, 400);
                }
            });
        });

        const seasonBtn = listEl.querySelector('[data-ui-season-claim]');
        if (seasonBtn) {
            seasonBtn.addEventListener('click', function () {
                if (seasonBtn.disabled) return;
                seasonBtn.disabled = true;
                if (typeof window.claimMonthlySeasonReward === 'function') {
                    window.claimMonthlySeasonReward();
                }
            });
        }

        // Grand Temple Chest (0/3 .. 3/3)
        if (masterChestEl) {
            const isMasterClaimed = !!claimed.master;
            const totalQuests = config.length || 3;
            const masterRewardLine = en
                ? '+35 Gold • +2 Gems • +1 Athena Shield'
                : '+35 Altın • +2 Elmas • +1 Athena Kalkanı';

            if (isMasterClaimed) {
                masterChestEl.innerHTML = `
                    <div class="ui-dq-master-card is-claimed">
                        <div class="ui-dq-master-row">
                            <div class="ui-dq-master-left">
                                <div class="ui-dq-master-icon">${svgIcon('chest', 22, '#d4af57')}</div>
                                <div>
                                    <div class="ui-dq-master-title">${en ? 'GRAND TEMPLE CHEST CLAIMED' : 'BÜYÜK TAPINAK SANDIĞI AÇILDI'}</div>
                                    <div class="ui-dq-master-sub">${en ? 'All daily quests completed! New quests arrive tomorrow.' : 'Tüm günlük görevler tamamlandı! Yarın yeni görevler gelecek.'}</div>
                                </div>
                            </div>
                            <span class="ui-dq-status-pill is-claimed">${totalQuests}/${totalQuests}</span>
                        </div>
                    </div>
                `;
            } else if (allClaimed) {
                const disabledAttr = state.claimingMaster ? 'disabled' : '';
                masterChestEl.innerHTML = `
                    <div class="ui-dq-master-card is-ready">
                        <div class="ui-dq-master-row">
                            <div class="ui-dq-master-left">
                                <div class="ui-dq-master-icon">${svgIcon('chest', 22, '#d4af57')}</div>
                                <div>
                                    <div class="ui-dq-master-title">${en ? 'GRAND TEMPLE CHEST READY' : 'BÜYÜK TAPINAK SANDIĞI HAZIR'}</div>
                                    <div class="ui-dq-master-sub">${escapeHtml(masterRewardLine)}</div>
                                </div>
                            </div>
                            <span class="ui-dq-status-pill is-claimed">${totalQuests}/${totalQuests}</span>
                        </div>
                        <button type="button" class="ui-dq-claim-btn" style="width:100%;" data-ui-master-claim="1" ${disabledAttr}>${en ? 'OPEN GRAND CHEST' : 'BÜYÜK SANDIĞI AÇ'}</button>
                    </div>
                `;
                const mBtn = masterChestEl.querySelector('[data-ui-master-claim]');
                if (mBtn) {
                    mBtn.addEventListener('click', function () {
                        if (state.claimingMaster || mBtn.disabled) return;
                        state.claimingMaster = true;
                        mBtn.disabled = true;
                        try {
                            if (typeof window.claimDailyMasterChest === 'function') {
                                window.claimDailyMasterChest();
                            }
                        } finally {
                            setTimeout(() => { state.claimingMaster = false; }, 500);
                        }
                    });
                }
            } else {
                masterChestEl.innerHTML = `
                    <div class="ui-dq-master-card">
                        <div class="ui-dq-master-row">
                            <div class="ui-dq-master-left">
                                <div class="ui-dq-master-icon">${svgIcon('chest', 22, '#b5c1d0')}</div>
                                <div>
                                    <div class="ui-dq-master-title">${en ? `Grand Temple Chest (${completedCount}/${totalQuests})` : `Büyük Tapınak Sandığı (${completedCount}/${totalQuests})`}</div>
                                    <div class="ui-dq-master-sub">${escapeHtml(masterRewardLine)}</div>
                                </div>
                            </div>
                            <span class="ui-dq-status-pill">${en ? 'LOCKED' : 'KİLİTLİ'}</span>
                        </div>
                    </div>
                `;
            }
        }
    }

    function cleanRewardText(fallbackText, rewardObj, en) {
        if (rewardObj && typeof rewardObj === 'object') {
            const parts = [];
            if (rewardObj.gold) parts.push(`+${rewardObj.gold} ${en ? 'Gold' : 'Altın'}`);
            if (rewardObj.gems) parts.push(`+${rewardObj.gems} ${en ? 'Gem' : 'Elmas'}`);
            if (rewardObj.energy) parts.push(`+${rewardObj.energy} ${en ? 'Life' : 'Can'}`);
            if (rewardObj.items && typeof rewardObj.items === 'object') {
                Object.keys(rewardObj.items).forEach((k) => {
                    const qty = rewardObj.items[k];
                    if (qty > 0) {
                        const label = k.charAt(0).toUpperCase() + k.slice(1);
                        parts.push(`+${qty}x ${label}`);
                    }
                });
            }
            if (parts.length > 0) return parts.join(' • ');
        }
        return stripLeadingEmoji(fallbackText);
    }

    // ------------------------------------------------------------------------
    // 7. ACCESSIBLE MODAL FOCUS MANAGEMENT & BACKGROUND LOCK
    // ------------------------------------------------------------------------
    const FOCUSABLE_SELECTOR = [
        'button:not([disabled])',
        '[href]',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])'
    ].join(',');

    function getFocusableElements(container) {
        if (!container) return [];
        const nodes = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
        return nodes.filter((el) => {
            if (!el || !el.isConnected) return false;
            const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
            if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
            return true;
        });
    }

    function setBackgroundInert(isInert) {
        const bgTargets = document.querySelectorAll('.screen, #global-hud, #global-bottom-nav');
        bgTargets.forEach((el) => {
            if (isInert) {
                el.setAttribute('aria-hidden', 'true');
                try { el.inert = true; } catch (_) {}
            } else {
                el.removeAttribute('aria-hidden');
                try { el.inert = false; } catch (_) {}
            }
        });
    }

    function onModalOpened(modalId) {
        if (!isUiV2Active()) return;
        const modal = document.getElementById(modalId);
        if (!modal) return;

        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');

        // Refresh specific modal UI before focusing
        if (modalId === 'modal-pause') enhancePauseModal();
        if (modalId === 'modal-confirm-abandon') enhanceConfirmAbandonModal();
        if (modalId === 'modal-daily-quests') enhanceDailyQuestsChrome();

        // Push to stack with previous focus
        const existingIdx = state.modalStack.findIndex((item) => item.id === modalId);
        const prevFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
        if (existingIdx >= 0) {
            state.modalStack.splice(existingIdx, 1);
        }
        state.modalStack.push({ id: modalId, lastFocus: prevFocus });

        setBackgroundInert(true);

        // Move focus into the modal
        requestAnimationFrame(() => {
            if (!modal.classList.contains('active')) return;
            const card = modal.querySelector('.modal-card') || modal;
            const focusables = getFocusableElements(card);
            let preferred = focusables[0] || null;
            // On confirm-abandon, focus safe Cancel button first
            if (modalId === 'modal-confirm-abandon') {
                const safeBtn = card.querySelector('.btn-action-sub');
                if (safeBtn && !safeBtn.disabled) preferred = safeBtn;
            }
            if (preferred && typeof preferred.focus === 'function') {
                try { preferred.focus({ preventScroll: true }); } catch (_) { preferred.focus(); }
            } else {
                card.setAttribute('tabindex', '-1');
                try { card.focus({ preventScroll: true }); } catch (_) { card.focus(); }
            }
        });
    }

    function onModalClosed(modalId) {
        const idx = state.modalStack.findIndex((item) => item.id === modalId);
        let entry = null;
        if (idx >= 0) {
            entry = state.modalStack.splice(idx, 1)[0];
        }

        // Prune any modals that are no longer active
        state.modalStack = state.modalStack.filter((item) => {
            const el = document.getElementById(item.id);
            return !!(el && el.classList.contains('active'));
        });

        if (state.modalStack.length === 0) {
            setBackgroundInert(false);
            if (entry && entry.lastFocus && entry.lastFocus.isConnected && typeof entry.lastFocus.focus === 'function') {
                requestAnimationFrame(() => {
                    try { entry.lastFocus.focus({ preventScroll: true }); } catch (_) {
                        try { entry.lastFocus.focus(); } catch (__) {}
                    }
                });
            }
        } else {
            const top = state.modalStack[state.modalStack.length - 1];
            const topEl = document.getElementById(top.id);
            if (topEl) {
                const focusables = getFocusableElements(topEl);
                if (focusables[0] && typeof focusables[0].focus === 'function') {
                    requestAnimationFrame(() => {
                        try { focusables[0].focus({ preventScroll: true }); } catch (_) {}
                    });
                }
            }
        }
    }

    function onGlobalKeyDown(e) {
        if (!isUiV2Active() || state.modalStack.length === 0) return;
        const top = state.modalStack[state.modalStack.length - 1];
        const modal = top ? document.getElementById(top.id) : null;
        if (!modal || !modal.classList.contains('active')) return;

        // Tab focus trap inside topmost modal
        if (e.key === 'Tab') {
            const focusables = getFocusableElements(modal.querySelector('.modal-card') || modal);
            if (focusables.length === 0) {
                e.preventDefault();
                return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey) {
                if (document.activeElement === first || !modal.contains(document.activeElement)) {
                    e.preventDefault();
                    last.focus();
                }
            } else {
                if (document.activeElement === last || !modal.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
            }
            return;
        }

        // Escape closes topmost dismissable modal safely
        if (e.key === 'Escape') {
            const nonDismissable = ['modal-victory', 'modal-defeat', 'modal-save-me', 'modal-prologue'];
            if (nonDismissable.includes(top.id)) return;
            e.preventDefault();
            if (top.id === 'modal-pause' && typeof window.resumeGameFromPause === 'function') {
                window.resumeGameFromPause();
            } else if (typeof window.closeModal === 'function') {
                window.closeModal(top.id, true);
            }
        }
    }

    // ------------------------------------------------------------------------
    // 8. NON-INVASIVE HOOK INSTALLATION & SAFE ANDROID BACK STACKING
    // ------------------------------------------------------------------------
    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        // Hook openModal
        if (typeof window.openModal === 'function') {
            state.legacy.openModal = window.openModal;
            window.openModal = function (modalId) {
                const res = state.legacy.openModal.apply(this, arguments);
                if (isUiV2Active()) {
                    onModalOpened(modalId);
                }
                return res;
            };
        }

        // Hook closeModal
        if (typeof window.closeModal === 'function') {
            state.legacy.closeModal = window.closeModal;
            window.closeModal = function (modalId, force) {
                const res = state.legacy.closeModal.apply(this, arguments);
                const modalEl = document.getElementById(modalId);
                if (!modalEl || !modalEl.classList.contains('active')) {
                    onModalClosed(modalId);
                }
                return res;
            };
        }

        // Hook promptAbandonMatch so V2 life preview & button guards refresh on every open
        if (typeof window.promptAbandonMatch === 'function') {
            state.legacy.promptAbandonMatch = window.promptAbandonMatch;
            window.promptAbandonMatch = function (action) {
                const res = state.legacy.promptAbandonMatch.apply(this, arguments);
                if (isUiV2Active()) {
                    enhanceConfirmAbandonModal();
                }
                return res;
            };
        }

        // Hook renderDailyQuestsModal for Stage D refreshed rendering
        if (typeof window.renderDailyQuestsModal === 'function') {
            state.legacy.renderDailyQuestsModal = window.renderDailyQuestsModal;
            window.renderDailyQuestsModal = function () {
                if (!isUiV2Active()) {
                    return state.legacy.renderDailyQuestsModal.apply(this, arguments);
                }
                if (typeof window.ensureDailyHubData === 'function') {
                    window.ensureDailyHubData();
                }
                renderDailyQuestsV2();
            };
        }

        // Hook updateMainMenuUI & updateDailyHubUI to keep real badges/labels in sync
        if (typeof window.updateMainMenuUI === 'function') {
            state.legacy.updateMainMenuUI = window.updateMainMenuUI;
            window.updateMainMenuUI = function () {
                const res = state.legacy.updateMainMenuUI.apply(this, arguments);
                if (isUiV2Active()) {
                    const profilePill = document.querySelector('#screen-mainmenu .mainmenu-profile-pill');
                    const nameEl = document.getElementById('mainmenu-player-name');
                    if (profilePill && nameEl) {
                        const fullName = (nameEl.textContent || '').trim() || 'KAHRAMAN';
                        profilePill.setAttribute('title', fullName);
                        profilePill.setAttribute('aria-label', `${fullName} — ${isEnglish() ? 'Player Profile' : 'Oyuncu Profili'}`);
                    }
                    syncRealMainMenuBadges();
                }
                return res;
            };
        }

        if (typeof window.updateDailyHubUI === 'function') {
            state.legacy.updateDailyHubUI = window.updateDailyHubUI;
            window.updateDailyHubUI = function () {
                const res = state.legacy.updateDailyHubUI.apply(this, arguments);
                if (isUiV2Active()) {
                    syncRealMainMenuBadges();
                }
                return res;
            };
        }

        // Hook applyGameLanguage so SVG labels stay crisp after TR/EN switch
        if (typeof window.applyGameLanguage === 'function') {
            state.legacy.applyGameLanguage = window.applyGameLanguage;
            window.applyGameLanguage = function (lang) {
                const res = state.legacy.applyGameLanguage.apply(this, arguments);
                if (isUiV2Active()) {
                    enhanceMainMenu();
                    enhancePauseModal();
                    const dqModal = document.getElementById('modal-daily-quests');
                    if (dqModal && dqModal.classList.contains('active')) {
                        renderDailyQuestsV2();
                    }
                }
                return res;
            };
        }

        // Hook handleNativeBackAction to respect topmost modal order (never bypassing life loss)
        if (typeof window.handleNativeBackAction === 'function') {
            state.legacy.handleNativeBackAction = window.handleNativeBackAction;
            window.handleNativeBackAction = function () {
                if (!isUiV2Active()) {
                    return state.legacy.handleNativeBackAction.apply(this, arguments);
                }
                // 1. Always close Confirm Abandon before Pause if both are open (never skips -1 life check)
                const confirmModal = document.getElementById('modal-confirm-abandon');
                if (confirmModal && confirmModal.classList.contains('active')) {
                    if (typeof window.closeModal === 'function') window.closeModal('modal-confirm-abandon', true);
                    return true;
                }
                // 2. Pause modal back resumes safely (0 life/move loss)
                const pauseModal = document.getElementById('modal-pause');
                if (pauseModal && pauseModal.classList.contains('active')) {
                    if (typeof window.resumeGameFromPause === 'function') window.resumeGameFromPause();
                    return true;
                }
                // 3. Daily Quests modal closes cleanly
                const dqModal = document.getElementById('modal-daily-quests');
                if (dqModal && dqModal.classList.contains('active')) {
                    if (typeof window.closeModal === 'function') window.closeModal('modal-daily-quests', true);
                    return true;
                }
                return state.legacy.handleNativeBackAction.apply(this, arguments);
            };
        }

        document.addEventListener('keydown', onGlobalKeyDown, true);
    }

    // ------------------------------------------------------------------------
    // 9. ACTIVATION & RUNTIME TOGGLE API
    // ------------------------------------------------------------------------
    function applyShellState() {
        if (!document.body) return;
        if (isUiV2Active()) {
            document.body.classList.add('ui-shell-v2');
            installHooks();
            enhanceMainMenu();
            enhancePauseModal();
            enhanceConfirmAbandonModal();
            const dqModal = document.getElementById('modal-daily-quests');
            if (dqModal && dqModal.classList.contains('active')) {
                renderDailyQuestsV2();
            }
        } else {
            document.body.classList.remove('ui-shell-v2');
            setBackgroundInert(false);
            state.modalStack = [];
            restoreAllLegacyHtml();
            // Re-render daily quests with legacy renderer if currently open
            const dqModal = document.getElementById('modal-daily-quests');
            if (dqModal && dqModal.classList.contains('active') && typeof state.legacy.renderDailyQuestsModal === 'function') {
                state.legacy.renderDailyQuestsModal();
            }
        }
    }

    window.setArkenyaUiShellV2 = function (enabled) {
        const next = Boolean(enabled);
        window.ARKENYA_FLAGS.uiShellV2 = next;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LS_FLAG_KEY, next ? '1' : '0');
            }
        } catch (_) {}
        applyShellState();
        return next;
    };

    function boot() {
        applyShellState();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
