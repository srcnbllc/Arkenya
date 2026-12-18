const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('============================================================================');
console.log('⚡ ARKENYA PERFORMANCE & LEVEL TRANSITION STRESS AUDIT (LEVEL 1 -> 50)');
console.log('============================================================================');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'www', 'index.html'), 'utf8');

let activeRafCallbacks = new Map();
let nextRafId = 1;
let totalRafScheduled = 0;
let peakConcurrentRaf = 0;

const dom = new JSDOM(html, {
    url: 'http://localhost',
    runScripts: 'dangerously',
    beforeParse(win) {
        win.AudioContext = class {
            constructor() { this.state = 'running'; }
            suspend() { this.state = 'suspended'; return Promise.resolve(); }
            resume() { this.state = 'running'; return Promise.resolve(); }
            createOscillator() {
                return {
                    connect: () => {},
                    frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
                    start: () => {},
                    stop: () => {}
                };
            }
            createGain() {
                return {
                    connect: () => {},
                    gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} }
                };
            }
        };
        // Track concurrent rAF loops accurately
        win.requestAnimationFrame = (cb) => {
            const id = nextRafId++;
            totalRafScheduled++;
            const timer = setTimeout(() => {
                activeRafCallbacks.delete(id);
                try { cb(Date.now()); } catch (e) {}
            }, 16);
            activeRafCallbacks.set(id, timer);
            if (activeRafCallbacks.size > peakConcurrentRaf) peakConcurrentRaf = activeRafCallbacks.size;
            return id;
        };
        win.cancelAnimationFrame = (id) => {
            if (activeRafCallbacks.has(id)) {
                clearTimeout(activeRafCallbacks.get(id));
                activeRafCallbacks.delete(id);
            }
        };
        // Mock canvas 2d context so confetti & fireworks actually run their loops
        win.HTMLCanvasElement.prototype.getContext = function () {
            return {
                clearRect: () => {},
                save: () => {},
                restore: () => {},
                translate: () => {},
                rotate: () => {},
                fillRect: () => {},
                beginPath: () => {},
                arc: () => {},
                fill: () => {},
                moveTo: () => {},
                lineTo: () => {},
                closePath: () => {},
                fillStyle: '',
                globalAlpha: 1
            };
        };
    }
});

const { window } = dom;
const { document } = window;
const run = (code) => window.eval(code);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Instrument key hotspots to measure exact call counts per transition
run(`
    window.__perfMetrics = {
        saveGameCalls: 0,
        syncAllHUDsCalls: 0,
        updateZoneBgCalls: 0,
        renderHeartsCalls: 0,
        renderMapZoneCalls: 0,
        initGridCalls: 0,
        localStorageWrites: 0,
        fireworksCalls: 0,
        confettiCalls: 0,
        errors: []
    };

    const _origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
        window.__perfMetrics.localStorageWrites++;
        return _origSetItem.call(this, k, v);
    };

    function wrapMetric(fnName, counterKey) {
        if (typeof window[fnName] === 'function') {
            const orig = window[fnName];
            window[fnName] = function(...args) {
                window.__perfMetrics[counterKey]++;
                return orig.apply(this, args);
            };
        }
    }
    wrapMetric('saveGame', 'saveGameCalls');
    wrapMetric('syncAllHUDs', 'syncAllHUDsCalls');
    wrapMetric('updateDynamicZoneBackground', 'updateZoneBgCalls');
    wrapMetric('renderAllHeartsAndTimers', 'renderHeartsCalls');
    wrapMetric('renderWorldMapZone', 'renderMapZoneCalls');
    wrapMetric('initGrid', 'initGridCalls');
    wrapMetric('triggerGrandFinaleFireworks', 'fireworksCalls');
    wrapMetric('triggerMythicVictoryConfetti', 'confettiCalls');
`);

function resetMetrics() {
    run(`
        Object.keys(window.__perfMetrics).forEach(k => {
            if (Array.isArray(window.__perfMetrics[k])) window.__perfMetrics[k] = [];
            else window.__perfMetrics[k] = 0;
        });
    `);
    peakConcurrentRaf = activeRafCallbacks.size;
}

