const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('🧪 TESTING ALL REWARDED VIDEO BUTTONS (LOCK, CANCEL, REWARD, SAVE)');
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
        win.requestAnimationFrame = (cb) => setTimeout(cb, 16);
    }
});

const { window } = dom;
const { document } = window;
const run = (code) => window.eval(code);

function assert(condition, message) {
    if (!condition) {
        console.error(`❌ FAIL: ${message}`);
        process.exit(1);
    }
    console.log(`✅ PASS: ${message}`);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate, timeoutMs = 2000, stepMs = 25) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return true;
        await wait(stepMs);
    }
    return predicate();
}

function installMockAdMob(scenarioRef) {
    const listeners = {};
    let activeListenerCount = 0;

    const emit = (eventName, payload) => {
        (listeners[eventName] || []).slice().forEach((cb) => cb(payload));
    };

    const AdMob = {
        _showCount: 0,
        _getActiveListenerCount: () => activeListenerCount,
        initialize: async () => ({}),
        prepareRewardVideoAd: async ({ adId }) => ({ adUnitId: adId }),
        addListener: async (eventName, cb) => {
            if (!listeners[eventName]) listeners[eventName] = [];
            listeners[eventName].push(cb);
            activeListenerCount++;
            return {
                remove: () => {
                    const idx = listeners[eventName].indexOf(cb);
                    if (idx !== -1) {
                        listeners[eventName].splice(idx, 1);
                        activeListenerCount--;
                    }
                }
            };
        },
        showRewardVideoAd: () => {
            AdMob._showCount++;
            const mode = scenarioRef.mode;
            return new Promise((resolve) => {
                if (mode === 'reward_and_dismiss') {
                    setTimeout(() => {
                        const item = { type: 'reward', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 20);
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 50);
                } else if (mode === 'early_dismiss') {
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 30);
                }
            });
        }
    };

    window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        isPluginAvailable: (name) => name === 'AdMob',
        Plugins: { AdMob }
    };
    window.AdGuard.admobInitialized = true;
    return AdMob;
}

function getToastTexts() {
    return Array.from(document.querySelectorAll('#toast-container .toast-msg')).map((el) => el.innerText);
}

function clearToasts() {
    const c = document.getElementById('toast-container');
    if (c) c.innerHTML = '';
    run('lastToastMsg = ""; lastToastTime = 0;');
}

