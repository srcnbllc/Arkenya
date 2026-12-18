const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('🧪 TESTING STORE & IN-GAME 1x ECONOMY PARITY (MAX STOCK = 3)');
console.log('===================================================================');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'www', 'index.html'), 'utf8');

const dom = new JSDOM(html, {
    url: 'http://localhost',
    runScripts: 'dangerously',
    beforeParse(win) {
        win.AudioContext = class {
            constructor() { this.state = 'running'; }
            suspend() { this.state = 'suspended'; return Promise.resolve(); }
            resume() { this.state = 'running'; return Promise.resolve(); }
            createOscillator() { return { connect: () => {}, frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, start: () => {}, stop: () => {} }; }
            createGain() { return { connect: () => {}, gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} } }; }
        };
        win.requestAnimationFrame = (cb) => setTimeout(cb, 16);
        win.HTMLCanvasElement.prototype.getContext = () => ({
            clearRect: () => {}, save: () => {}, restore: () => {}, translate: () => {}, rotate: () => {},
            fillRect: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {}, moveTo: () => {}, lineTo: () => {}, closePath: () => {}
        });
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

// 1. Check 1x BOOSTER_CONFIG & MAX_BOOSTER_STOCK = 3
console.log('\n[TEST 1] 1x BOOSTER_CONFIG & MAX_BOOSTER_STOCK = 3');
assert(run('MAX_BOOSTER_STOCK') === 3, `MAX_BOOSTER_STOCK is 3 (got ${run('MAX_BOOSTER_STOCK')})`);
const cfg = run('BOOSTER_CONFIG');
assert(cfg.zeus.countGold === 1 && cfg.zeus.countGems === 1 && cfg.zeus.goldCost === 300 && cfg.zeus.gemsCost === 10, 'Zeus 1x: 300 gold / 10 gems');
assert(cfg.hermes.countGold === 1 && cfg.hermes.countGems === 1 && cfg.hermes.goldCost === 250 && cfg.hermes.gemsCost === 8, 'Hermes 1x: 250 gold / 8 gems');
assert(cfg.athena.countGold === 1 && cfg.athena.countGems === 1 && cfg.athena.goldCost === 350 && cfg.athena.gemsCost === 12, 'Athena 1x: 350 gold / 12 gems');
assert(cfg.ares.countGold === 1 && cfg.ares.countGems === 1 && cfg.ares.goldCost === 450 && cfg.ares.gemsCost === 15, 'Ares 1x: 450 gold / 15 gems');

// 2. Unified Unlock Levels (2 / 5 / 7 / 10) across Store & In-Game
console.log('\n[TEST 2] Unified Unlock Levels (Level 5: Zeus & Athena open; Hermes & Ares locked)');
run(`
    gameState.unlockedLevel = 5;
    gameState.gold = 2000;
    gameState.gems = 100;
    gameState.inventory = { zeus: 0, hermes: 0, athena: 0, ares: 0 };
    syncAllHUDs(true);
`);
assert(document.getElementById('btn-store-buy-zeus-gold').disabled === false, 'Store Zeus unlocked at Level 5');
assert(document.getElementById('btn-store-buy-athena-gold').disabled === false, 'Store Athena unlocked at Level 5');
assert(document.getElementById('btn-store-buy-hermes-gold').disabled === true, 'Store Hermes locked at Level 5 (unlocks 7)');
assert(document.getElementById('btn-store-buy-ares-gold').disabled === true, 'Store Ares locked at Level 5 (unlocks 10)');
assert(document.getElementById('btn-store-buy-trio').disabled === true, 'Store Trio Bundle locked at Level 5 (unlocks 7)');

// Attempt blocked buy in Store & In-Game for Hermes at Level 5
run(`
    buyItem('hermes', 250, 'gold', 1);
    activeQuickBuyGod = 'hermes';
    executeQuickBoosterPurchase('gold');
`);
assert(run('gameState.inventory.hermes') === 0 && run('gameState.gold') === 2000, 'Hermes blocked in both Store and In-Game at Level 5');

// 3. Max Stock 3/3 enforcement in Store, In-Game, and showVictory()
console.log('\n[TEST 3] Max Stock 3/3 Enforcement & Victory Preservation');
run(`
    gameState.unlockedLevel = 12;
    gameState.currentPlayingLevel = 12;
    gameState.gold = 5000;
    gameState.gems = 200;
    gameState.inventory = { zeus: 0, hermes: 0, athena: 0, ares: 0 };
    syncAllHUDs(true);
`);
// Buy 2 Zeus in Store (gold + gems) and 1 Zeus in-game -> 3/3
run(`
    buyItem('zeus', 300, 'gold', 1);
    buyItem('zeus', 10, 'gems', 1);
    activeQuickBuyGod = 'zeus';
    executeQuickBoosterPurchase('gems');
`);
assert(run('gameState.inventory.zeus') === 3, `Zeus stock reached 3/3 (got ${run('gameState.inventory.zeus')})`);
assert(run('gameState.gold') === 4700 && run('gameState.gems') === 180, 'Exact currency deducted for 3 single purchases');
assert(document.getElementById('btn-store-buy-zeus-gold').disabled === true, 'Store Zeus gold button disabled at 3/3');
assert(document.getElementById('btn-store-buy-zeus-gems').disabled === true, 'Store Zeus gems button disabled at 3/3');

// 4th attempt in Store & In-Game must be blocked
run(`
    buyItem('zeus', 300, 'gold', 1);
    executeQuickBoosterPurchase('gold');
`);
assert(run('gameState.inventory.zeus') === 3 && run('gameState.gold') === 4700, '4th Zeus purchase blocked in both Store and In-Game');

// Victory MUST preserve 3/3 stock (not delete down to 2!)
run('movesLeftAtWin = 5; gameScore = 10000; gameTarget = 5000; showVictory();');
assert(run('gameState.inventory.zeus') === 3, `showVictory preserved 3/3 Zeus stock (got ${run('gameState.inventory.zeus')})`);

// 4. Trio Bundle (22 gems) & Arbitrage-Free Exchange Rate
console.log('\n[TEST 4] Trio Bundle (22 Gems) & Arbitrage-Free Unified Rate');
run(`
    gameState.gems = 100;
    gameState.gold = 0;
    gameState.inventory = { zeus: 2, hermes: 0, athena: 0, ares: 0 };
    buyItem('bundle_trio', 22, 'gems', 1);
`);
assert(run('gameState.gems') === 78, `Trio bundle deducted 22 gems (100 -> ${run('gameState.gems')})`);
assert(run('gameState.inventory.zeus') === 3 && run('gameState.inventory.hermes') === 1 && run('gameState.inventory.athena') === 1, 'Trio bundle added +1 each clamped to 3');

// Verify Smart Exchange gives 150 gold for 10 gems (NOT 3000!)
run(`
    gameState.gems = 20;
    gameState.gold = 200;
    activeQuickBuyGod = 'zeus';
    gameState.inventory.zeus = 0;
    executeQuickBoosterGemExchange();
`);
assert(run('gameState.gems') === 10 && run('gameState.gold') === 50 && run('gameState.inventory.zeus') === 1, `Quick gem exchange: 200 + 150 - 300 = 50 gold, 10 gems left (gold=${run('gameState.gold')}, gems=${run('gameState.gems')})`);

// 5. One-Time Starter Bundle & No-Ads Pass Visual Disable
console.log('\n[TEST 5] One-Time Starter Bundle & No-Ads Pass Buttons Disable After Purchase');
run(`
    gameState.gold = 2000;
    gameState.gems = 300;
    gameState.purchasedBundles = [];
    gameState.noAds = false;
    purchaseStoreBundleWithCurrency('starter_bundle', 'gold', 800, 'Başlangıç Destek Paketi', true);
    purchaseNoAdsWithGems(250);
`);
assert(document.getElementById('btn-store-starter-bundle').disabled === true && document.getElementById('btn-store-starter-bundle').textContent.includes('ALINDI'), 'Starter bundle button disabled (✓ ALINDI) after 1st purchase');
assert(document.getElementById('btn-store-noads-pass').disabled === true && document.getElementById('btn-store-noads-pass').textContent.includes('AKTİF'), 'No-Ads Pass button disabled (✓ AKTİF) after purchase');

console.log('\n🎉 ALL STORE & IN-GAME 1x ECONOMY PARITY TESTS PASSED!');
process.exit(0);
