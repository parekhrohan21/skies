#!/bin/bash
# Builds ../Skies.apk from ../weather using only the Android SDK and a JDK (no Gradle).
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
JAR="$(ls "$SDK"/platforms/*/android.jar | sort -V | tail -1)"
rm -rf build && mkdir -p build/{assets/www,classes,dex,gen}
(cd ../weather && cp -R index.html widget.html manifest.webmanifest css js icons "$OLDPWD/build/assets/www/")
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -A build/assets --java build/gen -o build/base.apk build/res.zip
javac -Xlint:-options --release 11 -classpath "$JAR" -d build/classes $(find src build/gen -name '*.java')
"$BT/d8" --release --min-api 26 --lib "$JAR" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../base.apk classes.dex)
"$BT/zipalign" -f -P 16 4 build/base.apk build/aligned.apk
# Every update must be signed with this same key, or phones refuse to install it over the old version.
if [ ! -f signing/skies.keystore ]; then
  mkdir -p signing && chmod 700 signing
  (umask 077; openssl rand -hex 24 > signing/password.txt)
  keytool -genkeypair -keystore signing/skies.keystore -storetype PKCS12 -alias skies -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=Skies" -storepass:file signing/password.txt
fi
"$BT/apksigner" sign --ks signing/skies.keystore --ks-key-alias skies --ks-pass file:signing/password.txt --out ../Skies.apk build/aligned.apk
"$BT/apksigner" verify --verbose --print-certs ../Skies.apk | grep -E '^Verifie|SHA-256 digest' | head -5
ls -lh ../Skies.apk
