const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('🧪 TESTING HERO SCREEN, UNLOCK, UPGRADES & ABILITY PROFILE (TR/EN)');
console.log('===================================================================');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'www', 'index.html'), 'utf8');

let confirmCalled = false;

const dom = new JSDOM(html, {
    url: 'http://localhost',
    runScripts: 'dangerously',
    beforeParse(win) {
        win.confirm = () => { confirmCalled = true; return false; };
        win.AudioContext = class {
            constructor() { this.state = 'running'; }
            suspend() { this.state = 'suspended'; return Promise.resolve(); }
            resume() { this.state = 'running'; return Promise.resolve(); }
            createOscillator() { return { connect: () => {}, frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, start: () => {}, stop: () => {} }; }
            createGain() { return { connect: () => {}, gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} } }; }
        };
        win.requestAnimationFrame = (cb) => setTimeout(cb, 16);
    }
});

const { window } = dom;
const { document } = window;
const run = (code) => window.eval(code);

function assert(cond, msg) {
    if (!cond) {
        console.error(`❌ FAIL: ${msg}`);
        process.exit(1);
    }
    console.log(`✅ PASS: ${msg}`);
}

function getToasts() {
    return Array.from(document.querySelectorAll('#toast-container .toast-msg')).map((e) => e.innerText);
}
function clearToasts() {
    const c = document.getElementById('toast-container');
    if (c) c.innerHTML = '';
    run('lastToastMsg = ""; lastToastTime = 0;');
}

// 1. Level-locked hero (Asterion requires Stage 5, player at Stage 3)
console.log('\n[TEST 1] Level-Locked Hero Guard');
clearToasts();
run(`
    gameState.language = 'tr';
    gameState.unlockedLevel = 3;
    gameState.unlockedHeroes = { arkenya: true };
    gameState.selectedHero = 'arkenya';
    gameState.gold = 1000;
    gameState.gems = 100;
    openHeroScreen();
    viewHeroTab('asterion');
`);
assert(document.getElementById('hero-lock-overlay').classList.contains('active'), 'Lock overlay visible for Asterion at Stage 3');
assert(document.getElementById('btn-confirm-hero').disabled === true, 'Confirm button disabled at Stage 3');
assert(document.getElementById('hero-unlock-actions').style.display === 'none', 'Unlock buttons hidden when level requirement not met');

run("unlockHero('asterion', 'gold'); unlockHero('asterion', 'gems');");
assert(run("isHeroUnlocked('asterion')") === false && run('gameState.gold') === 1000 && run('gameState.gems') === 100, 'Level-locked hero cannot be unlocked via gold or gems');

// 2. Stage 5 reached -> Separate Gold & Gems buttons, NO window.confirm()
console.log('\n[TEST 2] Separate Gold/Gems Unlock Buttons & Zero window.confirm()');
clearToasts();
run(`
    gameState.unlockedLevel = 5;
    gameState.gold = 100;
    gameState.gems = 20;
    viewHeroTab('asterion');
`);
assert(document.getElementById('hero-unlock-actions').style.display === 'flex', 'Separate Gold & Gems unlock row shown at Stage 5');
assert(document.getElementById('btn-confirm-hero').style.display === 'none', 'Confirm button hidden during unlock choice');
assert(document.getElementById('btn-unlock-hero-gold').textContent.includes('350'), 'Gold unlock button shows 350');
assert(document.getElementById('btn-unlock-hero-gems').textContent.includes('15'), 'Gems unlock button shows 15');

// Attempt gold unlock with insufficient gold -> must NOT call window.confirm()!
run("unlockHero('asterion', 'gold')");
assert(confirmCalled === false, 'window.confirm() was NEVER called on insufficient gold');
assert(run("isHeroUnlocked('asterion')") === false && run('gameState.gems') === 20, 'Gems not auto-deducted when user clicked Gold unlock');

