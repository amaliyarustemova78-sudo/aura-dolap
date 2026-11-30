# Aura Dolap

Kişisel gardırop ve kombin asistanı. Android tablette APK olarak çalışır; veriler yalnızca cihazda saklanır.

## Tablete kurma

1. Bu depoda **Releases** bölümüne gir ve en son `AuraDolap-vX.Y.Z.apk` dosyasını indir.
2. İndirilen dosyayı aç. Tablet "bilinmeyen kaynak" izni isterse tarayıcına bu izni ver.
3. Güncellemelerde aynı şekilde yeni APK'yı kurman yeterli; dolabın silinmez.

## Nasıl derleniyor

`main` dalına her gönderimde GitHub Actions (`.github/workflows/apk-derle.yml`) şunları yapar: testleri çalıştırır, Capacitor ile Android projesini oluşturur, APK'yı derler, sabit anahtarla imzalar ve Releases sayfasına koyar. Son derlemenin özeti `ci-rapor` dalındaki `son-derleme.txt` dosyasındadır.

İmza için depoda **Settings → Secrets and variables → Actions** altında `AURA_IMZA_PAROLA` adlı gizli değer tanımlı olmalı. İmza anahtarı (`imza/aura.p12.b64`) parolayla korunur; parola depoda tutulmaz.

## Klasörler

- `www/` uygulamanın kendisi (`logic.js` kombin kuralları, `app.js` ekranlar)
- `scripts/` testler, yazı tipi hazırlama ve Android ayarları
- `ikon/` uygulama simgesi

## Önemli

Uygulamayı silersen içindeki dolap da silinir. Ayarlar → Yedek al ile düzenli yedek al.