function snapMetrics() {
    const m = JSON.parse(run('JSON.stringify(window.__perfMetrics)'));
    m.activeRafNow = activeRafCallbacks.size;
    m.peakConcurrentRaf = peakConcurrentRaf;
    m.domNodeCount = document.querySelectorAll('*').length;
    m.confettiCanvases = document.querySelectorAll('#confetti-celebration-canvas').length;
    m.flyingCoins = document.querySelectorAll('.flying-reward-coin').length;
    m.activeModals = Array.from(document.querySelectorAll('.modal-overlay.active')).map((el) => el.id);
    m.activeScreen = run('currentActiveScreen');
    return m;
}

async function measureTransition(label, fn) {
    resetMetrics();
    const t0 = performance.now();
    let err = null;
    try {
        await fn();
    } catch (e) {
        err = e.message || String(e);
    }
    const elapsedMs = +(performance.now() - t0).toFixed(2);
    const snap = snapMetrics();
    const row = { label, elapsedMs, err, ...snap };
    console.log(
        `[${label}] ${elapsedMs}ms | saveGame=${snap.saveGameCalls} | lsWrites=${snap.localStorageWrites} | zoneBg=${snap.updateZoneBgCalls} | hearts=${snap.renderHeartsCalls} | mapRender=${snap.renderMapZoneCalls} | peakRAF=${snap.peakConcurrentRaf} | DOM=${snap.domNodeCount} | err=${err || 'none'}`
    );
    return row;
}

