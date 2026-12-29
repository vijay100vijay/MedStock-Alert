const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const required=['data-page="certificates"','certificates:[]',"'certificates'",'function certificatesPage()','function addCertificateModal()','function renewCertificate(id)','function deleteCertificate(id)','Certificate name','Date of issue','Renewal period',"['Scheme','Equipment']","add('Certificates',state.certificates||[])","const certificateRows=rows('Certificates')",'certificates:Array.isArray(data.certificates)?data.certificates:[]','function certificateDuePanel()'];
for(const value of required){if(!index.includes(value))throw new Error('Missing Certificate feature integration: '+value);}
for(const mirror of ['public/index.html','www/index.html']){if(fs.readFileSync(path.join(root,mirror),'utf8')!==index)throw new Error(mirror+' is not byte-identical to root index.html');}
if(pkg.version!=='3.16.0')throw new Error('Certificate restoration unexpectedly changed app version.');
console.log('Certificate regression checks passed: page, categories, dates, renew/delete, backup and Excel import/export.');
