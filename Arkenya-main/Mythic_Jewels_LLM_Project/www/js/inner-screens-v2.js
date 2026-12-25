/* ============================================================================
 * ARKENYA — STAGE F: UNSEEN INNER SCREENS V2 CONTROLLER
 * Covers: League (#modal-leaderboard), Treasure/Store (#screen-store,
 *         #modal-payment, #modal-daily-reward, #modal-drop-rates),
 *         Settings (#modal-settings, #modal-confirm-reset),
 *         Profile & Achievements (#modal-profile-setup, #modal-achievements),
 *         Results (#modal-victory, #modal-defeat, #modal-save-me,
 *                  #modal-out-of-lives, #modal-final-celebration).
 *
 * Strict Guarantees:
 * - Independent reversible flag: window.ARKENYA_FLAGS.innerScreensV2 (default true)
 *   + runtime toggle window.setArkenyaInnerScreensV2(bool) + ?innerScreensV2=0|1
 * - Zero writes to arkenya_save_v11, score, rewards, prices, or lives.
 * - Never invents or alters any price, reward, league name, stock cap, or toggle.
 * ============================================================================ */
(function () {
    'use strict';

    window.ARKENYA_FLAGS = Object.assign(
        { mapVisualV2: true, boardVisualV2: true, uiShellV2: true, heroChronicleV2: true, innerScreensV2: true },
        window.ARKENYA_FLAGS || {}
    );
    if (typeof window.ARKENYA_FLAGS.innerScreensV2 !== 'boolean') {
        window.ARKENYA_FLAGS.innerScreensV2 = true;
    }

    const LS_FLAG_KEY = 'arkenya_flag_innerScreensV2';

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
                window.ARKENYA_FLAGS.innerScreensV2 = storedVal;
            }
        }
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('innerScreensV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.innerScreensV2 = urlVal;
            }
        }
    } catch (_) {}

    function isInnerV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.innerScreensV2 === true);
    }

    // Self-contained fallback 1–2 tone SVGs (also compatible with window.ArkenyaSvgKit)
    const LOCAL_SVGS = Object.freeze({
        trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="currentColor" fill-opacity="0.2"/><path d="M7 6H4.5a1.5 1.5 0 0 0 0 3H7M17 6h2.5a1.5 1.5 0 0 1 0 3H17"/><path d="M12 14v4M8 20h8"/></svg>',
        refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 1 0 2 5.3"/><polyline points="20 4 20 11 13 11"/></svg>',
        alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10.3 3.6L2.3 18a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0z" fill="currentColor" fill-opacity="0.18"/><line x1="12" y1="9" x2="12" y2="13.5"/><circle cx="12" cy="17" r="0.9" fill="currentColor"/></svg>',
        bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="13,2 4.5,13.5 11.5,13.5 10.5,22 19.5,10.5 12.5,10.5" fill="currentColor" fill-opacity="0.26"/></svg>',
        heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.8-9.2-9.2C1.6 8 3.6 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 5.6 3.5 4.4 6.8-1.7 4.4-9.2 9.2-9.2 9.2z" fill="currentColor" fill-opacity="0.24"/></svg>',
        'broken-heart': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.8-9.2-9.2C1.6 8 3.6 4.5 7.2 4.5c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 5.6 3.5 4.4 6.8-1.7 4.4-9.2 9.2-9.2 9.2z" fill="currentColor" fill-opacity="0.22"/><path d="M12 7.2l-1.8 3.6 2.8 1.7-1.9 4.5" stroke="#f7c5c8" stroke-width="1.9"/></svg>',
        crown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z" fill="currentColor" fill-opacity="0.24"/></svg>',
        lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor" fill-opacity="0.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
        chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="12" width="3.5" height="8" rx="1" fill="currentColor" fill-opacity="0.24"/><rect x="10.25" y="8" width="3.5" height="12" rx="1" fill="currentColor" fill-opacity="0.24"/><rect x="16.5" y="4" width="3.5" height="16" rx="1" fill="currentColor" fill-opacity="0.24"/></svg>',
        temple: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 10l9-6 9 6H3z" fill="currentColor" fill-opacity="0.22"/><path d="M5.5 10v8M10 10v8M14 10v8M18.5 10v8M3 18h18M2 21h20"/></svg>'
    });

    function svg(name, size, color) {
        if (window.ArkenyaSvgKit && window.ArkenyaSvgKit.icons && window.ArkenyaSvgKit.icons[name]) {
            return window.ArkenyaSvgKit.render(name, size, color);
        }
        const raw = LOCAL_SVGS[name] || LOCAL_SVGS.trophy;
        const sz = Number(size) || 20;
        const col = color ? `color:${color};` : '';
        return `<span class="is-svg-icon" style="width:${sz}px;height:${sz}px;${col}">${raw}</span>`;
    }

    const state = {
        savedDom: new Map(),
        hooksInstalled: false,
        legacy: {}
    };

    function remember(el) {
        if (!el || state.savedDom.has(el)) return;
        state.savedDom.set(el, el.innerHTML);
    }

    function restoreAll() {
        state.savedDom.forEach((html, el) => {
            if (el && el.isConnected) {
                if (el.dataset && el.dataset.isRowsFormatted) delete el.dataset.isRowsFormatted;
                el.innerHTML = html;
            }
        });
        state.savedDom.clear();
    }

    function setDialogAria(modalId) {
        const el = document.getElementById(modalId);
        if (!el) return;
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
    }

    // 1. League (#modal-leaderboard)
    function enhanceLeague() {
        setDialogAria('modal-leaderboard');
        const tabAylik = document.getElementById('tab-aylik');
        if (tabAylik && tabAylik.parentElement) {
            tabAylik.parentElement.classList.add('is-lb-tabs-inner');
            if (tabAylik.parentElement.parentElement) {
                tabAylik.parentElement.parentElement.classList.add('is-lb-tabs-bar');
            }
        }
        const prizeBox = document.getElementById('lb-season-reward-box');
        if (prizeBox) {
            const rowsWrap = prizeBox.children && prizeBox.children[1];
            if (rowsWrap && rowsWrap.children && rowsWrap.children.length === 3 && !rowsWrap.dataset.isRowsFormatted) {
                remember(rowsWrap);
                const rankColors = ['#ffd700', '#e2e8f0', '#fbd38d'];
                const rankLabels = ['🥇 1.', '🥈 2.', '🥉 3.'];
                Array.from(rowsWrap.children).forEach((row, idx) => {
                    const parts = Array.from(row.children);
                    if (parts.length < 3) return;
                    const currTokens = (parts[1].textContent || '').split('•').map((s) => s.trim()).filter(Boolean);
                    const itemText = (parts[2].textContent || '').replace(/[⚡🛡️🌪️]+/g, '').trim();
                    const allTokens = currTokens.concat(itemText ? [itemText] : []);
                    const tokensHtml = allTokens
                        .map((tok) => `<span class="is-lb-prize-token">${tok}</span>`)
                        .join('<span class="is-lb-prize-sep">·</span>');
                    row.innerHTML = `<span class="is-lb-prize-rank" style="color:${rankColors[idx]};">${rankLabels[idx]}</span><span class="is-lb-prize-val">${tokensHtml}</span>`;
                });
                rowsWrap.dataset.isRowsFormatted = '1';
            }
        }
        const refreshBtn = document.getElementById('btn-refresh-lb');
        if (refreshBtn) {
            remember(refreshBtn);
            refreshBtn.innerHTML = svg('refresh', 18, '#49c5d4');
            refreshBtn.setAttribute('aria-label', 'Lig Sıralamasını Yenile');
        }
    }

    // 2. Treasure / Store (#screen-store, #modal-payment, #modal-daily-reward, #modal-drop-rates)
    function enhanceStoreModals() {
        setDialogAria('modal-payment');
        setDialogAria('modal-daily-reward');
        setDialogAria('modal-drop-rates');

        const payModal = document.getElementById('modal-payment');
        if (payModal) {
            const lockSpan = payModal.querySelector('span[style*="font-size: 18px"]');
            if (lockSpan && (lockSpan.textContent || '').includes('🔒')) {
                remember(lockSpan);
                lockSpan.innerHTML = svg('lock', 20, '#d4af57');
            }
        }

        const dropModal = document.getElementById('modal-drop-rates');
        if (dropModal) {
            const iconSpan = dropModal.querySelector('span[style*="font-size: 22px"]');
            if (iconSpan && (iconSpan.textContent || '').includes('📊')) {
                remember(iconSpan);
                iconSpan.innerHTML = svg('chart', 22, '#49c5d4');
            }
        }
    }

    // 3. Settings (#modal-settings, #modal-confirm-reset)
    function enhanceSettings() {
        setDialogAria('modal-settings');
        setDialogAria('modal-confirm-reset');

        const resetModal = document.getElementById('modal-confirm-reset');
        if (resetModal) {
            const warnEl = resetModal.querySelector('div[style*="font-size: 42px"]');
            if (warnEl && (warnEl.textContent || '').includes('⚠')) {
                remember(warnEl);
                warnEl.innerHTML = svg('alert', 36, '#c9474c');
            }
        }
    }

    // 4. Profile & Achievements (#modal-profile-setup, #modal-achievements)
    function enhanceProfileAndAchievements() {
        setDialogAria('modal-profile-setup');
        setDialogAria('modal-achievements');

        const profModal = document.getElementById('modal-profile-setup');
        if (profModal) {
            const templeEl = profModal.querySelector('div[style*="font-size: 32px"]');
            if (templeEl && (templeEl.textContent || '').includes('🏛')) {
                remember(templeEl);
                templeEl.innerHTML = svg('temple', 30, '#d4af57');
            }
        }

        const achModal = document.getElementById('modal-achievements');
        if (achModal) {
            const medalEl = achModal.querySelector('span[style*="font-size: 24px"]');
            if (medalEl && (medalEl.textContent || '').includes('🏅')) {
                remember(medalEl);
                medalEl.innerHTML = svg('trophy', 24, '#d4af57');
            }
        }
    }

    // 5. Result & Recovery Modals
    function enhanceResultModals() {
        ['modal-victory', 'modal-defeat', 'modal-save-me', 'modal-out-of-lives', 'modal-final-celebration'].forEach(setDialogAria);

        const vCrest = document.getElementById('victory-crest-icon');
        if (vCrest && (vCrest.textContent || '').includes('🏆')) {
            remember(vCrest);
            vCrest.innerHTML = svg('trophy', 38, '#d4af57');
        }

        const dCrest = document.getElementById('defeat-crest-icon');
        if (dCrest && (dCrest.textContent || '').includes('💔')) {
            remember(dCrest);
            dCrest.innerHTML = svg('broken-heart', 28, '#c9474c');
        }

        const saveMe = document.getElementById('modal-save-me');
        if (saveMe) {
            const boltEl = saveMe.querySelector('div[style*="font-size: 42px"]');
            if (boltEl && (boltEl.textContent || '').includes('⚡')) {
                remember(boltEl);
                boltEl.innerHTML = svg('bolt', 38, '#d4af57');
            }
        }

        const ool = document.getElementById('modal-out-of-lives');
        if (ool) {
            const heartEl = ool.querySelector('div[style*="font-size: 44px"]');
            if (heartEl && (heartEl.textContent || '').includes('❤')) {
                remember(heartEl);
                heartEl.innerHTML = svg('broken-heart', 38, '#c9474c');
            }
        }

        const crownEl = document.getElementById('finale-crown-icon');
        if (crownEl && (crownEl.textContent || '').includes('👑')) {
            remember(crownEl);
            crownEl.innerHTML = svg('crown', 34, '#d4af57');
        }
    }

    function enhanceAll() {
        if (!isInnerV2Active()) return;
        enhanceLeague();
        enhanceStoreModals();
        enhanceSettings();
        enhanceProfileAndAchievements();
        enhanceResultModals();
    }

    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        if (typeof window.openModal === 'function') {
            state.legacy.openModal = window.openModal;
            window.openModal = function (modalId) {
                const res = state.legacy.openModal.apply(this, arguments);
                if (isInnerV2Active()) {
                    if (modalId === 'modal-leaderboard') enhanceLeague();
                    else if (modalId === 'modal-settings' || modalId === 'modal-confirm-reset') enhanceSettings();
                    else if (modalId === 'modal-profile-setup' || modalId === 'modal-achievements') enhanceProfileAndAchievements();
                    else if (modalId === 'modal-payment' || modalId === 'modal-daily-reward' || modalId === 'modal-drop-rates') enhanceStoreModals();
                    else if (modalId === 'modal-victory' || modalId === 'modal-defeat' || modalId === 'modal-save-me' || modalId === 'modal-out-of-lives' || modalId === 'modal-final-celebration') enhanceResultModals();
                }
                return res;
            };
        }
    }

    function applyState() {
        if (!document.body) return;
        if (isInnerV2Active()) {
            document.body.classList.add('inner-screens-v2');
            installHooks();
            enhanceAll();
        } else {
            document.body.classList.remove('inner-screens-v2');
            restoreAll();
        }
    }

    window.setArkenyaInnerScreensV2 = function (enabled) {
        const next = Boolean(enabled);
        window.ARKENYA_FLAGS.innerScreensV2 = next;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(LS_FLAG_KEY, next ? '1' : '0');
            }
        } catch (_) {}
        applyState();
        return next;
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyState);
    } else {
        applyState();
    }
})();
