const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('🧪 TESTING UNIFIED 100-GEM & VIDEO +1 LIFE SYSTEM (STORE + MODAL)');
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(predicate, timeoutMs = 2000, stepMs = 20) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return true;
        await wait(stepMs);
    }
    return predicate();
}

function getToasts() {
    return Array.from(document.querySelectorAll('#toast-container .toast-msg')).map((e) => e.innerText);
}
function clearToasts() {
    const c = document.getElementById('toast-container');
    if (c) c.innerHTML = '';
    run('lastToastMsg = ""; lastToastTime = 0;');
}

function installMockAdMob(scenarioRef) {
    const listeners = {};
    let activeCount = 0;
    const emit = (ev, data) => (listeners[ev] || []).slice().forEach((cb) => cb(data));
    const AdMob = {
        _showCount: 0,
        _getActiveCount: () => activeCount,
        initialize: async () => ({}),
        prepareRewardVideoAd: async ({ adId }) => ({ adUnitId: adId }),
        addListener: async (ev, cb) => {
            if (!listeners[ev]) listeners[ev] = [];
            listeners[ev].push(cb);
            activeCount++;
            return {
                remove: () => {
                    const i = listeners[ev].indexOf(cb);
                    if (i !== -1) { listeners[ev].splice(i, 1); activeCount--; }
                }
            };
        },
        showRewardVideoAd: () => {
            AdMob._showCount++;
            return new Promise((resolve) => {
                if (scenarioRef.mode === 'reward') {
                    setTimeout(() => { emit('onRewardedVideoAdReward', { amount: 1 }); resolve({ amount: 1 }); }, 15);
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 35);
                } else {
                    setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 25);
                }
            });
        }
    };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true, Plugins: { AdMob } };
    window.AdGuard.admobInitialized = true;
    return AdMob;
}

