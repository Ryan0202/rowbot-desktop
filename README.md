# RowBot Desktop

RowBot Desktop is a desktop chat client for local OpenClaw runtimes.

It provides a polished Tauri + React GUI for chatting with your local OpenClaw agent, including conversation history, health status, search, copy actions, and a lightweight fake-streaming UX.

## Features

- Tauri desktop shell
- React + TypeScript frontend
- Local conversation history with multiple chats
- Search within the active conversation
- Copy message actions
- Rename / delete / clear local conversations
- OpenClaw health indicator
- Fake streaming for smoother reply presentation
- Compact desktop-focused UI

## Requirements

Before running the app, make sure you have:

- Node.js 22+
- Rust + Cargo
- Linux system packages required by Tauri (for Ubuntu/Debian)
- A working local OpenClaw installation available on your machine

## Ubuntu / Debian dependencies

```bash
sudo apt-get update
sudo apt-get install -y curl wget file libwebkit2gtk-4.1-dev build-essential libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

## Install Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

## Getting started

```bash
npm install
npm run tauri dev
```

## Build for production

```bash
npm run build
npm run tauri build
```

## How it works

The desktop app talks to a local OpenClaw runtime through a small Tauri backend bridge.

Current behavior:
- health checks use the local OpenClaw gateway
- chat replies are fetched from the local OpenClaw CLI
- the UI renders replies with fake streaming for a smoother experience

## Important note

This project is intended to connect to **your own local OpenClaw environment**.
It does not ship with a hosted backend, shared agent, or remote multi-user service.

## Project structure

```text
src/         React frontend
src-tauri/   Tauri backend and desktop packaging
```

## License

MIT
