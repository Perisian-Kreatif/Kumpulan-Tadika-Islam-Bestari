// Guna: node push.js "mesej commit" [cabang]
const {execSync}=require('child_process');
const msg=process.argv[2]||`Kemas kini ${new Date().toISOString().slice(0,16).replace('T',' ')}`;
const run=c=>{console.log('> '+c);return execSync(c,{stdio:'inherit'});};
try{
  const branch=process.argv[3]||execSync('git rev-parse --abbrev-ref HEAD').toString().trim();
  run('git add -A');
  try{execSync('git diff --cached --quiet');console.log('Tiada perubahan untuk di-commit.');}
  catch{run(`git commit -m ${JSON.stringify(msg)}`);}
  run(`git push origin ${branch}`);
  console.log('Siap: push berjaya.');
}catch(e){console.error('Push gagal. Semak git remote dan login anda.');process.exit(1);}
