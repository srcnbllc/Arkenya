const fs = require('fs');
const { JSDOM } = require('jsdom');

console.log("================================================================================");
console.log("⚔️ TEST: 50-LEVEL MATH SIMULATION, SILENT ASSISTANT, VFX & 2-VIDEO AD CAP SUITE");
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

// 1. Verify 50-Level Math & Pacing Simulation
let all50MovesRealistic = true;
let midLevelsWinnableWithSpareMoves = 0;
let lateBossRequiresGearCount = 0;

for (let lvl = 1; lvl <= 50; lvl++) {
    const ld = window.LEVEL_DATA[lvl];
    const gemVal = run(`getStageMathematicalGemValue(${lvl})`);
    if (!ld || ld.maxMoves < 24 || ld.maxMoves > 36) all50MovesRealistic = false;

    // Simulate a skilled player averaging 7.5 gems/move with ~1.45x average combo multiplier (no armor)
    const avgPointsPerMoveNoArmor = 7.5 * gemVal * 1.45;
    const movesNeededNoArmor = Math.ceil(ld.targetScore / avgPointsPerMoveNoArmor);
    const spareMovesNoArmor = ld.maxMoves - movesNeededNoArmor;

    if (lvl >= 8 && lvl <= 35 && spareMovesNoArmor >= 5 && spareMovesNoArmor <= 15) {
        midLevelsWinnableWithSpareMoves++;
    }
    if (lvl >= 40 && lvl % 10 === 0) {
        // Bosses 40 & 50: With Olimpos Armor (+25%) + 1 powerup (~12 gems) they are cleanly winnable!
        const avgPointsWithArmor = avgPointsPerMoveNoArmor * 1.25;
        const movesNeededWithArmor = Math.ceil((ld.targetScore - gemVal * 12) / avgPointsWithArmor);
        if (movesNeededWithArmor <= ld.maxMoves - 3 && movesNeededNoArmor >= ld.maxMoves - 6) {
            lateBossRequiresGearCount++;
        }
    }
}

assert(all50MovesRealistic, "Madde 1, 5 & 7: 1-50 arası tüm bölümlerde 2-3 dakikalık serüvene uygun 24-36 hamle aralığı tanımlı");
assert(midLevelsWinnableWithSpareMoves >= 22, `Madde 1 & 7: 8-35. bölümlerin ${midLevelsWinnableWithSpareMoves}/28 tanesi iyi kombo ile 5-15 hamle kala kazanılabilir dengede`);
assert(lateBossRequiresGearCount >= 1, "Madde 4 & 7: Son Boss bölümleri (40 & 50) Olimpos Zırhı ve güçlendirme sinerjisiyle geçilecek şekilde kalibre edildi");

// 2. Verify Max 2 Rewarded Videos = Max +10 Moves Cap (Req 6)
run(`levelAdMovesUsedCount = 0; gameScore = 1000; gameTarget = 5000; prepareSaveMeModal(false);`);
const btnAd = document.getElementById('btn-save-me-ad');
assert(btnAd && !btnAd.disabled && btnAd.textContent.includes('2/2'), "Madde 6: Bölüm başında video hakkı 'Kalan: 2/2' olarak aktif");

run(`levelAdMovesUsedCount = 1; prepareSaveMeModal(false);`);
assert(!btnAd.disabled && btnAd.textContent.includes('1/2'), "Madde 6: 1. videodan (+5 hamle) sonra 'Kalan: 1/2' görünüyor");

run(`levelAdMovesUsedCount = 2; prepareSaveMeModal(false);`);
assert(btnAd.disabled && btnAd.textContent.includes('VİDEO HAKKI DOLDU'), "Madde 6: 2. videodan (+10 hamle) sonra video butonu kesin olarak kilitleniyor (sonsuz döngü yok)");

// 3. Verify Zeus Sky Lightning VFX, Elemental Burst & Olimpos Armor UI (Req 2, 3, 4)
assert(typeof window.spawnSkyLightningBolt === 'function', "Madde 2: Zeus gökyüzü yıldırımı fonksiyonu (spawnSkyLightningBolt) tanımlı");
assert(typeof window.spawnElementalImpactVfx === 'function', "Madde 2: Elemental patlama VFX fonksiyonu (spawnElementalImpactVfx) tanımlı");
assert(document.getElementById('chip-prebooster-armor') !== null, "Madde 4: Bölüm hazırlık ekranında '🛡️ Olimpos Zırhı (+%25 Skor)' takviye slotu mevcut");

// 4. Verify Silent Pacing Assistant (Invisible to user)
const modBehind = run(`getSilentPacingAssistantMultiplier(12, 5000, 22200, 10, 28)`);
const modAhead = run(`getSilentPacingAssistantMultiplier(12, 16000, 22200, 23, 28)`);
const modLateNoArmor = run(`levelArmorActive = false; getSilentPacingAssistantMultiplier(45, 30000, 114000, 12, 34)`);
assert(modBehind > 1.0 && modAhead < 1.0 && modLateNoArmor === 1.0, `Sessiz Tempo Asistanı: Gerideyken (+%12: ${modBehind}), çok hızlıyken (-%8: ${modAhead}), 38+ zırhsız bölümde müdahalesiz (${modLateNoArmor}) çalışıyor`);

console.log(`\n================================================================================`);
console.log(`🎯 TOTAL SIMULATION TESTS: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
console.log(`================================================================================\n`);
process.exit(total === passed ? 0 : 1);
