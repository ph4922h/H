import os
import sys

build_file = "android/app/build.gradle"

if not os.path.exists(build_file):
    print(f"Aviso: {build_file} não encontrado.")
    sys.exit(0)

with open(build_file, "r", encoding="utf-8") as f:
    content = f.read()

# Evitar duplicar a configuração se já aplicada
if "he-release-key.jks" in content:
    print("Assinatura release já configurada em build.gradle.")
    sys.exit(0)

signing_block = """
    signingConfigs {
        release {
            def keyPropertiesFile = file("../key.properties")
            if (!keyPropertiesFile.exists()) {
                keyPropertiesFile = rootProject.file("key.properties")
            }
            if (keyPropertiesFile.exists()) {
                def keyProps = new Properties()
                keyPropertiesFile.withInputStream { keyProps.load(it) }
                def ksPath = keyProps.getProperty("storeFile", "keystore/he-release-key.jks")
                def ks = file(ksPath)
                if (!ks.exists()) {
                    ks = rootProject.file("app/" + ksPath)
                }
                storeFile = ks
                storeType = keyProps.getProperty("storeType", "PKCS12")
                storePassword = keyProps.getProperty("storePassword")
                keyAlias = keyProps.getProperty("keyAlias", "hekey")
                keyPassword = keyProps.getProperty("keyPassword")
            } else {
                def ks = file("keystore/he-release-key.jks")
                if (!ks.exists()) {
                    ks = rootProject.file("app/keystore/he-release-key.jks")
                }
                storeFile = ks
                storeType = System.getenv("ANDROID_STORE_TYPE") ?: "PKCS12"
                storePassword = System.getenv("ANDROID_FINAL_STORE_PASSWORD") ?: System.getenv("ANDROID_STORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_FINAL_KEY_ALIAS") ?: System.getenv("ANDROID_KEY_ALIAS") ?: "hekey"
                keyPassword = System.getenv("ANDROID_FINAL_KEY_PASSWORD") ?: System.getenv("ANDROID_KEY_PASSWORD") ?: System.getenv("ANDROID_STORE_PASSWORD")
            }
        }
    }
"""

if "android {" in content:
    content = content.replace("android {", "android {" + signing_block, 1)

# Inserir signingConfig = signingConfigs.release estritamente dentro do release { de buildTypes
build_types_idx = content.find("buildTypes {")
if build_types_idx != -1:
    release_idx = content.find("release {", build_types_idx)
    if release_idx != -1:
        target = "release {"
        content = content[:release_idx + len(target)] + "\n            signingConfig = signingConfigs.release" + content[release_idx + len(target):]

# Desativar minificação/obfuscação que possa quebrar reflexão de plugins Capacitor no release
content = content.replace("minifyEnabled true", "minifyEnabled false")

with open(build_file, "w", encoding="utf-8") as f:
    f.write(content)

print("Bloco de assinatura release configurado com sucesso em build.gradle com storeType PKCS12.")
