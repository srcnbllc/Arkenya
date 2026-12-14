# Arkenya Canlıya Geçiş ve Gerçek Cihaz Hata Düzeltme Uygulama Planı

> **Uygulayıcı Notu:** Bu planı görev görev uygulamak için `superpowers:subagent-driven-development` (önerilen) veya `superpowers:executing-plans` becerisi kullanılır. Adımlar onay kutusu (`- [ ]`) ile takip edilir.

**Amaç:** Canlı yayın öncesi gerçek Android cihaz testlerinde tespit edilen 4 kritik oynanış, bölüm sonu kombo, 18+ bölüm performans ve responsive HTML hizalama sorununu kök nedenleriyle birlikte gidererek Arkenya'yı metro/trafik gibi çevrimdışı ortamlarda bile kusursuz oynanabilir hale getirmek.

**Mimari:** 4 sorunun tamamı tek dosyalı hibrit WebView oyun motoru içinde yer alıyor (`Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html`, ardından `www/index.html`, `index.html` ve Capacitor Android/iOS `public/` klasörlerine senkronize edilir). Düzeltmeler oyuncu deneyimini en çok engelleyenden başlayarak **P0 → P3** sırasıyla, yalnızca belirtiyi değil kök nedeni çözecek şekilde (`superpowers:systematic-debugging`) uygulanacak; ardından otomatik 1–50 bölüm akış testi (`test_full_1_to_50_flow_and_scoring.js`) ve Capacitor senkronizasyonu ile doğrulanacaktır.

**Teknoloji Yığını:** HTML5, CSS3 (GPU hızlandırmalı `transform`, `100dvh`, `safe-area-inset`), Vanilla ES6 JavaScript, Capacitor (Android WebView API 36 / iOS WKWebView), Node.js test aracı.

**Referans:** Gerçek cihaz ön-yayın QA bulguları (2026-12-14) + `Arkenya-main/Mythic_Jewels_LLM_Project/ARKENYA_CURRENT_STATE_AUDIT.md`

---

## Genel Kısıtlar

- **Çevrimdışı / Yolculuk Önceliği:** Ana oynanış, modallar, ekipmanlar (booster) ve bölüm sonu patlamaları internet bağlantısı olmadan (metro/trafik) sıfır hatayla çalışmalıdır.
- **Sıfır Donma Durum Makinesi:** Hiçbir modal kapatma yolu, etkileşimli tahta üzerinde `isLevelEnding`, `isSwapping` veya `isCascading` bayraklarını `true` olarak kilitli bırakamaz.
- **Çift Dil Uyumu (TR/EN):** Eklenen veya güncellenen tüm kullanıcı metinleri ve bildirimler hem Türkçe (`tr`) hem İngilizce (`en`) desteklemelidir.
- **Web → Mobil Senkronizasyonu:** `www/Arkenya_Playable_Demo.html` dosyasındaki her değişiklik `Arkenya_Playable_Demo.html`, `www/index.html`, `index.html` kopyalarına yansıtılmalı ve `npx cap sync` ile Android/iOS `public/` klasörlerine aktarılmalıdır.
- **Hedef API ve 60fps Mobil Bütçesi:** Android API 36 WebView üzerinde eşleşme/düşme döngülerinde zorunlu senkron yerleşim (forced reflow) olmamalı, aktif 8×8 tahta hücrelerinde animasyonlu `filter: drop-shadow(...)` kullanılmamalıdır.

## İnceleme Odağı (Kritik Uç Senaryolar)

1. **Son hamlede 0 can ile + kullanıma hazır Kahraman Yeteneği veya Ekipman varken:** `modal-save-me` kapatıldığında (veya Android donanım geri tuşuna basıldığında) tahta asla donmamalı; ya temiz şekilde `modal-defeat` (`declineSaveMe()`) ekranına geçilmeli ya da oyuncu isterse hazır ekipmanı/yeteneği tek dokunuşla kullanabilmelidir.
2. **Tam son hamlede (`gameMoves === 0`) kazanıldığında tahtada 4'lü/5'li özel taş varsa:** `triggerEndLevelCascade()` kutlama bandını yine göstermeli ve tüm `line_h`, `line_v`, `bomb`, `color_bomb` taşlarını gerçek efekt, çevre temizliği ve puan kazanımıyla patlatıp ardından `modal-victory` açmalıdır.
3. **Bölüm sonu kutlamasını hızlı geçme (`skipBonusTimeCelebration`):** Kullanıcı ekrana dokunup kutlamayı geçerse kalan tüm özel taşların ve kalan hamlelerin puanları eksiksiz olarak skora eklenmelidir.
4. **18–50. bölümlerde orta segment Android cihazlarda akıcılık:** Animasyonlu `filter: drop-shadow` kaldırılıp DOM/VFX güncellemeleri sınırlandığında taş düşüş ve patlama gecikmesi 1. bölümden 50. bölüme kadar sabit akıcılıkta kalmalıdır.
5. **Dikey 20:9 / uzun Android ve küçük ekranlar:** İstenmeyen küçük kare poster kırpılması ve aşağı kayan başlıklar düzeltilirken yatay (landscape) 3 sütunlu kokpit düzeni (`5105–5235` satırları) bozulmamalıdır.

