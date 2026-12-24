#!/usr/bin/env bash
# Builds the two small LZMA tools the builder needs, from TianoCore EDK2 at the pinned commit.
set -eu
cd "$(dirname "$0")"
commit=$(cat EDK2_COMMIT)
if [[ ! -d edk2 ]]; then
    git clone --depth 1 --filter=blob:none --sparse --branch edk2-stable202505 https://github.com/tianocore/edk2 edk2
fi
[[ $(git -C edk2 rev-parse HEAD) == "$commit" ]] || { echo "edk2 is not at $commit" >&2; exit 1; }
git -C edk2 sparse-checkout set BaseTools/Source/C MdePkg/Include MdeModulePkg/Library/LzmaCustomDecompressLib
source_dir=edk2/BaseTools/Source/C
make -C "$source_dir/Common"
mkdir -p "$source_dir/bin" bin
make -C "$source_dir/LzmaCompress"
cp "$source_dir/bin/LzmaCompress" bin/
sdk=edk2/MdeModulePkg/Library/LzmaCustomDecompressLib/Sdk/C
gcc -std=c11 -O2 -Wall -Wextra -Werror -I"$sdk" lzcheck.c "$sdk/LzmaDec.c" -o bin/lzcheck
echo "built bin/LzmaCompress and bin/lzcheck"
