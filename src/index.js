const core = require('@actions/core');
const github = require('@actions/github');
const fs = require('fs');
const path = require('path');

async function getWalletAddress(octokit, context, prBody) {
  // 1. Try parsing wallet from PR body: "RTC Wallet: my-wallet-name"
  if (prBody) {
    const match = prBody.match(/RTC[- ]Wallet[:\s]+([a-zA-Z0-9_-]+)/i);
    if (match && match[1]) {
      core.info(`Found wallet in PR body: ${match[1]}`);
      return match[1];
    }
  }

  // 2. Try reading .rtc-wallet file from repo root
  const walletFilePath = path.join(process.env.GITHUB_WORKSPACE || '.', '.rtc-wallet');
  if (fs.existsSync(walletFilePath)) {
    const wallet = fs.readFileSync(walletFilePath, 'utf8').trim();
    if (wallet) {
      core.info(`Found wallet in .rtc-wallet file: ${wallet}`);
      return wallet;
    }
  }

  // 3. Fallback: use PR author's GitHub username as wallet name
  const prAuthor = context.payload.pull_request.user.login;
  core.info(`No wallet found, falling back to PR author username: ${prAuthor}`);
  return prAuthor;
}

async function sendRTCReward({ nodeUrl, amount, walletFrom, adminKey, walletTo, dryRun }) {
  const endpoint = `${nodeUrl}/send`;

  if (dryRun) {
    core.info(`[DRY RUN] Would POST to ${endpoint}`);
    core.info(`[DRY RUN] Payload: { from: "${walletFrom}", to: "${walletTo}", amount: ${amount} }`);
    return { success: true, txid: 'dry-run-txid-000', dryRun: true };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminKey}`,
    },
    body: JSON.stringify({
      from: walletFrom,
      to: walletTo,
      amount: parseFloat(amount),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`RTC node returned ${response.status}: ${errorText}`);
  }

  return await response.json();
}

async function postPRComment(octokit, context, message) {
  const { owner, repo } = context.repo;
  const issue_number = context.payload.pull_request.number;

  await octokit.rest.issues.createComment({
    owner,
    repo,
    issue_number,
    body: message,
  });
}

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
      ? '*This was a dry run. No real RTC was transferred. Remove `dry-run: true` to enable live rewards.*'
      : '*Powered by [rtc-reward-action](https://github.com/Scottcjn/rtc-reward-action) 🚀*',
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
    '',
    'Please contact the repo maintainer to resolve this manually.',
  ].join('\n');
}

async function run() {
  try {
    // --- Read inputs ---
    const nodeUrl    = core.getInput('node-url', { required: true }).replace(/\/$/, '');
    const amount     = core.getInput('amount', { required: true });
    const walletFrom = core.getInput('wallet-from', { required: true });
    const adminKey   = core.getInput('admin-key', { required: true });
    const dryRun     = core.getInput('dry-run') === 'true';
    const token      = core.getInput('github-token', { required: true });

    const octokit = github.getOctokit(token);
    const context = github.context;
    const pr = context.payload.pull_request;

    if (!pr) {
      core.setFailed('This action must be triggered by a pull_request event.');
      return;
    }

    if (!pr.merged) {
      core.info('PR was closed but not merged. Skipping reward.');
      return;
    }

    const prAuthor = pr.user.login;
    core.info(`PR #${pr.number} merged by @${prAuthor}`);

    // --- Resolve wallet ---
    const walletTo = await getWalletAddress(octokit, context, pr.body);
    core.info(`Rewarding wallet: ${walletTo} with ${amount} RTC`);

    // --- Send reward ---
    let result;
    try {
      result = await sendRTCReward({ nodeUrl, amount, walletFrom, adminKey, walletTo, dryRun });
    } catch (err) {
      core.error(`Failed to send RTC: ${err.message}`);
      await postPRComment(octokit, context, buildErrorComment({ prAuthor, error: err.message }));
      core.setFailed(err.message);
      return;
    }

    // --- Post success comment ---
    const comment = buildSuccessComment({
      walletTo,
      amount,
      txid: result.txid || result.tx_id || 'N/A',
      dryRun: result.dryRun || dryRun,
      prAuthor,
    });
    await postPRComment(octokit, context, comment);

    // --- Set outputs ---
    core.setOutput('wallet-to', walletTo);
    core.setOutput('amount', amount);
    core.setOutput('txid', result.txid || result.tx_id || '');
    core.setOutput('dry-run', String(dryRun));

    core.info(`✅ RTC reward of ${amount} sent to ${walletTo}`);
  } catch (err) {
    core.setFailed(`Unexpected error: ${err.message}`);
  }
}

run();
