const { spawnSync } = require('node:child_process');

function git(args, allowNoMatch = false) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error || (result.status !== 0 && !(allowNoMatch && result.status === 1))) {
    throw Error('Git privacy scan failed: ' + (result.error?.message ?? result.stderr));
  }
  return result.stdout;
}

const privateFile = /(^|\/)(?:\.env(?:\.[^/]+)?|\.ssh|\.aws|\.local|tutor\.json(?:\.tmp)?|chatgpt-(?:auth|host)\.json|(?:credentials|secrets)\.json)(?:\/|$)|\.(?:pfx|pem|p12|key|sqlite3?|db)$/i;
const knownSecrets = [
  'sk-(proj-|svcacct-|ant-)?[A-Za-z0-9_-]{24,}',
  'gh[pousr]_[A-Za-z0-9_]{25,}', 'github_pat_[A-Za-z0-9_]{25,}',
  'AKIA[A-Z0-9]{16}', 'AIza[A-Za-z0-9_-]{35}',
  '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----',
].join('|');
const tracked = git(['ls-files', '-z']).split('\0').filter(Boolean);
const revisions = git(['rev-list', '--all']).trim().split(/\r?\n/).filter(Boolean);
const contentLocations = git(['grep', '--cached', '-I', '-l', '-E', '-e', knownSecrets], true);
const pastContentLocations = revisions.length
  ? git(['grep', '-I', '-l', '-E', '-e', knownSecrets, ...revisions, '--'], true)
  : '';
const historyPaths = git(['log', '--all', '--format=', '--name-only', '-z']).split('\0')
  .map(value => value.trim()).filter(Boolean);
const suspectPaths = [...new Set([...tracked, ...historyPaths].filter(name => privateFile.test(name)))];
if (suspectPaths.length || contentLocations || pastContentLocations) {
  console.error('The Git privacy scan found candidate locations. Inspect them locally before publishing.');
  // Never emit matched values or filenames that could contain personal information.
  console.error({ suspectFilePaths: suspectPaths.length,
    credentialPatternHits: (contentLocations + pastContentLocations).split(/\r?\n/).filter(Boolean).length });
  process.exitCode = 1;
} else {
  console.log('PASS Git privacy scan: ' + tracked.length + ' tracked paths and ' + revisions.length +
    ' reachable revisions. No private file paths or known credential patterns matched.');
}
