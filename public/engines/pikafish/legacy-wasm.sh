#!/bin/bash
# Makes an Emscripten build (linked with -sWASM_BIGINT=0) run on old browsers:
# the no-SIMD engines are the fallback for WebViews and Safari versions without
# WebAssembly SIMD, and Emscripten 7 itself only targets Chrome 85 / Safari 15.
#   - WebAssembly: bulk memory, sign-extension and saturating conversions are
#     lowered to plain (MVP) WebAssembly with binaryen, then validated as MVP;
#   - glue JS: lowered to Chrome 58 / Safari 11 syntax with esbuild (no ??=,
#     ?., class fields ...), with fallbacks for globalThis and Array.prototype.at.
#   engine-src/legacy-wasm.sh <in.js> <in.wasm> <out.js> <out.wasm>
set -e
IN_JS=$1; IN_WASM=$2; OUT_JS=$3; OUT_WASM=$4
HERE=$(cd "$(dirname "$0")/.." && pwd)
WASM_OPT=${WASM_OPT:-$(command -v wasm-opt || echo /home/user/build/emsdk/upstream/bin/wasm-opt)}
ESBUILD=$HERE/node_modules/.bin/esbuild
if grep -q 'BigInt64Array' "$IN_JS"; then echo "link with -sWASM_BIGINT=0 first ($IN_JS uses BigInt)" >&2; exit 1; fi
"$WASM_OPT" "$IN_WASM" --enable-bulk-memory --enable-bulk-memory-opt --enable-sign-ext \
  --enable-nontrapping-float-to-int --enable-mutable-globals --enable-exception-handling \
  --llvm-memory-copy-fill-lowering --signext-lowering --llvm-nontrapping-fptoint-lowering -o "$OUT_WASM"
"$WASM_OPT" "$OUT_WASM" --mvp-features --enable-mutable-globals -o /dev/null
BANNER='if(typeof globalThis==="undefined"){self.globalThis=self;}if(!Array.prototype.at){Object.defineProperty(Array.prototype,"at",{configurable:true,writable:true,value:function(i){i=Math.trunc(i)||0;if(i<0)i+=this.length;return this[i];}});}'
"$ESBUILD" "$IN_JS" --target=chrome58,safari11,firefox57 --minify-whitespace --log-level=warning --banner:js="$BANNER" --outfile="$OUT_JS"
for p in '??' '?.' '||=' '&&=' 'BigInt'; do
  if grep -qF "$p" "$OUT_JS"; then echo "$OUT_JS still contains $p" >&2; exit 1; fi
done
ls -la "$OUT_JS" "$OUT_WASM"
