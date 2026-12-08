#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install --no-audit --no-fund
fi
echo "Building CourtStorm..."
npm run build
echo "Starting CourtStorm at http://127.0.0.1:5178"
npm run preview -- --open