async function runTests() {
    const scenario = { mode: 'reward_and_dismiss' };
    const AdMob = installMockAdMob(scenario);

    // 1. 2X Victory Reward -> weeklyScore, monthlyScore, totalScore, gold, gems + toast
    console.log('\n[TEST 1] watchAdToDoubleVictoryRewards updates weeklyScore & monthlyScore & storage');
    clearToasts();
    run(`
        gameState.gold = 200;
        gameState.gems = 10;
        gameState.totalScore = 1000;
        gameState.weeklyScore = 500;
        gameState.monthlyScore = 800;
        gameScore = 400;
        lastVictoryEarnedGold = 150;
        lastVictoryEarnedGems = 3;
        const b = document.getElementById('btn-victory-double-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'reward_and_dismiss';
    run('watchAdToDoubleVictoryRewards()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.weeklyScore') === 900, `weeklyScore updated 500 -> ${run('gameState.weeklyScore')}`);
    assert(run('gameState.monthlyScore') === 1200, `monthlyScore updated 800 -> ${run('gameState.monthlyScore')}`);
    assert(run('gameState.totalScore') === 1400, `totalScore updated 1000 -> ${run('gameState.totalScore')}`);
    assert(run('gameState.gold') === 350, `gold updated 200 -> ${run('gameState.gold')}`);
    assert(run('gameState.gems') === 13, `gems updated 10 -> ${run('gameState.gems')}`);
    assert(window.localStorage.getItem('arkenya_player_score_weekly') === '900', 'localStorage weekly score synced');
    assert(window.localStorage.getItem('arkenya_player_score_monthly') === '1200', 'localStorage monthly score synced');
    assert(getToastTexts().some((t) => t.includes('2X Zafer')), `2X toast visible: ${JSON.stringify(getToastTexts())}`);

    // 2. watchAdForDefeatBonus -> early dismiss unlocks button cleanly via onCancelOrFail
    console.log('\n[TEST 2] watchAdForDefeatBonus unlocks cleanly on early dismiss');
    clearToasts();
    run(`
        gameState.noAds = false;
        gameState.hasPurchasedNoAds = false;
        gameState.defeatBonusMoves = 0;
        const b = document.getElementById('btn-defeat-reward-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'early_dismiss';
    run('watchAdForDefeatBonus()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(document.getElementById('btn-defeat-reward-ad').dataset.adLoading === 'false', 'Defeat bonus button unlocked on early dismiss');
    assert(run('gameState.defeatBonusMoves') === 0, 'Defeat bonus moves NOT granted on early dismiss');

    // 3. watchAdForFreeLife -> lock on early dismiss + reward on complete
    console.log('\n[TEST 3] watchAdForFreeLife button lock, cancel unlock, and reward delivery');
    clearToasts();
    run(`
        gameState.energy = 2;
        gameState.maxEnergy = 5;
        gameState.gold = 100;
        gameState.noAds = false;
        const b = document.getElementById('btn-lives-reward-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'early_dismiss';
    run('watchAdForFreeLife()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(document.getElementById('btn-lives-reward-ad').disabled === false, 'Free life button re-enabled on early dismiss');
    assert(run('gameState.energy') === 2, 'Energy unchanged on early dismiss');

    clearToasts();
    scenario.mode = 'reward_and_dismiss';
    run('watchAdForFreeLife()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.energy') === 3, `Energy incremented 2 -> ${run('gameState.energy')}`);
    assert(run('gameState.gold') === 115, `Gold incremented 100 -> ${run('gameState.gold')}`);
    assert(getToastTexts().some((t) => t.includes('+1 Kutsal Can')), `Free life toast visible: ${JSON.stringify(getToastTexts())}`);

    // 4. watchAdForQuickBooster -> lock + cancel unlock + reward delivery
    console.log('\n[TEST 4] watchAdForQuickBooster lock, cancel unlock, and inventory credit');
    clearToasts();
    run(`
        gameState.unlockedLevel = 5;
        gameState.currentPlayingLevel = 5;
        activeQuickBuyGod = 'zeus';
        gameState.inventory = { zeus: 1, athena: 0, hermes: 0, ares: 0 };
        const b = document.getElementById('btn-quick-buy-ad-free');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'early_dismiss';
    run('watchAdForQuickBooster()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(document.getElementById('btn-quick-buy-ad-free').disabled === false, 'Quick booster button unlocked on early dismiss');
    assert(run('gameState.inventory.zeus') === 1, 'Zeus count unchanged on early dismiss');

    clearToasts();
    scenario.mode = 'reward_and_dismiss';
    run('watchAdForQuickBooster()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.inventory.zeus') === 2, `Zeus incremented 1 -> ${run('gameState.inventory.zeus')}`);
    assert(getToastTexts().some((t) => t.includes('İlahi Lütuf')), `Quick booster toast visible: ${JSON.stringify(getToastTexts())}`);

    // 5. claimStoreAdChest -> lock + cancel unlock + reward + 3/3 limit
    console.log('\n[TEST 5] claimStoreAdChest lock, cancel unlock, and +50 gold');
    clearToasts();
    run(`
        gameState.gold = 100;
        gameState.dailyHub.adChestDate = new Date().toDateString();
        gameState.dailyHub.adChestCount = 0;
        window._storeAdChestLoading = false;
    `);
    scenario.mode = 'early_dismiss';
    run('claimStoreAdChest()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('window._storeAdChestLoading') === false, 'Ad chest lock released on early dismiss');
    assert(run('gameState.gold') === 100, 'Gold unchanged on early dismiss');

    clearToasts();
    scenario.mode = 'reward_and_dismiss';
    run('claimStoreAdChest()');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.gold') === 150, `Store ad chest credited +50 gold (100 -> ${run('gameState.gold')})`);
    assert(run('gameState.dailyHub.adChestCount') === 1, `Ad chest count incremented to 1`);
    assert(getToastTexts().some((t) => t.includes('+50 Altın')), `Ad chest toast visible: ${JSON.stringify(getToastTexts())}`);

    assert(AdMob._getActiveListenerCount() === 0, `Zero leaked AdMob listeners at end (got ${AdMob._getActiveListenerCount()})`);
    console.log('\n🎉 ALL REWARDED VIDEO BUTTONS PASSED END-TO-END VERIFICATION!');
    process.exit(0);
}

runTests().catch((err) => {
    console.error('❌ Test suite crashed:', err);
    process.exit(1);
});
