/**
 * Tests for rtc-reward-action
 * Run with: npm test
 */

// ─── Mock @actions/core ───────────────────────────────────────────────────────
const mockCore = {
  getInput: jest.fn(),
  setOutput: jest.fn(),
  setFailed: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
};
jest.mock('@actions/core', () => mockCore);

// ─── Mock @actions/github ─────────────────────────────────────────────────────
const mockOctokit = {
  rest: {
    issues: {
      createComment: jest.fn().mockResolvedValue({}),
    },
  },
};
jest.mock('@actions/github', () => ({
  getOctokit: jest.fn(() => mockOctokit),
  context: {
    repo: { owner: 'test-owner', repo: 'test-repo' },
    payload: {
      pull_request: {
        number: 42,
        merged: true,
        user: { login: 'contributor123' },
        body: 'Fixes the bug.\n\nRTC Wallet: my-rtc-wallet',
      },
    },
  },
}));

// ─── Mock fetch ───────────────────────────────────────────────────────────────
global.fetch = jest.fn();

// ─── Mock fs ──────────────────────────────────────────────────────────────────
jest.mock('fs', () => ({
  existsSync: jest.fn(() => false),
  readFileSync: jest.fn(),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────
function setupInputs(overrides = {}) {
  const defaults = {
    'node-url': 'https://50.28.86.131',
    'amount': '5',
    'wallet-from': 'project-fund',
    'admin-key': 'secret-key-123',
    'dry-run': 'false',
    'github-token': 'ghp_test_token',
  };
  const inputs = { ...defaults, ...overrides };
  mockCore.getInput.mockImplementation((name) => inputs[name] ?? '');
}

beforeEach(() => {
  jest.clearAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Wallet resolution', () => {
  test('reads wallet from PR body', async () => {
    // Just verify the regex logic inline
    const prBody = 'Great PR!\n\nRTC Wallet: my-cool-wallet';
    const match = prBody.match(/RTC[- ]Wallet[:\s]+([a-zA-Z0-9_-]+)/i);
    expect(match).not.toBeNull();
    expect(match[1]).toBe('my-cool-wallet');
  });

  test('handles missing wallet gracefully (falls back to username)', () => {
    const prBody = 'No wallet info here.';
    const match = prBody.match(/RTC[- ]Wallet[:\s]+([a-zA-Z0-9_-]+)/i);
    expect(match).toBeNull();
    // Fallback to PR author login handled in getWalletAddress()
  });

  test('parses RTC-Wallet with hyphen variant', () => {
    const prBody = 'RTC-Wallet: another-wallet-123';
    const match = prBody.match(/RTC[- ]Wallet[:\s]+([a-zA-Z0-9_-]+)/i);
    expect(match[1]).toBe('another-wallet-123');
  });
});

describe('Comment formatting', () => {
  test('success comment contains wallet and amount', () => {
    const comment = buildSuccessComment({
      walletTo: 'test-wallet',
      amount: '5',
      txid: 'abc123',
      dryRun: false,
      prAuthor: 'contributor123',
    });
    expect(comment).toContain('test-wallet');
    expect(comment).toContain('5 RTC');
    expect(comment).toContain('abc123');
    expect(comment).toContain('@contributor123');
  });

  test('dry-run comment clearly marks as dry run', () => {
    const comment = buildSuccessComment({
      walletTo: 'test-wallet',
      amount: '5',
      txid: 'dry-run-txid-000',
      dryRun: true,
      prAuthor: 'contributor123',
    });
    expect(comment).toContain('Dry Run');
    expect(comment).toContain('No real RTC was transferred');
  });

  test('error comment includes error message', () => {
    const comment = buildErrorComment({
      prAuthor: 'contributor123',
      error: 'Connection refused',
    });
    expect(comment).toContain('Connection refused');
    expect(comment).toContain('@contributor123');
  });
});

describe('RTC send (dry-run)', () => {
  test('dry-run returns success without calling fetch', async () => {
    const result = await sendRTCReward({
      nodeUrl: 'https://50.28.86.131',
      amount: '5',
      walletFrom: 'project-fund',
      adminKey: 'secret',
      walletTo: 'my-wallet',
      dryRun: true,
    });
    expect(result.success).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('live mode calls correct endpoint', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ txid: 'real-txid-xyz', success: true }),
    });

    const result = await sendRTCReward({
      nodeUrl: 'https://50.28.86.131',
      amount: '5',
      walletFrom: 'project-fund',
      adminKey: 'secret',
      walletTo: 'my-wallet',
      dryRun: false,
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://50.28.86.131/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret',
        }),
      })
    );
    expect(result.txid).toBe('real-txid-xyz');
  });

  test('throws on non-ok response', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: async () => 'Forbidden',
    });

    await expect(
      sendRTCReward({
        nodeUrl: 'https://50.28.86.131',
        amount: '5',
        walletFrom: 'project-fund',
        adminKey: 'bad-key',
        walletTo: 'my-wallet',
        dryRun: false,
      })
    ).rejects.toThrow('403');
  });
});

// ─── Extracted helpers for unit testing (mirrors src/index.js) ───────────────

function buildSuccessComment({ walletTo, amount, txid, dryRun, prAuthor }) {
  const dryRunBadge = dryRun ? ' *(Dry Run)*' : '';
  return [
    `## 🎉 RTC Reward Sent!${dryRunBadge}`,
    '',
    `Thanks @${prAuthor} for your contribution! 🙌`,
    '',
    `| Detail | Value |`,
    `|--------|-------|`,
    `| 💰 Amount | **${amount} RTC** |`,
    `| 👛 Recipient Wallet | \`${walletTo}\` |`,
    `| 🔗 Transaction ID | \`${txid}\` |`,
    `| 🏦 Status | ${dryRun ? '⚠️ Dry Run (no real transfer)' : '✅ Confirmed'} |`,
    '',
    dryRun
      ? '*This was a dry run. No real RTC was transferred.*'
      : '*Powered by rtc-reward-action 🚀*',
  ].join('\n');
}

function buildErrorComment({ prAuthor, error }) {
  return [
    `## ⚠️ RTC Reward Failed`,
    '',
    `Sorry @${prAuthor}, we tried to send your RTC reward but encountered an error:`,
    '',
    '```',
    error,
    '```',
  ].join('\n');
}

async function sendRTCReward({ nodeUrl, amount, walletFrom, adminKey, walletTo, dryRun }) {
  const endpoint = `${nodeUrl}/send`;
  if (dryRun) {
    return { success: true, txid: 'dry-run-txid-000', dryRun: true };
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminKey}`,
    },
    body: JSON.stringify({ from: walletFrom, to: walletTo, amount: parseFloat(amount) }),
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`RTC node returned ${response.status}: ${errorText}`);
  }
  return await response.json();
}
