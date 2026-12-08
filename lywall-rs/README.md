# LY(wall) 2

Parede de vídeos e imagens para Windows. Rust + Tauri 2 (`src-tauri/`) e Svelte 5 + TypeScript (`src/`).

## Rodar

Precisa de Node, Rust e WebView2. O ffmpeg não vai no repositório: coloque um em
`src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe`.

```
npm install
npm run app
npm test
```

## Conta e sala

Os endereços do serviço de conta não vão no código. Para usar, defina `LY_ACCOUNT_SITE` e
`LY_ACCOUNT_API` e `VITE_LY_REALTIME_HOST` ao compilar e troque `api.conta.example` na CSP de `src-tauri/tauri.conf.json`.

Gerar o instalador assinado exige uma chave própria de atualização.