---

## Kanıta Dayalı Kök Neden Özeti (Faz 1 Kod Analizi)

| Öncelik | Gerçek Cihaz Bulgusu | Kod Konumu | Doğrulanan Kök Neden |
| :--- | :--- | :--- | :--- |
| **P0 (Kritik)** | Son hamlede ve can yokken açılan popup kapatılınca oyun donuyor, kullanıma hazır ekipman/yetenek kullanılamıyor | `Arkenya_Playable_Demo.html:18895-18913`, `14577-14592`, `17985-17986`, `18379`, `19622-19665` | `checkGameEnd()` içinde `gameMoves <= 0` olduğunda `isLevelEnding = true` yapılıp `modal-save-me` açılıyor. Hem `usePowerup()` (satır 17986) hem `useAbility()` (satır 18379) ilk satırda `if (isLevelEnding) return;` ile kilitleniyor. `modal-save-me`, `declineSaveMe()` yerine doğrudan `closeModal('modal-save-me')` ile kapanırsa `isLevelEnding` sonsuza dek `true` kalıyor ve `modal-defeat` açılmadığı için ekran donmuş gibi tepkisiz kalıyor. |
| **P1 (Yüksek)** | Bölüm tamamlanırken tahtadaki 4'lü ve 5'li kombolar otomatik patlamıyor, görsel efekt ve puan vermiyor | `Arkenya_Playable_Demo.html:18345-18348`, `19378-19440` | 1) Tip adı uyuşmazlığı: `renderGrid()` özel taşları `'line_h'`, `'line_v'`, `'bomb'`, `'color_bomb'` olarak tutarken `triggerEndLevelCascade()` (satır 19417) `'zeus_orb' \|\| 'color'` arıyor. 2) `triggerEndLevelCascade()` yalnızca `specialGrid[r][c] = null` yapıp tek hücrede `.exploding` sınıfını açıyor; gerçek satır/sütun/3×3/renk patlamasını, çevre taş temizliğini ve `renderGrid()` çağrısını yapmıyor. 3) Bonus bandı yalnızca `gameMoves > 0` iken açılıyor (satır 19380), son hamlede kazanıldığında atlanıyor. |
| **P2 (Yüksek)** | Özellikle 18. bölümden sonra kutular yavaş düşüyor, patlamalar gecikiyor | `Arkenya_Playable_Demo.html:442-447`, `3578-3579`, `3776-3777`, `4467-4468`, `17198-17278`, `17854-17920` | Birden fazla sonsuz CSS `@keyframes` animasyonu `filter: drop-shadow(...)` kullanıyor (Android WebView'da yazılım rasterizasyonuna zorlar). 18+ bölümlerde artan özel taşlar, Boss HUD animasyonları, hücre başına oluşturulan SVG/DOM efektleri (`spawnSkyLightningBolt`, `spawnElementalImpactVfx`) ve `applyGravityAndRefill()` içindeki zincirleme `setTimeout` çağrıları birleşince kare hızı düşüyor. |
| **P3 (Orta)** | Bazı bölümlerde HTML çözünürlüğü düşük / küçük kare poster gibi görünüyor, başlıklar aşağıda kalıyor | `Arkenya_Playable_Demo.html:78-108`, `1936`, `2345-2347`, `5105-5235` | Sabit `aspect-ratio: 1 / 1 !important` (satır 1936) ve çakışan `max-height: 74dvh` / `padding` / flex hizalama kuralları, uzun (20:9) mobil ekranlarda bazı bölüm/poster kapsayıcılarını ortada küçük bir kareye sıkıştırıyor ve başlıkları aşağı itiyor. |

---

## Önceliklendirilmiş Görevler

### Görev 1 (P0): Son Hamle Popup Donması ve Hazır Ekipman/Yetenek Kilidinin Çözülmesi

**Dosyalar:**
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:14577-14592` (`closeModal`)
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:17985-18000` (`usePowerup`)
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:18364-18390` (`useAbility`)
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:18762-18915` (`prepareSaveMeModal`, `checkGameEnd`)
- Test: `Arkenya-main/Mythic_Jewels_LLM_Project/test_full_1_to_50_flow_and_scoring.js`

**Arayüzler:**
- Kullandığı: `isLevelEnding`, `gameMoves`, `gameState.energy`, `gameGauge`, `gameState.inventory`, `declineSaveMe()`
- Ürettiği: `closeModal('modal-save-me')` çağrıldığında güvenli durum geçişi (kurtarma yapılmadıysa otomatik `declineSaveMe()` yönlendirmesi) + kullanıma hazır Kahraman Yeteneği / Ekipman varsa tek dokunuşla son şans kullanımı.

- [ ] **Adım 1:** Test aracına `gameMoves === 0` ve `gameState.energy === 0` iken `modal-save-me` kapatıldığında `modal-defeat` açıldığını doğrulayan regresyon testi ekle.
- [ ] **Adım 2:** `closeModal('modal-save-me')` fonksiyonunu güçlendir: `executeClutchRecovery()` veya `declineSaveMe()` dışındaki her kapatma yolu otomatik olarak `declineSaveMe()` tetiklesin (böylece `isLevelEnding = true` asla sahipsiz kalmasın).
- [ ] **Adım 3:** `gameMoves === 0` anında hazır Kahraman Yeteneği (`gameGauge >= 100` ve kullanım hakkı varsa) veya envanterde ekipman varsa `modal-save-me` içinde bunu kullanabilme / geçici olarak `isLevelEnding = false` açıp yetenek/ekipman çalıştıktan sonra `checkGameEnd()` yeniden değerlendirme akışını ekle.
- [ ] **Adım 4:** Testi çalıştır ve geçtiğini doğrula.

---

### Görev 2 (P1): Bölüm Sonunda 4'lü, Bomba ve 5'li Özel Taşların Tam Otomatik Patlatılması

**Dosyalar:**
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:19378-19465` (`triggerEndLevelCascade`, `skipBonusTimeCelebration`)
- Test: `Arkenya-main/Mythic_Jewels_LLM_Project/test_full_1_to_50_flow_and_scoring.js`

**Arayüzler:**
- Kullandığı: `specialGrid` (`'line_h'`, `'line_v'`, `'bomb'`, `'color_bomb'`), `gridData`, `renderGrid()`, `spawnLaserBeam()`, `spawnSkyLightningBolt()`, `spawnElementalImpactVfx()`, `updateStarProgressBar()`
- Ürettiği: Bölüm kazanıldığında (`gameMoves === 0` dahil) tahtadaki tüm özel taşların gerçek görsel/ses efektleri, çevre taş temizliği ve eksiksiz puan kazanımıyla sırayla patlatılması.

- [ ] **Adım 1:** Kazanma anında (`gameScore >= gameTarget`, `gameMoves === 0`) `specialGrid` üzerinde `line_h`, `line_v`, `bomb` ve `color_bomb` varken hepsinin temizlenip puanlarının `gameScore` değerine eklendiğini doğrulayan test ekle.
- [ ] **Adım 2:** `triggerEndLevelCascade()` içindeki özel taş tip kontrolünü düzelt: `'color_bomb'` (5'li Zeus Küresi: 600+ puan + aynı renkteki taşlara yıldırım), `'bomb'` (3×3 patlama: 450+ puan + ateş/şok efekti), `'line_h'` / `'line_v'` (tam satır/sütun lazeri: 350+ puan).
- [ ] **Adım 3:** Her özel taş patlamasında etkilenen hücreleri temizle, `renderGrid()` çağır ve `bonus-time-banner` bandını `gameMoves > 0` **veya** tahtada özel taş varsa göster.
- [ ] **Adım 4:** `skipBonusTimeCelebration()` fonksiyonunu güncelle: kutlama geçildiğinde kalan tüm özel taşların ve kalan hamlelerin puanları kayıpsız olarak `gameScore` içine eklensin.
- [ ] **Adım 5:** Testi çalıştır ve geçtiğini doğrula.

---

### Görev 3 (P2): 18. Bölüm Sonrası Mobil GPU ve Patlama Performans Optimizasyonu

**Dosyalar:**
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:440-450`, `3575-3585`, `3770-3785`, `4460-4475` (animasyonlu `filter: drop-shadow` temizliği)
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:17198-17290` (`applyGravityAndRefill`)
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:17854-17920` (VFX düğüm üst sınırı ve `requestAnimationFrame` gruplama)

**Arayüzler:**
- Kullandığı: `.cell`, `.falling`, `.exploding`, `applyGravityAndRefill()`, `spawnSkyLightningBolt()`, `spawnElementalImpactVfx()`
- Ürettiği: Yalnızca GPU-composited (`transform` / `opacity`) animasyonlar, üst sınırlı eşzamanlı VFX düğümleri ve 18–50. bölümlerde akıcı taş düşüş temposu.

- [ ] **Adım 1:** Oyun içi ve HUD öğelerindeki animasyonlu `filter: drop-shadow(...)` keyframe'lerini GPU hızlandırmalı `transform: scale(...)` ve `opacity` geçişleriyle değiştir.
- [ ] **Adım 2:** `#game-grid` ve `.cell.falling` / `.cell.exploding` sınıflarına `contain: layout style paint` ve `will-change: transform` ekleyerek Android WebView'ın tahta çizimini Boss HUD ve arka plandan izole etmesini sağla.
- [ ] **Adım 3:** Eşzamanlı DOM VFX sayısını sınırla (en fazla 6 aktif yıldırım/patlama katmanı) ve `applyGravityAndRefill()` içindeki `falling` sınıf ekleme/çıkarma işlemlerini `requestAnimationFrame` ile grupla.
- [ ] **Adım 4:** 18–50. bölümlerde otomatik akış testini çalıştır ve sıfır hata ile geçtiğini doğrula.

---

### Görev 4 (P3): Tam Ekran Responsive Düzen ve Başlık Hizalama Düzeltmesi

**Dosyalar:**
- Düzenle: `Arkenya-main/Mythic_Jewels_LLM_Project/www/Arkenya_Playable_Demo.html:78-108`, `1920-1960`, `2345-2390`, `5105-5235`

**Arayüzler:**
- Kullandığı: `.emulator-container`, `.app-viewport`, `#screen-gameplay`, `.grid-area-wrapper`, bölüm başlık kapsayıcıları
- Ürettiği: 16:9, 19.5:9 ve 20:9 Android/iOS ekranlarda küçük kare poster görünümü ve aşağı kayan başlıklar olmadan kenardan kenara net yerleşim.

- [ ] **Adım 1:** Bölüm arka planları, hikâye/önizleme kartları ve `#screen-gameplay` başlıklarındaki tüm `aspect-ratio: 1 / 1`, sabit `max-width` ve `background-size` kurallarını denetle.
- [ ] **Adım 2:** Dikey flex dağılımını ve `safe-area-inset-top` boşluğunu düzenle: başlıklar ekranın üstüne temiz şekilde hizalansın, arka plan görselleri `100%` (`object-fit: cover` / `background-size: cover; background-position: center`) doldursun.
- [ ] **Adım 3:** Hem dikey (`360×800` / `412×915`) hem yatay ekran kırılımlarında tam ekran hizalamasını doğrula.

---

### Görev 5 (Yayın Senkronizasyonu): Web Kopyaları ve Capacitor Senkronizasyonu

**Dosyalar:**
- Senkronize et: `www/Arkenya_Playable_Demo.html` → `Arkenya_Playable_Demo.html`, `www/index.html`, `index.html`
- Senkronize et: `npx cap sync android` (ve iOS `public/`)

- [ ] **Adım 1:** Güncellenen HTML dosyasını tüm web giriş kopyalarına yansıt.
- [ ] **Adım 2:** `node test_full_1_to_50_flow_and_scoring.js` testini çalıştır ve %100 geçtiğini doğrula.
- [ ] **Adım 3:** `npx cap sync` ile değişiklikleri Android/iOS `public/` klasörlerine aktar.
- [ ] **Adım 4:** Gerçek Android cihazda doğrulandıktan sonra sürüm numarasını güncelleyip commit et.
