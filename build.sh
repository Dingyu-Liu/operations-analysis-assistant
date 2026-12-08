#!/bin/bash
set -eu
PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
BUILD_ROOT="$PROJECT_ROOT/build"
OUTPUT_ROOT="${1:-$PROJECT_ROOT/dist}"
mkdir -p "$BUILD_ROOT" "$OUTPUT_ROOT"
OUTPUT_ROOT="$(cd "$OUTPUT_ROOT" && pwd)"
APP_PATH="$OUTPUT_ROOT/运营分析助手.app"
if [ -e "$APP_PATH" ]; then
  echo "目标应用已存在，请选择新的输出目录：$APP_PATH" >&2
  exit 1
fi
for ARCH in x86_64 arm64; do
  BINARY_PATH="$BUILD_ROOT/OperationsAgent-$ARCH"
  if [ ! -f "$BINARY_PATH" ] || [ "$PROJECT_ROOT/native/Main.swift" -nt "$BINARY_PATH" ]; then
    swiftc -O -target "$ARCH-apple-macosx12.0" "$PROJECT_ROOT/native/Main.swift" -o "$BINARY_PATH" -framework AppKit -framework WebKit -framework Security -framework UniformTypeIdentifiers
  fi
done
mkdir -p "$APP_PATH/Contents/MacOS" "$APP_PATH/Contents/Resources"
lipo -create "$BUILD_ROOT/OperationsAgent-x86_64" "$BUILD_ROOT/OperationsAgent-arm64" -output "$APP_PATH/Contents/MacOS/OperationsAgent"
cp "$PROJECT_ROOT/resources/Info.plist" "$APP_PATH/Contents/Info.plist"
cp "$PROJECT_ROOT/resources/AppIcon.icns" "$APP_PATH/Contents/Resources/AppIcon.icns"
cp -R "$PROJECT_ROOT/web" "$APP_PATH/Contents/Resources/web"
chmod 755 "$APP_PATH/Contents/MacOS/OperationsAgent"
codesign --force --sign - "$APP_PATH"
xattr -dr com.apple.quarantine "$APP_PATH" 2>/dev/null || true
codesign --verify --deep --strict "$APP_PATH"
lipo -info "$APP_PATH/Contents/MacOS/OperationsAgent"
echo "已生成：$APP_PATH"
