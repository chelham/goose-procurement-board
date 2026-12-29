// Offline only. Never move a database with a live writer.
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {file,verifyFile} from '../server/database.mjs';
const [source, confirm] = process.argv.slice(2);
if (!source) throw Error('npm run restore -- <备份路径> [--apply]');
const src=path.resolve(source);
if (src===file) throw Error('请选择备份文件');
verifyFile(src);
console.log('SQLite 备份校验通过',src);
if (confirm!=='--apply') process.exit(0);
if (['-journal','-wal','-shm'].some(s=>fs.existsSync(file+s)))
  throw Error('存在未完成的数据库日志，请先停服并完成恢复检查');
fs.mkdirSync(path.dirname(file),{recursive:true});
const temp=file+'.restore-'+Date.now();
fs.copyFileSync(src,temp,fs.constants.COPYFILE_EXCL);
verifyFile(temp);
if (fs.existsSync(file)) {
  const current=new DatabaseSync(file,{readOnly:true});
  try {current.exec('PRAGMA busy_timeout=1000; SELECT 1 FROM sqlite_master LIMIT 1')}
  catch(e){if(e.errcode!==26 && e.errcode!==11) throw e}
  finally{current.close()}
  const saved=file+'.before-restore-'+Date.now();
  fs.copyFileSync(file,saved,fs.constants.COPYFILE_EXCL);
  console.log('恢复前副本',saved);
}
fs.renameSync(temp,file);
console.log('恢复完成，重启前请核对待发通知，避免重复投递');
