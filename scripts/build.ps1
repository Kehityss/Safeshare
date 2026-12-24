$ErrorActionPreference = "Stop"
Write-Host "Building frontend (web/dist)..."
Push-Location web
npm ci
npm run build
Pop-Location

Write-Host "Building Safeshare Rust release binary..."
cargo build --release
Write-Host "Done! Run: .\target\release\safeshare.exe"
