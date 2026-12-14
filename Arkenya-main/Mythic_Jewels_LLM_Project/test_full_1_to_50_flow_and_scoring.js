const fs = require('fs');
const { JSDOM } = require('jsdom');

console.log("================================================================================");
console.log("🏆 TEST: 1->50 FULL TRANSITION FLOW (9->10, THEMES, FINALE) & REAL-PLAYER SCORING");
console.log("================================================================================");

const html = fs.readFileSync('www/index.html', 'utf8');
let total = 0, passed = 0;

function assert(cond, msg) {
    total++;
    if (cond) {
        passed++;
        console.log(`  ✅ [PASS] ${msg}`);
    } else {
        console.error(`  ❌ [FAIL] ${msg}`);
        process.exitCode = 1;
    }
}

const dom = new JSDOM(html, {
    url: 'http://localhost',
    runScripts: 'dangerously',
    beforeParse(window) {
        window.AudioContext = class {
            constructor() { this.state = 'running'; this.currentTime = 0; }
            createOscillator() { return { type: 'sine', frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => {}, start: () => {}, stop: () => {} }; }
            createGain() { return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} }, connect: () => {} }; }
            resume() { this.state = 'running'; return Promise.resolve(); }
            suspend() { this.state = 'suspended'; return Promise.resolve(); }
        };
        window.webkitAudioContext = window.AudioContext;
        window.Audio = class { constructor() { this.paused = true; } play() { return Promise.resolve(); } pause() {} };
        window.requestAnimationFrame = (fn) => setTimeout(fn, 16);
    }
});

const { window } = dom;
const { document } = window;
const run = (code) => window.eval(code);

// Override screenWipeAndExecute to run synchronously in test
run(`
    window.screenWipeAndExecute = function(cb) { cb(); };
    gameState.hasSeenPrologue = true;
    gameState.energy = 5;
    gameState.seenStories = { 1:true, 2:true, 3:true, 4:true, 5:true, boss_10:true, boss_20:true, boss_30:true, boss_40:true, boss_50:true };
    window.checkAndShowStoryScroll = function() { return false; };
`);

// 1. Specific Regression Test: Open Level 9 from Map Preview -> Win -> Next Level MUST be Level 10 (NOT Level 9!)
run(`
    gameState.unlockedLevel = 9;
    openLevelPreview(9);
    startGameplay();
    gameScore = LEVEL_DATA[9].targetScore + 500;
    gameTarget = LEVEL_DATA[9].targetScore;
    showVictory();
    playNextLevelDirectly();
`);
assert(run(`gameState.currentPlayingLevel`) === 10 && run(`gameState.currentPreviewLevel`) === 10,
    "Konu 1 (Kritik Hata): Haritadan 9. bölüm açılıp kazanıldığında 'Sonraki Bölüm' ile 9'a dönmüyor, doğrudan 10. bölüme geçiyor!");

// 2. Full 1 -> 50 Continuous Flow & Theme Transitions (10->11, 20->21, 30->31, 40->41 -> 50 Finale)
let allTransitionsValid = true;
let themeTransitionsPassed = 0;
run(`gameState.currentPlayingLevel = 1; gameState.currentPreviewLevel = 1; gameState.unlockedLevel = 1;`);
for (let lvl = 1; lvl < 50; lvl++) {
    run(`
        gameState.currentPlayingLevel = ${lvl};
        gameState.currentPreviewLevel = ${lvl};
        gameScore = LEVEL_DATA[${lvl}].targetScore + 1000;
        gameTarget = LEVEL_DATA[${lvl}].targetScore;
        showVictory();
        playNextLevelDirectly();
    `);
    const afterLvl = run(`gameState.currentPlayingLevel`);
    const afterPrev = run(`gameState.currentPreviewLevel`);
    if (afterLvl !== lvl + 1 || afterPrev !== lvl + 1) {
        allTransitionsValid = false;
        console.error(`  ❌ Transition failed at ${lvl} -> got playing=${afterLvl}, preview=${afterPrev}`);
        break;
    }
    if (lvl % 10 === 0) {
        const expectedZone = Math.ceil((lvl + 1) / 10);
        const actualZone = run(`getZoneForLevel(gameState.currentPlayingLevel)`);
        if (actualZone === expectedZone) themeTransitionsPassed++;
    }
}
assert(allTransitionsValid, "Konu 1: 1'den 50'ye kadar tüm 49 bölüm geçişi (1->2->...->50) kesintisiz çalışıyor");
assert(themeTransitionsPassed === 4, `Konu 1: Tüm 4 tema geçişi (10->11, 20->21, 30->31, 40->41) yeni bölgeye sorunsuz geçiyor (${themeTransitionsPassed}/4)`);

