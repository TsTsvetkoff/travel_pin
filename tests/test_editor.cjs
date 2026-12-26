// Offline DOM test of the add-a-pin editor: search answers are made up, Leaflet and the network are absent.
// The page comes from Flask, so Python with requirements.txt installed must be on PATH (or set PYTHON).
const {JSDOM}=require('jsdom');
const {execFileSync}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,'static',name),'utf8');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

const folder=fs.mkdtempSync(path.join(os.tmpdir(),'trail-atlas-'));
const render=`
import sys
from pathlib import Path
from app import create_app
folder=Path(sys.argv[1])
(folder/'locations.json').write_text('[{"id":1,"name_bg":"Часовникова кула","latitude":43.0,"longitude":25.0,"category":"Park / Landmark","sto_nto":0}]',encoding='utf-8')
app=create_app(dict(TESTING=True,DATABASE=str(folder/'test.db'),LOCATIONS_JSON=str(folder/'locations.json'),AUTO_EXPORT=False,SEARCH_CACHE=str(folder/'cache.db')))
sys.stdout.buffer.write(app.test_client().get('/add').data)
`;
let html;
try{html=execFileSync(process.env.PYTHON||'python3',['-c',render,folder],{cwd:root,encoding:'utf8',env:{...process.env,DATABASE_PATH:path.join(folder,'module.db'),PYTHONDONTWRITEBYTECODE:'1'}});}
finally{fs.rmSync(folder,{recursive:true,force:true});}

const results=[
 {name:'Часовникова кула',type:'Tower',where:'Трявна, област Габрово',lat:42.86622,lon:25.48947,bounds:null,category:null},
 {name:'Връх Мусала',type:'Peak',where:'община Самоков',lat:42.17917,lon:23.58528,bounds:null,category:'Peak'}];

(async()=>{
 const dom=new JSDOM(html,{runScripts:'outside-only',url:'http://127.0.0.1:5000/add',pretendToBeVisual:true});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 const calls=[];let answer=async()=>({ok:true,json:async()=>({results})});
 w.fetch=async(url,options)=>{
  if(!url.startsWith('/api/'))return {ok:true,json:async()=>({})};
  calls.push([url,options]);
  if(url.startsWith('/api/similar'))return {ok:true,json:async()=>[{id:1,name_bg:'Часовникова кула',latitude:43,longitude:25,category:'Park / Landmark',sto_nto:0,near:false,same_name:true,metres:42000}]};
  return answer();
 };
 w.eval(read('app.js'));w.eval(read('editor.js'));
 const searches=()=>calls.filter(([url])=>url==='/api/search').length;
 const type=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new w.Event('input',{bubbles:true}));};
 const submit=async()=>{$('place-search').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(10);};

 // Typing alone never searches.
 type('place-query','Часовникова кула');await wait(20);assert.equal(searches(),0);
 await submit();assert.equal(searches(),1);
 assert(calls[0][1].headers['X-CSRF-Token']);

 // Several matches are listed, and none is picked for the owner.
 assert.equal(d.querySelectorAll('.match').length,2);
 assert.equal(d.querySelectorAll('.match[aria-pressed=true]').length,0);
 assert.deepEqual([$('name-bg').value,$('coordinates').value,$('category-bg').value],['','','']);
 assert($('match-area').textContent.includes('OpenStreetMap contributors'));

 // Choosing fills the form; the type is suggested only when it is clear.
 d.querySelectorAll('.match')[1].click();
 assert.deepEqual([$('name-bg').value,$('coordinates').value,$('category-bg').value],['Връх Мусала','42.17917, 23.58528','Връх']);
 d.querySelectorAll('.match')[0].click();
 assert.deepEqual([$('name-bg').value,$('category-bg').value],['Часовникова кула','']);

 // A saved pin with the same name is shown, and saving stays possible.
 await wait(350);assert.equal($('similar').hidden,false);assert($('similar').textContent.includes('same name, 42 km away'));
 assert.equal(d.querySelector('#add-form [type=submit]').disabled,false);

 // A name typed by hand survives choosing another match.
 type('name-bg','Моята кула');d.querySelectorAll('.match')[1].click();assert.equal($('name-bg').value,'Моята кула');

 // Failures leave a message and a usable form.
 answer=async()=>({ok:false,json:async()=>({code:'rate_limited',message:'Wait a minute.'})});
 await submit();assert.equal($('search-status').textContent,'Wait a minute.');assert.equal($('match-area').hidden,true);
 answer=async()=>({ok:true,json:async()=>({results:[]})});
 await submit();assert($('search-status').textContent.includes('Nothing found'));
 answer=async()=>{throw new Error('offline');};
 await submit();assert($('search-status').textContent.includes('app.py is still running'));

 // Coordinates by hand are always accepted, and nonsense is refused.
 type('coordinates','43.41791, 24.61666');assert($('coordinates').checkValidity());
 type('coordinates','43.41791');assert(!$('coordinates').checkValidity());
 dom.window.close();
 console.log('Editor checks passed: explicit search only, no automatic pick, form filling, type suggestion, duplicate warning, failures, manual coordinates.');
})().catch(error=>{console.error(error);process.exit(1);});
