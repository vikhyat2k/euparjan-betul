/**
 * Automatically keeps PROJECT_DOCS.md in sync with the latest Git commit.
 * - Updates "Last Sync / Audit Date"
 * - Updates "Last Code Change" row in Quick Status Dashboard
 * - Prepends the commit to "## 15. CHANGE LOG (DATEWISE)" (if not already recorded)
 *
 * Skips automated data-sync commits and docs-only auto-updates to avoid noise/loops.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DOC_PATH = path.join(ROOT, 'PROJECT_DOCS.md');

function git(cmd) {
  return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function formatIstTimestamp(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const day = ist.getUTCDate();
  const month = months[ist.getUTCMonth()];
  const year = ist.getUTCFullYear();
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hh}:${mm} IST`;
}

function main() {
  if (!fs.existsSync(DOC_PATH)) return;

  const hash = git('git log -1 --pretty=format:%h');
  const dateIso = git('git log -1 --date=short --pretty=format:%ad');
  const subject = git('git log -1 --pretty=format:%s');

  // Skip pure auto-sync data commits and PROJECT_DOCS auto-update commits
  if (/^data:\s*(live auto-sync|sync scraped output)/i.test(subject)) return;
  if (/^docs\(auto\):/i.test(subject)) return;

  const original = fs.readFileSync(DOC_PATH, 'utf8');
  let updated = original;

  // 1. Update Last Sync / Audit Date
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = dateIso.split('-');
  const shortDate = `${Number(d)} ${shortMonths[Number(m) - 1]} ${y}`;
  updated = updated.replace(
    /> \*\*Last Sync \/ Audit Date:\*\* .+/,
    `> **Last Sync / Audit Date:** ${formatIstTimestamp()}`
  );

  // 2. Update Last Code Change in Quick Status Dashboard
  updated = updated.replace(
    /\| \*\*Last Code Change\*\* \| .+ \|/,
    `| **Last Code Change** | \`${shortDate}\` — \`${hash}\` (\`${subject.replace(/`/g, "'")}\`) |`
  );

  // 3. Prepend to Change Log if this hash is not already listed
  const marker = '## 15. CHANGE LOG (DATEWISE)';
  const entry = `- **${dateIso} (\`${hash}\`):** ${subject}`;
  if (!updated.includes(`(\`${hash}\`)`) && updated.includes(marker)) {
    const idx = updated.indexOf(marker);
    const lineEnd = updated.indexOf('\n', idx);
    if (lineEnd !== -1) {
      const afterHeader = updated.slice(lineEnd + 1).replace(/^\r?\n/, '');
      updated = `${updated.slice(0, lineEnd + 1)}\n${entry}\n${afterHeader}`;
    }
  }

  if (updated !== original) {
    fs.writeFileSync(DOC_PATH, updated, 'utf8');
    console.log(`[PROJECT_DOCS] Synced with ${hash} (${dateIso})`);
  }
}

try {
  main();
} catch (err) {
  console.warn('[PROJECT_DOCS] Auto-update skipped:', err.message);
}