// 3. Level 50 Grand Finale Celebration Trigger
run(`
    gameState.currentPlayingLevel = 50;
    gameState.currentPreviewLevel = 50;
    gameScore = LEVEL_DATA[50].targetScore + 2000;
    gameTarget = LEVEL_DATA[50].targetScore;
    showVictory();
    playNextLevelDirectly();
`);
const finaleModal = document.getElementById('modal-final-celebration');
assert(finaleModal && finaleModal.classList.contains('active'), "Konu 1: 50. Bölüm kazanıldığında Efsanevi Final Kutlama Sahnesi (#modal-final-celebration) açılıyor");

// 4. Konu 2: Real Mobile Player Scoring Simulation (5.2 gems/move * 1.20 avg combo = 6.24 eff. gems/move)
let earlyMidClearable = 0;
let lateBossesBalanced = 0;
for (let lvl = 1; lvl <= 50; lvl++) {
    const ld = window.LEVEL_DATA[lvl];
    const gemVal = run(`getStageMathematicalGemValue(${lvl})`);
    const realPtsPerMove = 5.2 * 1.20 * gemVal;
    const movesNeededNoGear = Math.ceil(ld.targetScore / realPtsPerMove);
    const spareNoGear = ld.maxMoves - movesNeededNoGear;

    if (lvl <= 35 && spareNoGear >= 3 && spareNoGear <= 15) {
        earlyMidClearable++;
    }
    if (lvl === 40 || lvl === 50) {
        const powerupBonus = Math.round(ld.targetScore * (lvl === 50 ? 0.22 : 0.11));
        const movesNeededWithGear = Math.ceil((ld.targetScore - powerupBonus) / (realPtsPerMove * 1.25));
        const spareWithGear = ld.maxMoves - movesNeededWithGear;
        if (spareNoGear <= 2 && spareWithGear >= 4) {
            lateBossesBalanced++;
        }
    }
}
assert(earlyMidClearable >= 32, `Konu 2: 1-35. bölümlerin ${earlyMidClearable}/35 tanesi gerçek oyuncu temposuyla (5.2 taş/hamle) 3-15 hamle kala geçilebilir`);
assert(lateBossesBalanced === 2, `Konu 2: 40 ve 50. Boss bölümleri ekipmansız çok zor, Olimpos Zırhı + Güçlendirme ile 4+ hamle kala %100 geçilebilir (2/2)`);

// 5. Print live 10->11 transition details & key levels table
run(`
    gameState.currentPlayingLevel = 10;
    gameState.currentPreviewLevel = 10;
    gameState.unlockedLevel = 10;
    gameScore = 22000;
    gameTarget = 21000;
    showVictory();
`);
const btn10Txt = document.getElementById('btn-victory-next').textContent.trim();
run(`playNextLevelDirectly();`);
const bg11 = document.getElementById('screen-gameplay').style.backgroundImage;
console.log(`\n📌 10 -> 11 CANLI GEÇİŞ: Buton="${btn10Txt}" | Yeni Bölüm=${run('gameState.currentPlayingLevel')} | Yeni Bölge=${run('currentViewingZone')} | Arkaplan=${bg11} | Hamle=${run('gameMoves')} | Hedef=${run('gameTarget')}`);
console.log("\n📊 BÖLÜM HAMLE & GEÇME ORANI TABLOSU (Gerçek Oyuncu: 5.2 taş/hamle, 1.20x kombo):");
[1, 5, 9, 10, 11, 15, 20, 21, 25, 30, 31, 35, 40, 41, 45, 50].forEach(l => {
    const ld = window.LEVEL_DATA[l];
    const gv = run(`getStageMathematicalGemValue(${l})`);
    const ppm = 5.2 * 1.20 * gv;
    const mNo = Math.ceil(ld.targetScore / ppm);
    const pBonus = Math.round(ld.targetScore * (l === 50 ? 0.22 : 0.11));
    const mGear = Math.ceil((ld.targetScore - pBonus) / (ppm * 1.25));
    console.log(`  Bölüm ${String(l).padStart(2,'0')} | Hamle: ${ld.maxMoves} | Hedef: ${String(ld.targetScore).padStart(6,' ')} | Ekipmansız: ${mNo} hamle (Artan: ${ld.maxMoves-mNo}) | Zırh+Güç: ${mGear} hamle (Artan: ${ld.maxMoves-mGear})`);
});

console.log(`\n================================================================================`);
console.log(`🎯 TOTAL 1->50 FLOW & SCORING TESTS: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
console.log(`================================================================================\n`);
process.exit(total === passed ? 0 : 1);
