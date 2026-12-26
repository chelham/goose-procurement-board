// Run from a clean checkout only. Do not overwrite a local release with a ZIP fallback.
import {execFileSync} from 'node:child_process';
import {ROOT_DIR} from './env.mjs';
import fs from 'node:fs';
function git(...args) {
  return execFileSync('git',args,{cwd:ROOT_DIR,encoding:'utf8'}).trim();
}
if (Number(process.versions.node.split('.')[0])<24) throw Error('Install Node.js 24 first');
if (!fs.existsSync(new URL('../.git',import.meta.url)))
  throw Error('ZIP install: extract release to a new folder, stop old board and copy .env and data/');
if (git('status','--porcelain')) throw Error('Local changes found. Please commit or move them first.');
const upstream=git('rev-parse','--abbrev-ref','@{upstream}');
const branch=git('branch','--show-current');
if (upstream!=='origin/'+branch) throw Error('Check upstream before updating.');
git('fetch','origin',branch);
const target=git('rev-parse','FETCH_HEAD');
git('merge-base','--is-ancestor','HEAD',target);
if (git('ls-tree','-r','--name-only',target,'--','.env','data/')) throw Error('Refusing to overwrite local files.');
const pkg=JSON.parse(git('show',target+':package.json'));
if (pkg.name!=='goose-procurement-board'||!pkg.version.startsWith('2.')) throw Error('Unexpected release, upgrade manually.');
console.log('Previous revision',git('rev-parse','HEAD'));
console.log(git('merge','--ff-only',target));
