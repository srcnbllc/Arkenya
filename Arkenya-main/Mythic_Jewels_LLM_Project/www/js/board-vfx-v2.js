/* ============================================================================
 * ARKENYA — Change 2: Board Visual V2 Controller & Read-Only Canvas VFX Engine
 *
 * Strict Guarantees:
 * - Zero motor mutation: NEVER touches GEM_TYPES, gridData, specialGrid,
 *   gameScore, gameMoves, gameGauge, localStorage, RNG, haptics, or timers.
 * - Independent feature flag: window.ARKENYA_FLAGS.boardVisualV2 +
 *   window.setArkenyaBoardV2(bool). Activates body.board-v2 ONLY after
 *   Assets/Art/gems_atlas_3x3_v2.webp loads cleanly; falls back on error/off.
 * - Single ResizeObserver on #game-grid caching window.__boardMetrics and
 *   sizing the sibling #board-vfx-canvas — zero per-cell layout reads in rAF.
 * - Read-only Efekt bridge: window.ArkenyaBoardVFX.emit(efekt) &
 *   window.emitBoardEfekt(efekt).
 * ============================================================================ */
(function () {
    'use strict';

    // 1. Independent Feature Flags (non-destructive merge)
    window.ARKENYA_FLAGS = Object.assign(
        { mapVisualV2: true, boardVisualV2: true },
        window.ARKENYA_FLAGS || {}
    );

    const ATLAS_SRC = 'Assets/Art/gems_atlas_3x3_v2.webp';
    const ATLAS_LEFT = Object.freeze([0, 419, 834]);
    const ATLAS_TOP = Object.freeze([0, 418, 832]);
    const ATLAS_CROP = 414;

    // Decoupled visual mapping (NEVER mutates motor GEM_TYPES)
    const ATLAS_SLOTS = Object.freeze({
        blue:       Object.freeze({ col: 0, row: 0, left: 0,   top: 0,   sw: 414, sh: 414 }),
        yellow:     Object.freeze({ col: 1, row: 0, left: 419, top: 0,   sw: 414, sh: 414 }),
        red:        Object.freeze({ col: 2, row: 0, left: 834, top: 0,   sw: 414, sh: 414 }),
        green:      Object.freeze({ col: 0, row: 1, left: 0,   top: 418, sw: 414, sh: 414 }),
        purple:     Object.freeze({ col: 1, row: 1, left: 419, top: 418, sw: 414, sh: 414 }),
        color_bomb: Object.freeze({ col: 2, row: 1, left: 834, top: 418, sw: 414, sh: 414 }),
        line_h:     Object.freeze({ col: 0, row: 2, left: 0,   top: 832, sw: 414, sh: 414 }),
        line_v:     Object.freeze({ col: 1, row: 2, left: 419, top: 832, sw: 414, sh: 414 }),
        bomb:       Object.freeze({ col: 2, row: 2, left: 834, top: 832, sw: 414, sh: 414 })
    });

    const GEM_COLORS = Object.freeze({
        blue:   '#32b4ff',
        yellow: '#ffe242',
        red:    '#ff4f4a',
        green:  '#33ef93',
        purple: '#d287ff'
    });

    // Runtime state
    let atlasImg = null;
    let atlasReady = false;
    let atlasFailed = false;
    let atlasLoading = false;

    let canvasEl = null;
    let ctx = null;
    let gridObserver = null;
    let mounted = false;

    let rafId = 0;
    let activeEffects = [];
    let currentTurnId = null;

    // Cached board metrics (single ResizeObserver updates this; zero layout reads in rAF)
    window.__boardMetrics = window.__boardMetrics || {
        width: 352,
        height: 352,
        padding: 5,
        gap: 2,
        cellStep: 42.75,
        cellSize: 40.75,
        dpr: Math.min(window.devicePixelRatio || 1, 2)
    };

    function isReducedMotion() {
        try {
            if (document.body && document.body.classList.contains('reduce-motion')) return true;
            if (typeof window.gameState !== 'undefined' && window.gameState && window.gameState.reduceMotion) return true;
            if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
        } catch (_) {}
        return false;
    }

    function isBoardV2Active() {
        return !!(
            window.ARKENYA_FLAGS &&
            window.ARKENYA_FLAGS.boardVisualV2 &&
            atlasReady &&
            !atlasFailed &&
            document.body &&
            document.body.classList.contains('board-v2')
        );
    }

    // ------------------------------------------------------------------------
    // 2. ATLAS PRELOAD & SAFE TOGGLE
    // ------------------------------------------------------------------------
    function syncBodyClass() {
        if (!document.body) return;
        const shouldActivate = !!(window.ARKENYA_FLAGS.boardVisualV2 && atlasReady && !atlasFailed);
        if (shouldActivate) {
            document.body.classList.add('board-v2');
            ensureMounted();
            updateResponsiveBoardSize();
            measureGridMetrics();
        } else {
            document.body.classList.remove('board-v2');
            clearEffects();
        }
    }

    function preloadAtlas() {
        if (atlasReady || atlasLoading) return;
        atlasLoading = true;
        atlasFailed = false;

        try {
            const img = new Image();
            img.decoding = 'async';
            img.onload = function () {
                atlasLoading = false;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    atlasImg = img;
                    atlasReady = true;
                    atlasFailed = false;
                    syncBodyClass();
                } else {
                    atlasFailed = true;
                    syncBodyClass();
                }
            };
            img.onerror = function () {
                atlasLoading = false;
                atlasReady = false;
                atlasFailed = true;
                syncBodyClass();
            };
            img.src = ATLAS_SRC;
        } catch (_) {
            atlasLoading = false;
            atlasReady = false;
            atlasFailed = true;
            syncBodyClass();
        }
    }

    window.setArkenyaBoardV2 = function setArkenyaBoardV2(enabled) {
        window.ARKENYA_FLAGS.boardVisualV2 = !!enabled;
        if (window.ARKENYA_FLAGS.boardVisualV2 && !atlasReady && !atlasLoading) {
            atlasFailed = false;
            preloadAtlas();
        } else {
            syncBodyClass();
        }
        return isBoardV2Active();
    };

    // ------------------------------------------------------------------------
    // 3. RESPONSIVE 8x8 SQUARE SIZING & SINGLE RESIZEOBSERVER
    // ------------------------------------------------------------------------
    function updateResponsiveBoardSize() {
        if (!document.body || !document.body.classList.contains('board-v2')) return;
        const screen = document.getElementById('screen-gameplay');
        const wrapper = document.querySelector('#screen-gameplay .grid-area-wrapper');
        if (!screen || !wrapper) return;

        const vw = window.innerWidth || document.documentElement.clientWidth || 360;
        const vh = window.innerHeight || document.documentElement.clientHeight || 640;
        const isLandscape = vw > vh && vh <= 620;

        let availW;
        let availH;

        if (isLandscape) {
            // In landscape, left HUD (~130px) + right dock (~145px) flank the center altar
            availW = Math.max(180, vw - 300);
            availH = Math.max(180, vh - 68);
        } else {
            // Portrait / desktop: measure top header & bottom dock if visible, else safe defaults
            const headerEl = screen.querySelector('.game-header-bar, .gameplay-top-bar');
            const dockEl = screen.querySelector('.gameplay-bottom-dock');
            const bossEl = document.getElementById('boss-hud-banner');
            const pedEl = wrapper.querySelector('.mythic-altar-pediment');
            const plinthEl = wrapper.querySelector('.mythic-altar-plinth');

            const headerH = (headerEl && headerEl.offsetHeight) ? headerEl.offsetHeight : 68;
            const dockH = (dockEl && dockEl.offsetHeight) ? dockEl.offsetHeight : 92;
            const bossH = (bossEl && bossEl.offsetHeight && bossEl.style.display !== 'none') ? bossEl.offsetHeight + 8 : 0;
            const stripsH = ((pedEl && pedEl.offsetHeight) || 24) + ((plinthEl && plinthEl.offsetHeight) || 22);

            availW = Math.max(220, vw - 20);
            availH = Math.max(220, vh - headerH - dockH - bossH - stripsH - 28);
        }

        const squareSize = Math.floor(Math.max(200, Math.min(560, availW, availH)));
        wrapper.style.setProperty('--board-v2-size', squareSize + 'px');
    }

    function measureGridMetrics() {
        const gridEl = document.getElementById('game-grid');
        if (!gridEl) return window.__boardMetrics;

        const rect = gridEl.getBoundingClientRect();
        const width = rect.width || gridEl.clientWidth || 0;
        const height = rect.height || gridEl.clientHeight || 0;
        if (width <= 0 || height <= 0) return window.__boardMetrics;

        let padding = 5;
        let gap = 2;
        try {
            const cs = window.getComputedStyle(gridEl);
            const p = parseFloat(cs.paddingLeft);
            const g = parseFloat(cs.columnGap || cs.gap);
            if (isFinite(p)) padding = p;
            if (isFinite(g)) gap = g;
        } catch (_) {}

        const borderL = gridEl.clientLeft || 2;
        const innerW = Math.max(8, width - (borderL * 2) - (padding * 2));
        const cellSize = (innerW - (gap * 7)) / 8;
        const cellStep = cellSize + gap;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        window.__boardMetrics = {
            width: width,
            height: height,
            border: borderL,
            padding: padding,
            gap: gap,
            cellSize: cellSize,
            cellStep: cellStep,
            dpr: dpr
        };

        syncCanvasBackingStore(width, height, dpr);
        return window.__boardMetrics;
    }

    function syncCanvasBackingStore(width, height, dpr) {
        if (!canvasEl) return;
        const targetW = Math.max(1, Math.round(width * dpr));
        const targetH = Math.max(1, Math.round(height * dpr));
        if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
            canvasEl.width = targetW;
            canvasEl.height = targetH;
        }
    }

    function ensureMounted() {
        const anchor = document.querySelector('.grid-mount-anchor');
        const gridEl = document.getElementById('game-grid');
        if (!anchor || !gridEl) return false;

        // Mount <canvas id="board-vfx-canvas"> as sibling of #game-grid (NEVER inside #game-grid)
        canvasEl = document.getElementById('board-vfx-canvas');
        if (!canvasEl) {
            canvasEl = document.createElement('canvas');
            canvasEl.id = 'board-vfx-canvas';
            canvasEl.className = 'board-vfx-canvas';
            canvasEl.setAttribute('aria-hidden', 'true');
            anchor.appendChild(canvasEl);
        }

        if (!ctx && canvasEl && canvasEl.getContext) {
            try {
                ctx = canvasEl.getContext('2d', { alpha: true });
            } catch (_) {
                ctx = null;
            }
        }

        if (!gridObserver && typeof ResizeObserver !== 'undefined') {
            gridObserver = new ResizeObserver(function () {
                clearEffects();
                measureGridMetrics();
            });
            gridObserver.observe(gridEl);
        }

        mounted = true;
        return true;
    }

    // ------------------------------------------------------------------------
    // 4. READ-ONLY EFEKT NORMALIZATION & QUEUE MANAGEMENT
    // ------------------------------------------------------------------------
    function toCellCoord(item) {
        if (item == null) return null;
        if (typeof item === 'number' && item >= 0 && item < 64) {
            return { r: Math.floor(item / 8), c: item % 8, idx: item };
        }
        if (typeof item === 'object' && typeof item.r === 'number' && typeof item.c === 'number') {
            const r = item.r | 0;
            const c = item.c | 0;
            if (r < 0 || r > 7 || c < 0 || c > 7) return null;
            return {
                r: r,
                c: c,
                idx: r * 8 + c,
                color: typeof item.color === 'string' ? item.color : (typeof item.gemType === 'string' ? item.gemType : null),
                special: typeof item.special === 'string' ? item.special : null,
                extra: !!item.extra
            };
        }
        return null;
    }

    function cloneCoordList(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        for (let i = 0; i < list.length; i++) {
            const p = toCellCoord(list[i]);
            if (p) out.push(p);
        }
        return out;
    }

    function cloneWaves(dalgalar) {
        if (!Array.isArray(dalgalar)) return [];
        const out = [];
        for (let i = 0; i < dalgalar.length; i++) {
            const w = dalgalar[i];
            if (!w || typeof w !== 'object') continue;
            out.push({
                kind: typeof w.kind === 'string' ? w.kind : 'match',
                r: typeof w.r === 'number' ? (w.r | 0) : null,
                c: typeof w.c === 'number' ? (w.c | 0) : null,
                dir: typeof w.dir === 'string' ? w.dir : null,
                radius: typeof w.radius === 'number' ? w.radius : 1,
                delayMs: typeof w.delayMs === 'number' ? Math.max(0, w.delayMs) : 0,
                color: typeof w.color === 'string' ? w.color : null,
                extra: !!w.extra,
                cells: cloneCoordList(w.cells)
            });
        }
        return out;
    }

    function clearEffects() {
        activeEffects.length = 0;
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        if (ctx && canvasEl) {
            try {
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
            } catch (_) {}
        }
    }

    function emit(efekt) {
        try {
            if (!isBoardV2Active()) return;
            if (!efekt || typeof efekt !== 'object') return;
            if (!mounted) ensureMounted();
            if (!ctx || !canvasEl) return;

            const now = performance.now();
            const tur = (efekt.tur !== undefined && efekt.tur !== null) ? efekt.tur : currentTurnId;

            // Cancel stale effects when a new turn begins
            if (tur !== null && currentTurnId !== null && tur !== currentTurnId) {
                activeEffects.length = 0;
            }
            currentTurnId = tur;

            // Ensure metrics are fresh if canvas hasn't been sized yet
            if (!window.__boardMetrics || window.__boardMetrics.width <= 0 || canvasEl.width <= 1) {
                measureGridMetrics();
            }

            const bitisMs = (typeof efekt.bitisMs === 'number' && efekt.bitisMs > now)
                ? Math.min(efekt.bitisMs, now + 900)
                : (now + (efekt.kaynak === 'dual' ? 260 : 220));
            const durationMs = Math.max(120, bitisMs - now);

            // Deep read-only snapshot copy (zero live refs)
            const snapshot = {
                tur: tur,
                kaynak: (efekt.kaynak === 'direct' || efekt.kaynak === 'chain' || efekt.kaynak === 'dual') ? efekt.kaynak : 'match',
                merkez: toCellCoord(efekt.merkez),
                hedefler: cloneCoordList(efekt.hedefler),
                silinenler: cloneCoordList(efekt.silinenler),
                olusanlar: cloneCoordList(efekt.olusanlar),
                dalgalar: cloneWaves(efekt.dalgalar),
                startMs: now,
                bitisMs: bitisMs,
                durationMs: durationMs
            };

            // Cap concurrent effects to protect low-memory mobile WebViews
            if (activeEffects.length >= 8) {
                activeEffects.shift();
            }
            activeEffects.push(snapshot);

            if (!rafId) {
                rafId = requestAnimationFrame(renderFrame);
            }
        } catch (_) {
            // Never block or disrupt motor flow on VFX error
            clearEffects();
        }
    }

    // ------------------------------------------------------------------------
    // 5. CANVAS VFX PRIMITIVES (from Arkenya_Gorsel_Kilavuz.html)
    // ------------------------------------------------------------------------
    function cellCenterX(c, m) {
        return m.border + m.padding + c * m.cellStep + m.cellSize * 0.5;
    }

    function cellCenterY(r, m) {
        return m.border + m.padding + r * m.cellStep + m.cellSize * 0.5;
    }

    function drawFlashLine(g, x1, y1, x2, y2, color, baseW) {
        g.save();
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);

        g.lineWidth = baseW * 3.0;
        g.strokeStyle = color + '55';
        g.stroke();

        g.lineWidth = baseW * 1.5;
        g.strokeStyle = color;
        g.stroke();

        g.lineWidth = baseW * 0.53;
        g.strokeStyle = '#fffde5';
        g.stroke();
        g.restore();
    }

    function drawRing(g, x, y, r, color, lineW) {
        if (r <= 0.5) return;
        g.save();
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.strokeStyle = color;
        g.lineWidth = lineW;
        g.stroke();
        g.restore();
    }

    function drawBeam(g, r, c, vertical, p, m) {
        const e = Math.min(1, p * 3 + 0.08);
        const w = Math.max(3, m.cellSize * 0.085);
        if (vertical) {
            const x = cellCenterX(c, m);
            const cy = cellCenterY(r, m);
            const topY = cy * (1 - e);
            const botY = cy + (m.height - cy) * e;
            drawFlashLine(g, x, topY, x, botY, '#54efff', w);
        } else {
            const cx = cellCenterX(c, m);
            const y = cellCenterY(r, m);
            const leftX = cx * (1 - e);
            const rightX = cx + (m.width - cx) * e;
            drawFlashLine(g, leftX, y, rightX, y, '#54efff', w);
        }
    }

    function drawBombBox(g, r, c, radiusCells, p, m) {
        const cx = cellCenterX(c, m);
        const cy = cellCenterY(r, m);
        const half = (radiusCells + 0.45) * m.cellStep * Math.min(1, 0.25 + p * 1.85);
        const outerW = Math.max(4, m.cellSize * 0.115);
        const innerW = Math.max(1.8, m.cellSize * 0.04);

        g.save();
        g.strokeStyle = '#ff9929';
        g.lineWidth = outerW;
        g.strokeRect(cx - half, cy - half, half * 2, half * 2);

        g.strokeStyle = '#fff2a5';
        g.lineWidth = innerW;
        g.strokeRect(cx - half, cy - half, half * 2, half * 2);
        g.restore();
    }

    function drawAtlasSprite(g, key, x, y, d) {
        if (!atlasReady || !atlasImg) return;
        const slot = ATLAS_SLOTS[key];
        if (!slot) return;
        g.drawImage(atlasImg, slot.left, slot.top, slot.sw, slot.sh, x - d * 0.5, y - d * 0.5, d, d);
    }

    function drawSparks(g, centers, p, m) {
        const capped = centers.slice(0, 5);
        const baseW = Math.max(1.5, m.cellSize * 0.04);
        const maxR = m.cellSize * 0.58;
        const len = m.cellSize * 0.13;
        for (let i = 0; i < capped.length; i++) {
            const cx = cellCenterX(capped[i].c, m);
            const cy = cellCenterY(capped[i].r, m);
            for (let j = 0; j < 9; j++) {
                const ang = j * 2.4;
                const rad = p * (maxR + (j % 4) * (m.cellSize * 0.12));
                const ax = cx + rad * Math.cos(ang);
                const ay = cy + rad * Math.sin(ang);
                drawFlashLine(g, ax, ay, ax + len * Math.cos(ang), ay + len * Math.sin(ang), '#ffc65d', baseW);
            }
        }
    }

    function drawCellHighlights(g, cells, alpha, m, reduced) {
        const half = m.cellSize * 0.48;
        const lineW = Math.max(1.5, m.cellSize * 0.04);
        g.save();
        g.globalAlpha = alpha;
        for (let i = 0; i < cells.length; i++) {
            const p = cells[i];
            const cx = cellCenterX(p.c, m);
            const cy = cellCenterY(p.r, m);
            const isExtra = !!p.extra;
            g.fillStyle = isExtra ? 'rgba(168, 73, 171, 0.52)' : 'rgba(129, 96, 45, 0.45)';
            g.fillRect(cx - half, cy - half, half * 2, half * 2);
            g.strokeStyle = isExtra ? '#e879f9' : (reduced ? '#ffcd66' : '#fff8ab');
            g.lineWidth = lineW;
            g.strokeRect(cx - half, cy - half, half * 2, half * 2);
        }
        g.restore();
    }

    function renderSingleEffect(g, fx, now, m, reduced) {
        const elapsed = now - fx.startMs;
        const t = Math.max(0, Math.min(1, elapsed / fx.durationMs));
        const fade = t < 0.78 ? 1 : Math.max(0, 1 - (t - 0.78) / 0.22);

        const highlightTargets = fx.hedefler.length > 0 ? fx.hedefler : fx.silinenler;
        if (highlightTargets.length > 0) {
            drawCellHighlights(g, highlightTargets, fade * (reduced ? 0.9 : 0.85), m, reduced);
        }

        // Reduced motion: crisp outlines + end state only (no moving beams/rings/sparks)
        if (reduced) {
            if (fx.olusanlar.length > 0) {
                g.save();
                g.globalAlpha = fade;
                for (let i = 0; i < fx.olusanlar.length; i++) {
                    const sp = fx.olusanlar[i];
                    const cx = cellCenterX(sp.c, m);
                    const cy = cellCenterY(sp.r, m);
                    drawAtlasSprite(g, sp.special || sp.color, cx, cy, m.cellSize * 0.9);
                }
                g.restore();
            }
            return;
        }

        const origin = fx.merkez || highlightTargets[0] || { r: 3, c: 3 };
        const ox = cellCenterX(origin.c, m);
        const oy = cellCenterY(origin.r, m);

        g.save();
        g.globalAlpha = fade;

        // 1. Match birth convergence & special creation glow
        if (fx.kaynak === 'match' && fx.olusanlar.length > 0) {
            const birthW = Math.max(2.2, m.cellSize * 0.055);
            for (let i = 0; i < fx.olusanlar.length; i++) {
                const sp = fx.olusanlar[i];
                const sx = cellCenterX(sp.c, m);
                const sy = cellCenterY(sp.r, m);
                const colHex = GEM_COLORS[sp.color] || '#ffe242';
                for (let j = 0; j < Math.min(highlightTargets.length, 12); j++) {
                    const hp = highlightTargets[j];
                    drawFlashLine(g, cellCenterX(hp.c, m), cellCenterY(hp.r, m), sx, sy, colHex, birthW);
                }
                if (t > 0.28) {
                    const d = Math.min(m.cellSize * 0.92, m.cellSize * (0.4 + t * 0.9));
                    drawAtlasSprite(g, sp.special || sp.color, sx, sy, d);
                }
            }
        }

        // 2. Waves (line_h, line_v, bomb, color_bomb, dual combos, BFS chain steps)
        const sparkCenters = [];
        for (let i = 0; i < fx.dalgalar.length; i++) {
            const w = fx.dalgalar[i];
            if (elapsed < w.delayMs) continue;
            const wp = Math.max(0, Math.min(1, (elapsed - w.delayMs) / Math.max(90, fx.durationMs - w.delayMs)));
            const wr = (w.r !== null) ? w.r : origin.r;
            const wc = (w.c !== null) ? w.c : origin.c;

            if (w.kind === 'line_h') {
                drawBeam(g, wr, wc, false, wp, m);
                sparkCenters.push({ r: wr, c: wc });
            } else if (w.kind === 'line_v') {
                drawBeam(g, wr, wc, true, wp, m);
                sparkCenters.push({ r: wr, c: wc });
            } else if (w.kind === 'line_cross') {
                drawBeam(g, wr, wc, false, wp, m);
                drawBeam(g, wr, wc, true, wp, m);
                sparkCenters.push({ r: wr, c: wc });
            } else if (w.kind === 'wide_cross') {
                drawBeam(g, wr, wc, false, wp, m);
                drawBeam(g, wr, wc, true, wp, m);
                if (wr - 1 >= 0) drawBeam(g, wr - 1, wc, false, wp, m);
                if (wr + 1 <= 7) drawBeam(g, wr + 1, wc, false, wp, m);
                if (wc - 1 >= 0) drawBeam(g, wr, wc - 1, true, wp, m);
                if (wc + 1 <= 7) drawBeam(g, wr, wc + 1, true, wp, m);
                sparkCenters.push({ r: wr, c: wc });
            } else if (w.kind === 'bomb' || w.kind === 'mega_bomb') {
                const rad = (w.kind === 'mega_bomb') ? 2 : (w.radius || 1);
                drawBombBox(g, wr, wc, rad, wp, m);
                sparkCenters.push({ r: wr, c: wc });
            } else if (w.kind === 'color_rays') {
                const rayW = Math.max(1.6, m.cellSize * 0.032);
                const targets = w.cells.length > 0 ? w.cells : highlightTargets;
                const wx = cellCenterX(wc, m);
                const wy = cellCenterY(wr, m);
                for (let j = 0; j < targets.length; j++) {
                    const tp = targets[j];
                    const rayCol = tp.extra ? '#a849ab' : '#90ffdc';
                    drawFlashLine(g, wx, wy, cellCenterX(tp.c, m), cellCenterY(tp.r, m), rayCol, rayW);
                    if (j < 5) sparkCenters.push(tp);
                }
            } else if (w.kind === 'bomb_storm') {
                const targets = w.cells.length > 0 ? w.cells : highlightTargets;
                const rayW = Math.max(1.5, m.cellSize * 0.028);
                for (let j = 0; j < targets.length; j++) {
                    const tp = targets[j];
                    drawFlashLine(g, ox, oy, cellCenterX(tp.c, m), cellCenterY(tp.r, m), '#90ffdc', rayW);
                    drawBombBox(g, tp.r, tp.c, 1, wp, m);
                    if (j < 5) sparkCenters.push(tp);
                }
            } else if (w.kind === 'lightning_rain') {
                const targets = w.cells.length > 0 ? w.cells : highlightTargets;
                const rayW = Math.max(1.5, m.cellSize * 0.028);
                for (let j = 0; j < targets.length; j++) {
                    const tp = targets[j];
                    drawFlashLine(g, ox, oy, cellCenterX(tp.c, m), cellCenterY(tp.r, m), '#90ffdc', rayW);
                    drawBeam(g, tp.r, tp.c, (j % 2) === 1, wp, m);
                    if (j < 5) sparkCenters.push(tp);
                }
            } else if (w.kind === 'olympus_apocalypse') {
                // 3 expanding rings without full-screen white flash
                const ringColors = ['#d088ff', '#ffda65', '#8afeff'];
                const ringW = Math.max(3.5, m.cellSize * 0.095);
                const maxRadius = m.width * 0.88;
                const gapR = m.width * 0.10;
                for (let a = 0; a < 3; a++) {
                    const rr = Math.max(1, wp * maxRadius - a * gapR);
                    drawRing(g, ox, oy, rr, ringColors[a], ringW);
                }
                sparkCenters.push({ r: wr, c: wc });
            }
        }

        // 3. Crisp sparks (capped at 5 centers)
        if (sparkCenters.length === 0 && highlightTargets.length > 0) {
            sparkCenters.push(origin);
        }
        if (sparkCenters.length > 0) {
            drawSparks(g, sparkCenters, t, m);
        }

        g.restore();
    }

    function renderFrame(now) {
        rafId = 0;
        try {
            if (!isBoardV2Active() || !ctx || !canvasEl) {
                clearEffects();
                return;
            }

            const m = window.__boardMetrics;
            if (!m || m.width <= 0 || m.height <= 0) {
                clearEffects();
                return;
            }

            // Prune expired effects
            let writeIdx = 0;
            for (let i = 0; i < activeEffects.length; i++) {
                if (now <= activeEffects[i].bitisMs) {
                    activeEffects[writeIdx++] = activeEffects[i];
                }
            }
            activeEffects.length = writeIdx;

            ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
            ctx.clearRect(0, 0, m.width, m.height);

            if (activeEffects.length === 0) return;

            const reduced = isReducedMotion();
            for (let i = 0; i < activeEffects.length; i++) {
                renderSingleEffect(ctx, activeEffects[i], now, m, reduced);
            }

            rafId = requestAnimationFrame(renderFrame);
        } catch (_) {
            clearEffects();
        }
    }

    // ------------------------------------------------------------------------
    // 6. LIFECYCLE & SAFETY LISTENERS (cancel stale VFX, never block motor)
    // ------------------------------------------------------------------------
    function onViewportChange() {
        clearEffects();
        updateResponsiveBoardSize();
        measureGridMetrics();
    }

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) clearEffects();
    });
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('orientationchange', onViewportChange, { passive: true });

    // Public read-only API
    window.ArkenyaBoardVFX = Object.freeze({
        emit: emit,
        clear: clearEffects,
        isActive: isBoardV2Active,
        getMetrics: function () { return window.__boardMetrics; },
        refreshLayout: onViewportChange,
        ATLAS_SLOTS: ATLAS_SLOTS,
        ATLAS_LEFT: ATLAS_LEFT,
        ATLAS_TOP: ATLAS_TOP,
        ATLAS_CROP: ATLAS_CROP,
        GEM_COLORS: GEM_COLORS
    });

    // Convenience global hook for www/index.html (safe no-op if disabled/failed)
    window.emitBoardEfekt = function emitBoardEfekt(efekt) {
        try {
            if (window.ArkenyaBoardVFX && typeof window.ArkenyaBoardVFX.emit === 'function') {
                window.ArkenyaBoardVFX.emit(efekt);
            }
        } catch (_) {}
    };

    // Bootstrap on DOM ready
    function init() {
        ensureMounted();
        if (window.ARKENYA_FLAGS.boardVisualV2) {
            preloadAtlas();
        } else {
            syncBodyClass();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
