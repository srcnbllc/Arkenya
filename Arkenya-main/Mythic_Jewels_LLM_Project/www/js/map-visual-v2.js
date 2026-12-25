/* ============================================================================
 * ARKENYA - MAP & STAGES VISUAL REFRESH V2 (Change 1: Parkur & Etap Görünümü)
 * Non-invasive hook over v1.0.14 world map functions.
 * - Independent feature flag: window.ARKENYA_FLAGS.mapVisualV2
 * - Runtime toggle: window.setArkenyaMapV2(bool)
 * - Graceful fallback to legacy map on flag=false or poseidon_zone2_v2.webp error
 * - Zero mutations to save keys, scoring, difficulty, hero logic, HUD, or bottom nav
 * ============================================================================ */
(function () {
    'use strict';

    // 1. Independent feature flags (preserve any pre-set values)
    window.ARKENYA_FLAGS = Object.assign(
        { mapVisualV2: true, boardVisualV2: true },
        window.ARKENYA_FLAGS || {}
    );

    const ZONE2_ASSET_URL = 'Assets/Art/poseidon_zone2_v2.webp';
    const LEGACY_ZONE2_BG = "url('Assets/Art/zone2_poseidon_bg.jpg')";
    const LS_FLAG_KEY = 'arkenya_flag_mapVisualV2';

    // Apply optional URL or standalone localStorage override (NEVER touches arkenya_save_v11)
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
            const urlVal = parseBoolOverride(params.get('mapVisualV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.mapVisualV2 = urlVal;
            }
        }
        if (typeof localStorage !== 'undefined') {
            const storedVal = parseBoolOverride(localStorage.getItem(LS_FLAG_KEY));
            if (storedVal !== null) {
                window.ARKENYA_FLAGS.mapVisualV2 = storedVal;
            }
        }
    } catch (_) {
        // Ignore restricted storage/URL environments
    }

    // 2. Geometry & Stage Metadata
    // Zone 2 exact X-centers (%) from design_pack/Arkenya_Gorsel_Kilavuz.html
    const ZONE_X_PCT = {
        1: [50, 66, 72, 58, 34, 26, 38, 62, 70, 50],
        2: [49, 66, 73, 57, 32, 25, 40, 65, 71, 50],
        3: [48, 32, 26, 42, 66, 73, 58, 35, 29, 50],
        4: [52, 68, 72, 54, 30, 26, 44, 66, 72, 50],
        5: [50, 34, 27, 45, 68, 72, 55, 32, 30, 50]
    };

    const STAGE_RANGES = {
        1: '1–10',
        2: '11–20',
        3: '21–30',
        4: '31–40',
        5: '41–50'
    };

    const ROMAN_STAGES = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

    const VERTICAL_STEP = 101; // Within 92–118px spec; exact match to HTML guide
    const TOP_OFFSET = 104;
    const BOTTOM_PAD = 147;    // 104 + 9*101 + 147 = 1160px total stage height

    // Internal V2 state (strictly separated from gameState.unlockedLevel)
    const state = {
        selectedStage: 1, // UI inspection stage (1..5), NEVER mutates gameState.unlockedLevel
        assetStatus: 'idle', // 'idle' | 'loading' | 'loaded' | 'error'
        userTookScrollControl: false,
        pendingAutoScrollRaf: 0,
        pendingAutoScrollRaf2: 0,
        resizeObserver: null,
        resizeRaf: 0,
        lastTrackWidth: 0,
        lastCoords: [],
        lastZone: 1,
        hooksInstalled: false,
        legacy: {}
    };

    function isV2Active() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.mapVisualV2 === true && state.assetStatus !== 'error');
    }

    function getUnlockedLevel() {
        if (typeof gameState !== 'undefined' && gameState && Number.isFinite(Number(gameState.unlockedLevel))) {
            return Math.max(1, Math.min(50, Math.floor(Number(gameState.unlockedLevel))));
        }
        return 1;
    }

    function getCompletedLevels() {
        if (typeof gameState !== 'undefined' && gameState && gameState.completedLevels) {
            return gameState.completedLevels;
        }
        return {};
    }

    function isEnglish() {
        return typeof gameState !== 'undefined' && gameState && gameState.language === 'en';
    }

    function getZoneOfLevel(lvl) {
        if (typeof getZoneForLevel === 'function') {
            return Math.max(1, Math.min(5, getZoneForLevel(lvl)));
        }
        return Math.max(1, Math.min(5, Math.ceil((lvl || 1) / 10)));
    }

    // 3. Lazy asset probe for poseidon_zone2_v2.webp with instant legacy fallback on error
    function probeZone2Asset() {
        if (state.assetStatus === 'loaded' || state.assetStatus === 'loading' || state.assetStatus === 'error') {
            return;
        }
        if (typeof Image === 'undefined') {
            state.assetStatus = 'loaded';
            return;
        }
        state.assetStatus = 'loading';
        const img = new Image();
        img.onload = function () {
            if (img.naturalWidth > 0) {
                state.assetStatus = 'loaded';
            } else {
                handleAssetFailure();
            }
        };
        img.onerror = function () {
            handleAssetFailure();
        };
        img.src = ZONE2_ASSET_URL;
    }

    function handleAssetFailure() {
        state.assetStatus = 'error';
        teardownV2Dom();
        if (typeof state.legacy.renderWorldMapZone === 'function') {
            const z = state.selectedStage || (typeof currentViewingZone !== 'undefined' ? currentViewingZone : 1);
            state.legacy.renderWorldMapZone(z);
        }
    }

    // 4. DOM structure helpers (idempotent & completely reversible)
    function ensureV2BodyClass(active) {
        if (typeof document === 'undefined' || !document.body) return;
        document.body.classList.toggle('map-v2', !!active);
        const bg2 = document.getElementById('map-bg-layer-2');
        if (bg2) {
            bg2.classList.toggle('map-v2-poseidon-bg', !!active);
            if (!active) {
                bg2.style.backgroundImage = LEGACY_ZONE2_BG;
            }
        }
    }

    function ensureV2TrackStructure() {
        const visualView = document.getElementById('map-visual-view');
        const svgTrail = document.getElementById('map-svg-trail-element');
        const nodesContainer = document.getElementById('map-nodes-container');
        if (!visualView || !svgTrail || !nodesContainer) return null;

        let zoneHeader = document.getElementById('map-v2-zone-header');
        if (!zoneHeader) {
            zoneHeader = document.createElement('section');
            zoneHeader.id = 'map-v2-zone-header';
            zoneHeader.className = 'map-v2-zone-header';
            zoneHeader.setAttribute('aria-live', 'polite');
            visualView.insertBefore(zoneHeader, visualView.firstChild);
        }

        let trackStage = document.getElementById('map-v2-track-stage');
        if (!trackStage) {
            trackStage = document.createElement('div');
            trackStage.id = 'map-v2-track-stage';
            trackStage.className = 'map-v2-track-stage';
            visualView.appendChild(trackStage);
        }

        if (svgTrail.parentElement !== trackStage) {
            trackStage.appendChild(svgTrail);
        }
        if (nodesContainer.parentElement !== trackStage) {
            trackStage.appendChild(nodesContainer);
        }

        attachResizeObserver(trackStage);
        return { visualView, zoneHeader, trackStage, svgTrail, nodesContainer };
    }

    function teardownV2Dom() {
        cancelAutoScroll();
        disconnectResizeObserver();
        ensureV2BodyClass(false);

        const visualView = document.getElementById('map-visual-view');
        const zoneHeader = document.getElementById('map-v2-zone-header');
        const trackStage = document.getElementById('map-v2-track-stage');
        const svgTrail = document.getElementById('map-svg-trail-element');
        const nodesContainer = document.getElementById('map-nodes-container');

        if (visualView && trackStage) {
            if (svgTrail && svgTrail.parentElement === trackStage) {
                visualView.appendChild(svgTrail);
            }
            if (nodesContainer && nodesContainer.parentElement === trackStage) {
                visualView.appendChild(nodesContainer);
            }
            trackStage.remove();
        }
        if (zoneHeader) {
            zoneHeader.remove();
        }
        if (nodesContainer) {
            nodesContainer.style.height = '';
            nodesContainer.style.minHeight = '';
        }
        for (let p = 1; p <= 5; p++) {
            const pBtn = document.getElementById('zone-pill-' + p);
            if (pBtn) {
                pBtn.classList.remove('is-current-zone', 'is-locked-stage');
            }
        }
    }

    // 5. Auto-scroll active level (~40% from top) with instant user-scroll yield
    function cancelAutoScroll() {
        if (state.pendingAutoScrollRaf) {
            cancelAnimationFrame(state.pendingAutoScrollRaf);
            state.pendingAutoScrollRaf = 0;
        }
        if (state.pendingAutoScrollRaf2) {
            cancelAnimationFrame(state.pendingAutoScrollRaf2);
            state.pendingAutoScrollRaf2 = 0;
        }
    }

    function bindUserScrollYield() {
        const scrollEl = document.getElementById('screen-worldmap');
        if (!scrollEl || scrollEl.__mapV2ScrollYieldBound) return;
        scrollEl.__mapV2ScrollYieldBound = true;

        const onUserInteract = function () {
            state.userTookScrollControl = true;
            cancelAutoScroll();
        };

        scrollEl.addEventListener('pointerdown', onUserInteract, { passive: true });
        scrollEl.addEventListener('touchstart', onUserInteract, { passive: true });
        scrollEl.addEventListener('wheel', onUserInteract, { passive: true });
        scrollEl.addEventListener('keydown', function (e) {
            if (e && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'Home' || e.key === 'End' || e.key === ' ')) {
                onUserInteract();
            }
        });
    }

    function scrollActiveLevelIntoView(levelNum, instant) {
        cancelAutoScroll();
        state.userTookScrollControl = false;
        bindUserScrollYield();

        const performScroll = function () {
            if (state.userTookScrollControl) return;
            const scrollEl = document.getElementById('screen-worldmap');
            const nodeEl = document.getElementById('map-node-' + levelNum);
            if (!scrollEl || !nodeEl || nodeEl.style.display === 'none') return;

            const scRect = scrollEl.getBoundingClientRect();
            const nodeRect = nodeEl.getBoundingClientRect();
            if (scRect.height <= 0) return;

            const offsetInZone = (levelNum - 1) % 10;
            let clampedTop = 0;
            if (offsetInZone >= 2) {
                const nodeCenterInScroll = scrollEl.scrollTop + (nodeRect.top - scRect.top) + (nodeRect.height / 2);
                const desiredTop = nodeCenterInScroll - (scrollEl.clientHeight * 0.40);
                const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
                clampedTop = Math.max(0, Math.min(maxScroll, Math.round(desiredTop)));
            }

            if (instant || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                scrollEl.scrollTop = clampedTop;
            } else {
                try {
                    scrollEl.scrollTo({ top: clampedTop, behavior: 'smooth' });
                } catch (_) {
                    scrollEl.scrollTop = clampedTop;
                }
            }
        };

        if (typeof requestAnimationFrame === 'function') {
            state.pendingAutoScrollRaf = requestAnimationFrame(function () {
                state.pendingAutoScrollRaf = 0;
                if (state.userTookScrollControl) return;
                state.pendingAutoScrollRaf2 = requestAnimationFrame(function () {
                    state.pendingAutoScrollRaf2 = 0;
                    performScroll();
                });
            });
        } else {
            performScroll();
        }
    }

    // 6. SVG Path Renderer (synced to exact seal pixel centers & ResizeObserver)
    function drawSvgCurve(svgTrail, trackW, trackH, coords, unlockedInZoneCount) {
        if (!svgTrail || !coords || coords.length < 2) return;
        svgTrail.setAttribute('viewBox', '0 0 ' + trackW + ' ' + trackH);
        svgTrail.setAttribute('preserveAspectRatio', 'none');
        svgTrail.setAttribute('aria-hidden', 'true');

        let fullD = 'M ' + coords[0].x.toFixed(1) + ' ' + coords[0].y.toFixed(1);
        let completedD = fullD;
        const completedSegs = Math.max(0, Math.min(coords.length - 1, unlockedInZoneCount - 1));

        for (let i = 1; i < coords.length; i++) {
            const p = coords[i - 1];
            const c = coords[i];
            const cy1 = p.y + (VERTICAL_STEP * 0.50);
            const cy2 = c.y - (VERTICAL_STEP * 0.50);
            const seg = ' C ' + p.x.toFixed(1) + ' ' + cy1.toFixed(1) + ' ' + c.x.toFixed(1) + ' ' + cy2.toFixed(1) + ' ' + c.x.toFixed(1) + ' ' + c.y.toFixed(1);
            fullD += seg;
            if (i <= completedSegs) {
                completedD += seg;
            }
        }

        svgTrail.innerHTML =
            '<defs>' +
                '<linearGradient id="mapV2GoldGrad" x1="0" y1="0" x2="0" y2="1">' +
                    '<stop offset="0%" stop-color="#ffe7a5"/>' +
                    '<stop offset="50%" stop-color="#ffc455"/>' +
                    '<stop offset="100%" stop-color="#e59c24"/>' +
                '</linearGradient>' +
            '</defs>' +
            '<path d="' + fullD + '" fill="none" stroke="rgba(8, 32, 50, 0.72)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<path d="' + fullD + '" fill="none" stroke="#ffe3a4" stroke-opacity="0.72" stroke-width="4.2" stroke-dasharray="7 7" stroke-linecap="round" stroke-linejoin="round"/>' +
            (completedSegs > 0
                ? '<path d="' + completedD + '" fill="none" stroke="url(#mapV2GoldGrad)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
                : '');
    }

    function repositionSealsAndSvg(trackStage) {
        if (!trackStage || !isV2Active()) return;
        const svgTrail = document.getElementById('map-svg-trail-element');
        const trackW = Math.max(280, Math.min(560, trackStage.clientWidth || Math.min(window.innerWidth || 390, 560)));
        if (Math.abs(trackW - state.lastTrackWidth) < 1) return;
        state.lastTrackWidth = trackW;

        const zoneNum = state.lastZone || 1;
        const startLvl = (zoneNum - 1) * 10 + 1;
        const xPcts = ZONE_X_PCT[zoneNum] || ZONE_X_PCT[2];
        const unlockedLvl = getUnlockedLevel();
        const trackH = TOP_OFFSET + (9 * VERTICAL_STEP) + BOTTOM_PAD;
        const coords = [];

        for (let idx = 0; idx < 10; idx++) {
            const lvl = startLvl + idx;
            const cx = (xPcts[idx] / 100) * trackW;
            const cy = TOP_OFFSET + (idx * VERTICAL_STEP);
            coords.push({ x: cx, y: cy });

            const nodeEl = document.getElementById('map-node-' + lvl);
            if (nodeEl) {
                nodeEl.style.left = cx.toFixed(1) + 'px';
                nodeEl.style.top = cy.toFixed(1) + 'px';
                const labelEl = nodeEl.querySelector('.map-v2-title-label');
                if (labelEl) {
                    applyLabelPlacement(labelEl, xPcts[idx], cx, trackW, lvl === unlockedLvl, lvl % 10 === 0);
                }
            }
        }

        state.lastCoords = coords;
        let unlockedInZoneCount = 0;
        if (unlockedLvl >= startLvl) {
            unlockedInZoneCount = Math.min(10, unlockedLvl - startLvl + 1);
        }
        drawSvgCurve(svgTrail, trackW, trackH, coords, unlockedInZoneCount);
    }

    function attachResizeObserver(trackStage) {
        if (!trackStage || typeof ResizeObserver === 'undefined') return;
        if (state.resizeObserver) return;
        state.resizeObserver = new ResizeObserver(function () {
            if (state.resizeRaf) return;
            state.resizeRaf = requestAnimationFrame(function () {
                state.resizeRaf = 0;
                const el = document.getElementById('map-v2-track-stage');
                if (el && el.clientWidth > 0) {
                    repositionSealsAndSvg(el);
                }
            });
        });
        state.resizeObserver.observe(trackStage);
    }

    function disconnectResizeObserver() {
        if (state.resizeObserver) {
            state.resizeObserver.disconnect();
            state.resizeObserver = null;
        }
        if (state.resizeRaf) {
            cancelAnimationFrame(state.resizeRaf);
            state.resizeRaf = 0;
        }
    }

    function applyLabelPlacement(labelEl, xPct, cx, trackW, isActive, isBoss) {
        const sealRadius = isBoss ? 38 : (isActive ? 34 : 28);
        const gap = 12;
        const padEdge = 8;
        const placeLeft = xPct > 50;

        if (placeLeft) {
            const availW = Math.max(96, Math.floor(cx - sealRadius - gap - padEdge));
            labelEl.style.right = 'calc(100% + ' + gap + 'px)';
            labelEl.style.left = 'auto';
            labelEl.style.width = 'max-content';
            labelEl.style.maxWidth = Math.min(205, availW) + 'px';
            labelEl.style.textAlign = 'right';
        } else {
            const availW = Math.max(96, Math.floor(trackW - cx - sealRadius - gap - padEdge));
            labelEl.style.left = 'calc(100% + ' + gap + 'px)';
            labelEl.style.right = 'auto';
            labelEl.style.width = 'max-content';
            labelEl.style.maxWidth = Math.min(205, availW) + 'px';
            labelEl.style.textAlign = 'left';
        }
    }

    // 7. Enhance the 5-stage selector pills with level ranges & progression vs selection state
    function syncStageSelectorV2(selectedZone) {
        const unlockedLvl = getUnlockedLevel();
        const playerZone = getZoneOfLevel(unlockedLvl);
        const en = isEnglish();
        const namesTr = { 1: '1. Vadi', 2: '2. Fırtına', 3: '3. Yeraltı', 4: '4. Titan', 5: '5. Zirve' };
        const namesEn = { 1: '1. Valley', 2: '2. Storm', 3: '3. Underworld', 4: '4. Titan', 5: '5. Summit' };

        const navWrap = document.getElementById('map-zone-quick-nav');
        const pillsRow = document.getElementById('zone-pills-row');
        if (navWrap) navWrap.style.display = 'block';
        if (pillsRow) pillsRow.style.display = 'grid';

        for (let p = 1; p <= 5; p++) {
            const btn = document.getElementById('zone-pill-' + p);
            if (!btn) continue;
            const stageStart = (p - 1) * 10 + 1;
            const isLockedStage = stageStart > unlockedLvl;
            const isSelected = p === selectedZone;
            const isCurrent = p === playerZone;

            btn.classList.toggle('active', isSelected);
            btn.classList.toggle('is-current-zone', isCurrent);
            btn.classList.toggle('is-locked-stage', isLockedStage);
            btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

            const label = en ? namesEn[p] : namesTr[p];
            const range = STAGE_RANGES[p];
            const lockPrefix = isLockedStage ? '🔒 ' : '';
            btn.innerHTML =
                '<span class="zone-pill-title">' + lockPrefix + label + '</span>' +
                '<span class="zone-pill-range">' + range + '</span>';
            btn.setAttribute(
                'aria-label',
                (en ? 'Stage ' : 'Etap ') + p + ': ' + label + ' (' + range + ')' +
                (isLockedStage ? (en ? ' — Locked (preview only)' : ' — Kilitli (önizleme)') : '')
            );
        }
    }

    // 8. Normal-flow Zone Header Block renderer
    function renderZoneHeaderBlock(zoneHeader, zoneNum) {
        if (!zoneHeader) return;
        const en = isEnglish();
        const zData = (typeof ZONE_DATA !== 'undefined' && ZONE_DATA[zoneNum])
            ? ZONE_DATA[zoneNum]
            : { id: zoneNum, title: 'BÖLGE ' + zoneNum, name: 'Bölge ' + zoneNum, desc: '' };
        const locTitle = (typeof getZoneTitle === 'function') ? getZoneTitle(zoneNum) : zData.title;
        const bLore = (typeof getBiomeLore === 'function') ? getBiomeLore(zoneNum) : null;
        const descText = (en && bLore && bLore.storyText) ? bLore.storyText : (zData.desc || (bLore && bLore.storyText) || '');

        const completedLvl = getCompletedLevels();
        const startLvl = (zoneNum - 1) * 10 + 1;
        const endLvl = zoneNum * 10;
        let zoneStars = 0;
        for (let l = startLvl; l <= endLvl; l++) {
            zoneStars += Math.min(3, Math.max(0, Number(completedLvl[l]) || 0));
        }

        const roman = ROMAN_STAGES[zoneNum] || String(zoneNum);
        const kicker = en
            ? ('STAGE ' + roman + ' · LEVELS ' + STAGE_RANGES[zoneNum])
            : ('ETAP ' + roman + ' · BÖLÜM ' + STAGE_RANGES[zoneNum]);
        const starsLabel = en ? ('★ ' + zoneStars + ' / 30 Stars') : ('★ ' + zoneStars + ' / 30 Yıldız');

        zoneHeader.innerHTML =
            '<div class="map-v2-zone-header-top">' +
                '<span class="map-v2-zone-kicker">' + kicker + '</span>' +
                '<span class="map-v2-zone-stars">' + starsLabel + '</span>' +
            '</div>' +
            '<h2 class="map-v2-zone-title">' + escapeHtml(locTitle) + '</h2>' +
            '<p class="map-v2-zone-desc">' + escapeHtml(descText) + '</p>';
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // 9. Main V2 Map Zone Renderer
    function renderWorldMapZoneV2(zoneNum) {
        zoneNum = Math.max(1, Math.min(5, parseInt(zoneNum, 10) || 1));
        state.selectedStage = zoneNum;
        window.__arkenyaSelectedStage = zoneNum;

        if (!isV2Active()) {
            teardownV2Dom();
            if (typeof state.legacy.renderWorldMapZone === 'function') {
                return state.legacy.renderWorldMapZone(zoneNum);
            }
            return;
        }

        // Lazy probe Zone 2 asset when map opens/renders (triggers instant fallback if missing)
        probeZone2Asset();
        ensureV2BodyClass(true);

        // Keep legacy currentViewingZone synced for compatibility with tabs/drawer/i18n
        if (typeof currentViewingZone !== 'undefined') {
            currentViewingZone = zoneNum;
        }
        window.currentViewingZone = zoneNum;

        const unlockedLvl = getUnlockedLevel();
        const completedLvl = getCompletedLevels();
        const en = isEnglish();
        const startLvl = (zoneNum - 1) * 10 + 1;
        const endLvl = zoneNum * 10;

        if (typeof updateZoneQuickNav === 'function') {
            updateZoneQuickNav(zoneNum);
        }
        syncStageSelectorV2(zoneNum);

        if (typeof updateDynamicZoneBackground === 'function') {
            updateDynamicZoneBackground(startLvl, true);
        }

        // Ensure Zone 2 full-bleed backdrop uses poseidon_zone2_v2.webp
        const screenWorldMap = document.getElementById('screen-worldmap');
        if (screenWorldMap) {
            screenWorldMap.setAttribute('data-zone', String(zoneNum));
            if (zoneNum === 2) {
                screenWorldMap.style.backgroundImage = "url('" + ZONE2_ASSET_URL + "')";
            }
        }

        const parts = ensureV2TrackStructure();
        if (!parts) return;

        renderZoneHeaderBlock(parts.zoneHeader, zoneNum);

        const trackH = TOP_OFFSET + (9 * VERTICAL_STEP) + BOTTOM_PAD;
        parts.trackStage.style.height = trackH + 'px';
        parts.nodesContainer.style.height = trackH + 'px';
        parts.nodesContainer.style.minHeight = trackH + 'px';

        const trackW = Math.max(280, Math.min(560, parts.trackStage.clientWidth || Math.min(window.innerWidth || 390, 560)));
        state.lastTrackWidth = trackW;
        state.lastZone = zoneNum;

        const xPcts = ZONE_X_PCT[zoneNum] || ZONE_X_PCT[2];
        const frag = document.createDocumentFragment();
        const coords = [];

        const lockSvg =
            '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<rect x="5" y="11" width="14" height="10" rx="2"/>' +
                '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>' +
            '</svg>';

        for (let idx = 0; idx < 10; idx++) {
            const lvl = startLvl + idx;
            const isUnlocked = lvl <= unlockedLvl;
            const starsCount = Math.min(3, Math.max(0, Number(completedLvl[lvl]) || 0));
            const isCompleted = starsCount > 0;
            const isBoss = (lvl % 10 === 0);
            const isActive = (lvl === unlockedLvl);

            const lvlData = (typeof LEVEL_DATA !== 'undefined' && LEVEL_DATA[lvl]) ? LEVEL_DATA[lvl] : { title: 'Bölüm ' + lvl };
            const localizedTitle = (typeof getLevelTitle === 'function') ? getLevelTitle(lvl) : (lvlData.title || ('Bölüm ' + lvl));

            const cx = (xPcts[idx] / 100) * trackW;
            const cy = TOP_OFFSET + (idx * VERTICAL_STEP);
            coords.push({ x: cx, y: cy });

            const node = document.createElement('div');
            node.id = 'map-node-' + lvl;
            node.setAttribute('data-level', String(lvl));
            node.setAttribute('role', 'button');
            node.setAttribute('tabindex', '0');

            const statusLabel = isActive
                ? (en ? 'Current active level' : 'Aktif bölüm')
                : (isCompleted
                    ? (en ? ('Completed, ' + starsCount + ' of 3 stars') : ('Tamamlandı, 3 üzerinden ' + starsCount + ' yıldız'))
                    : (isUnlocked
                        ? (en ? 'Unlocked' : 'Açık')
                        : (en ? 'Locked' : 'Kilitli')));
            const bossAria = isBoss ? (en ? ' — Zone Boss' : ' — Bölge Sonu') : '';
            node.setAttribute(
                'aria-label',
                (en ? 'Level ' : 'Bölüm ') + lvl + ': ' + localizedTitle + bossAria + ' — ' + statusLabel
            );

            node.className = [
                'map-node',
                'map-v2-seal',
                'zone-' + zoneNum,
                isBoss ? (isUnlocked ? 'boss is-boss' : 'locked-boss is-boss') : '',
                isUnlocked ? 'unlocked' : 'locked',
                isCompleted ? 'completed' : '',
                isActive ? 'active-target' : ''
            ].filter(Boolean).join(' ');

            node.style.left = cx.toFixed(1) + 'px';
            node.style.top = cy.toFixed(1) + 'px';

            // Boss crown badge
            if (isBoss) {
                const crown = document.createElement('span');
                crown.className = 'map-v2-seal-boss-crown';
                crown.setAttribute('aria-hidden', 'true');
                crown.textContent = en ? 'BOSS' : 'BÖLGE SONU';
                node.appendChild(crown);
            }

            // Seal number
            const numEl = document.createElement('span');
            numEl.className = 'map-v2-seal-num';
            numEl.setAttribute('aria-hidden', 'true');
            numEl.textContent = String(lvl);
            node.appendChild(numEl);

            // Lock badge for locked seals
            if (!isUnlocked) {
                const lockEl = document.createElement('span');
                lockEl.className = 'map-v2-seal-lock';
                lockEl.setAttribute('aria-hidden', 'true');
                lockEl.innerHTML = lockSvg;
                node.appendChild(lockEl);
            }

            // Bottom status chip (stars / Buradasın / Bölge Sonu / Kilitli)
            const chip = document.createElement('span');
            chip.className = 'map-v2-seal-chip' + (isActive ? ' is-active-chip' : (!isUnlocked ? ' is-locked-chip' : ''));
            chip.setAttribute('aria-hidden', 'true');
            if (isActive) {
                chip.textContent = en ? 'You are here' : 'Buradasın';
            } else if (isCompleted) {
                chip.innerHTML = '★'.repeat(starsCount) + '<span class="map-v2-star-empty">' + '★'.repeat(3 - starsCount) + '</span>';
            } else if (isBoss) {
                chip.textContent = en ? 'Zone Boss' : 'Bölge sonu';
            } else if (!isUnlocked) {
                chip.textContent = en ? 'Locked' : 'Kilitli';
            } else {
                chip.textContent = en ? 'Play' : 'Oyna';
            }
            node.appendChild(chip);

            // Full non-truncated level title label on wider side
            const labelEl = document.createElement('div');
            labelEl.className = 'map-node-title-badge map-v2-title-label' + (isActive ? ' is-active' : '') + (!isUnlocked ? ' is-locked' : '');
            labelEl.setAttribute('data-level', String(lvl));
            labelEl.innerHTML = '<span class="map-v2-title-text">' + escapeHtml(localizedTitle) + '</span>';
            applyLabelPlacement(labelEl, xPcts[idx], cx, trackW, isActive, isBoss);
            node.appendChild(labelEl);

            // Preserve existing openLevelPreview(lvl) click & touch handler + keyboard a11y
            const handleOpen = function (e) {
                if (e && e.stopPropagation) e.stopPropagation();
                const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
                if (now - (window.__lastNodeTapTime || 0) < 280) return;
                window.__lastNodeTapTime = now;
                if (typeof openLevelPreview === 'function') {
                    openLevelPreview(lvl);
                }
            };

            let startX = 0;
            let startY = 0;
            let moved = false;

            const onTouchStart = function (e) {
                if (e.touches && e.touches[0]) {
                    startX = e.touches[0].clientX;
                    startY = e.touches[0].clientY;
                    moved = false;
                }
            };
            const onTouchMove = function (e) {
                if (e.touches && e.touches[0]) {
                    if (Math.hypot(e.touches[0].clientX - startX, e.touches[0].clientY - startY) > 10) {
                        moved = true;
                    }
                }
            };
            const onTouchEnd = function (e) {
                if (!moved) {
                    if (e.cancelable) e.preventDefault();
                    handleOpen(e);
                }
            };

            node.addEventListener('touchstart', onTouchStart, { passive: true });
            node.addEventListener('touchmove', onTouchMove, { passive: true });
            node.addEventListener('touchend', onTouchEnd);
            node.onclick = handleOpen;
            node.onkeydown = function (e) {
                if (e && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    handleOpen(e);
                }
            };

            labelEl.addEventListener('touchstart', onTouchStart, { passive: true });
            labelEl.addEventListener('touchmove', onTouchMove, { passive: true });
            labelEl.addEventListener('touchend', onTouchEnd);
            labelEl.onclick = handleOpen;

            frag.appendChild(node);
        }

        // Preserve hidden DOM stubs for levels outside current zone (compat with legacy queries)
        for (let k = 1; k <= 50; k++) {
            if (k < startLvl || k > endLvl) {
                const stub = document.createElement('div');
                stub.className = 'map-node locked';
                stub.id = 'map-node-' + k;
                stub.setAttribute('data-level', String(k));
                stub.style.display = 'none';
                stub.onclick = function () {
                    if (typeof openLevelPreview === 'function') openLevelPreview(k);
                };
                frag.appendChild(stub);
            }
        }

        // Preserve zone anchors for test/compat
        for (let a = 1; a <= 5; a++) {
            const anchor = document.createElement('div');
            anchor.id = 'zone-anchor-' + a;
            anchor.style.position = 'absolute';
            anchor.style.top = '0px';
            anchor.style.display = (a === zoneNum) ? 'block' : 'none';
            frag.appendChild(anchor);
        }

        parts.nodesContainer.innerHTML = '';
        parts.nodesContainer.appendChild(frag);

        state.lastCoords = coords;
        let unlockedInZoneCount = 0;
        if (unlockedLvl >= startLvl) {
            unlockedInZoneCount = Math.min(10, unlockedLvl - startLvl + 1);
        }
        drawSvgCurve(parts.svgTrail, trackW, trackH, coords, unlockedInZoneCount);

        // Preserve "Etaplar & Geçmiş" stage cards in sync
        if (typeof renderWoodenStageCards === 'function') {
            renderWoodenStageCards(true, zoneNum);
        }
    }

    // 10. Wrap legacy entry points cleanly
    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        // Capture legacy originals
        state.legacy.renderWorldMapZone = window.renderWorldMapZone;
        state.legacy.openWorldMap = window.openWorldMap;
        state.legacy.jumpToZone = window.jumpToZone;
        state.legacy.focusLevelOnMap = window.focusLevelOnMap;
        state.legacy.updateZoneQuickNav = window.updateZoneQuickNav;
        state.legacy.setMapTab = window.setMapTab;

        window.renderWorldMapZone = function (zoneNum) {
            if (isV2Active()) {
                return renderWorldMapZoneV2(zoneNum);
            }
            teardownV2Dom();
            return state.legacy.renderWorldMapZone ? state.legacy.renderWorldMapZone(zoneNum) : undefined;
        };

        window.updateZoneQuickNav = function (zoneNum) {
            const res = state.legacy.updateZoneQuickNav ? state.legacy.updateZoneQuickNav(zoneNum) : undefined;
            if (isV2Active()) {
                syncStageSelectorV2(Math.max(1, Math.min(5, parseInt(zoneNum, 10) || 1)));
            }
            return res;
        };

        window.jumpToZone = function (zoneNum) {
            if (!isV2Active()) {
                return state.legacy.jumpToZone ? state.legacy.jumpToZone(zoneNum) : undefined;
            }
            zoneNum = Math.max(1, Math.min(5, parseInt(zoneNum, 10) || 1));
            // UI inspection ONLY — never mutates gameState.unlockedLevel
            state.selectedStage = zoneNum;
            window.__arkenyaSelectedStage = zoneNum;
            if (typeof currentViewingZone !== 'undefined') currentViewingZone = zoneNum;
            window.currentViewingZone = zoneNum;

            renderWorldMapZoneV2(zoneNum);

            const unlockedLvl = getUnlockedLevel();
            const activeZone = getZoneOfLevel(unlockedLvl);
            const screenWorldMap = document.getElementById('screen-worldmap');
            if (zoneNum === activeZone && (typeof currentMapTab === 'undefined' || currentMapTab === 'visual')) {
                scrollActiveLevelIntoView(unlockedLvl, false);
            } else if (screenWorldMap) {
                cancelAutoScroll();
                screenWorldMap.scrollTop = 0;
            }
        };

        window.focusLevelOnMap = function (levelNum, openPreviewModal) {
            if (!isV2Active()) {
                return state.legacy.focusLevelOnMap ? state.legacy.focusLevelOnMap(levelNum, openPreviewModal) : undefined;
            }
            levelNum = Math.max(1, Math.min(50, parseInt(levelNum, 10) || 1));
            const zone = getZoneOfLevel(levelNum);
            state.selectedStage = zone;
            window.__arkenyaSelectedStage = zone;
            renderWorldMapZoneV2(zone);
            scrollActiveLevelIntoView(levelNum, false);

            if (openPreviewModal && typeof openLevelPreview === 'function') {
                openLevelPreview(levelNum);
            }
        };

        window.openWorldMap = function (autoOpenPreview, forceActiveZone) {
            if (!isV2Active()) {
                teardownV2Dom();
                return state.legacy.openWorldMap ? state.legacy.openWorldMap(autoOpenPreview, forceActiveZone) : undefined;
            }
            if (typeof showScreen === 'function') {
                showScreen('screen-worldmap');
            }
            const tab = (typeof currentMapTab !== 'undefined' && currentMapTab) ? currentMapTab : 'visual';
            if (typeof setMapTab === 'function') {
                setMapTab(tab, true);
            }

            const unlockedLvl = getUnlockedLevel();
            const activeZone = getZoneOfLevel(unlockedLvl);
            // Always focus the player's active progression zone on initial open & return from level
            state.selectedStage = activeZone;
            window.__arkenyaSelectedStage = activeZone;
            if (typeof currentViewingZone !== 'undefined') currentViewingZone = activeZone;
            window.currentViewingZone = activeZone;

            renderWorldMapZoneV2(activeZone);

            if (tab === 'visual') {
                scrollActiveLevelIntoView(unlockedLvl, true);
            }

            if (autoOpenPreview && typeof openLevelPreview === 'function') {
                openLevelPreview(unlockedLvl);
            }
        };

        window.setMapTab = function (tabMode, skipAutoFocus) {
            const res = state.legacy.setMapTab ? state.legacy.setMapTab(tabMode, skipAutoFocus) : undefined;
            if (isV2Active()) {
                syncStageSelectorV2(state.selectedStage || getZoneOfLevel(getUnlockedLevel()));
                if (tabMode === 'visual' && !skipAutoFocus) {
                    const unlockedLvl = getUnlockedLevel();
                    if (state.selectedStage === getZoneOfLevel(unlockedLvl)) {
                        scrollActiveLevelIntoView(unlockedLvl, false);
                    }
                }
            }
            return res;
        };

        // Also update SVG/labels on window resize when world map is active
        window.addEventListener('resize', function () {
            if (!isV2Active()) return;
            if (typeof currentActiveScreen !== 'undefined' && currentActiveScreen !== 'screen-worldmap') return;
            const trackStage = document.getElementById('map-v2-track-stage');
            if (trackStage) {
                repositionSealsAndSvg(trackStage);
            }
        });
    }

    // 11. Public runtime toggle API
    window.setArkenyaMapV2 = function (enabled, persist) {
        const next = !!enabled;
        window.ARKENYA_FLAGS.mapVisualV2 = next;
        if (next && state.assetStatus === 'error') {
            // Allow retry if explicitly re-enabled
            state.assetStatus = 'idle';
        }
        if (persist === true) {
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(LS_FLAG_KEY, next ? 'true' : 'false');
                }
            } catch (_) {}
        }

        const isOnMap = (typeof currentActiveScreen !== 'undefined' && currentActiveScreen === 'screen-worldmap') ||
            !!(document.getElementById('screen-worldmap') && document.getElementById('screen-worldmap').classList.contains('active'));

        if (next) {
            ensureV2BodyClass(true);
            if (isOnMap) {
                const z = state.selectedStage || getZoneOfLevel(getUnlockedLevel());
                renderWorldMapZoneV2(z);
                if (z === getZoneOfLevel(getUnlockedLevel())) {
                    scrollActiveLevelIntoView(getUnlockedLevel(), true);
                }
            }
        } else {
            teardownV2Dom();
            if (isOnMap && typeof state.legacy.renderWorldMapZone === 'function') {
                const z = state.selectedStage || (typeof currentViewingZone !== 'undefined' ? currentViewingZone : 1);
                state.legacy.renderWorldMapZone(z);
            }
        }
        return next;
    };

    // Expose read-only diagnostics for automated verification
    window.ArkenyaMapV2 = {
        isActive: isV2Active,
        getSelectedStage: function () { return state.selectedStage; },
        getAssetStatus: function () { return state.assetStatus; },
        getZoneXCenters: function (z) { return (ZONE_X_PCT[z] || ZONE_X_PCT[2]).slice(); },
        getVerticalStep: function () { return VERTICAL_STEP; },
        simulateAssetError: handleAssetFailure
    };

    // Install immediately (script is loaded at bottom of <body> after inline map functions)
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installHooks);
    } else {
        installHooks();
    }
})();
