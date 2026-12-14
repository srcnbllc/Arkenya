# ARKENYA — Mevcut Sistem Durum Denetimi (Sprint 0 Audit)

**Proje:** `Arkenya-main/Mythic_Jewels_LLM_Project`  
**Platform:** Android + iOS (Capacitor 8.5.2, WebView / WKWebView)  
**Merkezi Oyun Katmanı:** `www/index.html` (22.608 satır, ~1.20 MB)

## 1. Mimari Harita ve Temel Dosyalar
- `www/index.html` — Monolitik oyun motoru, CSS, 50 bölüm `LEVEL_DATA` (L11407–L11457), puanlama, booster, reklam/SaveMe ve `localStorage` kaydı.
- `www/js/pixi.min.js` — PixiJS v7.4.2 (456 KB).
- `www/Assets/` — 154 dosya, toplam 50.89 MB (`narrator_audio_data.js` 8.26 MB; birden fazla 1.2–1.4 MB PNG).
- `android/app/src/main/java/com/mythic/jewels/MainActivity.java` — Immersive Sticky tam ekran, cutout, WebView ayarları (`LAYER_TYPE_NONE`), geri tuşu ve Play In-App Update.
- `android/app/src/main/AndroidManifest.xml` — `hardwareAccelerated="true"`, `screenOrientation="sensor"`, `BILLING` izni yorum satırında.
- `capacitor.config.json` — `webDir: "www"`, `webContentsDebuggingEnabled: true`, `StatusBar.overlay: true`, `ScreenOrientation.orientation: "portrait"`.
- `sync_distribution_targets.js` — `www/index.html` dosyasını SHA-256 doğrulaması ile 6 hedefe kopyalar.

## 2. Kanıtlanan Kök Nedenler
1. **Bölüm 8+ Zorluk ve Hamle Matematiği:**
   - `addCappedMoveScore()` (L15393–L15408) her hamlede kazanılabilecek puanı `perMoveScoreCap = floor((gameTarget / minMovesReq) * clutchCapBoost)` ile sert biçimde keserek büyük kombo ve çift özel taş ödüllerini çöpe atıyor.
   - `gameMoves` tek doğruluk kaynağından değil, 12+ ayrı noktadan doğrudan değiştiriliyor.
2. **UI / Safe-Area / Dinamik Güç Butonları:**
   - `updateGameplayPowerups()` (L17637–L17690) her çağrıda `dock.innerHTML` içeriğini sıfırdan yeniden oluşturuyor.
   - `AndroidManifest.xml` (`sensor`) ile `capacitor.config.json` (`portrait`) yön ayarı çelişiyor; Android immersive modda `env(safe-area-inset-bottom)` 0px dönebildiğinden alt bar sistem navigasyonuyla çakışabiliyor.
3. **Performans ve Konfigürasyon:**
   - 282 `box-shadow`, 11 `requestAnimationFrame`, 6 `setInterval`, 122 `setTimeout`, 50.89 MB asset ve açık bırakılmış `webContentsDebuggingEnabled: true`.
4. **Veri Saklama ve Ekonomi:**
   - `localStorage` + `computeSaveChecksum` (L9268) / `saveGame` (L9537) kullanılıyor; backend/Firebase yok.
   - Reklam ödülü (+5 hamle) için tekil işlem (idempotency) koruması güçlendirilmeli.