async function runTests() {
    const scenario = { mode: 'reward' };
    const AdMob = installMockAdMob(scenario);

    // TEST 1: 5/5 full lives -> both store buttons disabled & zero wasted currency
    console.log('\n[TEST 1] 5/5 Full Lives Guard (Store + Modal)');
    clearToasts();
    run(`
        gameState.unlockedLevel = 5;
        gameState.energy = 5;
        gameState.maxEnergy = 5;
        gameState.gems = 200;
        gameState.gold = 500;
        gameState.dailyHub.storeLifeAdDate = new Date().toDateString();
        gameState.dailyHub.storeLifeAdCount = 0;
        syncAllHUDs(true);
    `);
    const gemsBtn = document.getElementById('btn-store-extra-lives-gems');
    const adBtn = document.getElementById('btn-store-extra-lives-ad');
    assert(gemsBtn.disabled === true && gemsBtn.textContent.includes('DOLU'), 'Store 100-gem button disabled when 5/5 full');
    assert(adBtn.disabled === true && adBtn.textContent.includes('DOLU'), 'Store video button disabled when 5/5 full');

    const showsBefore = AdMob._showCount;
    run('buyStoreExtraLifeWithGems(); watchAdForStoreExtraLife(); buyLivesWithGems(100, 1); buyLivesWithGold(200, 5);');
    await wait(60);
    assert(run('gameState.gems') === 200 && run('gameState.gold') === 500, 'Zero gems/gold deducted when lives already 5/5');
    assert(AdMob._showCount === showsBefore, 'Zero ads opened when lives already 5/5');

    // TEST 2: energy = 4 (< 5) -> buttons active; < 100 gems suggests video; 100 gems gives +1 -> 5/5 -> buttons lock!
    console.log('\n[TEST 2] 4/5 Lives -> 100 Gems Purchase -> Auto-Disable at 5/5');
    clearToasts();
    run('gameState.energy = 4; gameState.gems = 60; syncAllHUDs(true);');
    assert(gemsBtn.disabled === false && gemsBtn.textContent === '100 💎', 'Store 100-gem button active at 4/5');
    assert(adBtn.disabled === false && adBtn.textContent === '📺 Video (0/3)', 'Store video button active with (0/3) counter');

    run('buyStoreExtraLifeWithGems()');
    assert(run('gameState.gems') === 60 && run('gameState.energy') === 4, '60 gems rejected (< 100 required)');
    assert(getToasts().some((t) => t.includes('100') && t.includes('Video')), 'Insufficient gems toast guides user to video');

    clearToasts();
    run('gameState.gems = 100; buyStoreExtraLifeWithGems();');
    assert(run('gameState.gems') === 0 && run('gameState.energy') === 5, '100 gems deducted and +1 life granted (4 -> 5)');
    assert(gemsBtn.disabled === true && adBtn.disabled === true, 'Both store buttons auto-disabled immediately upon reaching 5/5');

    // TEST 3: Video +1 Life flow with daily 0/3 -> 3/3 counter & early dismiss safety
    console.log('\n[TEST 3] Store Video +1 Life (0/3 -> 3/3 Daily Counter & Early Dismiss)');
    clearToasts();
    run('gameState.energy = 1; gameState.dailyHub.storeLifeAdCount = 0; syncAllHUDs(true);');

    // Early dismiss first
    scenario.mode = 'early';
    run('watchAdForStoreExtraLife()');
    await waitFor(() => !run('window.AdGuard.isAdActive') && getToasts().some((t) => t.includes('tamamlanmadan')), 2000);
    assert(run('gameState.energy') === 1 && run('gameState.dailyHub.storeLifeAdCount') === 0, 'Early dismiss grants no life and does not increment counter');
    assert(adBtn.disabled === false, 'Video button re-enabled after early dismiss');

    // Watch 3 successful videos (energy 1 -> 2 -> 3 -> 4, counter 0/3 -> 3/3)
    scenario.mode = 'reward';
    for (let i = 1; i <= 3; i++) {
        clearToasts();
        run('watchAdForStoreExtraLife()');
        await waitFor(() => run('gameState.dailyHub.storeLifeAdCount') === i && !run('window._storeExtraLifeAdLoading'), 1500);
        assert(run('gameState.energy') === 1 + i, `Video #${i} credited +1 life (energy=${run('gameState.energy')})`);
    }
    assert(adBtn.disabled === true && adBtn.textContent.includes('3/3'), `Video button disabled at daily limit (text=${adBtn.textContent})`);
    assert(gemsBtn.disabled === false, '100-gem button still active at 4/5 even after 3/3 video limit');

    // TEST 4: modal-out-of-lives also enforces 100 gems for +1 life
    console.log('\n[TEST 4] modal-out-of-lives 100-Gem Consistency');
    const modalGemBtn = document.getElementById('btn-outoflives-buy-gems');
    assert(modalGemBtn && modalGemBtn.textContent.includes('100 Elmas'), 'Out-of-lives modal button displays 100 Elmas (+1 Can)');
    clearToasts();
    run('gameState.energy = 0; gameState.gems = 80; buyLivesWithGems(100, 1);');
    assert(run('gameState.energy') === 0 && run('gameState.gems') === 80, 'Modal rejects < 100 gems');
    assert(getToasts().some((t) => t.includes('Video')), 'Modal insufficient gems toast suggests video');

    run('gameState.gems = 120; buyLivesWithGems(100, 1);');
    assert(run('gameState.energy') === 1 && run('gameState.gems') === 20, 'Modal 100 gems grants +1 life (0 -> 1) and leaves 20 gems');
    assert(AdMob._getActiveCount() === 0, 'Zero leaked AdMob listeners');

    console.log('\n🎉 ALL UNIFIED 100-GEM & VIDEO LIFE TESTS PASSED!');
    process.exit(0);
}

runTests().catch((err) => {
    console.error('❌ Test crashed:', err);
    process.exit(1);
});
