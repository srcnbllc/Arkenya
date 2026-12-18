const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('🧪 TESTING NATIVE REWARDED CURRENCY ADS & DAILY LIMITS');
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
async function waitFor(predicate, timeoutMs = 1500, stepMs = 25) {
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
        const list = (listeners[eventName] || []).slice();
        list.forEach((cb) => cb(payload));
    };

    const AdMob = {
        _lastShowOptions: null,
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
        showRewardVideoAd: (options) => {
            AdMob._lastShowOptions = options;
            AdMob._showCount++;
            const mode = scenarioRef.mode;
            return new Promise((resolve, reject) => {
                if (mode === 'reward_then_dismiss') {
                    // Normal Android flow: reward arrives while ad is still open, user closes 120ms later
                    setTimeout(() => {
                        const item = { type: 'coins', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 40);
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 160);
                } else if (mode === 'dismiss_then_late_reward') {
                    // Race condition flow: dismiss fires before delayed reward arrives on resume
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 40);
                    setTimeout(() => {
                        const item = { type: 'coins', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 180);
                } else if (mode === 'early_dismiss_no_reward') {
                    // User closed ad before finishing -> only dismiss fires
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 40);
                } else if (mode === 'instant_reward_and_dismiss') {
                    setTimeout(() => {
                        const item = { type: 'coins', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 15);
                    setTimeout(() => {
                        emit('onRewardedVideoAdDismissed', {});
                    }, 35);
                } else if (mode === 'failed_to_show') {
                    setTimeout(() => {
                        emit('onRewardedVideoAdFailedToShow', { code: 3, message: 'NO_FILL' });
                        reject(new Error('NO_FILL'));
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
    const scenario = { mode: 'reward_then_dismiss' };
    const AdMob = installMockAdMob(scenario);

    // Reset clean game state
    run(`
        gameState.gold = 100;
        gameState.gems = 10;
        gameState.dailyHub = {
            freeGiftDate: null,
            adChestDate: null,
            adChestCount: 0,
            adChestTimestamp: 0,
            quickGoldAdDate: new Date().toDateString(),
            quickGoldAdCount: 0,
            quickGemsAdDate: new Date().toDateString(),
            quickGemsAdCount: 0,
            questsDate: new Date().toDateString(),
            quests: { q1_gems: 0, q2_levels: 0, q3_powers: 0, claimed: { q1: false, q2: false, q3: false, master: false } }
        };
        window._currencyShortcutAdLoading = false;
        syncAllHUDs();
    `);

    // ---------------------------------------------------------
    // SCENARIO 1: Normal flow — reward fires while ad open, credited ONLY after dismiss
    // ---------------------------------------------------------
    console.log('\n[TEST 1] Normal Android flow (reward before dismiss -> credit & toast AFTER dismiss)');
    clearToasts();
    scenario.mode = 'reward_then_dismiss';
    run("watchAdForCurrencyShortcut('gold')");

    // At 90ms: reward event already fired (40ms), but ad NOT dismissed yet (160ms)
    await wait(90);
    assert(run('gameState.gold') === 100, `Gold must NOT be credited before ad dismiss (got ${run('gameState.gold')})`);
    assert(getToastTexts().length === 0, 'Toast must NOT fire behind active ad before dismiss');

    // Wait for dismiss (160ms) + toast delay (220ms)
    await waitFor(() => getToastTexts().length > 0, 1500);
    assert(run('gameState.gold') === 110, `Gold credited +10 after dismiss (100 -> ${run('gameState.gold')})`);
    assert(run('gameState.dailyHub.quickGoldAdCount') === 1, `Daily gold ad count incremented to 1 (got ${run('gameState.dailyHub.quickGoldAdCount')})`);
    assert(AdMob._lastShowOptions && typeof AdMob._lastShowOptions.adId === 'string', 'showRewardVideoAd received explicit adId');
    assert(AdMob._getActiveListenerCount() === 0, `All AdMob listeners cleaned up (remaining: ${AdMob._getActiveListenerCount()})`);
    assert(
        getToastTexts().some((t) => t.includes('+10 Altın') && t.includes('(1/5)')),
        `Reward toast visible after dismiss: ${JSON.stringify(getToastTexts())}`
    );
    assert(String(document.getElementById('hud-gold').innerText) === '110', `HUD gold updated to 110 (got ${document.getElementById('hud-gold').innerText})`);
    assert(document.getElementById('mainmenu-gold-val').textContent === '110', `Main menu gold updated to 110`);
    const saved1 = JSON.parse(window.localStorage.getItem('arkenya_save_v11'));
    assert(saved1.gold === 110 && saved1.dailyHub.quickGoldAdCount === 1, 'Saved to localStorage correctly');

    // ---------------------------------------------------------
    // SCENARIO 2: Reverse order — dismiss fires before late reward (bridge delay)
    // ---------------------------------------------------------
    console.log('\n[TEST 2] Android bridge delay (dismiss fires before late reward event)');
    clearToasts();
    scenario.mode = 'dismiss_then_late_reward';
    run("watchAdForCurrencyShortcut('gems')");

    await waitFor(() => getToastTexts().length > 0, 1500);
    assert(run('gameState.gems') === 13, `Gems credited +3 despite late reward signal (10 -> ${run('gameState.gems')})`);
    assert(run('gameState.dailyHub.quickGemsAdCount') === 1, `Daily gems ad count incremented to 1 (got ${run('gameState.dailyHub.quickGemsAdCount')})`);
    assert(
        getToastTexts().some((t) => t.includes('+3 Elmas') && t.includes('(1/3)')),
        `Gems reward toast visible: ${JSON.stringify(getToastTexts())}`
    );
    assert(AdMob._getActiveListenerCount() === 0, `All AdMob listeners cleaned up after Test 2 (remaining: ${AdMob._getActiveListenerCount()})`);

    // ---------------------------------------------------------
    // SCENARIO 3: Early dismiss without reward -> no credit, no counter bump, unlock
    // ---------------------------------------------------------
    console.log('\n[TEST 3] Early dismiss without earning reward');
    clearToasts();
    scenario.mode = 'early_dismiss_no_reward';
    run("watchAdForCurrencyShortcut('gold')");

    // Dismiss at 40ms + 600ms grace window
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.gold') === 110, `Gold unchanged on early dismiss (got ${run('gameState.gold')})`);
    assert(run('gameState.dailyHub.quickGoldAdCount') === 1, `Daily gold count unchanged (got ${run('gameState.dailyHub.quickGoldAdCount')})`);
    assert(run('window._currencyShortcutAdLoading') === false, 'Shortcut loading lock released on early dismiss');
    assert(
        getToastTexts().some((t) => t.includes('tamamlanmadan')),
        `Early dismiss toast shown: ${JSON.stringify(getToastTexts())}`
    );
    assert(AdMob._getActiveListenerCount() === 0, `All AdMob listeners cleaned up after Test 3`);

    // ---------------------------------------------------------
    // SCENARIO 4: Gold daily limit (5/5) enforcement
    // ---------------------------------------------------------
    console.log('\n[TEST 4] Gold daily limit enforcement (5/5 max)');
    scenario.mode = 'instant_reward_and_dismiss';
    // Already used 1/5 -> run 4 more times to reach 5/5
    for (let i = 2; i <= 5; i++) {
        clearToasts();
        run("watchAdForCurrencyShortcut('gold')");
        await waitFor(() => run('gameState.dailyHub.quickGoldAdCount') === i && run('window._currencyShortcutAdLoading') === false, 1500);
        assert(run('gameState.dailyHub.quickGoldAdCount') === i, `Gold ad #${i} recorded`);
    }
    assert(run('gameState.gold') === 150, `Total gold after 5 ads is 150 (got ${run('gameState.gold')})`);
    assert(document.getElementById('mainmenu-gold-plus-btn').textContent === '✓', 'Gold plus button shows ✓ at 5/5');
    assert(document.getElementById('mainmenu-gold-plus-btn').disabled === true, 'Gold plus button disabled at 5/5');

    // 6th click must NOT open an ad and must show limit toast
    const showCountBefore6th = AdMob._showCount;
    clearToasts();
    run("watchAdForCurrencyShortcut('gold')");
    await wait(100);
    assert(AdMob._showCount === showCountBefore6th, '6th gold click blocked before calling showRewardVideoAd');
    assert(
        getToastTexts().some((t) => t.includes('(5/5)')),
        `Gold daily limit toast shown on 6th click: ${JSON.stringify(getToastTexts())}`
    );

    // ---------------------------------------------------------
    // SCENARIO 5: Gems daily limit (3/3) enforcement
    // ---------------------------------------------------------
    console.log('\n[TEST 5] Gems daily limit enforcement (3/3 max)');
    // Already used 1/3 -> run 2 more times to reach 3/3
    for (let i = 2; i <= 3; i++) {
        clearToasts();
        run("watchAdForCurrencyShortcut('gems')");
        await waitFor(() => run('gameState.dailyHub.quickGemsAdCount') === i && run('window._currencyShortcutAdLoading') === false, 1500);
        assert(run('gameState.dailyHub.quickGemsAdCount') === i, `Gems ad #${i} recorded`);
    }
    assert(run('gameState.gems') === 19, `Total gems after 3 ads is 19 (got ${run('gameState.gems')})`);
    assert(document.getElementById('mainmenu-gems-plus-btn').textContent === '✓', 'Gems plus button shows ✓ at 3/3');
    assert(document.getElementById('mainmenu-gems-plus-btn').disabled === true, 'Gems plus button disabled at 3/3');

    // 4th click must NOT open an ad and must show limit toast
    const showCountBefore4th = AdMob._showCount;
    clearToasts();
    run("watchAdForCurrencyShortcut('gems')");
    await wait(100);
    assert(AdMob._showCount === showCountBefore4th, '4th gems click blocked before calling showRewardVideoAd');
    assert(
        getToastTexts().some((t) => t.includes('(3/3)')),
        `Gems daily limit toast shown on 4th click: ${JSON.stringify(getToastTexts())}`
    );

    console.log('\n🎉 ALL 5 REWARDED CURRENCY AD & DAILY LIMIT SCENARIOS PASSED!');
    process.exit(0);
}

runTests().catch((err) => {
    console.error('❌ Test suite crashed:', err);
    process.exit(1);
});
