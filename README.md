# RTC Reward Action 🎁

> Automatically award RTC tokens to contributors when their PR is merged.  
> Turn any GitHub repo into a crypto bounty platform — zero infrastructure needed.

[![CI](https://github.com/Scottcjn/rtc-reward-action/actions/workflows/ci.yml/badge.svg)](https://github.com/Scottcjn/rtc-reward-action/actions/workflows/ci.yml)
[![GitHub Marketplace](https://img.shields.io/badge/Marketplace-RTC%20Reward-blue?logo=github)](https://github.com/marketplace/actions/rtc-reward-action)

---

## How It Works

1. A contributor opens a PR and includes their RTC wallet name in the PR body
2. The PR gets reviewed and merged as usual
3. This action fires automatically, sends RTC to the contributor's wallet, and posts a confirmation comment on the PR

```
┌──────────────┐     merged      ┌──────────────────┐    POST /send    ┌──────────────┐
│  Contributor │ ──────────────▶ │  rtc-reward-action│ ───────────────▶│   RTC Node   │
│   opens PR   │                 │  (GitHub Action)  │                 │              │
└──────────────┘                 └──────────────────┘                 └──────────────┘
                                          │
                                          ▼
                                 Posts PR comment:
                                 "🎉 5 RTC sent to your-wallet!"
```

---

## Quick Start

Add this file to your repo: `.github/workflows/rtc-reward.yml`

```yaml
name: RTC Contributor Reward

on:
  pull_request:
    types: [closed]

jobs:
  reward:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write
    steps:
      - uses: Scottcjn/rtc-reward-action@v1
        with:
          node-url: https://50.28.86.131
          amount: 5
          wallet-from: project-fund
          admin-key: ${{ secrets.RTC_ADMIN_KEY }}
```

Then add `RTC_ADMIN_KEY` to your repo's **Settings → Secrets → Actions**.

---

## Contributor Wallet Setup

Contributors include their wallet name anywhere in the PR body:

```
Fixes the pagination bug by refactoring the offset calculation.

RTC Wallet: my-wallet-name
```

### Wallet Resolution Order

The action looks for the contributor's wallet in this order:

1. **PR body** — scans for `RTC Wallet: <name>` or `RTC-Wallet: <name>`
2. **`.rtc-wallet` file** — reads from the repo root if committed by the contributor
3. **GitHub username** — falls back to the PR author's login as the wallet name

---

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `node-url` | ✅ | — | URL of your RTC node (e.g. `https://50.28.86.131`) |
| `amount` | ✅ | `5` | RTC tokens to award per merged PR |
| `wallet-from` | ✅ | — | Name of the project's funding wallet |
| `admin-key` | ✅ | — | Admin key for the RTC node (use a GitHub Secret) |
| `dry-run` | ❌ | `false` | Simulate without sending real RTC |
| `github-token` | ❌ | `${{ github.token }}` | Token for posting PR comments |

## Outputs

| Output | Description |
|--------|-------------|
| `wallet-to` | Recipient wallet that was rewarded |
| `amount` | Amount of RTC sent |
| `txid` | Transaction ID from the RTC node |
| `dry-run` | Whether this was a dry run |

---

## Dry Run Mode

Test your setup without sending real RTC:

```yaml
- uses: Scottcjn/rtc-reward-action@v1
  with:
    node-url: https://50.28.86.131
    amount: 5
    wallet-from: project-fund
    admin-key: ${{ secrets.RTC_ADMIN_KEY }}
    dry-run: true   # ← no real tokens sent
```

The action will still post a PR comment clearly marked as **Dry Run**, so you can verify everything works end-to-end.

---

## Example PR Comment

When a PR is merged, the action posts:

> ## 🎉 RTC Reward Sent!
> 
> Thanks @contributor for your contribution! 🙌
> 
> | Detail | Value |
> |--------|-------|
> | 💰 Amount | **5 RTC** |
> | 👛 Recipient Wallet | `my-wallet-name` |
> | 🔗 Transaction ID | `abc123xyz` |
> | 🏦 Status | ✅ Confirmed |

---

## Security

- **Never** commit your `admin-key` directly — always use [GitHub Secrets](https://docs.github.com/en/actions/security-guides/encrypted-secrets)
- The action only fires on `merged == true`, so closed-without-merge PRs are ignored
- The `admin-key` is passed via `Authorization: Bearer` header over HTTPS to the RTC node

---

## Development

```bash
# Install dependencies
npm install

# Run tests
npm test

# Build dist (required before publishing)
npm run build
```

The `dist/index.js` bundle (built with `@vercel/ncc`) is what GitHub Actions actually runs — commit it to the repo.

---

## License

MIT © Scottcjn
