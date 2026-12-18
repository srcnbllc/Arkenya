const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');

console.log('===================================================================');
console.log('📱 TESTING ANDROID & iOS COMPATIBILITY, SPLASH BRANDING & PARITY');
console.log('===================================================================');

const root = path.resolve(__dirname, '..');
function assert(cond, msg) {
    if (!cond) {
        console.error(`❌ FAIL: ${msg}`);
        process.exit(1);
    }
    console.log(`✅ PASS: ${msg}`);
}
function sha256(p) {
    return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

// 1. Zero Capacitor Splash Branding on Android & iOS
console.log('\n[TEST 1] Zero Capacitor Splash Logo & Native Splash Configuration');
const androidSplashPaths = [
    'android/app/src/main/res/drawable/splash.png',
    'android/app/src/main/res/drawable-port-mdpi/splash.png',
    'android/app/src/main/res/drawable-port-hdpi/splash.png',
    'android/app/src/main/res/drawable-port-xhdpi/splash.png',
    'android/app/src/main/res/drawable-port-xxhdpi/splash.png',
    'android/app/src/main/res/drawable-port-xxxhdpi/splash.png',
    'android/app/src/main/res/drawable-land-mdpi/splash.png',
    'android/app/src/main/res/drawable-land-hdpi/splash.png',
    'android/app/src/main/res/drawable-land-xhdpi/splash.png',
    'android/app/src/main/res/drawable-land-xxhdpi/splash.png',
    'android/app/src/main/res/drawable-land-xxxhdpi/splash.png'
];
androidSplashPaths.forEach((rel) => {
    const full = path.join(root, rel);
    assert(fs.existsSync(full), `Android splash exists: ${rel}`);
    const sz = fs.statSync(full).size;
    assert(sz > 20000, `Android splash replaced with branded Arkenya artwork (${rel}: ${sz} bytes)`);
});

const iosSplashPaths = [
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-1.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-2.png'
];
iosSplashPaths.forEach((rel) => {
    const full = path.join(root, rel);
    assert(fs.existsSync(full), `iOS splash exists: ${rel}`);
    const sz = fs.statSync(full).size;
    assert(sz > 100000, `iOS splash replaced with branded Arkenya artwork (${rel}: ${sz} bytes)`);
});

const stylesXml = fs.readFileSync(path.join(root, 'android/app/src/main/res/values/styles.xml'), 'utf8');
assert(stylesXml.includes('windowSplashScreenBackground') && stylesXml.includes('#04060a'), 'Android 12+ styles.xml sets dark #04060a splash background');
assert(stylesXml.includes('windowSplashScreenAnimatedIcon') && stylesXml.includes('@mipmap/ic_launcher_foreground'), 'Android 12+ styles.xml sets Arkenya adaptive icon for splash');
assert(stylesXml.includes('postSplashScreenTheme'), 'Android 12+ styles.xml defines postSplashScreenTheme');

const storyboard = fs.readFileSync(path.join(root, 'ios/App/App/Base.lproj/LaunchScreen.storyboard'), 'utf8');
assert(!storyboard.includes('systemBackgroundColor'), 'iOS LaunchScreen.storyboard removed white systemBackgroundColor');
assert(storyboard.includes('red="0.01568627451"'), 'iOS LaunchScreen.storyboard uses dark #04060a background');

const capConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
assert(capConfig.backgroundColor === '#04060a', 'capacitor.config.json backgroundColor is #04060a');
assert(capConfig.android.webContentsDebuggingEnabled === false, 'Android WebView debugging disabled for release');
assert(capConfig.plugins.SplashScreen.splashFullScreen === true && capConfig.plugins.SplashScreen.splashImmersive === true, 'SplashScreen configured fullscreen & immersive');

// 2. Web / Android / iOS Bit-Perfect File Parity
console.log('\n[TEST 2] Web, Android & iOS Bit-Perfect Parity');
const wwwHash = sha256(path.join(root, 'www/index.html'));
const androidHash = sha256(path.join(root, 'android/app/src/main/assets/public/index.html'));
const iosHash = sha256(path.join(root, 'ios/App/App/public/index.html'));
assert(wwwHash === androidHash, 'Android public/index.html matches www/index.html bit-for-bit');
assert(wwwHash === iosHash, 'iOS public/index.html matches www/index.html bit-for-bit');

// 3. Safe-Area, Viewport & Dual-Platform AdMob Runtime Verification
console.log('\n[TEST 3] Safe-Area CSS, Android/iOS AdMob Unit IDs & Dual-Platform Reward Flow');
const html = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
assert(html.includes('viewport-fit=cover'), 'Viewport includes viewport-fit=cover for notched iOS/Android screens');
assert(html.includes('env(safe-area-inset-top') && html.includes('env(safe-area-inset-bottom'), 'CSS respects iOS/Android safe-area insets');

const dom = new JSDOM(html, {
    url: 'http://localhost',
    runScripts: 'dangerously',
    beforeParse(win) {
        win.AudioContext = class {
            constructor() { this.state = 'running'; }
            suspend() { this.state = 'suspended'; return Promise.resolve(); }
            resume() { this.state = 'running'; return Promise.resolve(); }
            createOscillator() { return { connect: () => {}, frequency: { setValueAtTime: () => {} }, start: () => {}, stop: () => {} }; }
            createGain() { return { connect: () => {}, gain: { setValueAtTime: () => {} } }; }
        };
        win.requestAnimationFrame = (cb) => setTimeout(cb, 16);
    }
});

const { window } = dom;

async function testPlatformAdFlow(platformName) {
    const listeners = {};
    let activeCount = 0;
    const emit = (ev, data) => (listeners[ev] || []).slice().forEach((cb) => cb(data));
    let usedAdId = null;

    window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => platformName,
        isPluginAvailable: (n) => n === 'AdMob',
        Plugins: {
            AdMob: {
                initialize: async () => ({}),
                prepareRewardVideoAd: async ({ adId }) => { usedAdId = adId; return { adUnitId: adId }; },
                addListener: async (ev, cb) => {
                    if (!listeners[ev]) listeners[ev] = [];
                    listeners[ev].push(cb);
                    activeCount++;
                    return { remove: () => { const i = listeners[ev].indexOf(cb); if (i !== -1) { listeners[ev].splice(i, 1); activeCount--; } } };
                },
                showRewardVideoAd: ({ adId }) => {
                    usedAdId = adId;
                    return new Promise((resolve) => {
                        setTimeout(() => { emit('onRewardedVideoAdReward', { amount: 1 }); resolve({ amount: 1 }); }, 15);
                        setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 35);
                    });
                }
            }
        }
    };
    window.AdGuard.admobInitialized = true;
    window.AdGuard._rewardedReady = false;
    window.AdGuard._preparedAdId = null;

    let rewarded = false;
    await window.AdGuard.showRewardedAd('TEST', () => { rewarded = true; }, 'coins');
    assert(rewarded === true, `[${platformName.toUpperCase()}] Two-stage rewarded ad credited after dismiss`);
    assert(activeCount === 0, `[${platformName.toUpperCase()}] Zero leaked AdMob listeners`);
    assert(typeof usedAdId === 'string' && usedAdId.startsWith('ca-app-pub-'), `[${platformName.toUpperCase()}] Valid AdMob unit ID used (${usedAdId})`);
}

(async () => {
    await testPlatformAdFlow('android');
    await testPlatformAdFlow('ios');
    console.log('\n🎉 ALL ANDROID & iOS COMPATIBILITY & ZERO-CAPACITOR BRANDING CHECKS PASSED!');
    process.exit(0);
})().catch((e) => {
    console.error('❌ Compatibility test crashed:', e);
    process.exit(1);
});