async function runAudit() {
    const results = [];

    // Prepare clean state
    run(`
        localStorage.clear();
        gameState.hasSeenPrologue = true;
        gameState.seenStories = {};
        gameState.completedLevels = {};
        gameState.unlockedLevel = 1;
        gameState.currentPlayingLevel = 1;
        gameState.energy = 5;
        gameState.maxEnergy = 5;
        gameState.gold = 500;
        gameState.gems = 25;
        gameState.winStreak = 0;
    `);

    // 1. START LEVEL (Level 1 — First entry with Story Scroll + Gameplay Start + Victory)
    console.log('\n--- 1. BAŞLANGIÇ BÖLÜMÜ (LEVEL 1) ---');
    results.push(await measureTransition('LVL 1: First Launch + Story Scroll', () => {
        run('gameState.currentPlayingLevel = 1; startGameplay();');
    }));
    results.push(await measureTransition('LVL 1: Story Close -> startGameplayCore', () => {
        run('startGameplayCore();');
    }));
    results.push(await measureTransition('LVL 1: Victory -> showVictory()', () => {
        run('movesLeftAtWin = 10; gameScore = gameTarget + 500; showVictory();');
    }));
    results.push(await measureTransition('LVL 1 -> 2: nextLevelAndUnlock (wipe + map + preview)', async () => {
        run('nextLevelAndUnlock();');
        await wait(760);
    }));

    // 2. THEME TRANSITIONS (10->11, 20->21, 30->31, 40->41)
    console.log('\n--- 2. TEMA GEÇİŞ BÖLÜMLERİ (10->11, 20->21, 30->31, 40->41) ---');
    const themeTransitions = [10, 20, 30, 40];
    for (const bossLvl of themeTransitions) {
        const nextLvl = bossLvl + 1;
        results.push(await measureTransition(`BOSS LVL ${bossLvl}: Start`, () => {
            run(`gameState.unlockedLevel = ${bossLvl}; gameState.currentPlayingLevel = ${bossLvl}; startGameplayCore();`);
        }));
        results.push(await measureTransition(`BOSS LVL ${bossLvl}: Victory`, () => {
            run(`movesLeftAtWin = 6; gameScore = gameTarget + 800; showVictory();`);
        }));
        results.push(await measureTransition(`THEME SWITCH ${bossLvl}->${nextLvl}: Map + Zone Crossfade`, async () => {
            run('nextLevelAndUnlock();');
            await wait(760);
        }));
        results.push(await measureTransition(`NEW THEME LVL ${nextLvl}: Story Scroll + Start`, () => {
            run(`gameState.currentPlayingLevel = ${nextLvl}; startGameplay(); startGameplayCore();`);
        }));
        // Verify active GPU layer matches new zone
        const expectedZone = Math.ceil(nextLvl / 10);
        const activeLayerMatches = run(`document.getElementById('map-bg-layer-${expectedZone}')?.classList.contains('active')`);
        const activeBiomeAttr = run(`document.body.getAttribute('data-biome')`);
        console.log(`   -> Zone ${expectedZone} check: mapLayerActive=${activeLayerMatches}, body[data-biome]=${activeBiomeAttr}`);
    }

    // 3. DOUBLE-TAP WIPE RACE TEST (Rapid tap during transition)
    console.log('\n--- 3. BÖLÜM GEÇİŞİ ÇİFT TIKLAMA (SCREEN WIPE RACE) ---');
    results.push(await measureTransition('DOUBLE-TAP nextLevelAndUnlock (2 rapid taps)', async () => {
        run('nextLevelAndUnlock(); nextLevelAndUnlock();');
        await wait(800);
    }));

    // 4. FULL 1 -> 50 SWEEP (Memory/DOM Growth & Speed Consistency)
    console.log('\n--- 4. TAM 1->50 BÖLÜM GEÇİŞ TARAMASI (DOM & BELLEK SIZINTISI) ---');
    const domBeforeSweep = document.querySelectorAll('*').length;
    const sweepStart = performance.now();
    let maxLvlTime = 0;
    let slowestLvl = 1;
    let sweepErrors = 0;

    for (let lvl = 1; lvl <= 50; lvl++) {
        const lt0 = performance.now();
        try {
            run(`
                gameState.unlockedLevel = Math.max(gameState.unlockedLevel || 1, ${lvl});
                gameState.currentPlayingLevel = ${lvl};
                gameState.energy = 5;
                startGameplayCore();
            `);
        } catch (e) {
            sweepErrors++;
            console.error(`   ❌ Level ${lvl} startGameplayCore error:`, e.message);
        }
        const dt = performance.now() - lt0;
        if (dt > maxLvlTime) {
            maxLvlTime = dt;
            slowestLvl = lvl;
        }
    }
    const sweepTotalMs = +(performance.now() - sweepStart).toFixed(2);
    const domAfterSweep = document.querySelectorAll('*').length;
    console.log(
        `[SWEEP 1->50] total=${sweepTotalMs}ms | avg=${(sweepTotalMs / 50).toFixed(2)}ms/lvl | slowest=LVL ${slowestLvl} (${maxLvlTime.toFixed(2)}ms) | DOM=${domBeforeSweep}->${domAfterSweep} (delta=${domAfterSweep - domBeforeSweep}) | errors=${sweepErrors}`
    );

    // 5. FINAL LEVEL (LEVEL 50 — GRAND FINALE + DOUBLE FIREWORKS + POST-50 TRANSITION)
    console.log('\n--- 5. FİNAL BÖLÜMÜ (LEVEL 50 GRAND FINALE) ---');
    // Clear any prior rAFs before measuring Level 50
    for (const [id, timer] of activeRafCallbacks.entries()) {
        clearTimeout(timer);
        activeRafCallbacks.delete(id);
    }
    results.push(await measureTransition('FINAL LVL 50: Start', () => {
        run('gameState.unlockedLevel = 50; gameState.currentPlayingLevel = 50; gameState.energy = 5; startGameplayCore();');
    }));
    results.push(await measureTransition('FINAL LVL 50: Victory + Grand Finale Fireworks (1.3s)', async () => {
        run('movesLeftAtWin = 12; gameScore = gameTarget + 2000; showVictory();');
        await wait(1300); // Wait past the 1100ms second triggerGrandFinaleFireworks(2) call!
    }));
    results.push(await measureTransition('FINAL LVL 50: Post-Finale nextLevelAndUnlock()', async () => {
        run('nextLevelAndUnlock();');
        await wait(800);
    }));
    const unlockedAfter50 = run('gameState.unlockedLevel');
    const activeScreenAfter50 = run('currentActiveScreen');
    console.log(`   -> Post-50 check: unlockedLevel=${unlockedAfter50} (must be 50), screen=${activeScreenAfter50}`);

    console.log('\n============================================================================');
    console.log('✅ PERFORMANCE & TRANSITION AUDIT COMPLETE');
    console.log('============================================================================');
    process.exit(0);
}

runAudit().catch((err) => {
    console.error('❌ Audit crashed:', err);
    process.exit(1);
});
