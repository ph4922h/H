import os
import subprocess
import glob
import re
import sys

def find_apksigner():
    android_home = os.environ.get("ANDROID_HOME", "")
    if not android_home:
        android_home = "/usr/local/lib/android/sdk"
    pattern = os.path.join(android_home, "build-tools", "*", "apksigner")
    matches = glob.glob(pattern)
    if matches:
        matches.sort()
        return matches[-1]
    return "apksigner"

def main():
    apk_path = os.environ.get("APK_PATH", "")
    if not apk_path or not os.path.exists(apk_path):
        print(f"Erro: Arquivo APK não encontrado em '{apk_path}'.", file=sys.stderr)
        sys.exit(1)

    apksigner_bin = find_apksigner()
    print(f"Utilizando ferramenta apksigner: {apksigner_bin}")

    cmd = [apksigner_bin, "verify", "--print-certs", apk_path]
    result = subprocess.run(cmd, capture_output=True, text=True)

    print("=== Saída do apksigner ===")
    print(result.stdout)
    if result.stderr:
        print(result.stderr, file=sys.stderr)

    if result.returncode != 0:
        print(f"Erro: A verificação do APK falhou com código {result.returncode}.", file=sys.stderr)
        sys.exit(1)

    # Extrair impressões digitais SHA-1 e SHA-256
    sha1s = re.findall(r'SHA-1 digest:\s*([a-fA-F0-9:]+)', result.stdout, re.IGNORECASE)
    sha256s = re.findall(r'SHA-256 digest:\s*([a-fA-F0-9:]+)', result.stdout, re.IGNORECASE)

    print("========================================================")
    print(" IMPRESSÕES DIGITAIS (SHA-1 / SHA-256) DO APK ASSINADO:")
    print("========================================================")
    if sha1s or sha256s:
        for s1 in sha1s:
            print(f"SHA-1:   {s1}")
        for s2 in sha256s:
            print(f"SHA-256: {s2}")
        print("========================================================")
        print("ATENÇÃO: Copie o SHA-1 acima e cadastre no Firebase Console")
        print("em Project Settings -> Your Apps -> Android App para garantir")
        print("que o login Google nativo funcione perfeitamente sem [16].")
        print("========================================================")
    else:
        print("Erro: Não foi possível extrair os digests SHA-1 ou SHA-256 da saída do apksigner.", file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
