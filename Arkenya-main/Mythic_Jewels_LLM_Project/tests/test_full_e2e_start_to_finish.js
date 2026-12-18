const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('=========================================================================');
console.log('🚀 ARKENYA FULL START-TO-FINISH E2E TEST SUITE (ALL FLOWS & 11 AD BUTTONS)');
console.log('=========================================================================');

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

let passCount = 0;
let failCount = 0;
const failures = [];

function assert(condition, message) {
    if (!condition) {
        failCount++;
        failures.push(message);
        console.error(`❌ FAIL: ${message}`);
    } else {
        passCount++;
        console.log(`✅ PASS: ${message}`);
    }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate, timeoutMs = 2200, stepMs = 20) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return true;
        await wait(stepMs);
    }
    return predicate();
}

function getToastTexts() {
    return Array.from(document.querySelectorAll('#toast-container .toast-msg')).map((el) => el.innerText);
}

function clearToasts() {
    const c = document.getElementById('toast-container');
    if (c) c.innerHTML = '';
    run('lastToastMsg = ""; lastToastTime = 0;');
}

function installMockAdMob(scenarioRef) {
    const listeners = {};
    let activeListenerCount = 0;

    const emit = (eventName, payload) => {
        (listeners[eventName] || []).slice().forEach((cb) => cb(payload));
    };

    const AdMob = {
        _showCount: 0,
        _prepareCount: 0,
        _lastShowOptions: null,
        _getActiveListenerCount: () => activeListenerCount,
        initialize: async () => ({}),
        prepareRewardVideoAd: async ({ adId }) => {
            AdMob._prepareCount++;
            return { adUnitId: adId };
        },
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
            AdMob._showCount++;
            AdMob._lastShowOptions = options;
            const mode = scenarioRef.mode;
            return new Promise((resolve, reject) => {
                if (mode === 'reward_then_dismiss') {
                    setTimeout(() => {
                        const item = { type: 'reward', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 30);
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 110);
                } else if (mode === 'dismiss_then_late_reward') {
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 30);
                    setTimeout(() => {
                        const item = { type: 'reward', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 150);
                } else if (mode === 'early_dismiss') {
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 30);
                } else if (mode === 'failed_to_show') {
                    setTimeout(() => {
                        emit('onRewardedVideoAdFailedToShow', { code: 3, message: 'NO_FILL' });
                        reject({ code: 3, message: 'NO_FILL' });
                    }, 30);
                } else if (mode === 'fast_reward') {
                    setTimeout(() => {
                        const item = { type: 'reward', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 15);
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 35);
                } else if (mode === 'slow_ad_for_spam_test') {
                    setTimeout(() => {
                        const item = { type: 'reward', amount: 1 };
                        emit('onRewardedVideoAdReward', item);
                        resolve(item);
                    }, 120);
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 220);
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

async function runFullE2E() {
    const scenario = { mode: 'reward_then_dismiss' };
    const AdMob = installMockAdMob(scenario);

    // =========================================================================
    // PHASE 1: FRESH LAUNCH, ONBOARDING & STORE LOCK (LEVEL 1 -> LEVEL 5)
    // =========================================================================
    console.log('\n--- PHASE 1: Fresh Launch, Onboarding & Store Gate ---');
    clearToasts();
    run(`
        localStorage.clear();
        gameState.unlockedLevel = 1;
        gameState.currentPlayingLevel = 1;
        gameState.energy = 5;
        gameState.maxEnergy = 5;
        gameState.gold = 100;
        gameState.gems = 10;
        gameState.totalScore = 0;
        gameState.weeklyScore = 0;
        gameState.monthlyScore = 0;
        gameState.noAds = false;
        gameState.hasPurchasedNoAds = false;
        gameState.dailyHub = {
            freeGiftDate: null,
            adChestDate: new Date().toDateString(),
            adChestCount: 0,
            adChestTimestamp: 0,
            quickGoldAdDate: new Date().toDateString(),
            quickGoldAdCount: 0,
            quickGemsAdDate: new Date().toDateString(),
            quickGemsAdCount: 0,
            victoryLifeAdDate: null,
            questsDate: new Date().toDateString(),
            quests: { q1_gems: 0, q2_levels: 0, q3_powers: 0, claimed: { q1: false, q2: false, q3: false, master: false } }
        };
        syncAllHUDs();
    `);

    // Store must be locked at Level 1
    run('openStoreScreen()');
    assert(getToastTexts().some((t) => t.includes('5. Bölümden')), 'Store locked at Level 1 with guidance toast');

    // Unlock Level 5 -> Store opens cleanly
    clearToasts();
    run('gameState.unlockedLevel = 5; gameState.currentPlayingLevel = 5; saveGame(); openStoreScreen();');
    assert(run('currentActiveScreen') === 'screen-store', `Store opens at Level 5 (active: ${run('currentActiveScreen')})`);

    // =========================================================================
    // PHASE 2: GOLD (+10, 5/5) & GEMS (+3, 3/3) CURRENCY SHORTCUTS
    // =========================================================================
    console.log('\n--- PHASE 2: Currency Shortcuts (Gold 5/5 & Gems 3/3) ---');
    clearToasts();
    scenario.mode = 'reward_then_dismiss';
    run("watchAdForCurrencyShortcut('gold')");
    await wait(65);
    assert(run('gameState.gold') === 100, 'Gold NOT credited while fullscreen ad is still open');
    assert(getToastTexts().length === 0, 'Toast NOT fired behind fullscreen ad');
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.gold') === 110 && run('gameState.dailyHub.quickGoldAdCount') === 1, 'Gold +10 & count 1/5 credited after dismiss');

    // Bridge-delay reverse order on Gems
    clearToasts();
    scenario.mode = 'dismiss_then_late_reward';
    run("watchAdForCurrencyShortcut('gems')");
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.gems') === 13 && run('gameState.dailyHub.quickGemsAdCount') === 1, 'Gems +3 & count 1/3 credited despite late reward signal');

    // Early dismiss on Gold
    clearToasts();
    scenario.mode = 'early_dismiss';
    run("watchAdForCurrencyShortcut('gold')");
    await waitFor(() => getToastTexts().length > 0, 2000);
    assert(run('gameState.gold') === 110 && run('gameState.dailyHub.quickGoldAdCount') === 1, 'Early dismiss grants no gold and does not increment counter');
    assert(run('window._currencyShortcutAdLoading') === false, 'Currency shortcut lock released on early dismiss');

    // Fill Gold to 5/5 and verify 6th blocked
    scenario.mode = 'fast_reward';
    for (let i = 2; i <= 5; i++) {
        clearToasts();
        run("watchAdForCurrencyShortcut('gold')");
        await waitFor(() => run('gameState.dailyHub.quickGoldAdCount') === i && !run('window._currencyShortcutAdLoading'), 1500);
    }
    const showsBefore6thGold = AdMob._showCount;
    clearToasts();
    run("watchAdForCurrencyShortcut('gold')");
    await wait(60);
    assert(AdMob._showCount === showsBefore6thGold && getToastTexts().some((t) => t.includes('(5/5)')), 'Gold 6th click blocked at 5/5 daily limit');
    assert(document.getElementById('mainmenu-gold-plus-btn').textContent === '✓', 'Gold plus button shows ✓ at 5/5');

    // Fill Gems to 3/3 and verify 4th blocked
    for (let i = 2; i <= 3; i++) {
        clearToasts();
        run("watchAdForCurrencyShortcut('gems')");
        await waitFor(() => run('gameState.dailyHub.quickGemsAdCount') === i && !run('window._currencyShortcutAdLoading'), 1500);
    }
    const showsBefore4thGem = AdMob._showCount;
    clearToasts();
    run("watchAdForCurrencyShortcut('gems')");
    await wait(60);
    assert(AdMob._showCount === showsBefore4thGem && getToastTexts().some((t) => t.includes('(3/3)')), 'Gems 4th click blocked at 3/3 daily limit');
    assert(document.getElementById('mainmenu-gems-plus-btn').textContent === '✓', 'Gems plus button shows ✓ at 3/3');

    // =========================================================================
    // PHASE 3: STORE AD CHEST (+50 GOLD, 3/3 DAILY LIMIT)
    // =========================================================================
    console.log('\n--- PHASE 3: Store Ad Chest (+50 Gold, 3/3 Daily Limit) ---');
    const goldBeforeChest = run('gameState.gold');
    for (let i = 1; i <= 3; i++) {
        clearToasts();
        run('claimStoreAdChest()');
        await waitFor(() => run('gameState.dailyHub.adChestCount') === i && !run('window._storeAdChestLoading'), 1500);
    }
    assert(run('gameState.gold') === goldBeforeChest + 150, `Store Ad Chest 3/3 granted +150 gold (${goldBeforeChest} -> ${run('gameState.gold')})`);
    const showsBefore4thChest = AdMob._showCount;
    clearToasts();
    run('claimStoreAdChest()');
    await wait(60);
    assert(AdMob._showCount === showsBefore4thChest && getToastTexts().some((t) => t.includes('(3/3)')), 'Store Ad Chest 4th click blocked at 3/3 limit');

    // =========================================================================
    // PHASE 4: GAMEPLAY ADS (SAVE ME +5 MOVES 2/2, QUICK BOOSTER, DEFEAT, VICTORY)
    // =========================================================================
    console.log('\n--- PHASE 4: Gameplay, Defeat, Victory & Life Video Buttons ---');

    // 4A. Quick Booster (+1 Zeus)
    clearToasts();
    run(`
        activeQuickBuyGod = 'zeus';
        gameState.inventory = { zeus: 1, athena: 0, hermes: 0, ares: 0 };
        const b = document.getElementById('btn-quick-buy-ad-free');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'fast_reward';
    run('watchAdForQuickBooster()');
    await waitFor(() => run('gameState.inventory.zeus') === 2, 1500);
    assert(run('gameState.inventory.zeus') === 2, 'Quick Booster ad added +1 Zeus (1 -> 2)');

    // 4B. Save Me Extra Moves (+5 Moves, 2/2 per-level limit)
    clearToasts();
    run(`
        levelAdMovesUsedCount = 0;
        gameMoves = 0;
        const b = document.getElementById('btn-save-me-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    for (let i = 1; i <= 2; i++) {
        run('watchAdForExtraMoves()');
        await waitFor(() => run('levelAdMovesUsedCount') === i && !run('window.AdGuard.isAdActive'), 1500);
    }
    assert(run('levelAdMovesUsedCount') === 2 && run('gameMoves') >= 10, `Save Me granted +10 moves across 2/2 ads (gameMoves=${run('gameMoves')})`);
    const showsBefore3rdSaveMe = AdMob._showCount;
    clearToasts();
    run('watchAdForExtraMoves()');
    await wait(60);
    assert(AdMob._showCount === showsBefore3rdSaveMe && getToastTexts().some((t) => t.includes('2/2')), 'Save Me 3rd click blocked at 2/2 level limit');

    // 4C. Defeat Bonus (+2 Moves) — cancel then success
    clearToasts();
    run(`
        gameState.defeatBonusMoves = 0;
        const b = document.getElementById('btn-defeat-reward-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'early_dismiss';
    run('watchAdForDefeatBonus()');
    await waitFor(() => !run('window.AdGuard.isAdActive') && getToastTexts().some((t) => t.includes('tamamlanmadan')), 2000);
    assert(document.getElementById('btn-defeat-reward-ad').dataset.adLoading === 'false' && run('gameState.defeatBonusMoves') === 0, 'Defeat Bonus early dismiss unlocked without granting bonus');

    // 4D. Defeat Last Life (+1 Energy)
    clearToasts();
    run(`
        window._defeatLastLifeAdUsed = false;
        gameState.energy = 1;
        gameState.maxEnergy = 5;
        const b = document.getElementById('btn-defeat-last-life-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    scenario.mode = 'fast_reward';
    run('watchAdForDefeatLastLife()');
    await waitFor(() => run('gameState.energy') === 2, 1500);
    assert(run('gameState.energy') === 2 && run('window._defeatLastLifeAdUsed') === true, 'Defeat Last Life granted +1 energy (1 -> 2) and marked used');

    // 4E. Victory Extra Life (+1 Energy, Daily 1/1 limit)
    clearToasts();
    run(`
        gameState.energy = 1;
        gameState.dailyHub.victoryLifeAdDate = null;
        const b = document.getElementById('btn-victory-extra-life-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    run('watchAdForVictoryExtraLife()');
    await waitFor(() => run('gameState.energy') === 2, 1500);
    assert(run('gameState.energy') === 2 && run('gameState.dailyHub.victoryLifeAdDate') === new Date().toDateString(), 'Victory Extra Life granted +1 energy and recorded daily date');
    const showsBefore2ndVicLife = AdMob._showCount;
    clearToasts();
    run('gameState.energy = 1; const b = document.getElementById("btn-victory-extra-life-ad"); if (b) b.disabled = false; watchAdForVictoryExtraLife();');
    await wait(60);
    assert(AdMob._showCount === showsBefore2ndVicLife && getToastTexts().some((t) => t.includes('zaten kullandın')), 'Victory Extra Life 2nd daily click blocked');

    // 4F. Out-of-Lives (+1 Energy & +15 Gold)
    clearToasts();
    const goldBeforeLife = run('gameState.gold');
    run(`
        gameState.energy = 0;
        const b = document.getElementById('btn-lives-reward-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    run('watchAdForFreeLife()');
    await waitFor(() => run('gameState.energy') === 1, 1500);
    assert(run('gameState.energy') === 1 && run('gameState.gold') === goldBeforeLife + 15, 'Out-of-Lives granted +1 energy & +15 gold');

    // 4G. Victory 2X Rewards (+Score to weeklyScore/monthlyScore/totalScore + Gold + Gems)
    clearToasts();
    run(`
        gameScore = 600;
        lastVictoryEarnedGold = 120;
        lastVictoryEarnedGems = 4;
        gameState.totalScore = 2000;
        gameState.weeklyScore = 1000;
        gameState.monthlyScore = 1500;
        const b = document.getElementById('btn-victory-double-ad');
        if (b) { b.disabled = false; b.dataset.adLoading = 'false'; }
    `);
    const goldBefore2X = run('gameState.gold');
    const gemsBefore2X = run('gameState.gems');
    run('watchAdToDoubleVictoryRewards()');
    await waitFor(() => run('gameState.weeklyScore') === 1600, 1500);
    assert(run('gameState.weeklyScore') === 1600 && run('gameState.monthlyScore') === 2100 && run('gameState.totalScore') === 2600, 'Victory 2X updated weeklyScore, monthlyScore, totalScore');
    assert(run('gameState.gold') === goldBefore2X + 120 && run('gameState.gems') === gemsBefore2X + 4, 'Victory 2X doubled gold & gems in profile');
    assert(window.localStorage.getItem('arkenya_player_score_weekly') === '1600' && window.localStorage.getItem('arkenya_player_score_monthly') === '2100', 'Victory 2X persisted league scores to localStorage');

    // 4H. League Refresh Ad
    clearToasts();
    run(`const b = document.getElementById('btn-refresh-lb'); if (b) b.dataset.adLoading = 'false';`);
    run('refreshLeaderboard()');
    await waitFor(() => getToastTexts().length > 0, 1500);
    assert(document.getElementById('btn-refresh-lb').dataset.adLoading === 'false', 'League Refresh unlocked after ad');

    // =========================================================================
    // PHASE 5: BOTTLENECK, FAILURE & PERSISTENCE RESILIENCE
    // =========================================================================
    console.log('\n--- PHASE 5: Failed-To-Show, Spam Guard & Persistence ---');

    // 5A. onRewardedVideoAdFailedToShow -> error toast, full state reset, 0 leaked listeners
    await waitFor(() => !run('window.AdGuard.isAdActive'), 1500);
    await wait(300); // Allow any pending post-ad toast from Phase 4 to flush
    clearToasts();
    run(`
        gameState.dailyHub.quickGoldAdCount = 0;
        window._currencyShortcutAdLoading = false;
    `);
    scenario.mode = 'failed_to_show';
    run("watchAdForCurrencyShortcut('gold')");
    await waitFor(() => !run('window.AdGuard.isAdActive') && getToastTexts().some((t) => t.includes('hazır değil')), 2000);
    assert(run('window.AdGuard.isAdActive') === false && run('isSwapping') === false, 'AdGuard.isAdActive and isSwapping reset on failed_to_show');
    assert(run('window._currencyShortcutAdLoading') === false, 'Button lock released on failed_to_show');
    assert(getToastTexts().some((t) => t.includes('hazır değil')), `Error toast displayed on failed_to_show: ${JSON.stringify(getToastTexts())}`);

    // 5B. Double-tap spam while an ad is actively showing
    clearToasts();
    scenario.mode = 'slow_ad_for_spam_test';
    const showBeforeSpam = AdMob._showCount;
    run("watchAdForCurrencyShortcut('gold')");
    await wait(30);
    run('watchAdForFreeLife()'); // Second concurrent ad click while first is active
    await waitFor(() => getToastTexts().some((t) => t.includes('zaten hazırlanıyor')), 1000);
    assert(AdMob._showCount === showBeforeSpam + 1, 'Concurrent second ad blocked while first ad is active');
    assert(getToastTexts().some((t) => t.includes('zaten hazırlanıyor')), 'Concurrent tap shows preparing info toast');
    await waitFor(() => run('window.AdGuard.isAdActive') === false, 2000);

    // 5C. Zero listener leak & LocalStorage persistence integrity
    await wait(50);
    assert(AdMob._getActiveListenerCount() === 0, `Zero leaked AdMob listeners across entire E2E run (got ${AdMob._getActiveListenerCount()})`);
    const persisted = JSON.parse(window.localStorage.getItem('arkenya_save_v11'));
    assert(
        persisted &&
        persisted.gold === run('gameState.gold') &&
        persisted.gems === run('gameState.gems') &&
        persisted.weeklyScore === 1600 &&
        persisted.monthlyScore === 2100 &&
        persisted.dailyHub.adChestCount === 3,
        'Full gameState & daily limits persisted accurately to localStorage'
    );

    console.log('\n=========================================================================');
    console.log(`📊 E2E SUMMARY: ${passCount} PASSED | ${failCount} FAILED`);
    console.log('=========================================================================');
    if (failCount > 0) {
        console.error('Failed assertions:', failures);
        process.exit(1);
    }
    process.exit(0);
}

runFullE2E().catch((err) => {
    console.error('❌ E2E suite crashed:', err);
    process.exit(1);
});