// Unlock with Gems (15 gems) -> updates unlockedHeroes, selectedHero, customHeroSelected, playerProfile
run("unlockHero('asterion', 'gems')");
assert(run("isHeroUnlocked('asterion')") === true, 'Asterion unlocked with 15 gems');
assert(run('gameState.gems') === 5, `15 gems deducted (20 -> ${run('gameState.gems')})`);
assert(run('gameState.selectedHero') === 'asterion' && run('gameState.customHeroSelected') === true, 'selectedHero and customHeroSelected synced');
assert(run('gameState.playerProfile.avatarHero') === 'asterion', 'playerProfile.avatarHero synced to asterion');
assert(document.getElementById('hero-unlock-actions').style.display === 'none', 'Unlock buttons hidden after unlock');
assert(document.getElementById('btn-upgrade-hero').style.display === 'block', 'Upgrade button visible after unlock');

// 3. Upgrade Lv.1 -> Lv.5 & Re-unlock Safety (must NOT reset level or charge again!)
console.log('\n[TEST 3] Upgrade Lv.1 -> Lv.5, Ability Profile Scaling & Double-Unlock Protection');
run('gameState.gold = 3500; viewHeroTab("asterion");');
const p1 = run("getHeroAbilityProfile('asterion')");
assert(p1.level === 1 && p1.maxUses === 1 && p1.chargeMult === 0.48, 'Lv.1 ability profile: 1 use, 0.48x charge');

const expectedCosts = [250, 500, 850, 1300];
let expectedGold = 3500;
for (let step = 0; step < expectedCosts.length; step++) {
    run('upgradeSelectedHero()');
    expectedGold -= expectedCosts[step];
    assert(run('gameState.heroLevels.asterion') === step + 2, `Asterion upgraded to Lv.${step + 2}`);
    assert(run('gameState.gold') === expectedGold, `Exact gold deducted (${expectedCosts[step]}) -> remaining ${run('gameState.gold')}`);
}
const p5 = run("getHeroAbilityProfile('asterion')");
assert(p5.level === 5 && p5.maxUses === 2 && Math.abs(p5.chargeMult - 1.45) < 0.001, `Lv.5 ability profile: 2 uses, 1.45x charge (got ${JSON.stringify(p5)})`);
assert(document.getElementById('btn-upgrade-hero').disabled === true, 'Upgrade button disabled at Lv.5 MAX');

// Attempt double-unlock on already Lv.5 Asterion -> must NOT charge or reset to Lv.1!
run("unlockHero('asterion', 'gold'); unlockHero('asterion', 'gems');");
assert(run('gameState.heroLevels.asterion') === 5 && run('gameState.gold') === expectedGold && run('gameState.gems') === 5, 'Double-unlock blocked: Lv.5 preserved and 0 currency charged');

// 4. Accurate Footnote & TR/EN Bilingual Parity
console.log('\n[TEST 4] Accurate Ability Footnote & TR/EN Bilingual Parity');
assert(document.getElementById('hero-upgrade-footnote').innerHTML.includes('2 Kullanım'), 'TR footnote accurately states Lv.3-5 = 2 Kullanım');
clearToasts();
run(`
    gameState.language = 'en';
    gameState.unlockedLevel = 15;
    gameState.gold = 100;
    viewHeroTab('nyra');
`);
assert(document.getElementById('hero-upgrade-footnote').innerHTML.includes('2 Uses Per Stage'), 'EN footnote accurately states Lv.3-5 = 2 Uses Per Stage');
assert(document.getElementById('btn-unlock-hero-gold').textContent.includes('UNLOCK'), 'EN gold unlock button localized');
run("unlockHero('nyra', 'gold')");
assert(getToasts().some((t) => t.includes('Not enough Gold')), `EN insufficient gold toast localized: ${JSON.stringify(getToasts())}`);

console.log('\n🎉 ALL HERO SCREEN, UNLOCK, UPGRADE & TR/EN TESTS PASSED!');
process.exit(0);
