# Knock Knock

![Knock Knock](docs/cover.gif)

**A macOS menu bar app that puts someone behind your screen: hands press against frosted glass, knock, crack it and leave marks.**

> ⚠️ **Warning:** horror content. Flashing and sudden visual changes (photosensitivity), sudden loud sounds, and blood.

| Calm | Cracked glass |
|---|---|
| ![Calm](docs/calm.png) | ![Cracked glass](docs/cracked-glass.png) |
| **Bloody hand** | **Look settings** |
| ![Bloody hand](docs/bloody-hand.png) | ![Settings](docs/settings.jpg) |

## Features
- Lives on your desktop, behind your windows; clicks pass through
- Starts as a full-screen screensaver when the Mac is idle
- Punches that crack the glass, bloody handprints, nail scratches
- Optional mouse interaction, horror mode, dark theme, volume control
- Tells you in the menu when a new version is out (its only network request: a daily check of GitHub releases)

The interface is in English; Turkish can be picked from the menu bar under **Language / Dil**.

## Download
Get `Knock-Knock-1.1.zip` from [Releases](https://github.com/fuzam1111/knock-knock/releases/latest) (Apple Silicon, macOS 13+), unzip and move the app to Applications. Sounds are not included.

The app is not signed with an Apple developer certificate, so macOS blocks it the first time. Open it once, close the warning, then go to **System Settings → Privacy & Security** and click **Open Anyway**. On macOS 13–14 you can instead right-click the app and choose **Open**.

## Build from source
Requires macOS 13+ and the Xcode Command Line Tools (`xcode-select --install`).

```bash
git clone https://github.com/fuzam1111/knock-knock knock-knock
cd knock-knock
bash app/build.sh
open "app/build/Knock Knock.app"
```

Look for the hand icon in the menu bar.

### Sounds (optional)
Sound files are not included. Without them the punch, glass and squeak recordings are silent. To add them, download from Pixabay under its license, save into a `ses/` folder with these names, and build again:

| File | Pixabay sound (author, id) |
|---|---|
| `yumruk-boom.mp3` | soundreality, boom-impact-645942 |
| `cam-kirilma.mp3` | universfield, glass-shatter-291049 |
| `cam-surtme.mp3` | alex_jauk, window-polishing-squeaking-noise-02-447137 |

## Controls
Menu bar: events and keys `1`–`6` while the menu is open, sound, volume, theme, settings. `Esc` leaves foreground mode.

When `index.html` is served in a browser: `Space` mouse mode, `K` horror, `B` punch, `J` blood, `C` scratch, `V` repair glass, `X` clear, `S` sound, `D` dark.

## Credits and licenses
- Code: [MIT](LICENSE)
- [three.js](https://threejs.org): [MIT](licenses/three.js.txt)
- Hand models: `generic-hand` from [@webxr-input-profiles/assets](https://github.com/immersive-web/webxr-input-profiles) 1.0.20: [MIT](licenses/webxr-input-profiles.txt)

---

# Knock Knock (Türkçe)

**Ekranının arkasında biri var: eller buzlu cama yaslanır, vurur, camı çatlatır ve iz bırakır.** macOS menü çubuğu uygulaması.

> ⚠️ **Uyarı:** korku içeriği. Ani görsel değişimler (ışığa duyarlılık), ani yüksek ses ve kan.

## Özellikler
- Masaüstünde, pencerelerin arkasında çalışır; tıklamaları geçirir
- Mac boştayken tam ekran koruyucu olarak başlar
- Camı çatlatan yumruk, kanlı el izi, tırnak çiziği
- İsteğe bağlı fare etkileşimi, korku modu, koyu tema, ses düzeyi
- Yeni sürüm çıkınca menüde haber verir (tek ağ isteği: günde bir GitHub sürüm denetimi)

## Kurulum
Hazır uygulama: [Releases](https://github.com/fuzam1111/knock-knock/releases/latest) sayfasından `Knock-Knock-1.1.zip` dosyasını indir (Apple Silicon, macOS 13+), aç ve Uygulamalar'a taşı. Uygulama imzasız: ilk açılışta macOS engeller. Uyarıyı kapat, **Sistem Ayarları → Gizlilik ve Güvenlik**'te **Yine de Aç**'a bas (macOS 13–14'te sağ tık → **Aç** da olur).

Kaynaktan derlemek için macOS 13+ ve Xcode Command Line Tools gerekir. Yukarıdaki komutları çalıştır; menü çubuğundaki el simgesine tıkla. Sesler depoda yok: yukarıdaki tablodaki dosyaları `ses/` klasörüne koyup yeniden derle.

## Kısayollar
Arayüz İngilizce açılır; Türkçe için menü çubuğunda **Language / Dil** → Türkçe. Menü açıkken `1`–`6` olayları tetikler; `Esc` ön plan modundan çıkar.
