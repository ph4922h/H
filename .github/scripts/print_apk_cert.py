import os
import subprocess
import zipfile

def main():
    apk_path = os.environ.get("APK_PATH", "")
    if not apk_path or not os.path.exists(apk_path):
        return
    with zipfile.ZipFile(apk_path, "r") as z:
        for name in z.namelist():
            if name.startswith("META-INF/") and (name.endswith(".RSA") or name.endswith(".EC") or name.endswith(".DSA")):
                cert_data = z.read(name)
                with open("/tmp/cert.p7b", "wb") as cf:
                    cf.write(cert_data)
                subprocess.run(["keytool", "-printcert", "-file", "/tmp/cert.p7b"])
                break

if __name__ == "__main__":
    main()
