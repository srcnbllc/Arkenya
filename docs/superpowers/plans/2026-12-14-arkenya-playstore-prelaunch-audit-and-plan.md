# Arkenya Play Store Ön-Yayın Denetimi ve Derin Kod Analizi Planı

**Tarih:** 2026-12-14  
**İncelenen Sürüm:** `v1.0.15 (versionCode 32)`  
**Kapsam:** `www/Arkenya_Playable_Demo.html` (23.694 satır), `AndroidManifest.xml`, `build.gradle`, `www/Assets/Art/`, `test_full_1_to_50_flow_and_scoring.js`

---

## 1. Kanıta Dayalı Denetim Sonuçları

### A. Google Play Store Politikası ve Teknik Uyumluluk
| Kontrol | Durum | Kanıt / Açıklama |
| :--- | :---: | :--- |
| **Android İzinleri** | ✅ GEÇTİ | Yalnızca gerekli 5 izin var (`INTERNET`, `ACCESS_NETWORK_STATE`, `VIBRATE`, `WAKE_LOCK`, `MODIFY_AUDIO_SETTINGS`). Hassas/tehlikeli izin yok. |
| **Gizlilik Politikası** | ✅ GEÇTİ | `LEGAL_POLICY_URL` (`sites.google.com/view/arkenya/ana-sayfa`) kodda aktif ve erişilebilir. |
| **AdMob Manifest ID** | ✅ GEÇTİ | Gerçek üretim App ID (`ca-app-pub-5447184164278795~6893138952`) tanımlı. |
| **AdMob Test ID Kontrolü** | ⚠️ DİKKAT | `Arkenya_Playable_Demo.html` içinde Google test ID (`3940256099942544`) geçiyor. Üretim (production) Android derlemesinde yalnızca gerçek birim ID'lerinin kullanıldığı doğrulanmalı. |
| **Hedef Yaş / Aile Politikası** | ⚠️ DİKKAT | AdMob reklamları nedeniyle Play Console hedef kitlesi **13+ (Gençler ve Yetişkinler)** olarak korunmalı. |
| **Sürüm Kodu** | ⚠️ GÜNCELLE | Şu an `versionCode 32` / `1.0.15`. Yeni AAB almadan önce `33` / `1.0.16` yapılmalı. |

### B. Butonlar, Fonksiyonlar ve DOM Bütünlüğü
| Kontrol | Durum | Kanıt |
| :--- | :---: | :--- |
| **Kırık `onclick` Butonları** | ✅ GEÇTİ | **0 kırık buton.** Tüm `onclick` çağrıları tanımlı JS fonksiyonlarına bağlanıyor. |
| **Tekrarlanan DOM `id`** | ✅ GEÇTİ | **0 çakışan `id`.** |
| **Kırık Görsel Referansı** | ✅ GEÇTİ | **0 eksik görsel.** Tüm `Assets/Art/...` yolları diskte mevcut. |
| **Olimpos Ligi & Mağaza** | ✅ GEÇTİ | `_seasonBannerHtml` hatası, rakip puan uçurumu ve Mağaza üst boşluğu düzeltildi. |

### C. Performans ve Paket Boyutu Darboğazları
| Bulgu | Etki | Çözüm |
| :--- | :---: | :--- |
| **10 Adet Kullanılmayan Büyük PNG** (`www/Assets/Art/`) | 🔴 Yüksek (~11+ MB gereksiz AAB şişkinliği) | HTML'de hiç kullanılmayan 10 adet 1 MB+ PNG (`*_clean.png`, eski UI mockup PNG'leri, `mythic_map_bg.png`) `www/Assets/Art/` içinden temizlenmeli. |
| **28 Statik `filter: drop-shadow`** | 🟡 Düşük | Animasyonlu olanlar temizlendi; statik olanlar kabul edilebilir. |
| **Canvas DPR** | ✅ İYİ | `getSafeDpr()` zaten `Math.min(raw, 2)` ile sınırlı. |

### D. Oyun Kuralları ve Puan/Hamle Hesaplamaları (`1 → 50`)
- **Geçiş Akışı (1→50, 9→10, 4 Bölge Teması, 50. Bölüm Finali):** ✅ **%100 GEÇTİ.**
- **⚠️ Zorluk & Hedef Puan Dengesi (Bölüm 20–50):**
  - `test_full_1_to_50_flow_and_scoring.js` gerçek oyuncu simülasyonunda (5.2 taş/hamle, 1.20x kombo):
    - **Bölüm 1–15:** Ekipmansız `-3` ile `-9` hamle açık veriyor; Zırh+Güç ile `+1` ile `+3` hamle artıyor.
    - **Bölüm 20–50:** Hedef puanlar (`31.000` → `135.000`) 23–27 hamlelik bütçeye göre çok yüksek kalıyor (Zırh+Güç ile bile `-1` ile `-27` hamle açık). Metro/trafikte tekrar tekrar oynanabilirlik (retention) için 20–50 arası hedef puanların veya hamle başına skor katsayısının yumuşatılması önerilir.

---

## 2. Önceliklendirilmiş Canlı Yayın Öncesi Aksiyon Planı

- [ ] **P0 — AdMob Üretim ID Doğrulaması:** `Arkenya_Playable_Demo.html` içindeki `3940256099942544` test ID'sinin yalnızca web/dev modunda çalıştığını, Android canlı sürümde gerçek reklam birimlerine bağlı olduğunu doğrula.
- [ ] **P1 — 10 Kullanılmayan Büyük PNG Temizliği (~11 MB Kazanç):** `www/Assets/Art/` içindeki kullanılmayan 10 büyük PNG'yi kaldırıp `npx cap sync android` ile AAB boyutunu küçült.
- [ ] **P1 — Bölüm 20–50 Puan/Hamle Dengesi Kalibrasyonu:** `LEVEL_DATA` hedef puanlarını veya hamle sayılarını `test_full_1_to_50_flow_and_scoring.js` 6/6 (%100) geçecek şekilde dengele.
- [ ] **P2 — Sürüm Artırımı & Final AAB:** `build.gradle` (`versionCode 33`, `versionName "1.0.16"`) ve `package.json` (`1.0.16`) güncelle, `npx cap sync android` çalıştır ve imzalı Release AAB al.
