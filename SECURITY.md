# Security Policy

## Local-First & API Key Safety

Delyai Studio is designed to run locally on your machine with your own API keys (`.env`):

- **Never commit `.env` files** or embed API keys in source code, templates, or exported project bundles.
- By default, the local server binds to `127.0.0.1` (`HOST=127.0.0.1`). If you expose it on a LAN or public interface, place it behind a reverse proxy with authentication.
- Before pushing changes, you can run the bundled secret scanner:
  ```bash
  node scripts/secret-scan.mjs
  ```

## Reporting a Vulnerability

If you discover a security vulnerability (such as path traversal, arbitrary command execution in render/FFmpeg wrappers, or XSS in the Studio UI), please **do not** open a public issue with exploit details.

Instead, report it privately via GitHub Security Advisories (the **Security -> Report a vulnerability** tab on the repository) with:

1. A clear description of the issue and affected files.
2. Minimal steps to reproduce.
3. Any suggested fix or mitigation, if available.

We will acknowledge receipt and work on a fix promptly.
