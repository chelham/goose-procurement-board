import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const branch = 'codex/board-v2-mobile-cloud';
const repo = 'chelham/goose-procurement-board';

function validate(text) {
  const pkg = JSON.parse(text);
  if (pkg.name !== 'goose-procurement-board' || !/^2\./.test(pkg.version))
    throw Error('Unexpected release. Check package.json.');
}

function updateGit() {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  if (git('status','--porcelain')) throw Error('Save local changes before updating.');
  if (git('branch','--show-current') !== branch)
    throw Error('Switch to the release branch first: git switch ' + branch);
  git('fetch','origin','refs/heads/' + branch);
  const target = git('rev-parse','FETCH_HEAD');
  git('merge-base','--is-ancestor','HEAD',target);
  if (git('ls-tree','-r','--name-only',target,'--','.env','.env.local','data/'))
    throw Error('Refusing to overwrite local files.');
  validate(git('show',target+':package.json'));
  console.log(git('merge','--ff-only',target));
}

function install(source, temp) {
  validate(fs.readFileSync(path.join(source,'package.json'),'utf8'));
  const files = [];
  function collect(rel) {
    const src = path.join(source,rel);
    const dst = path.join(root,rel);
    const stat = fs.lstatSync(src);
    const old = fs.lstatSync(dst,{throwIfNoEntry:false});
    if (stat.isSymbolicLink() || old?.isSymbolicLink() ||
        (old && old.isDirectory() !== stat.isDirectory())) throw Error('Unsafe path: '+rel);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(src)) collect(path.join(rel,name));
    } else if (stat.isFile()) {
      const backup = old && path.join(temp,'previous',rel);
      if (backup) {
        fs.mkdirSync(path.dirname(backup),{recursive:true});
        fs.copyFileSync(dst,backup);
      }
      files.push({src,dst,backup});
    }
  }
  for (const rel of ['server/index.mjs','server/updater.mjs','public/index.html','scripts/windows.ps1'])
    if (!fs.statSync(path.join(source,rel)).isFile()) throw Error('Incomplete release: '+rel);
  for (const name of fs.readdirSync(source)) {
    if (['server','public','scripts','chrome-extension','test','package.json','README.md','.env.example','Caddyfile','compose.yaml','Dockerfile','.dockerignore'].includes(name)
        || /\.(bat|vbs)$/i.test(name)) collect(name);
  }
  const written = [];
  try {
    for (const file of files) {
      fs.mkdirSync(path.dirname(file.dst),{recursive:true});
      written.push(file);
      fs.copyFileSync(file.src,file.dst);
    }
  } catch (error) {
    for (const {dst,backup} of written.reverse()) {
      if (backup) fs.copyFileSync(backup,dst);
      else fs.rmSync(dst,{force:true});
    }
    throw error;
  }
}

async function updateZip() {
  const url = 'https://codeload.github.com/'+repo+'/zip/refs/heads/'+branch;
  const response = await fetch(url,{signal:AbortSignal.timeout(90000)});
  if (!response.ok) throw Error('GitHub HTTP '+response.status);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'board-update-'));
  try {
    const zip = path.join(temp,'board.zip');
    fs.writeFileSync(zip,Buffer.from(await response.arrayBuffer()));
    const out = path.join(temp,'release');
    fs.mkdirSync(out);
    if (process.platform === 'win32') execFileSync('tar.exe',['-xf',zip,'-C',out]);
    else execFileSync('unzip',['-q',zip,'-d',out]);
    const entries = fs.readdirSync(out);
    if (entries.length !== 1 || !fs.lstatSync(path.join(out,entries[0])).isDirectory())
      throw Error('Unexpected GitHub archive');
    install(path.join(out,entries[0]),temp);
  } finally {
    fs.rmSync(temp,{recursive:true,force:true});
  }
}

if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 first');
console.log('Updating from '+branch);
if (fs.existsSync(path.join(root,'.git'))) updateGit();
else await updateZip();
console.log('Updated. Local .env and data/ preserved.');
